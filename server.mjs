import "./env.mjs";
import { randomUUID } from "node:crypto";
import { accounts, identity, record, snapshot } from "./accounts.mjs";
import { aiEnabled, tutor } from "./tutor.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

const courseSource = await readFile(new URL("course.json", import.meta.url), "utf8");
const course = JSON.parse(courseSource);
const topics = new Map(course.modules.flatMap((module) => module.topics).map((topic) => [topic.id, topic]));
const files = new Map(Object.entries({
  "/index.html": "text/html", "/404.html": "text/html", "/offline.html":"text/html", "/style.css": "text/css",
  "/account-ui.js": "text/javascript", "/script.js": "text/javascript", "/course-ui.js": "text/javascript",
  "/sw.js": "text/javascript", "/course.json": "application/json"
}));
const judgeURL = (process.env.JUDGE0_URL || "https://ce.judge0.com").replace(/\/+$/, "");
const useWandbox = judgeURL === "https://ce.judge0.com" && !process.env.JUDGE0_AUTH_TOKEN;
const language = Number(process.env.JUDGE0_CPP_LANGUAGE_ID || 105);
const authToken = process.env.JUDGE0_AUTH_TOKEN;
const divisionChecks = ["-fsanitize=integer-divide-by-zero", "-fno-sanitize-recover=integer-divide-by-zero"];
const resultFields = "token,status,stdout,stderr,compile_output,message";
const limit = 96 * 1024;
let running = 0;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function reply(response, status, type, body) {
  response.writeHead(status, {
    "Content-Type": `${type}; charset=utf-8`,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin"
  });
  response.end(body);
}

async function readBody(request, byteLimit = limit) {
  if (request.headers["content-type"]?.split(";")[0].trim() !== "application/json") {
    throw new RequestError(415, "Ожидается запрос JSON.");
  }
  if (Number(request.headers["content-length"]) > byteLimit) throw new RequestError(413, "Запрос слишком большой.");
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > byteLimit) {
      request.resume();
      throw new RequestError(413, "Запрос слишком большой.");
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new RequestError(400, "Не удалось прочитать запрос."); }
}

async function judge(path, body, signal) {
  const response = await fetch(judgeURL + path, {
    method: body ? "POST" : "GET",
    headers: {
      Accept: "application/json",
      ...(body && { "Content-Type": "application/json" }),
      ...(authToken && { "X-Auth-Token": authToken })
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal
  });
  if (!response.ok) {
    const busy = response.status === 429 || response.status === 503;
    throw new RequestError(busy ? 503 : 502, busy
      ? "Сервис компиляции занят. Повтори запуск чуть позже."
      : `Judge0 отклонил запрос (HTTP ${response.status}).`);
  }
  return response.json();
}

async function execute(code, inputs, signal) {
  const submissions = inputs.map((input) => ({
    // В изолятор передаются только код и ввод. Флаги, лимиты и доступ к сети задаёт сервер.
    language_id: language,
    compiler_options: ["-std=c++17", ...divisionChecks].join(" "),
    source_code: Buffer.from(code).toString("base64"),
    stdin: Buffer.from(input).toString("base64"),
    enable_network: false,
    cpu_time_limit: 2,
    wall_time_limit: 5,
    memory_limit: 131072,
    max_file_size: 64,
    max_processes_and_or_threads: 16
  }));
  const batch = await judge("/submissions/batch?base64_encoded=true", { submissions }, signal);
  if (!Array.isArray(batch) || batch.length !== inputs.length ||
      batch.some((entry) => !/^[a-zA-Z0-9-]+$/.test(entry?.token || ""))) {
    throw new RequestError(502, "Сервис компиляции не принял задания. Проверь язык и лимиты Judge0.");
  }
  const tokens = batch.map((entry) => entry.token);
  const query = new URLSearchParams({ tokens: tokens.join(","), base64_encoded: "true", fields: resultFields });
  while (true) {
    await delay(650, undefined, { signal });
    const { submissions: results } = await judge("/submissions/batch?" + query, null, signal);
    if (!Array.isArray(results) || results.length !== inputs.length ||
        results.some((result) => !Number.isInteger(result?.status?.id))) {
      throw new RequestError(502, "Сервис компиляции вернул неполный результат.");
    }
    const byToken = new Map(results.map((result) => [result.token, result]));
    const ordered = tokens.map((token) => byToken.get(token));
    if (ordered.some((result) => !result)) throw new RequestError(502, "Сервис компиляции вернул неизвестный набор.");
    if (ordered.every((result) => result.status.id > 2)) return ordered;
  }
}

const decode = (value) => typeof value === "string" ? Buffer.from(value, "base64").toString("utf8") : "";
const normalize = (output) => output.trim().replace(/[ \t\r\n\f\v]+/g, " ");

function verdict(result, test) {
  const id = result.status.id;
  const status = id === 3 ? "ok" : id === 5 ? "time_limit" : id === 6 ? "compile_error"
    : (id >= 7 && id <= 12) || id === 14 ? "runtime_error" : "service_error";
  return compareOutput(status, decode(result.stdout), decode(result.stderr),
    [decode(result.compile_output), decode(result.message), status === "runtime_error" && result.status.description].filter(Boolean).join("\n"), test);
}

async function runWandbox(code, stdin, test, signal) {
  const response = await fetch("https://wandbox.org/api/compile.json", {
    method: "POST", redirect: "error", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ compiler: "gcc-13.2.0", options: "c++17", "compiler-option-raw": divisionChecks.join("\n"), code, stdin, save: false })
  });
  if (!response.ok) throw new RequestError(response.status === 429 ? 429 : 502,
    `Wandbox отклонил запрос (HTTP ${response.status}). Попробуй позже.`);
  const result = await response.json();
  if (!/^-?\d+$/.test(result?.status ?? "") && !result?.signal) throw new RequestError(502, "Wandbox вернул неполный результат.");
  const diagnostic = result.compiler_message || "";
  let status = "ok";
  if (result.signal) status = /time limit|xcpu/i.test(result.signal) ? "time_limit" : "runtime_error";
  else if (Number(result.status) !== 0) status = /error:|undefined reference|fatal error/i.test(diagnostic) ? "compile_error" : "runtime_error";
  return compareOutput(status, result.program_output || "", result.program_error || "", [diagnostic, result.signal, !result.signal && status === "runtime_error" && `Код завершения: ${result.status}`].filter(Boolean).join("\n"), test);
}

function compareOutput(status, output, stderr, diagnostic, test) {
  if (status === "ok" && test && normalize(output) !== normalize(test.stdout)) status = "wrong_answer";
  return {
    status,
    stdout: output.slice(0, 8000),
    stderr: stderr.slice(0, 4000),
    diagnostic: diagnostic.slice(0, 6000),
    ...(test && status === "wrong_answer" && { input: test.stdin, expected: test.stdout })
  };
}

function diagnose(item, code) {
  if (!["compile_error", "runtime_error"].includes(item.status)) return;
  const compilation = item.status === "compile_error";
  const report = compilation ? item.diagnostic : item.stderr;
  const location = compilation
    ? /^(?:\.\/)?(?:prog\.cc|main\.cpp|source\.cpp):(\d+)(?::\d+)?: (?:fatal )?error: (.+)$/m
    : /^(?:\.\/)?(?:prog\.cc|main\.cpp|source\.cpp):(\d+)(?::\d+)?: runtime error: (.+)$/m;
  const match = report.match(location);
  const detail = match?.[2] || "";
  const line = Number(match?.[1]);
  // Директивы препроцессора могут перенумеровать строки исходного файла.
  if (line > 0 && line <= code.split("\n").length && !/^\s*#\s*(?:line\b|\d)/m.test(code)) item.line = line;
  if (!compilation && detail === "division by zero") {
    item.explanation = "При целочисленном делении или вычислении остатка делитель оказался равен нулю.";
  } else if (compilation && /expected .*['‘];['’]/.test(detail)) {
    item.explanation = "Синтаксическая ошибка. Компилятор ожидал точку с запятой. Проверь указанное место и конец предыдущей инструкции.";
  } else if (compilation && /was not declared in this scope/.test(detail)) {
    item.explanation = "Компилятор не нашёл объявление имени в этой области видимости. Проверь написание имени и место объявления.";
  } else if (!compilation && !detail) {
    item.explanation = "Программа аварийно завершилась. Точную причину по сообщению среды выполнения определить нельзя.";
  }
}

async function compiler(request, response) {
  const user = identity(request);
  const origin = request.headers.origin;
  if ((origin && (!URL.canParse(origin) || new URL(origin).host !== request.headers.host)) ||
      request.headers["sec-fetch-site"] === "cross-site") {
    throw new RequestError(403, "Запрос к компилятору должен исходить с сайта курса.");
  }
  const body = await readBody(request);
  const { mode, code, stdin, topicId } = body || {};
  if (!["run", "practice"].includes(mode) || typeof code !== "string" || !code.trim() ||
      Buffer.byteLength(code) > 32768 || (mode === "run" && (typeof stdin !== "string" || Buffer.byteLength(stdin) > 8192))) {
    throw new RequestError(400, "Введи код до 32 КБ и входные данные до 8 КБ.");
  }
  const tests = mode === "practice" ? topics.get(topicId)?.practice.tests : null;
  if (mode === "practice" && !tests?.length) throw new RequestError(404, "Задание не найдено.");
  if (running >= 2) throw new RequestError(429, "Компилятор занят. Повтори запуск чуть позже.");
  const timeout = AbortSignal.timeout(35000);
  const disconnected = new AbortController();
  response.once("close", () => disconnected.abort());
  running++;
  try {
    const inputs = tests ? tests.map(test => test.stdin) : [stdin];
    const signal = AbortSignal.any([timeout, disconnected.signal]);
    const cases = useWandbox
      ? await Promise.all(inputs.map((input, index) => runWandbox(code, input, tests?.[index], signal)))
      : (await execute(code, inputs, signal)).map((result, index) => verdict(result, tests?.[index]));
    for (const item of cases) diagnose(item, code);
    if (user && tests) record(user.id, randomUUID(), topicId, "practice", cases.filter(item=>item.status==="ok").length, cases.length);
    reply(response, 200, "application/json", JSON.stringify({ cases, account: user && tests ? snapshot(user) : undefined }));
  } catch (error) {
    if (disconnected.signal.aborted) return;
    if (error instanceof RequestError) throw error;
    throw new RequestError(503, timeout.aborted
      ? "Сервис компиляции не ответил вовремя. Попробуй ещё раз."
      : "Сервис компиляции недоступен. Проверь подключение сервера к сервису выполнения.");
  } finally {
    running--;
  }
}

const server = createServer({ requestTimeout: 45000, headersTimeout: 10000 }, async (request, response) => {
  try {
    const path = new URL(request.url, "http://localhost").pathname;
    if (/(?:^|\/)(?:\.|%2e)env(?:[./]|%2e|$)/i.test(path)) throw new RequestError(404, "Страница не найдена.");
    if(path.startsWith("/api/") && path!=="/api/compiler") {
      const action=path.slice(5);
      const method=action==="session" ? "GET" : "POST";
      if(request.method!==method) throw new RequestError(405,"Метод не поддерживается.");
      const origin=request.headers.origin;
      if(request.headers["sec-fetch-site"]==="cross-site" || (origin && (!URL.canParse(origin)||new URL(origin).host!==request.headers.host))) throw new RequestError(403,"Запрос с другого сайта.");
      const body=method==="GET"?{}:await readBody(request, action === "assistant" ? 512 * 1024 : limit);
      if (!body || typeof body!=="object" || Array.isArray(body)) throw new RequestError(400,"Неверный запрос.");
      if (action === "assistant") {
        const disconnected = new AbortController();
        response.once("close", () => disconnected.abort());
        const result = await tutor(identity(request), body, topics, disconnected.signal);
        return reply(response, 200, "application/json", JSON.stringify(result));
      }
      const result = await accounts(action,request,response,body,topics);
      return reply(response,200,"application/json",JSON.stringify({...result, aiEnabled}));
    }
    const api = path === "/api/compiler";
    if (api && request.method === "POST") return await compiler(request, response);
    if (!["GET", "HEAD"].includes(request.method) || api) {
      throw new RequestError(405, "Метод не поддерживается.");
    }
    const route = path === "/" ? "/index.html" : path;
    const file = files.has(route) ? route : "/404.html";
    const body = request.method === "HEAD" ? null
      : file === "/course.json" ? courseSource : await readFile(new URL("." + file, import.meta.url));
    reply(response, file === route ? 200 : 404, files.get(file), body);
  } catch (error) {
    if (response.destroyed) return;
    const status = error.status || 500;
    const message = error.status ? error.message : "Ошибка сервера.";
    reply(response, status, "application/json", JSON.stringify({ error: message }));
  }
});

server.listen(Number(process.env.PORT || 8080), process.env.SAGA_HOST || "127.0.0.1", () => {
  const { address, port } = server.address();
  console.log(`Saga of Knowledge: http://${address}:${port}`);
});

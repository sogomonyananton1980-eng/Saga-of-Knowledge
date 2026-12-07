import { localDemo } from "./env.mjs";
import { randomUUID } from "node:crypto";
import { accounts, daily, identity, record, recordQuest, snapshot } from "./accounts.mjs";
import { aiEnabled, tutor } from "./tutor.mjs";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { runLocal } from "./local-compiler.mjs";

const courseSource = await readFile(new URL("course.json", import.meta.url), "utf8");
const course = JSON.parse(courseSource);
const quests = course.dailyQuests || [];
const topics = new Map(course.modules.flatMap((module) => module.topics).map((topic) => [topic.id, topic]));
const files = new Map(Object.entries({
  "/index.html": "text/html", "/404.html": "text/html", "/offline.html":"text/html", "/style.css": "text/css",
  "/account-ui.js": "text/javascript", "/script.js": "text/javascript", "/course-ui.js": "text/javascript",
  "/sw.js": "text/javascript", "/course.json": "application/json", "/daily-quests.mjs": "text/javascript"
}));
for (const topic of topics.values()) {
  if (/^[a-z0-9-]+$/.test(topic.diagram?.name || "")) files.set(`/diagrams/${topic.diagram.name}.svg`, "image/svg+xml");
}
const fontStyles = await readFile(new URL("fonts/fonts.css", import.meta.url), "utf8");
files.set("/fonts/fonts.css", "text/css");
for (const [, font] of fontStyles.matchAll(/url\(([a-z-]+\.woff2)\)/g)) files.set("/fonts/" + font, "font/woff2");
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
    "Content-Type": type === "font/woff2" ? type : `${type}; charset=utf-8`,
    "Cache-Control": response.req.url.startsWith("/api/") ? "private, no-store" : "no-cache",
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
  const payload = JSON.stringify({ compiler: "gcc-13.2.0", options: "c++17", "compiler-option-raw": divisionChecks.join("\n"), code, stdin, save: false });
  for (let attempt = 0; ; attempt++) {
    try {
      return await wandboxAttempt(payload, test, signal);
    } catch (error) {
      // Повторяем только сбой транспорта или песочницы, с общим дедлайном исходного запроса.
      signal.throwIfAborted();
      const pause = error instanceof TypeError && error.cause ? 500 : error.retryDelay;
      if (attempt !== 0 || !Number.isFinite(pause) || pause > 3000) throw error;
      await delay(pause, undefined, { signal });
    }
  }
}

function temporaryWandboxFailure(pause = 500) {
  const error = new RequestError(503, "Wandbox временно недоступен. Повтори запуск позже.");
  error.retryDelay = pause;
  return error;
}

async function wandboxAttempt(payload, test, signal) {
  const response = await fetch("https://wandbox.org/api/compile.json", {
    method: "POST", redirect: "error", signal,
    headers: { "Content-Type": "application/json" }, body: payload
  });
  if (!response.ok) {
    await response.body?.cancel();
    if ([408, 429, 500, 502, 503, 504].includes(response.status)) {
      const after = response.headers.get("retry-after");
      const pause = after && (/^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now());
      throw temporaryWandboxFailure(Math.max(500, pause || 0));
    }
    throw new RequestError(502, `Wandbox отклонил запрос (HTTP ${response.status}).`);
  }
  let result;
  try { result = await response.json(); }
  catch (error) {
    if (error instanceof SyntaxError) throw new RequestError(502, "Wandbox вернул некорректный ответ.");
    throw error;
  }
  if (!result || ["signal", "compiler_message", "compiler_error", "compiler_output", "program_error", "program_output"]
    .some(field => result[field] != null && typeof result[field] !== "string")) {
    throw new RequestError(502, "Wandbox вернул некорректный результат.");
  }
  const diagnostic = result.compiler_message || [result.compiler_error, result.compiler_output].filter(Boolean).join("\n");
  const stderr = result?.program_error || "";
  // Узнаём сообщения запуска контейнера по началу строки, не по слову error в исходнике.
  const sandboxFailure = /^(?:error:\s*)?(?:OCI runtime (?:error|create failed)|(?:crun|runc): (?:create|clone|cannot start|unable to start)|failed to create (?:container|shim task))\b/im;
  if (sandboxFailure.test(diagnostic) || (Number(result.status) !== 0 && sandboxFailure.test(stderr))) {
    throw temporaryWandboxFailure();
  }
  if (!/^-?\d+$/.test(result?.status ?? "") && !result?.signal) throw new RequestError(502, "Wandbox вернул неполный результат.");
  let status = "ok";
  if (result.signal) status = /time limit|xcpu/i.test(result.signal) ? "time_limit" : "runtime_error";
  else if (Number(result.status) !== 0) {
    const compilerError = /^(?:[^\n]*?: )?(?:fatal )?error:|^(?:[^\n]*?ld[^\n]*?:).*undefined reference/im;
    status = compilerError.test(diagnostic) ? "compile_error" : "runtime_error";
  }
  return compareOutput(status, result.program_output || "", stderr, [diagnostic, result.signal, !result.signal && status === "runtime_error" && `Код завершения: ${result.status}`].filter(Boolean).join("\n"), test);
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
  const user = await identity(request);
  const origin = request.headers.origin;
  if ((origin && (!URL.canParse(origin) || new URL(origin).host !== request.headers.host)) ||
      request.headers["sec-fetch-site"] === "cross-site") {
    throw new RequestError(403, "Запрос к компилятору должен исходить с сайта курса.");
  }
  const body = await readBody(request);
  const { mode, code, stdin, topicId, day, questId, confirmed } = body || {};
  if (!["run", "practice", "quest"].includes(mode) || typeof code !== "string" || !code.trim() ||
      Buffer.byteLength(code) > 32768 || (mode === "run" && (typeof stdin !== "string" || Buffer.byteLength(stdin) > 8192))) {
    throw new RequestError(400, "Введи код до 32 КБ и входные данные до 8 КБ.");
  }
  let task;
  let tests = mode === "practice" ? topics.get(topicId)?.practice.tests : null;
  if (mode === "quest") {
    const quest = quests.find(item => item.id === questId && item.type === "coding");
    if (!quest) throw new RequestError(404, "Программный квест не найден.");
    if (user) {
      task = await daily(user.id, topics, quests);
      if (task.day !== day || task.question !== quest.slot) throw new RequestError(409, "Открой актуальное задание дня.");
    }
    if (quest.review && confirmed !== true) throw new RequestError(422, "Сверь объяснение с эталоном перед проверкой кода.");
    tests = quest.caseIndexes.map(index => topics.get(quest.topicId).practice.tests[index]);
  }
  if (mode !== "run" && !tests?.length) throw new RequestError(404, "Задание не найдено.");
  if (running >= 2) throw new RequestError(429, "Компилятор занят. Повтори запуск чуть позже.");
  const timeout = AbortSignal.timeout(localDemo ? 75_000 : 35_000);
  const disconnected = new AbortController();
  response.once("close", () => disconnected.abort());
  running++;
  try {
    const inputs = tests ? tests.map(test => test.stdin) : [stdin];
    const signal = AbortSignal.any([timeout, disconnected.signal]);
    let cases;
    if (localDemo) {
      cases = [];
      // Каждый набор запускается в своём контейнере. Ограничение запросов действует и на контейнеры.
      for (const [index, input] of inputs.entries()) {
        cases.push(compareOutput(...await runLocal(code, input, signal), tests?.[index]));
      }
    } else {
      cases = useWandbox
        ? await Promise.all(inputs.map((input, index) => runWandbox(code, input, tests?.[index], signal)))
        : (await execute(code, inputs, signal)).map((result, index) => verdict(result, tests?.[index]));
    }
    for (const item of cases) diagnose(item, code);
    const successes = cases.filter(item => item.status === "ok").length;
    if (user && mode === "practice") await record(user.id, randomUUID(), topicId, "practice", successes, cases.length);
    if (task && successes === cases.length) await recordQuest(user.id, task);
    reply(response, 200, "application/json", JSON.stringify({ cases, account: user && tests ? await snapshot(user) : undefined }));
  } catch (error) {
    if (disconnected.signal.aborted) return;
    if (error instanceof RequestError || localDemo && error.status === 503) throw error;
    throw new RequestError(503, timeout.aborted
      ? "Сервис компиляции не ответил вовремя. Попробуй ещё раз."
      : "Сервис компиляции недоступен. Проверь подключение сервера к сервису выполнения.");
  } finally {
    disconnected.abort();
    running--;
  }
}

export const server = createServer({ requestTimeout: 45000, headersTimeout: 10000 }, async (request, response) => {
  try {
    if (localDemo && !["localhost", "127.0.0.1"].some(host => request.headers.host === `${host}:${server.address().port}` ||
        server.address().port === 80 && request.headers.host === host)) {
      throw new RequestError(403, "В локальном режиме используй адрес localhost.");
    }
    const path = new URL(request.url, "http://localhost").pathname;
    if (/(?:^|\/)(?:\.|%2e)env(?:[./]|%2e|$)/i.test(path)) throw new RequestError(404, "Страница не найдена.");
    if(path.startsWith("/api/") && path!=="/api/compiler") {
      const action=path.slice(5);
      if (action === "session" && /^[0-9a-f]{40}$/.test(process.env.RENDER_GIT_COMMIT || "")) {
        response.setHeader("X-Saga-Revision", process.env.RENDER_GIT_COMMIT);
      }
      const method=action==="session" ? "GET" : "POST";
      if(request.method!==method) throw new RequestError(405,"Метод не поддерживается.");
      const origin=request.headers.origin;
      if(request.headers["sec-fetch-site"]==="cross-site" || (origin && (!URL.canParse(origin)||new URL(origin).host!==request.headers.host))) throw new RequestError(403,"Запрос с другого сайта.");
      const body=method==="GET"?{}:await readBody(request, action === "assistant" ? 512 * 1024 : limit);
      if (!body || typeof body!=="object" || Array.isArray(body)) throw new RequestError(400,"Неверный запрос.");
      if (action === "assistant") {
        const disconnected = new AbortController();
        response.once("close", () => disconnected.abort());
        const result = await tutor(await identity(request), body, topics, disconnected.signal);
        return reply(response, 200, "application/json", JSON.stringify(result));
      }
      const result = await accounts(action,request,response,body,topics,quests);
      return reply(response,200,"application/json",JSON.stringify({...result, aiEnabled, localDemo}));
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

const defaultHost = process.env.RENDER === "true" ? "0.0.0.0" : "127.0.0.1";
server.listen(Number(process.env.PORT || 8080), localDemo ? defaultHost : process.env.SAGA_HOST || defaultHost, () => {
  const { address, port } = server.address();
  console.log(`Saga of Knowledge: http://${address}:${port}`);
});

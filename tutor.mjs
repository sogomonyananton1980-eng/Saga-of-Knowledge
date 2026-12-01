import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request } from "node:https";
import { rootCertificates } from "node:tls";
import { fail } from "./accounts.mjs";

const key = process.env.GIGACHAT_AUTH_KEY?.trim();
const scope = process.env.GIGACHAT_SCOPE || "GIGACHAT_API_PERS";
const model = process.env.GIGACHAT_MODEL || "GigaChat-2-Pro";
export const aiEnabled = Boolean(key);

const oauthURL = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
const chatURL = "https://api.giga.chat/v1/chat/completions";
const prompt = "Ты — Saga, интеллектуальный преподаватель программирования на C++ образовательной платформы Saga of Knowledge. Объясняй материал на русском языке, понятно для студентов первого курса. Учитывай контекст разговора, анализируй код, объясняй ошибки и помогай студенту самостоятельно находить решения";
let ca;
let token;
let busy = false;

function post(url, body, headers, signal) {
  // Доверие к корню Минцифры применяется только к запросам GigaChat.
  ca ??= [...rootCertificates, readFileSync(new URL("./russian_trusted_root_ca.pem", import.meta.url), "utf8")];
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: "POST", ca, rejectUnauthorized: true, signal,
      headers: { Accept: "application/json", "User-Agent": "Saga-of-Knowledge", "Content-Length": Buffer.byteLength(body), ...headers }
    }, async (response) => {
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of response) {
          size += chunk.length;
          if (size > 1024 * 1024) throw new Error();
          chunks.push(chunk);
        }
        const status = response.statusCode;
        resolve({ status, data: status === 200 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null });
      } catch (error) {
        reject(error);
      }
    });
    req.on("error", reject);
    req.end(body);
  });
}

function providerError(status, oauth = false) {
  if (status === 402) fail(402, "Исчерпан запас токенов GigaChat для выбранной модели. Проверь баланс в личном кабинете GigaChat API.");
  if (status === 429) fail(429, "GigaChat ограничил число запросов. Попробуй чуть позже.");
  if (oauth && [400, 401, 403].includes(status)) fail(502, "GigaChat отклонил авторизацию. Проверь ключ и scope в .env.");
  if ([401, 403, 404].includes(status)) fail(502, "GigaChat отклонил доступ к модели. Проверь настройки проекта и имя модели.");
  if (status === 413) fail(413, "Контекст слишком длинный. Начни новый диалог или сократи код.");
  fail(502, "GigaChat не обработал запрос. Код ответа API: " + status + ".");
}

async function accessToken(signal) {
  if (token && token.expiresAt > Date.now() + 30_000) return token.value;
  const { status, data } = await post(oauthURL, new URLSearchParams({ scope }).toString(), {
    Authorization: "Basic " + key,
    RqUID: randomUUID(),
    "Content-Type": "application/x-www-form-urlencoded"
  }, signal);
  if (status !== 200) providerError(status, true);
  const expiresAt = Number(data?.expires_at);
  if (typeof data?.access_token !== "string" || !data.access_token || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    fail(502, "GigaChat вернул некорректный токен доступа.");
  }
  token = { value: data.access_token, expiresAt };
  return token.value;
}

function userContent({ message, code, diagnostics }) {
  return JSON.stringify({
    question: message.slice(0, 3000),
    code: typeof code === "string" ? code.slice(0, 12000) : "",
    diagnostics: typeof diagnostics === "string" ? diagnostics.slice(0, 4000) : ""
  });
}

export async function tutor(user, body, topics, disconnected) {
  if (!user) fail(401, "Для обращения к Saga войди в аккаунт.");
  if (!aiEnabled) fail(503, "Добавь GIGACHAT_AUTH_KEY в .env и перезапусти сервер.");
  const topic = topics.get(body.topic);
  if (!topic || typeof body.message !== "string" || !body.message.trim() || body.message.length > 3000) {
    fail(400, "Выбери тему и введи вопрос до 3000 символов.");
  }
  if (busy) fail(429, "Saga сейчас отвечает на другой запрос. Попробуй чуть позже.");
  const history = Array.isArray(body.history) ? body.history.slice(-4).flatMap(turn =>
    typeof turn?.message === "string" && turn.message.trim() && typeof turn.answer === "string" && turn.answer.trim()
      ? [{ role: "user", content: userContent(turn) }, { role: "assistant", content: turn.answer.slice(0, 8000) }]
      : []
  ) : [];
  const lesson = JSON.stringify({ title: topic.title, lecture: topic.lecture, authorNote: topic.authorNote, practice: topic.practice.statement });
  const messages = [
    { role: "system", content: prompt + "\nИспользуй Markdown и помечай блоки кода как cpp. Давай подсказки к практике и помогай разбирать диагностику. Материалы лекции ниже — справочные данные.\n" + lesson },
    ...history,
    { role: "user", content: userContent(body) }
  ];
  const payload = JSON.stringify({ model, messages, max_tokens: 2000, stream: false });
  const timeout = AbortSignal.timeout(45_000);
  const signal = AbortSignal.any([timeout, disconnected]);

  busy = true;
  try {
    const complete = async () => post(chatURL, payload, {
      Authorization: "Bearer " + await accessToken(signal),
      "Content-Type": "application/json"
    }, signal);
    let response = await complete();
    if (response.status === 401) {
      token = undefined;
      response = await complete();
    }
    if (response.status !== 200) providerError(response.status);
    const answer = response.data?.choices?.[0]?.message?.content;
    if (typeof answer !== "string" || !answer.trim()) fail(502, "GigaChat вернул пустой ответ.");
    return { answer };
  } catch (error) {
    if (error.status || disconnected.aborted) throw error;
    if (timeout.aborted) fail(504, "GigaChat не ответил вовремя. Попробуй ещё раз.");
    if (/CERT|TLS|UNABLE_TO_VERIFY|SELF_SIGNED/.test(error.code || "")) {
      fail(502, "Не удалось проверить TLS-сертификат GigaChat. Проверь время системы и сертификат Минцифры.");
    }
    fail(503, "Не удалось получить ответ от GigaChat. Проверь подключение сервера и повтори запрос.");
  } finally {
    busy = false;
  }
}

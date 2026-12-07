import { localDemo } from "./env.mjs";
import { createClient } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";

// Параметры подключения используются только на сервере. Ошибка Turso не переключает приложение на локальный файл.
export function cloudClient() {
  const url = process.env.TURSO_DATABASE_URL?.trim();
  const authToken = process.env.TURSO_AUTH_TOKEN?.trim();
  if (!url || !authToken) throw new Error("Для Turso требуются TURSO_DATABASE_URL и TURSO_AUTH_TOKEN.");
  const endpoint = URL.parse(url);
  if (!endpoint || !["libsql:", "https:"].includes(endpoint.protocol) || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash || !endpoint.hostname || !["/", ""].includes(endpoint.pathname)) {
    throw new Error("Нужен защищённый URL базы Turso без параметров и учётных данных.");
  }
  return createClient({ url: "https://" + endpoint.host, authToken });
}

export async function openDatabase() {
  const requireTurso = process.env.RENDER === "true" || process.env.SAGA_REQUIRE_TURSO === "1";
  const remote = !localDemo && (requireTurso || process.env.TURSO_DATABASE_URL || process.env.TURSO_AUTH_TOKEN);
  let client;
  if (remote) {
    client = cloudClient();
  } else {
    const file = process.env.SAGA_DB || join(process.env.LOCALAPPDATA || homedir(), "Saga-of-Knowledge", "saga.sqlite");
    if (file !== ":memory:") mkdirSync(dirname(resolve(file)), { recursive: true, mode: 0o700 });
    const path = file === ":memory:" ? file : encodeURIComponent(resolve(file));
    client = createClient({ url: "file:" + path, concurrency: 1 });
    await client.execute("PRAGMA journal_mode=WAL");
    await client.execute("PRAGMA foreign_keys=ON");
  }
  try {
    // Новая база получает всю схему одной транзакцией. Повторный запуск сохраняет записи.
    await client.batch(schema, "write");
    return client;
  } catch {
    client.close();
    throw new Error("Не удалось подготовить базу Saga. Проверь подключение и права токена на запись.");
  }
}

const schema = [
  "CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER REFERENCES users, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS activity(uid INTEGER REFERENCES users, event TEXT, topic TEXT, kind TEXT, score INTEGER, total INTEGER, day TEXT, created TEXT, PRIMARY KEY(uid,event))",
  "CREATE INDEX IF NOT EXISTS activity_user ON activity(uid,topic,kind)",
  "CREATE TABLE IF NOT EXISTS quests(uid INTEGER REFERENCES users, day TEXT, topic TEXT, question INTEGER, done INTEGER DEFAULT 0, PRIMARY KEY(uid,day))",
];

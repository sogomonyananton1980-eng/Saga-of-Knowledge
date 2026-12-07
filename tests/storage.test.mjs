import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID, scryptSync } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempDisposableSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { cloudClient } from "../database.mjs";
import { clockAt } from "./clock.mjs";

const course = JSON.parse(readFileSync(new URL("../course.json", import.meta.url))).modules.flatMap(m => m.topics);
const env = { ...process.env, RENDER: "", TURSO_DATABASE_URL: "", TURSO_AUTH_TOKEN: "", PORT: "0", SAGA_HOST: "127.0.0.1" };
function cli(args, changes = {}) {
  return spawnSync(process.execPath, args, { env: { ...env, ...changes }, encoding: "utf8", timeout: 10000 });
}

// Каждый запуск создаёт новый процесс. Cookie хранится у HTTP-клиента между запусками.
function serverFixture(settings) {
  let proc, address, cookie = "";
  return {
    setCookie(value) { cookie = value; },
    async start(changes = {}) {
      proc = spawn(process.execPath, [clockAt(), "server.mjs"], { env: { ...env, ...settings, ...changes } });
      proc.stderr.resume();
      const signal = AbortSignal.timeout(30000);
      const data = await Promise.race([
        once(proc.stdout, "data", { signal }).then(([chunk]) => chunk),
        once(proc, "exit", { signal }).then(() => { throw Error("Сервер завершился до открытия порта."); })
      ]);
      address = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    },
    async stop() {
      if (!proc || proc.exitCode !== null || proc.signalCode !== null) return;
      const exited = once(proc, "exit");
      proc.kill();
      await exited;
    },
    async api(route, body, expected = 200) {
      const res = await fetch(address + "/api/" + route, {
        method: body ? "POST" : "GET", headers: { cookie, "Content-Type": "application/json" },
        body: body && JSON.stringify(body), signal: AbortSignal.timeout(30000)
      });
      assert.equal(res.status, expected, route);
      if (res.headers.has("set-cookie")) cookie = res.headers.get("set-cookie").split(";")[0];
      return res.json();
    }
  };
}

test("Неполная конфигурация Turso и отсутствие обязательной облачной базы останавливают запуск", () => {
  for (const changes of [{ RENDER: "true" }, { SAGA_REQUIRE_TURSO: "1" },
    { TURSO_AUTH_TOKEN: "test" }, { TURSO_DATABASE_URL: "libsql://unused.invalid" },
    { TURSO_DATABASE_URL: "http://unused.invalid", TURSO_AUTH_TOKEN: "test" }]) {
    const run = cli(["server.mjs"], changes);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /Turso/);
  }
});

test("Прежние сессии, параллельные операции, резервирование и восстановление", async () => {
  const temp = mkdtempDisposableSync(join(tmpdir(), "saga-storage-"));
  const file = join(temp.path, "Старая база.sqlite");
  const copy = join(temp.path, "Снимок.sqlite");
  const password = randomUUID();
  const email = "fixture@example.invalid";
  const sid = "ab".repeat(32);
  const { start, stop, api, setCookie } = serverFixture({ SAGA_DB: file });
  setCookie("saga_sid=" + sid);
  try {
    await start();
    await stop();
    // Создаём данные старого формата встроенным SQLite, независимо от клиента libSQL.
    const legacy = new DatabaseSync(file);
    const salt = "0123456789abcdef".repeat(2);
    legacy.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(17,email,"Студент",salt,scryptSync(password,salt,64).toString("hex"));
    legacy.prepare("INSERT INTO sessions VALUES(?,?,?)").run(createHash("sha256").update(sid).digest("hex"),17,Date.now()+86400000);
    legacy.prepare("INSERT INTO activity VALUES(?,?,?,?,?,?,?,?)").run(17,"old","languages","practice",1,1,"2026-01-01","2026-01-01T10:00:00Z");
    legacy.close();
    await start();
    assert.equal((await api("session")).user.id, 17);
    await api("profile", { name: "Новое имя" });
    await api("register", { name: "Тест", email, password }, 409);
    await api("login", { email, password: "wrong-password" }, 401);
    const other = {name:"Тест",email:"another@example.invalid",password};
    assert.equal((await api("register", other)).user.email,other.email);
    assert.equal((await api("login",{email,password})).user.id,17);
    await api("activity",{kind:"theory",owner:17,topic:"languages"},400);
    await api("activity",{kind:"theory",owner:17,ownerEmail:other.email,topic:"languages"},400);
    await api("activity",{kind:"theory",owner:17,ownerEmail:email,topic:"languages"});
    const quiz = { kind:"quiz",owner:17,ownerEmail:email,topic:"languages",event:randomUUID(),answers:course[0].quiz.map(q=>q.correctIndex) };
    await Promise.all([api("activity",quiz),api("activity",quiz)]);
    const quest = await api("quest",{});
    const solution = {day:quest.day,answer:course.find(t=>t.id===quest.topic).quiz[quest.question].correctIndex};
    await Promise.all([api("quest-answer", solution),api("quest-answer", solution)]);
    const before = await api("session");
    assert.equal(before.xp,25);
    assert.equal(before.history.length,4);
    assert.equal(before.user.name,"Новое имя");
    assert.deepEqual(before.progress.map(p=>p.kind).sort(), ["practice","quest","quiz","theory"]);
    const run = cli(["scripts/storage.mjs","backup",file,copy]);
    assert.equal(run.status,0,run.stderr);
    assert.equal(cli(["scripts/storage.mjs","backup",file,copy]).status,1);
    assert.equal(cli(["scripts/storage.mjs","verify",file,copy]).status,0);
    await stop();
    await start({ SAGA_DB: copy });
    assert.deepEqual(await api("session"),before);
    await api("logout",{});
    assert.equal((await api("session")).user,null);
    assert.equal((await api("login",{email,password})).user.id,17);
    assert.equal(cli(["scripts/storage.mjs","verify",file,copy]).status,1);
  } finally { await stop(); temp.remove(); }
});

const cloud = process.argv.includes("--turso");
test("Регистрация, вход, прогресс и ежедневный квест после перезапуска на " + (cloud ? "saga-test" : "SQLite"), async () => {
  const settings = {};
  const temp = mkdtempDisposableSync(join(tmpdir(), "saga-restart-"));
  const email = "saga-test-" + randomUUID() + "@example.invalid";
  const password = randomUUID();
  const topic = course[0];
  let db, registered = false;
  const server = serverFixture(settings);
  try {
    if (cloud) {
      const url = process.env.TURSO_DATABASE_URL?.trim();
      const hostname = URL.parse(url)?.hostname || "";
      assert.ok(/^saga-test(?:-[a-z0-9-]+)?(?:\.[a-z0-9-]+)*\.turso\.io$/.test(hostname) && process.env.TURSO_AUTH_TOKEN?.trim(),
        "Укажи URL отдельной saga-test и токен записи в .env.");
      db = cloudClient();
      settings.TURSO_DATABASE_URL = url;
      settings.TURSO_AUTH_TOKEN = process.env.TURSO_AUTH_TOKEN;
    } else {
      settings.SAGA_DB = join(temp.path, "restart.sqlite");
    }
    await server.start();
    const account = await server.api("register", { email, password, name: "Проверка Turso" });
    registered = true;
    const owner = account.user.id;
    await server.api("logout", {});
    await server.api("login", { email, password: "wrong-password" }, 401);
    assert.equal((await server.api("login", { email, password })).user.id, owner);
    await server.api("activity", { owner, ownerEmail: email, topic: topic.id, kind: "theory" });
    await server.api("activity", { owner, ownerEmail: email, topic: topic.id, kind: "quiz", event: randomUUID(), answers: topic.quiz.map(q => q.correctIndex) });
    const quest = await server.api("quest", {});
    const answer = { day: quest.day, answer: course.find(t => t.id === quest.topic).quiz[quest.question].correctIndex };
    await server.api("quest-answer", answer);
    await server.api("quest-answer", answer);
    const before = await server.api("session");
    assert.equal(before.history.length, 3);
    assert.equal(before.quests.length, 1);
    assert.equal(before.xp, 25);
    assert.deepEqual(before.progress.map(p => [p.kind, p.ratio]).sort(), [["quest",1],["quiz",1],["theory",1]]);
    await server.stop();
    await server.start(cloud ? { RENDER: "true" } : {});
    assert.deepEqual(await server.api("session"), before);
    assert.equal((await server.api("quest", {})).done, 1);
    await server.api("logout", {});
    assert.equal((await server.api("session")).user, null);
    assert.deepEqual(await server.api("login", { email, password }), before);
  } finally {
    await server.stop();
    try {
      if (db && registered) {
        const statements = ["activity", "quests", "sessions"].map(table => ({
          sql: `DELETE FROM ${table} WHERE uid=(SELECT id FROM users WHERE email=?)`, args: [email]
        }));
        statements.push({ sql: "DELETE FROM users WHERE email=?", args: [email] });
        const results = await db.batch(statements, "write");
        assert.equal(results.at(-1).rowsAffected, 1);
      }
    } finally { db?.close(); temp.remove(); }
  }
});

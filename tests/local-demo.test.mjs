import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { clockAt, cycleStart } from "./clock.mjs";

const course = JSON.parse(await readFile(new URL("../course.json", import.meta.url), "utf8"));
const topics = course.modules.flatMap(module => module.topics);
const sample = topics[0];
const useGigaChat = process.env.SAGA_TEST_GIGACHAT === "1";

test("Локальная демонстрация с Docker и отдельной SQLite", { timeout: 180_000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "saga-demo-"));
  const env = {
    ...process.env, RENDER: "false", PORT: "0", SAGA_LOCAL_DEMO: "1",
    SAGA_OFFLINE: useGigaChat ? "0" : "1", SAGA_SECURE_COOKIE: "1", SAGA_DB: join(dir, "test.sqlite"),
    TURSO_DATABASE_URL: "https://turso.invalid", TURSO_AUTH_TOKEN: "unused-test-token",
    JUDGE0_URL: "https://judge.invalid"
  };
  let child;
  let base;
  let cookie;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill();
    await exited;
  }
  async function start(day) {
    child = spawn(process.execPath, [clockAt(day), "server.mjs"], { env, windowsHide: true });
    const lines = createInterface({ input: child.stdout });
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", code => reject(new Error(`Сервер завершился с кодом ${code}`)));
      child.stderr.on("data", chunk => process.stderr.write(chunk));
      lines.on("line", line => {
        const address = line.match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[0];
        if (address) {
          base = address;
          resolve();
        }
      });
    });
  }
  t.after(async () => {
    await stop();
    await rm(dir, { recursive: true, force: true });
  });
  await start();

  async function api(endpoint, body, status = 200) {
    const response = await fetch(`${base}/api/${endpoint}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { "Content-Type": "application/json", ...(cookie && {Cookie: cookie}) },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    if (response.headers.has("set-cookie")) cookie = response.headers.get("set-cookie").split(";")[0];
    return result;
  }
  const run = async (code, stdin = "") => (await api("compiler", { mode: "run", code, stdin })).cases[0];
  const credentials = { email: "student@example.test", password: "local-example-pass" };
  let user;

  await t.test("Главная, ресурсы, страница 404 и весь каталог курса", async () => {
    assert.equal(course.modules.length, 14);
    assert.equal(topics.length, 63);
    assert.equal(new Set(topics.map(topic => topic.id)).size, 63);
    assert.equal(course.modules[12].topics.at(-1).id, "quick-sort");
    assert.equal(course.modules[13].id, "computer-architecture");
    const topicIds = new Set(topics.map(topic => topic.id));
    assert.ok(topics.every(topic => topic.relatedTopicIds?.every(id => topicIds.has(id)) ?? true));
    assert.ok(topics.every(topic => topic.lecture && topic.quiz.length >= 5 && topic.quiz.length <= 7 &&
      (topic.practice.type === "theory" ? topic.practice.answer : topic.practice.tests.length)));
    const resources = ["/", "/style.css", "/fonts/fonts.css", "/fonts/manrope-cyrillic.woff2",
      "/script.js", "/account-ui.js", "/course-ui.js", "/sw.js", "/course.json"];
    for (const route of resources) assert.equal((await fetch(base + route)).status, 200, route);
    const diagrams = topics.filter(topic => topic.diagram);
    assert.equal(diagrams.length, 5);
    for (const topic of diagrams) {
      const svg = await fetch(`${base}/diagrams/${topic.diagram.name}.svg`);
      assert.equal(svg.status, 200);
      assert.match(svg.headers.get("content-type"), /^image\/svg\+xml/);
      assert.match(await svg.text(), /<svg[\s\S]+viewBox=/);
    }
    assert.equal((await fetch(base + "/missing")).status, 404);
    assert.equal((await fetch(base + "/.env")).status, 404);
    const crossSite = await fetch(base + "/api/session", { headers: { Origin: "https://example.test" } });
    assert.equal(crossSite.status, 403);
    assert.equal((await api("session")).localDemo, true);
  });

  await t.test("Регистрация, пароль, профиль, лекция, тест и квест", async () => {
    await api("assistant", { topic: sample.id, message: "Подсказка" }, 401);
    const { user: registered } = await api("register", { ...credentials, name: "Студент" });
    user = registered;
    assert.equal((await api("session")).user.email, credentials.email);
    await api("register", { ...credentials, name: "Студент" }, 409);
    await api("login", { ...credentials, password: "incorrect-pass" }, 401);
    assert.equal((await api("profile", { name: "Демонстрация" })).user.name, "Демонстрация");
    const activity = { topic: sample.id, owner: user.id, ownerEmail: user.email };
    await api("activity", { ...activity, kind: "theory" });
    const quiz = await api("activity", {
      ...activity, kind: "quiz", event: randomUUID(), answers: sample.quiz.map(question => question.correctIndex)
    });
    assert.ok(quiz.progress.some(entry => entry.kind === "quiz" && entry.ratio === 1));
    const quest = await api("quest", {});
    const { correctIndex } = sample.quiz[quest.question];
    await api("quest-answer", { day: quest.day, answer: (correctIndex + 1) % sample.quiz[quest.question].options.length }, 422);
    assert.equal((await api("quest-answer", { day: quest.day, answer: correctIndex })).xp, 25);
    assert.equal((await api("quest-answer", { day: quest.day, answer: correctIndex })).xp, 25);
  });

  await t.test("Настоящий GCC: C++17, stdin, ошибки, лимиты и среда контейнера", async () => {
    const echo = await run("#include <iostream>\n#include <utility>\nstatic_assert(__cplusplus==201703L);\nint main(){auto [a,b]=std::pair{17,0};std::cout<<a<<' '<<std::cin.rdbuf();}", "Привет\n");
    assert.equal(echo.status, "ok", echo.diagnostic + echo.stderr);
    assert.equal(echo.stdout, "17 Привет\n");
    const syntax = await run("int main() { return 0 }");
    assert.equal(syntax.status, "compile_error");
    assert.equal(syntax.line, 1);
    assert.match(syntax.diagnostic, /main\.cpp:1/);
    const crash = await run("int main(){volatile int zero=0; return 5/zero;}");
    assert.equal(crash.status, "runtime_error");
    assert.match(crash.stderr, /division by zero/);
    assert.equal((await run("int main(){volatile int x=0;while(true) x=1;}")).status, "time_limit");
    const memory = await run("#include <vector>\nint main(){std::vector<char> data(300*1024*1024); return data[0];}");
    assert.equal(memory.status, "runtime_error");
    const flood = await run("#include <iostream>\nint main(){while(true)std::cout<<\"1234567890\";}");
    assert.equal(flood.status, "runtime_error");
    assert.match(flood.diagnostic, /64 КиБ/);
    const isolation = await run(`
      #include <unistd.h>
      #include <ifaddrs.h>
      #include <cstring>
      #include <fstream>
      int main(){
        if(getuid() == 0 || std::ifstream("/var/run/docker.sock") || std::ofstream("/etc/saga-check")) return 1;
        ifaddrs *list;
        if(getifaddrs(&list) != 0) return 2;
        for(auto p=list;p;p=p->ifa_next) if(std::strcmp(p->ifa_name,"lo")!=0) return 3;
        freeifaddrs(list);
      }`);
    assert.equal(isolation.status, "ok", isolation.diagnostic + isolation.stderr);
  });

  await t.test("Практика, SQLite после перезапуска, выход и повторный вход", async () => {
    // У первой задачи все наборы проверяют один и тот же литерал.
    const code = '#include <iostream>\nint main(){std::cout << ' + JSON.stringify(sample.practice.tests[0].stdout) + ';}';
    const practice = code => api("compiler", { mode: "practice", code, topicId: sample.id });
    assert.ok((await practice("int main(){}")).cases.every(result => result.status === "wrong_answer"));
    const correct = await practice(code);
    assert.equal(correct.cases.length, sample.practice.tests.length);
    assert.ok(correct.cases.every(result => result.status === "ok"), JSON.stringify(correct.cases));
    await stop();
    await start();
    const snapshot = await api("session");
    assert.equal(snapshot.user.name, "Демонстрация");
    assert.equal(snapshot.xp, 25);
    assert.deepEqual(snapshot.progress.map(entry => entry.kind).sort(), ["practice", "quest", "quiz", "theory"]);
    assert.ok(snapshot.progress.every(entry => entry.ratio === 1));
    await api("logout", {});
    assert.equal((await api("session")).user, null);
    assert.equal((await api("login", credentials)).xp, 25);
  });

  await t.test("Saga отвечает и явно отмечает справочный режим при сбое", async () => {
    const response = await api("assistant", { topic: sample.id, message: "Объясни, что такое компиляция C++." });
    if (response.mode === "reference") {
      assert.ok(response.answer.includes("компиляц"));
      assert.ok(response.notice);
      if (!useGigaChat) assert.match(response.notice, /без интернета/);
      else t.diagnostic(response.notice);
    } else {
      assert.equal(useGigaChat, true);
      assert.equal(response.mode, "gigachat");
      assert.ok(response.answer.length > 10);
      t.diagnostic("Получен ответ GigaChat.");
    }
  });

  await t.test("Алгоритмы сортировки, семь вопросов Шелла и сохранение старого теста", async () => {
    const shell = topics.find(topic => topic.id === "shell");
    const quick = topics.find(topic => topic.id === "quick-sort");
    assert.equal(shell.quiz.length, 7);
    assert.equal(shell.practice.tests.length, 7);
    const { user: account } = await api("session");
    const owner = { owner: account.id, ownerEmail: account.email };
    const answers = shell.quiz.map(q => q.correctIndex);
    const oldAnswers = answers.slice(0, 5);
    oldAnswers[0] = (oldAnswers[0] + 1) % shell.quiz[0].options.length;
    const quiz = (topic, answers) => api("activity", {
      ...owner, kind: "quiz", topic: topic.id, event: randomUUID(), answers
    });
    const old = await quiz(shell, oldAnswers);
    assert.equal(old.progress.find(row => row.topic === shell.id && row.kind === "quiz").ratio, 0.8);
    await quiz(shell, answers);
    await quiz(quick, quick.quiz.map(q => q.correctIndex));
    for (const [topic, example] of [[shell, shell.additionalExamples[0]], [quick, quick.example]]) {
      const result = await run(example.code, example.stdin);
      assert.equal(result.status, "ok", result.diagnostic);
      assert.equal(result.stdout.trim(), example.stdout.trim());
      const practice = await api("compiler", { mode: "practice", topicId: topic.id, code: example.code });
      assert.equal(practice.cases.length, topic.practice.tests.length);
      assert.ok(practice.cases.every(item => item.status === "ok"), JSON.stringify(practice.cases));
      assert.ok(practice.account.progress.some(row => row.topic === topic.id && row.kind === "practice" && row.ratio === 1));
    }
    await api("activity", { ...owner, kind: "practice", topic: shell.id, answers: true }, 400);
  });

  await t.test("Архитектура ЭВМ: тесты, самопроверка и ответ Saga по материалу", async (t) => {
    const { user: account } = await api("session");
    const architecture = course.modules[13].topics;
    for (const topic of architecture) {
      const data = { owner: account.id, ownerEmail: account.email, topic: topic.id };
      await api("activity", { ...data, kind: "quiz", event: randomUUID(), answers: topic.quiz.map(q => q.correctIndex) });
      await api("activity", { ...data, kind: "practice", answers: false }, 400);
      const result = await api("activity", { ...data, kind: "practice", answers: true });
      assert.deepEqual(result.progress.filter(row => row.topic === topic.id).map(row => row.ratio), [1, 1]);
    }
    await api("compiler", { mode: "practice", topicId: "cpu", code: "int main(){}" }, 404);
    const response = await api("assistant", { topic: "von-neumann", message: "Объясни четыре принципа фон Неймана и роль памяти." });
    assert.match(response.answer, /памят/i);
    assert.match(response.answer, /двоич|адрес|управлен/i);
    if (useGigaChat) {
      assert.equal(response.mode, "gigachat", response.notice);
      const outside = await api("assistant", { topic: "von-neumann", message: "Объясни фон Неймана и заодно напиши стих о весне." });
      assert.equal(outside.mode, "gigachat");
      assert.match(outside.answer, /Задай вопрос по учебной теме/);
      t.diagnostic("Получен ответ GigaChat по архитектуре. Смешанный запрос отклонён.");
    } else {
      assert.equal(response.mode, "reference");
      assert.ok(response.notice);
    }
  });

  await t.test("Четыре новых квеста, проверка решения и однократное начисление XP", async () => {
    for (const [index, quest] of course.dailyQuests.entries()) {
      const dayNumber = cycleStart + index * 2 + 1;
      await stop();
      await start(dayNumber);
      const active = await api("quest", {});
      assert.equal(active.topic, quest.topicId);
      assert.equal(active.questId, quest.id);
      const params = { questId: quest.id, day: active.day };
      const before = (index + 1) * 25;
      assert.equal((await api("session")).xp, before);
      if (quest.type === "coding") {
        await api("quest-answer", { ...params, confirmed: true }, 422);
        const different = course.dailyQuests.find(item => item.type === "coding" && item.id !== quest.id);
        await api("compiler", { mode: "quest", ...params, questId: different.id, code: "int main(){}", confirmed: true }, 409);
        const submit = (code, confirmed, status) => api("compiler", { mode: "quest", ...params, code, confirmed }, status);
        if (quest.review) await submit("int main(){}", false, 422);
        const wrong = await submit("int main(){}", true);
        assert.ok(wrong.cases.every(item => item.status === "wrong_answer"));
        assert.equal(wrong.account.xp, before);
        const topic = topics.find(topic => topic.id === quest.topicId);
        const correct = await submit((topic.additionalExamples?.[0] || topic.example).code, true);
        assert.ok(correct.cases.every(item => item.status === "ok"));
        assert.equal(correct.account.xp, before + 25);
        assert.equal((await submit((topic.additionalExamples?.[0] || topic.example).code, true)).account.xp, before + 25);
      } else {
        await api("quest-answer", { ...params, confirmed: false }, 422);
        assert.equal((await api("quest-answer", { ...params, confirmed: true })).xp, before + 25);
        assert.equal((await api("quest-answer", { ...params, confirmed: true })).xp, before + 25);
      }
      assert.equal((await api("quest", {})).done, 1);
    }
    await stop();
    await start(cycleStart + 7);
    const restored = await api("session");
    assert.equal(restored.xp, 125);
    for (const topic of course.modules[13].topics) {
      assert.ok(restored.progress.some(row => row.topic === topic.id && row.kind === "practice" && row.ratio === 1));
    }
    assert.ok(restored.progress.some(row => row.topic === "shell" && row.kind === "practice" && row.ratio === 1));
    assert.ok(restored.progress.some(row => row.topic === sample.id && row.kind === "practice" && row.ratio === 1));
  });
});

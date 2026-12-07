import { test as base, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempDisposable, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { clockAt } from "../clock.mjs";

export const course = JSON.parse(await readFile(new URL("../../course.json", import.meta.url), "utf8"));
export const topics = course.modules.flatMap(module => module.topics);
export const sampleAccount = { name: "Алексей", email: "student@example.test", password: "Saga-QA-2026!" };
export const normalize = value => value.trim().replace(/\s+/g, " ");
const root = fileURLToPath(new URL("../../", import.meta.url));

export const test = base.extend({
  local: async ({}, use) => {
    await using dir = await mkdtempDisposable(join(tmpdir(), "saga-full-qa-"));
    let child, url;
    const stop = async () => {
      if (!child || child.exitCode !== null || child.signalCode !== null) return;
      const exited = once(child, "exit");
      child.kill();
      await exited;
    };
    try {
      await use({
        get url() { return url; },
        async start({ day, physical = false, providerUnavailable = false } = {}) {
          await stop();
          const env = {
            ...process.env, RENDER: "false", PORT: url ? new URL(url).port : "0",
            SAGA_LOCAL_DEMO: "1", SAGA_OFFLINE: physical || providerUnavailable ? "0" : "1",
            SAGA_DB: join(dir.path, "test.sqlite"), TURSO_DATABASE_URL: "",
            TURSO_AUTH_TOKEN: "", JUDGE0_URL: "https://judge.invalid",
            ...(providerUnavailable && { SAGA_QA_PROVIDER_FAILURE: "1", GIGACHAT_AUTH_KEY: "unused-test-key" })
          };
          const args = [clockAt(day)];
          if (physical || providerUnavailable) args.push("--import=./tests/full/wifi-agent.mjs");
          child = spawn(process.execPath, [...args, "server.mjs"], { env, windowsHide: true, cwd: root });
          child.stderr.on("data", chunk => process.stderr.write(chunk));
          const lines = createInterface({ input: child.stdout });
          try {
            for await (const line of lines) {
              const port = line.match(/http:\/\/127\.0\.0\.1:(\d+)/)?.[1];
              if (!port) continue;
              url = `http://localhost:${port}/`;
              return;
            }
            throw new Error("Сервер завершился до открытия порта.");
          } finally {
            lines.close();
            child.stdout.resume();
          }
        },
        stop
      });
    } finally { await stop(); }
  },
  audit: [async ({ context }, use, info) => {
    const issues = [];
    const allowed = [];
    const exemptions = [];
    const report = entry => issues.push(entry);
    context.on("requestfailed", request => report({
      type: "network", message: request.failure()?.errorText, url: request.url()
    }));
    context.on("response", response => {
      if (response.status() >= 400) report({ type: "http", status: response.status(), url: response.url() });
    });
    context.on("page", page => {
      page.on("pageerror", error => report({ type: "script", message: error.message, url: page.url() }));
      page.on("console", message => {
        if (["error", "warning"].includes(message.type())) {
          report({ type: "console", message: message.text(), url: message.location().url || page.url() });
        }
      });
    });
    await use({
      allowStatus(path, status) { allowed.push({ path, status }); },
      allow(entry) { exemptions.push(entry); }
    });
    const unexpected = issues.filter(entry => {
      if (exemptions.some(rule => rule(entry))) return false;
      const path = URL.parse(entry.url)?.pathname;
      return !allowed.some(x => path === x.path && (entry.status === x.status ||
        entry.type === "console" && entry.message.startsWith(`Failed to load resource: the server responded with a status of ${x.status} (`)));
    });
    if (issues.length) await info.attach("browser-events.json", { body: JSON.stringify(issues, null, 2), contentType: "application/json" });
    expect(unexpected, "Неожиданные ошибки браузера и HTTP").toEqual([]);
  }, { auto: true }]
});
export { expect };

export async function register(page, credentials = sampleAccount) {
  await page.locator("#auth-open").click();
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator("#auth-name").fill(credentials.name);
  await page.locator("#auth-email").fill(credentials.email);
  await page.locator("#auth-password").fill(credentials.password);
  await page.locator("#auth-submit").click();
  await expect(page.locator("#user-name")).toHaveText(credentials.name);
  await expect(page.locator("#profile-modal")).toHaveAttribute("aria-hidden", "false");
  await page.locator("#profile-modal [data-close-modal]").click();
}

export async function moveToTopic(page, id) {
  if (new URL(page.url()).hash !== "#topic/" + id) {
    await page.evaluate(id => { location.hash = "#topic/" + id; }, id);
  }
  await expect(page.locator("#lesson-title")).toHaveText(topics.find(topic => topic.id === id).title);
}

export async function fillQuiz(page, topic, wrongFirst = false) {
  for (const [index, question] of topic.quiz.entries()) {
    const answer = wrongFirst && index < 2 ? (question.correctIndex + 1) % question.options.length : question.correctIndex;
    await page.locator(`[name="question-${index}"][value="${answer}"]`).check();
  }
  await page.locator("#quiz-submit").click();
  await expect(page.locator("#quiz-result")).toBeVisible();
}

export async function blockExternal(context, baseURL) {
  const origin = new URL(baseURL).origin;
  const blocked = [];
  await context.route(url => ["http:", "https:"].includes(url.protocol) && url.origin !== origin, route => {
    blocked.push(route.request().url());
    return route.abort("internetdisconnected");
  });
  await context.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
  return blocked;
}

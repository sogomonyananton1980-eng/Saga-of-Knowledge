import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { test, expect, topics, register, moveToTopic, fillQuiz, blockExternal } from "./fixtures.mjs";
import { cycleStart } from "../clock.mjs";
import { solutionFor } from "./solutions.mjs";

test.use({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });

test("Снимки для курсовой в реальном Chrome, с демонстрационным аккаунтом", async ({ local, page, context }) => {
  await local.start({ day: cycleStart + 5 });
  const blocked = await blockExternal(context, local.url);
  const directory = new URL("../../screenshots/qa/", import.meta.url);
  await mkdir(directory, { recursive: true });
  async function capture(name, selector) {
    if (selector) await page.locator(selector).evaluate(node => node.scrollIntoView({ block: "start", behavior: "instant" }));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: fileURLToPath(new URL(name + ".png", directory)),
      animations: "disabled", caret: "hide", scale: "device"
    });
  }
  await page.goto(local.url);
  await expect(page.locator("#home h1")).toBeVisible();
  await expect(page.locator("#course-outline [data-topic]")).toHaveCount(63);
  await capture("01-home");
  await page.locator("#auth-open").click();
  await capture("02-login");
  await page.locator("#auth-modal [data-close-modal]").click();
  await register(page);
  await page.locator('#main-nav [href="#program"]').click();
  await capture("03-course");

  await moveToTopic(page, "von-neumann");
  await expect.poll(() => page.locator("#diagram-image").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await capture("04-architecture", "#lesson-theory");
  await page.locator("#theory-read").click();
  await fillQuiz(page, topics.find(topic => topic.id === "von-neumann"));
  await capture("05-quiz", "#quiz-result");
  await page.locator("#practice-review summary").click();
  await page.locator("#practice-confirm").click();
  await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");

  await moveToTopic(page, "quick-sort");
  await page.locator("#compiler-code").fill(solutionFor(topics.find(topic => topic.id === "quick-sort")));
  await page.locator("#compiler-check").click();
  await expect(page.locator("#compiler-status")).toContainText("Практика зачтена");
  await page.locator("#compiler-code").evaluate(editor => { editor.scrollTop = 0; });
  await capture("06-compiler", "#lesson-practice");

  await page.locator("#nav-quest").click();
  await expect(page.locator("#quest-question")).toContainText("Назовите четыре принципа");
  await page.locator("#quest-question summary").click();
  await page.locator("#quest-submit").click();
  await expect(page.locator("#quest-message")).toContainText("25 XP засчитаны");
  await capture("07-quest");
  await page.locator("#quest-modal [data-close-modal]").click();

  await page.locator("#nav-account").click();
  await expect(page.locator("#profile-summary")).toContainText("25 XP");
  await capture("08-profile");
  await page.locator("#profile-modal [data-close-modal]").click();
  await moveToTopic(page, "von-neumann");
  await page.locator("#lesson-saga").click();
  await page.locator("#saga-query").fill("В чём принцип однородности памяти в архитектуре фон Неймана?");
  await page.locator('#saga-search button[type="submit"]').click();
  await expect(page.locator(".chat-entry.assistant")).toContainText("локальный справочный режим");
  await capture("09-saga");
  await page.locator("#saga-modal [data-close-modal]").click();

  await page.setViewportSize({ width: 390, height: 844 });
  await moveToTopic(page, "x86-registers");
  await expect.poll(() => page.locator("#diagram-image").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
  await capture("10-mobile", "#lesson-diagram");
  expect(blocked).toEqual([]);
});

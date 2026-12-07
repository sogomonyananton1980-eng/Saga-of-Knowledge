import { test, expect, course, topics, sampleAccount, register, moveToTopic, fillQuiz, blockExternal } from "./fixtures.mjs";
import { cycleStart } from "../clock.mjs";
import { solutionFor } from "./solutions.mjs";

test("Страницы, якоря, переходы, история браузера и элементы главной", async ({ local, page, audit }) => {
  await local.start();
  await page.goto(local.url);
  await expect(page.locator("#home h1")).toBeVisible();
  await expect(page.locator("#course-outline a[data-topic]")).toHaveCount(63);
  const missing = await page.locator("a[href^='#']").evaluateAll(links =>
    [...new Set(links.map(link => link.getAttribute("href")))].filter(href =>
      href !== "#compiler" && !href.startsWith("#topic/") && !document.getElementById(href.slice(1))));
  expect(missing).toEqual([]);
  await page.locator('#about a[href="#features"]').click();
  await expect(page).toHaveURL(/#features$/);
  await page.locator('.feature-card[href="#program"]').click();
  await expect(page).toHaveURL(/#program$/);
  await expect(page.locator("#study-space")).toBeVisible();
  await expect(page.locator("#course-status")).toContainText("14 модулей · 63 микротемы");
  const firstModule = page.locator(".course-module").first();
  if (!(await firstModule.evaluate(details => details.open))) await firstModule.locator("summary").click();
  await page.locator('[data-topic="languages"]').click();
  await expect(page).toHaveURL(/#topic\/languages$/);
  for (const [part, title] of [["theory", "#theory-title"], ["example", "#example-title"], ["quiz", "#quiz-title"], ["practice", "#practice-title"]]) {
    await page.locator(`.lesson-jumps [href="#lesson-${part}"]`).click();
    await expect(page.locator(title)).toBeFocused();
  }
  await page.locator("#lesson-next").click();
  await expect(page).toHaveURL(/#topic\/aspects$/);
  await page.goBack();
  await expect(page.locator("#lesson-title")).toHaveText(topics[0].title);
  await page.goForward();
  await expect(page.locator("#lesson-title")).toHaveText(topics[1].title);
  await page.locator("#lesson-prev").click();
  await expect(page).toHaveURL(/#topic\/languages$/);
  await page.locator('.lesson-navigation [href="#program"]').click();
  await expect(page).toHaveURL(/#program$/);
  await page.locator('#main-nav [href="#compiler"]').click();
  await expect(page.locator("#study-title")).toHaveText("Компилятор C++17");
  await expect(page.locator("#compiler-form")).toBeVisible();
  await expect(page.locator("#lesson-theory")).toBeHidden();
  await page.locator("#nav-saga").click();
  await expect(page.locator("#saga-status")).toContainText("Войди в аккаунт");
  await page.keyboard.press("Escape");
  await expect(page.locator("#saga-modal")).toHaveAttribute("aria-hidden", "true");
  await page.locator("#nav-account").click();
  await expect(page.locator("#auth-form")).toBeVisible();
  await page.locator("#auth-modal [data-close-modal]").click();
  await page.locator("header .brand").click();
  await expect(page).toHaveURL(/#home$/);
  await page.locator("#hero-start").click();
  await expect(page).toHaveURL(/#topic\//);
  await page.locator('.study-top [href="#home"]').click();
  await page.locator('.cta-copy [href="#program"]').click();
  await expect(page).toHaveURL(/#program$/);
  await page.locator("header .brand").click();
  await page.locator(".back-top").click();
  await expect(page).toHaveURL(/#home$/);
  await page.locator("#saga-open").click();
  await expect(page.locator("#saga-status")).toContainText("Войди в аккаунт");
  await page.locator("#saga-modal [data-close-modal]").click();
  await page.locator("#dashboard-continue").click();
  await expect(page).toHaveURL(/#topic\//);

  await page.goto(local.url + "#topic/no-such-topic");
  await expect(page).toHaveURL(/#program$/);
  await expect(page.locator("#course-status")).toContainText("не найдена");
  await page.locator('[data-topic="languages"]').click();
  await expect(page.locator("#course-status")).toContainText("14 модулей · 63 микротемы");
  audit.allowStatus("/qa-missing-page", 404);
  const missingPage = await page.goto(local.url + "qa-missing-page");
  expect(missingPage.status()).toBe(404);
  await expect(page.locator("h1")).toContainText("не найдена");
  await page.getByRole("link", { name: "К лекциям" }).click();
  await expect(page.locator("#lectures")).toBeVisible();
  await page.goto(local.url + "404.html");
  await page.getByRole("link", { name: "На главную" }).click();
  await expect(page.locator("#home h1")).toBeVisible();
  await page.goto(local.url + "offline.html");
  await expect(page.locator("h1")).toContainText("соединения");
  await page.getByRole("link", { name: "Повторить загрузку" }).click();
  await expect(page).toHaveURL(/offline\.html$/);
  await page.getByRole("link", { name: "К лекциям" }).click();
  await expect(page.locator("#study-space")).toBeVisible();
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 820, height: 1180 }, { width: 390, height: 844 }]) {
  test(`Адаптивность ${viewport.width}×${viewport.height}: меню, оглавление, схемы, редактор`, async ({ local, page }) => {
    await page.setViewportSize(viewport);
    await local.start();
    await page.goto(local.url);
    const menu = page.locator(".menu-toggle");
    if (await menu.isVisible()) {
      await menu.click();
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(menu).toBeFocused();
      await menu.click();
    }
    await page.locator('#main-nav [href="#program"]').click();
    const outline = page.locator(".outline-toggle");
    if (await outline.isVisible()) {
      await outline.click();
      await expect(outline).toHaveAttribute("aria-expanded", "true");
    }
    const architecture = page.locator('[data-module="computer-architecture"] summary');
    await architecture.click();
    await page.locator('[data-topic="von-neumann"]').click();
    await expect(page.locator("#lesson-title")).toBeFocused();
    for (const topic of topics.filter(topic => topic.diagram)) {
      if (topic.id !== "von-neumann") await moveToTopic(page, topic.id);
      await page.locator("#diagram-image").scrollIntoViewIfNeeded();
      await expect.poll(() => page.locator("#diagram-image").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
      expect(await page.locator("#diagram-image").evaluate(image => {
        const bounds = image.getBoundingClientRect();
        return bounds.left >= 0 && bounds.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
      })).toBe(true);
    }
    await moveToTopic(page, "languages");
    await expect(page.locator("#compiler-code")).toBeVisible();
    expect(await page.locator("#compiler-form").evaluate(form => form.getBoundingClientRect().right <= innerWidth)).toBe(true);
  });
}

test("Аккаунт, ошибки авторизации, профиль, выход, повторный вход и рестарт", async ({ local, page, audit }) => {
  await local.start();
  await page.goto(local.url);
  await register(page);
  await page.locator("#profile-open").click();
  await expect(page.locator("#user-dropdown")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#user-dropdown")).toBeHidden();
  await page.locator("#profile-open").click();
  await page.locator("#profile-open-menu").click();
  await page.locator("#edit-name").fill("Алексей QA");
  await page.locator("#profile-edit button").click();
  await expect(page.locator("#profile-name")).toHaveText("Алексей QA");
  await page.locator("#profile-logout").click();
  await expect(page.locator("#auth-open")).toBeVisible();
  await page.locator("#auth-open").click();
  await page.locator('[data-auth-tab="register"]').click();
  await page.locator("#auth-name").fill(sampleAccount.name);
  await page.locator("#auth-email").fill(sampleAccount.email);
  await page.locator("#auth-password").fill(sampleAccount.password);
  audit.allowStatus("/api/register", 409);
  await page.locator("#auth-submit").click();
  await expect(page.locator("#auth-message")).toContainText("уже зарегистрирована");
  await page.locator('[data-auth-tab="login"]').click();
  await page.locator("#auth-email").fill(sampleAccount.email);
  await page.locator("#auth-password").fill("Incorrect1!");
  audit.allowStatus("/api/login", 401);
  await page.locator("#auth-submit").click();
  await expect(page.locator("#auth-message")).toContainText("Неверная почта или пароль");
  await page.locator("#auth-password").fill(sampleAccount.password);
  await page.locator("#auth-submit").click();
  await expect(page.locator("#user-name")).toHaveText("Алексей QA");
  await page.locator("#profile-modal [data-close-modal]").click();
  await moveToTopic(page, "cpu");
  const cpu = topics.find(topic => topic.id === "cpu");
  await fillQuiz(page, cpu, true);
  await expect(page.locator("#quiz-result")).toContainText("Попробуй ещё раз");
  await page.locator("#quiz-retry").click();
  await expect(page.locator("#quiz-form input").first()).toBeFocused();
  await fillQuiz(page, cpu);
  await page.locator("#practice-review summary").click();
  await page.locator("#practice-confirm").click();
  await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");
  await expect.poll(async () => (await (await page.request.get(local.url + "api/session")).json()).progress.length).toBe(2);
  await local.start();
  await page.reload();
  await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");
  await expect(page.locator("#study-progress")).toContainText("1 из 63");
  await page.locator("#nav-account").click();
  await expect(page.locator("#profile-summary")).toContainText("1 из 63 тем");
  await expect(page.locator("#profile-history li")).toHaveCount(3);
  await page.locator("#profile-modal [data-close-modal]").click();
  await page.locator("#profile-open").click();
  await page.locator("#logout-button").click();
  await expect(page.locator("#auth-open")).toBeVisible();
  expect((await (await page.request.get(local.url + "api/session")).json()).user).toBeNull();
});

test("Клавиатура в модальных окнах Saga и теоретического квеста", async ({ local, page }) => {
  await local.start({ day: cycleStart + 5 });
  await page.goto(local.url);
  await register(page);
  await page.locator("#nav-saga").click();
  await expect(page.locator("#saga-dialog")).toBeVisible();
  await expect(page.locator("#saga-dialog")).toBeEnabled();
  await expect(page.locator("#saga-modal [data-close-modal]")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#saga-dialog")).toBeFocused();
  // Chrome может включить прокручиваемую историю диалога в естественный порядок Tab.
  for (let step = 0; step < 3; step++) {
    await page.keyboard.press("Tab");
    if (await page.locator("#saga-query").evaluate(node => document.activeElement === node)) break;
    await expect(page.locator("#saga-modal [data-close-modal]")).not.toBeFocused();
  }
  await expect(page.locator("#saga-query")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#nav-saga")).toBeFocused();
  await page.locator("#nav-quest").click();
  await expect(page.locator("#quest-question summary")).toBeVisible();
  await page.locator("#quest-question summary").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#quest-submit")).toBeEnabled();
  await page.keyboard.press("Tab");
  await expect(page.locator("#quest-submit")).toBeFocused();
});

test("Компилятор в браузере: ввод, редактор, ошибки, лимиты и разбор Saga", async ({ local, context, page }) => {
  await local.start();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(local.url).origin });
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "shell");
  await page.locator("#example-select").selectOption({ index: 1 });
  await page.locator("#copy-example").click();
  await expect(page.locator("#copy-message")).toHaveText("Код скопирован.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("void shellSort");
  await page.locator("#editor-reset").click();
  await expect(page.locator("#compiler-code")).toHaveValue(/void shellSort/);
  await page.locator("#editor-clear").click();
  await expect(page.locator("#compiler-code")).toHaveValue("");
  await page.locator("#compiler-run").click();
  await expect(page.locator("#compiler-status")).toHaveText("Введи код решения.");
  const run = async (code, status, output) => {
    await page.locator("#compiler-code").fill(code);
    await page.locator("#compiler-run").click();
    await expect(page.locator("#compiler-status")).toHaveText(status, { timeout: 20_000 });
    if (output) await expect(page.locator("#compiler-console")).toContainText(output);
  };
  await page.locator("#compiler-stdin").fill("42");
  await run("#include <iostream>\nint main(){ static_assert(__cplusplus==201703L); int x; std::cin>>x; std::cout<<x+1; }", "Успешно", "43");
  await run("int main() { return 0 }", "Ошибка компиляции", "main.cpp:1");
  await expect(page.locator("#highlighted-code")).toHaveClass(/has-error-line/);
  await page.locator("#compiler-explain").click();
  await expect(page.locator(".chat-entry.assistant")).toContainText("точка с запятой");
  await page.locator("#saga-modal [data-close-modal]").click();
  await run("int main(){ volatile int zero=0; return 5/zero; }", "Ошибка выполнения", "division by zero");
  await run("int main(){volatile int x=0;while(true)x=1;}", "Превышено время выполнения");
  await moveToTopic(page, "languages");
  await page.locator("#compiler-code").fill("int main(){}");
  await page.locator("#compiler-check").click();
  await expect(page.locator("#compiler-status")).toContainText("Пройдено 0 из 1");
  await expect(page.locator("#compiler-console")).toContainText("Неправильный ответ");
  await page.reload();
  await expect(page.locator("#compiler-code")).toHaveValue("int main(){}");
});

test("Внешние запросы заблокированы: холодный запуск, задания, кеш и офлайн-страница", async ({ local, context, page, audit }) => {
  await local.start();
  const blocked = await blockExternal(context, local.url);
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "von-neumann");
  await fillQuiz(page, topics.find(topic => topic.id === "von-neumann"));
  await page.locator("#practice-review summary").click();
  await page.locator("#practice-confirm").click();
  await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");
  await moveToTopic(page, "languages");
  await page.locator("#compiler-code").fill(solutionFor(topics[0]));
  await page.locator("#compiler-check").click();
  await expect(page.locator("#compiler-status")).toContainText("Практика зачтена");
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  expect(blocked).toEqual([]);
  audit.allow(entry => entry.url === "https://qa-internet-probe.invalid/" &&
    ((entry.type === "network" || entry.type === "console") && entry.message.includes("ERR_INTERNET_DISCONNECTED")));
  expect(await page.evaluate(async () => {
    try { await fetch("https://qa-internet-probe.invalid/"); return false; }
    catch { return true; }
  })).toBe(true);
  expect(blocked).toEqual(["https://qa-internet-probe.invalid/"]);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  const paths = await page.evaluate(async () => {
    const entries = await Promise.all((await caches.keys()).map(async key => (await caches.open(key)).keys()));
    return entries.flat().map(entry => new URL(entry.url).pathname);
  });
  for (const path of ["/index.html", "/offline.html", "/course.json", "/daily-quests.mjs", "/diagrams/von-neumann.svg"]) {
    expect(paths).toContain(path);
  }
  await local.stop();
  // Локальный сервер намеренно остановлен. Service Worker отдаёт сохранённую страницу и курс.
  audit.allow(entry => entry.type !== "script" && entry.url.startsWith(local.url) &&
    entry.message?.includes("ERR_CONNECTION_REFUSED"));
  audit.allowStatus("/unknown-while-offline", 503);
  await page.reload();
  await expect(page.locator("#lesson-title")).toHaveText(topics[0].title);
  const offline = await page.goto(local.url + "unknown-while-offline");
  expect(offline.status()).toBe(503);
  await expect(page.locator("h1")).toContainText("Нет соединения");
});

test("Гостевой режим: повтор загрузки курса, зачёт и квест без аккаунта", async ({ local, page, audit }) => {
  await local.start();
  await page.clock.setFixedTime(new Date(cycleStart * 86_400_000 + 12 * 3_600_000));
  audit.allow(entry => entry.url.endsWith("/course.json") && entry.type !== "script" && entry.message?.includes("ERR_FAILED"));
  await page.route("**/course.json", route => route.abort(), { times: 1 });
  await page.goto(local.url + "#program");
  await expect(page.locator("#course-retry")).toBeVisible();
  await page.locator("#course-retry").click();
  await expect(page.locator("#course-status")).toContainText("14 модулей · 63 микротемы");
  await moveToTopic(page, "languages");
  await fillQuiz(page, topics[0]);
  await expect(page.locator("#quiz-result")).toContainText("Тест зачтён");
  await page.locator("#compiler-code").fill(solutionFor(topics[0]));
  await page.locator("#compiler-check").click();
  await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");
  await page.locator('#main-nav [href="#home"]').click();
  await page.locator("#quest-open").click();
  const prompt = await page.locator("#quest-question legend").textContent();
  const question = topics[0].quiz.find(item => item.question === prompt);
  expect(question).toBeDefined();
  await page.locator(`[name=quest-answer][value="${(question.correctIndex + 1) % question.options.length}"]`).check();
  await page.locator("#quest-submit").click();
  await expect(page.locator("#quest-message")).toContainText("Попробуй ещё раз");
  await page.locator(`[name=quest-answer][value="${question.correctIndex}"]`).check();
  await page.locator("#quest-submit").click();
  await expect(page.locator("#quest-message")).toContainText("Квест выполнен");
  await page.reload();
  await expect(page.locator("#quest-card-status")).toContainText("Квест на сегодня выполнен");
  await expect(page.locator("#dashboard-progress-text")).toContainText("1 из 63");
});

test("Кнопка «Проверить связь» при отказе серверного подключения", async ({ local, context, page, audit }) => {
  await local.start();
  // Браузер видит обычный адрес. Playwright доставляет запросы только тестовому localhost.
  const demo = "http://saga-qa.test/";
  let unavailable = true;
  await context.route(demo + "**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname === "/api/session" && unavailable) {
      await route.fulfill({ status: 503, json: { error: "Сервер временно недоступен." } });
      return;
    }
    const response = await context.request.get(new URL(url.pathname + url.search, local.url).href);
    await route.fulfill({ response });
  });
  await context.addInitScript(() => Object.defineProperty(navigator, "onLine", { get: () => false }));
  audit.allow(entry => entry.type === "console" && entry.message.includes("Service Worker") && entry.url.startsWith(demo));
  await page.goto(demo);
  await expect(page.locator("#network-banner")).toBeVisible();
  await expect(page.locator("#compiler-run")).toBeDisabled();
  audit.allowStatus("/api/session", 503);
  await page.locator("#network-retry").click();
  await expect(page.locator("#network-retry")).toContainText("Связи пока нет");
  unavailable = false;
  const verification = page.waitForResponse(demo + "api/session");
  const reload = page.waitForEvent("framenavigated", frame => frame === page.mainFrame());
  await page.locator("#network-retry").click();
  expect((await verification).status()).toBe(200);
  await reload;
  await page.waitForLoadState("load");
  await expect(page.locator("#home h1")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await context.unrouteAll({ behavior: "wait" });
});

test("Офлайн-очередь аккаунта переживает reload и синхронизируется при восстановлении связи", async ({ local, page, audit }) => {
  await local.start();
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "cpu");
  const cpu = topics.find(topic => topic.id === "cpu");
  const pendingCount = () => page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("saga_pending:")).length);
  audit.allow(entry => entry.type !== "script" && entry.url.endsWith("/api/activity") &&
    entry.message?.includes("ERR_CONNECTION_REFUSED"));
  await page.route("**/api/activity", route => route.abort("connectionrefused"));
  await page.locator("#theory-read").click();
  await fillQuiz(page, cpu);
  await page.locator("#practice-review summary").click();
  await page.locator("#practice-confirm").click();
  await expect.poll(pendingCount).toBe(3);
  await page.reload();
  await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");
  await expect.poll(pendingCount).toBe(3);
  expect((await (await page.request.get(local.url + "api/session")).json()).progress).toEqual([]);
  await page.unrouteAll({ behavior: "wait" });
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(pendingCount).toBe(0);
  const snapshot = await (await page.request.get(local.url + "api/session")).json();
  expect(snapshot.progress.map(item => [item.topic, item.kind, item.ratio]).sort()).toEqual(
    ["practice", "quiz", "theory"].map(kind => ["cpu", kind, 1]));
});

for (const [index, quest] of course.dailyQuests.entries()) {
  test(`Ежедневный квест: ${quest.id}, 25 XP и повторный вход в квест`, async ({ local, page }) => {
    await local.start({ day: cycleStart + index * 2 + 1 });
    await page.goto(local.url);
    await register(page);
    await page.locator("#nav-quest").click();
    await expect(page.locator("#quest-question .lesson-prose").first()).toHaveText(quest.task);
    await expect(page.locator("#quest-topic")).toHaveAttribute("href", "#topic/" + quest.topicId);
    if (quest.type === "coding") {
      await page.locator("#quest-code").fill("int main(){}");
      if (quest.review) {
        await page.locator('#quest-question summary').filter({ hasText: "Сверить объяснение" }).click();
        await page.locator("[name=quest-confirm]").check();
      }
      await page.locator("#quest-submit").click();
      await expect(page.locator("#quest-message")).toContainText("Код не прошёл проверку");
      await page.locator("#quest-code").fill(solutionFor(topics.find(topic => topic.id === quest.topicId)));
    } else {
      await expect(page.locator("#quest-submit")).toBeDisabled();
      await page.locator("#quest-question summary").click();
    }
    await page.locator("#quest-submit").click();
    await expect(page.locator("#quest-message")).toContainText("25 XP засчитаны");
    await expect(page.locator("#quest-submit")).toBeDisabled();
    await page.locator("#quest-modal [data-close-modal]").click();
    await page.locator("#nav-quest").click();
    await expect(page.locator("#quest-message")).toContainText("Квест уже выполнен");
    await expect(page.locator("#quest-history li")).toHaveCount(1);
    await page.locator("#quest-topic").click();
    await expect(page).toHaveURL(new RegExp(`#topic/${quest.topicId}$`));
  });
}

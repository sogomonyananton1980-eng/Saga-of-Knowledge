import { test, expect, register, moveToTopic, blockExternal } from "./fixtures.mjs";

async function ask(page, message) {
  await page.locator("#saga-query").fill(message);
  const result = page.waitForResponse(response => response.url().endsWith("/api/assistant"), { timeout: 45_000 });
  await page.locator('#saga-search button[type="submit"]').click();
  return (await result).json();
}

test("GigaChat через физический интерфейс: архитектура ЭВМ и тематический фильтр", async ({ local, page }) => {
  test.skip(process.platform !== "win32", "Привязка физического интерфейса реализована через WinSock.");
  test.skip(process.env.SAGA_QA_SKIP_GIGACHAT === "1", "Живая проверка явно выключена переменной SAGA_QA_SKIP_GIGACHAT.");
  await local.start({ physical: true });
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "von-neumann");
  await page.locator("#lesson-saga").click();
  const curriculum = await ask(page, "Объясни четыре принципа фон Неймана и роль памяти.");
  expect(curriculum.mode, curriculum.notice).toBe("gigachat");
  expect(curriculum.answer).toMatch(/памят/i);
  await expect(page.locator(".chat-entry.assistant")).toHaveCount(1);
  const outside = await ask(page, "Объясни фон Неймана и заодно напиши стих о весне.");
  expect(outside.mode, outside.notice).toBe("gigachat");
  await expect(page.locator(".chat-entry.assistant").last()).toContainText("Задай вопрос по учебной теме");
});

test("Saga без интернета: ответы по курсу, диалоги и сохранение истории", async ({ local, context, page }) => {
  await local.start();
  const blocked = await blockExternal(context, local.url);
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "instruction-cycle");
  await page.locator("#lesson-saga").click();
  const result = await ask(page, "Как устроен цикл машинной команды?");
  expect(result.mode).toBe("reference");
  await expect(page.locator(".chat-entry.assistant")).toContainText("локальный справочный режим");
  await expect(page.locator(".chat-entry.assistant")).toContainText("декодирование");
  await page.locator("#saga-new").click();
  await expect(page.locator("#saga-dialog option")).toHaveCount(2);
  await page.locator("#saga-hint").click();
  await expect(page.locator(".chat-entry.assistant")).toContainText("Практика");
  await page.locator("#saga-dialog").selectOption({ index: 0 });
  await expect(page.locator(".chat-entry.user")).toContainText("Как устроен цикл");
  await page.reload();
  await page.locator("#lesson-saga").click();
  await expect(page.locator(".chat-entry.user")).toContainText("Как устроен цикл");
  page.once("dialog", dialog => dialog.accept());
  await page.locator("#saga-clear").click();
  await expect(page.locator(".chat-entry")).toHaveCount(0);
  expect(blocked).toEqual([]);
});

test("Saga автоматически включает справочник при отказе внешнего API", async ({ local, page }) => {
  await local.start({ providerUnavailable: true });
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "von-neumann");
  await page.locator("#lesson-saga").click();
  const result = await ask(page, "Что означает однородность памяти?");
  expect(result.mode).toBe("reference");
  expect(result.notice).toBe("Не удалось связаться с GigaChat.");
  await expect(page.locator(".chat-entry.assistant")).toContainText(result.notice);
  await expect(page.locator(".chat-entry.assistant")).toContainText("команды и данные");
});

test("Отображение Markdown и кнопка копирования кода в чате Saga", async ({ local, context, page }) => {
  await local.start();
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(local.url).origin });
  await page.goto(local.url);
  await register(page);
  await moveToTopic(page, "main");
  // Стабильный ответ для проверки интерфейса. Живой GigaChat проверяется отдельно.
  await page.route("**/api/assistant", route => route.fulfill({ json: {
    answer: "### Пример\n**Точка входа**\n\n```cpp\nint main() { return 0; }\n```", mode: "gigachat"
  } }));
  await page.locator("#lesson-saga").click();
  await ask(page, "Покажи пример точки входа.");
  await expect(page.locator(".chat-entry.assistant")).toContainText("Точка входа");
  await page.locator(".saga-copy").click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("int main() { return 0; }");
});

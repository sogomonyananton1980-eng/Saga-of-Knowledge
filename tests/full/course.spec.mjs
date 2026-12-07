import { test, expect, course, fillQuiz, moveToTopic, normalize, register } from "./fixtures.mjs";
import { solutionFor } from "./solutions.mjs";

test.describe.configure({ mode: "parallel" });

function compilerResponse(page, mode) {
  return page.waitForResponse(response => response.url().endsWith("/api/compiler") &&
    response.request().postDataJSON().mode === mode, { timeout: 80_000 });
}

for (const [moduleIndex, module] of course.modules.entries()) {
  test(`Модуль ${moduleIndex + 1}. ${module.title} — ${module.topics.length} тем`, async ({ local, page }) => {
    test.setTimeout(180_000);
    await local.start();
    await page.goto(local.url);
    await register(page);
    const group = page.locator(`[data-module="${module.id}"]`);
    const outlineLinks = group.locator("a[data-topic]");
    await expect(outlineLinks).toHaveCount(module.topics.length);
    expect(await outlineLinks.evaluateAll(links => links.map(link => link.getAttribute("href"))))
      .toEqual(module.topics.map(topic => "#topic/" + topic.id));
    for (const [index, topic] of module.topics.entries()) {
      await test.step(topic.title, async () => {
        await moveToTopic(page, topic.id);
        await expect(page.locator("#lesson-position")).toContainText(module.title);
        await expect(page.locator("#lesson-text")).toHaveText(topic.lecture);
        await expect(page.locator("#lesson-study-notes p")).toHaveText(topic.studyNotes || []);
        await expect(page.locator("#practice-statement")).toHaveText(topic.practice.statement);
        if (moduleIndex || index) await expect(page.locator("#lesson-prev")).toBeEnabled();
        else await expect(page.locator("#lesson-prev")).toBeDisabled();
        if (moduleIndex === 13 && index === module.topics.length - 1) {
          await expect(page.locator("#lesson-next")).toBeDisabled();
        } else await expect(page.locator("#lesson-next")).toBeEnabled();
        if (topic.diagram) {
          await expect(page.locator("#diagram-image")).toHaveAttribute("alt", topic.diagram.title);
          await expect.poll(() => page.locator("#diagram-image").evaluate(image => image.naturalWidth)).toBeGreaterThan(0);
          await expect(page.locator("#diagram-caption")).toHaveText(topic.diagram.description);
        } else await expect(page.locator("#lesson-diagram")).toBeHidden();

        await page.locator("#theory-read").click();
        await expect(page.locator("#theory-read")).toHaveText("Теория прочитана ✓");
        const questions = page.locator("#quiz-questions fieldset");
        await expect(questions).toHaveCount(topic.quiz.length);
        for (const [i, question] of topic.quiz.entries()) {
          await expect(questions.nth(i).locator("legend")).toHaveText(`${i + 1}. ${question.question}`);
          await expect(questions.nth(i).locator("label")).toHaveText(question.options);
        }
        await fillQuiz(page, topic);
        await expect(page.locator("#quiz-result h4")).toHaveText(`${topic.quiz.length} / ${topic.quiz.length} · Тест зачтён`);
        await expect(page.locator("#quiz-result .answer-correct span")).toHaveText(topic.quiz.map(question =>
          `Правильный ответ — ${question.options[question.correctIndex]}. ${question.explanation}`));

        if (topic.practice.type === "theory") {
          await expect(page.locator("#practice-code")).toBeHidden();
          await expect(page.locator("#practice-confirm")).toBeDisabled();
          await page.locator("#practice-review summary").click();
          await expect(page.locator("#practice-answer")).toHaveText(topic.practice.answer);
          await page.locator("#practice-confirm").click();
        } else {
          const examples = [topic.example, ...(topic.additionalExamples || [])];
          for (const [exampleIndex, example] of examples.entries()) {
            if (examples.length > 1) await page.locator("#example-select").selectOption({ index: exampleIndex });
            expect(await page.locator("#example-code").textContent()).toBe(example.code);
            const response = compilerResponse(page, "run");
            await page.locator("#run-example").click();
            const { cases } = await (await response).json();
            expect(cases[0].status, cases[0].diagnostic).toBe("ok");
            expect(normalize(cases[0].stdout)).toBe(normalize(example.stdout));
            await expect(page.locator("#compiler-status")).toHaveText("Успешно");
          }
          await page.locator("#practice-cases-title").click();
          const casesShown = page.locator("#practice-cases .practice-case");
          await expect(casesShown).toHaveCount(topic.practice.tests.length);
          for (const [i, item] of topic.practice.tests.entries()) {
            await expect(casesShown.nth(i).locator("pre")).toHaveText([item.stdin || "Без ввода", item.stdout || "Пустой вывод"]);
          }
          await page.locator("#compiler-code").fill(solutionFor(topic));
          const response = compilerResponse(page, "practice");
          await page.locator("#compiler-check").click();
          const result = await (await response).json();
          expect(result.cases).toHaveLength(topic.practice.tests.length);
          expect(result.cases.map(item => item.status), JSON.stringify(result.cases)).toEqual(topic.practice.tests.map(() => "ok"));
          expect(result.cases.map(item => normalize(item.stdout))).toEqual(topic.practice.tests.map(item => normalize(item.stdout)));
          await expect(page.locator("#compiler-status")).toContainText("Практика зачтена");
        }
        await expect(page.locator("#lesson-state")).toContainText("Тема пройдена");
        await expect.poll(async () => {
          const { progress } = await (await page.request.get(local.url + "api/session")).json();
          return progress.filter(row => row.topic === topic.id && row.ratio === 1).map(row => row.kind).sort();
        }).toEqual(["practice", "quiz", "theory"]);
      });
    }
    await expect(group.locator(".course-module-count")).toHaveText(`${module.topics.length} / ${module.topics.length}`);
  });
}

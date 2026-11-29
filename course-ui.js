document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const { getSession, openModal, closeModal, showMessage } = window.sagaShell;
  const starterCode = "#include <iostream>\n\nint main() {\n    // Напиши решение здесь.\n    return 0;\n}\n";
  let modules = [];
  let topics = [];
  let activeTopic;
  let activeQuest;
  let activeRun;
  let offlineReady = false;

  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  const topicURL = (topic) => "#topic/" + topic.id;
  const owner = () => getSession()?.email || "guest";
  const prefix = () => "saga_course_v1:" + encodeURIComponent(owner()) + ":";

  function read(key) {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch { return false; }
  }

  const progressKey = (topic, part) => prefix() + part + ":" + topic.id;
  const passed = (topic, part) => read(progressKey(topic, part)) === "1";
  const completed = (topic) => passed(topic, "quiz") && passed(topic, "practice");

  function renderOutline() {
    const outline = $("#course-outline");
    outline.replaceChildren(...modules.map((module, index) => {
      const group = node("details", undefined, "course-module");
      group.dataset.module = module.id;
      group.setAttribute("name", "course-modules");
      const summary = node("summary");
      summary.append(
        node("span", String(index + 1).padStart(2, "0"), "course-module-index"),
        node("strong", module.title),
        node("span", "", "course-module-count")
      );
      const list = node("ol");
      for (const topic of module.topics) {
        const item = node("li");
        const link = node("a");
        link.href = topicURL(topic);
        link.dataset.topic = topic.id;
        link.append(node("span", topic.title), node("span", "", "course-topic-state"));
        item.append(link);
        list.append(item);
      }
      group.append(summary, list);
      return group;
    }));
  }

  function updateProgress() {
    if (!topics.length) return;
    const quizCount = topics.filter((topic) => passed(topic, "quiz")).length;
    const practiceCount = topics.filter((topic) => passed(topic, "practice")).length;
    const topicCount = topics.filter(completed).length;
    const moduleCount = modules.filter((module) => module.topics.every(completed)).length;
    const percent = Math.round(topicCount / topics.length * 100);
    const moduleFraction = `${moduleCount} / ${modules.length}`;
    $("#completed-count").textContent = moduleFraction;
    $("#profile-completed").textContent = moduleFraction;
    $("#profile-percent").textContent = `${percent}%`;
    $("#dashboard-progress-fill").style.width = `${percent}%`;
    $("#dashboard-progress-text").textContent = `Пройдено ${topicCount} из ${topics.length} микротем (${percent}%).`;
    $("#hero-start-label").textContent = topicCount === 0 ? "Начать обучение" : topicCount === topics.length ? "Повторить курс" : "Продолжить обучение";
    const details = $("#progress-details");
    details.replaceChildren(...[
      ["Тесты", `${quizCount} / ${topics.length}`],
      ["Практика", `${practiceCount} / ${topics.length}`],
      ["Дней с квестом", daysWithQuests()]
    ].map(([label, value]) => {
      const item = node("div");
      item.append(node("dt", label), node("dd", value));
      return item;
    }));
    for (const module of modules) {
      const group = $(`[data-module="${module.id}"]`);
      $(".course-module-count", group).textContent = `${module.topics.filter(completed).length} / ${module.topics.length}`;
      for (const topic of module.topics) {
        const link = $(`[data-topic="${topic.id}"]`, group);
        const current = activeTopic === topic;
        if (current) link.setAttribute("aria-current", "step");
        else link.removeAttribute("aria-current");
        $(".course-topic-state", link).textContent = completed(topic) ? "Пройдено ✓"
          : passed(topic, "quiz") || passed(topic, "practice") ? "В процессе" : "Открыть →";
      }
    }
    if (activeTopic) {
      const quiz = passed(activeTopic, "quiz");
      const practice = passed(activeTopic, "practice");
      $("#lesson-state").textContent = quiz && practice ? "Тема пройдена ✓" : `Тест ${quiz ? "✓" : "—"} · практика ${practice ? "✓" : "—"}`;
      $("#lesson-state").classList.toggle("done", quiz && practice);
    }
    $("#quest-card-status").textContent = read(questOfDay().key) ? "Квест на сегодня выполнен." : "Открыть задание дня.";
  }

  // Текст курса выводится целиком. Подсветка использует только текстовые узлы и классы.
  function highlight(code) {
    const pattern = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|#[ \t]*[a-z]+|\b(?:alignof|auto|bool|break|case|char|const|continue|default|delete|do|double|else|enum|false|float|for|if|int|long|namespace|new|nullptr|return|short|signed|sizeof|static_cast|struct|switch|true|typedef|union|unsigned|using|void|while)\b|\b\d+(?:\.\d+)?[a-zA-Z]*\b/g;
    const fragment = document.createDocumentFragment();
    let offset = 0;
    for (const match of code.matchAll(pattern)) {
      const token = match[0];
      fragment.append(code.slice(offset, match.index));
      const kind = token.startsWith("/") ? "comment" : /^["']/.test(token) ? "string"
        : token.startsWith("#") ? "directive" : /^\d/.test(token) ? "number" : "keyword";
      fragment.append(node("span", token, "syntax-" + kind));
      offset = match.index + token.length;
    }
    fragment.append(code.slice(offset));
    $("#example-code").replaceChildren(fragment);
  }

  function questionField(question, name, label = "") {
    const field = node("fieldset", undefined, "quiz-question");
    field.append(node("legend", label + question.question));
    question.options.forEach((option, index) => {
      const row = node("label", undefined, "quiz-option");
      const radio = node("input");
      radio.type = "radio";
      radio.name = name;
      radio.value = index;
      radio.required = true;
      row.append(radio, node("span", option));
      field.append(row);
    });
    return field;
  }

  function renderQuiz() {
    $("#quiz-questions").replaceChildren(...activeTopic.quiz.map((question, index) =>
      questionField(question, "question-" + index, (index + 1) + ". ")
    ));
    $("#quiz-result").hidden = true;
    $("#quiz-submit").hidden = false;
    $("#quiz-retry").hidden = true;
  }

  $("#quiz-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const answers = new FormData(event.currentTarget);
    if (activeTopic.quiz.some((_, index) => !answers.has("question-" + index))) return;
    const correct = activeTopic.quiz.map((question, index) =>
      Number(answers.get("question-" + index)) === question.correctIndex
    );
    const score = correct.filter(Boolean).length;
    const success = score >= 4;
    const saved = success && write(progressKey(activeTopic, "quiz"), "1");
    const result = $("#quiz-result");
    const headline = node("h4", `${score} / 5 · ${success ? (saved ? "Тест зачтён" : "Проходной балл") : "Попробуй ещё раз"}`);
    const summary = node("p", success
      ? (saved ? "Результат сохранён в этом браузере." : "Браузер не смог сохранить результат. Попробуй ещё раз.")
      : passed(activeTopic, "quiz") ? "Ранее полученный зачёт сохранён." : "Разбери ответы ниже и повтори попытку.");
    const review = node("ol", undefined, "answer-review");
    activeTopic.quiz.forEach((question, index) => {
      const item = node("li", undefined, correct[index] ? "answer-correct" : "answer-wrong");
      item.append(node("strong", `${correct[index] ? "Верно" : "Ошибка"} · ${question.question}`),
        node("span", `Правильный ответ — ${question.options[question.correctIndex]}. ${question.explanation}`));
      review.append(item);
    });
    result.replaceChildren(headline, summary, review);
    result.hidden = false;
    $$("#quiz-questions fieldset").forEach((field) => { field.disabled = true; });
    $("#quiz-submit").hidden = true;
    $("#quiz-retry").hidden = false;
    updateProgress();
    result.focus();
  });
  $("#quiz-retry").addEventListener("click", () => {
    renderQuiz();
    $("#quiz-form input").focus();
  });

  function renderCases(topic) {
    $("#practice-cases-title").textContent = `Наборы проверки (${topic.practice.tests.length})`;
    const cases = topic.practice.tests.map((test, index) => {
      const item = node("div", undefined, "practice-case");
      item.append(node("strong", `Набор ${index + 1}`), node("span", "Ввод"),
        node("pre", test.stdin || "Без ввода"), node("span", "Ожидаемый вывод"), node("pre", test.stdout || "Пустой вывод"));
      return item;
    });
    $("#practice-cases").replaceChildren(...cases);
    $("#practice-cases").closest("details").open = false;
  }

  function stopRun() {
    activeRun?.abort();
    activeRun = null;
  }

  function resetLearningForms() {
    stopRun();
    renderQuiz();
    $("#compiler-code").value = read(progressKey(activeTopic, "draft")) ?? starterCode;
    $("#compiler-stdin").value = read(progressKey(activeTopic, "stdin")) ?? "";
    $("#compiler-console").textContent = "";
    showMessage($("#compiler-status"), "");
    showMessage($("#copy-message"), "");
    syncNetworkUI();
  }

  function displayTopic(topic, focus = false) {
    if (activeTopic !== topic) {
      activeTopic = topic;
      const index = topics.indexOf(topic);
      $("#lesson-position").textContent = `${modules[topic.moduleIndex].title} · тема ${index + 1} из ${topics.length}`;
      $("#lesson-title").textContent = topic.title;
      $("#lesson-text").textContent = topic.lecture;
      $("#practice-statement").textContent = topic.practice.statement;
      $("#example-stdin").textContent = topic.example.stdin || "Без ввода";
      $("#example-stdout").textContent = topic.example.stdout || "Пустой вывод";
      $("#example-stdin").closest("details").open = false;
      $("#lectures").hidden = false;
      $("#lectures").classList.add("is-visible");
      $("#lesson-prev").disabled = index === 0;
      $("#lesson-next").disabled = index === topics.length - 1;
      $(`[data-module="${modules[topic.moduleIndex].id}"]`).open = true;
      highlight(topic.example.code);
      renderCases(topic);
      resetLearningForms();
      updateProgress();
    }
    if (focus) focusSection($("#lesson-title"));
  }

  function focusSection(target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }

  function goToTopic(topic) {
    if (!topic) return;
    const hash = topicURL(topic);
    if (location.hash !== hash) history.pushState(null, "", hash);
    displayTopic(topic, true);
  }

  const firstIncomplete = () => topics.find((topic) => !completed(topic)) || topics[0];

  function followRoute(focus = true) {
    const id = location.hash.startsWith("#topic/") ? location.hash.slice(7) : "";
    const topic = topics.find((item) => item.id === id);
    if (topic) displayTopic(topic, focus);
    else if (id) {
      history.replaceState(null, "", "#program");
      $("#course-status").textContent = "Тема по этой ссылке не найдена. Выбери тему в оглавлении.";
      $("#program").scrollIntoView();
    }
  }

  window.addEventListener("hashchange", () => { if (topics.length) followRoute(); });
  document.addEventListener("click", (event) => {
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !topics.length) return;
    const link = event.target.closest("a");
    if (!link) return;
    const topic = topics.find((item) => topicURL(item) === link.getAttribute("href"));
    if (topic || link.classList.contains("continue-learning")) {
      event.preventDefault();
      const modal = link.closest(".modal-backdrop");
      if (modal) closeModal(modal);
      goToTopic(topic || firstIncomplete());
      return;
    }
    if (link.closest(".lesson-jumps")) {
      event.preventDefault();
      const heading = $(link.getAttribute("href")).querySelector("h3");
      heading.tabIndex = -1;
      focusSection(heading);
    }
  });
  $("#lesson-prev").addEventListener("click", () => goToTopic(topics[topics.indexOf(activeTopic) - 1]));
  $("#lesson-next").addEventListener("click", () => goToTopic(topics[topics.indexOf(activeTopic) + 1]));

  $("#copy-example").addEventListener("click", async () => {
    const topic = activeTopic;
    try {
      await navigator.clipboard.writeText(topic.example.code);
      if (activeTopic === topic) showMessage($("#copy-message"), "Код скопирован.");
    } catch {
      if (activeTopic !== topic) return;
      const range = document.createRange();
      range.selectNodeContents($("#example-code"));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      try {
        if (document.execCommand("copy")) {
          selection.removeAllRanges();
          showMessage($("#copy-message"), "Код скопирован.");
          return;
        }
      } catch {
        // Если браузер блокирует прямой доступ, выделение остаётся для ручного копирования.
      }
      showMessage($("#copy-message"), "Код выделен. Используй команду «Копировать» в браузере.");
    }
  });

  const compilerLabels = {
    ok: "Успешно", wrong_answer: "Неправильный ответ",
    compile_error: "Ошибка компиляции", time_limit: "Превышено время выполнения",
    runtime_error: "Ошибка выполнения", service_error: "Ошибка сервиса компиляции"
  };

  function syncNetworkUI() {
    const online = navigator.onLine;
    for (const button of $$("#run-example, #compiler-run, #compiler-check")) button.disabled = !online || Boolean(activeRun);
    $("#compiler-hint").textContent = online
      ? "Для запуска код и входные данные передаются в изолированный сервис. Для зачёта используются все наборы задания."
      : "Сейчас нет сети. Лекция и тест доступны, для запуска кода нужно подключение.";
    $("#offline-status").hidden = online && (!offlineReady || !activeTopic);
    $("#offline-status").textContent = online ? "Курс и тесты доступны офлайн в этом браузере."
      : "Офлайн-режим. Компиляция будет доступна после подключения к сети.";
  }

  async function runCompiler(mode, code, stdin, example = false) {
    if (!navigator.onLine || activeRun) return;
    if (!code.trim()) {
      showMessage($("#compiler-status"), "Введи код решения.", "error");
      $("#compiler-code").focus();
      return;
    }
    const topic = activeTopic;
    const run = new AbortController();
    activeRun = run;
    syncNetworkUI();
    $("#compiler-console").textContent = "";
    showMessage($("#compiler-status"), mode === "practice" ? "Проверяем все наборы…" : example ? "Запускаем пример…" : "Запускаем программу…");
    if (example) focusSection($("#compiler-console"));
    try {
      const response = await fetch(new URL("api/compiler", document.baseURI), {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode, code, stdin, topicId: topic.id }), signal: run.signal
      });
      const body = await response.json().catch(() => null);
      if (activeRun !== run) return;
      if (!response.ok) throw new Error(body?.error || "Компилятор недоступен. Запусти сайт через node server.mjs.");
      const cases = body?.cases;
      const expectedCount = mode === "practice" ? topic.practice.tests.length : 1;
      if (!Array.isArray(cases) || cases.length !== expectedCount || cases.some((item) => !compilerLabels[item?.status])) {
        throw new Error("Сервер компиляции вернул неполный результат.");
      }
      $("#compiler-console").textContent = cases.map((item, index) => {
        const label = mode === "practice" ? `Набор ${index + 1}. ` : "";
        const lines = [label + compilerLabels[item.status]];
        if (item.status === "wrong_answer") lines.push(`Ввод:\n${item.input || "(пусто)"}`, `Ожидалось:\n${item.expected || "(пусто)"}`);
        if (item.stdout || item.status === "ok" || item.status === "wrong_answer") lines.push(`Вывод:\n${item.stdout || "(пусто)"}`);
        if (item.stderr) lines.push(`Диагностика программы:\n${item.stderr}`);
        if (item.diagnostic) lines.push(item.diagnostic);
        return lines.join("\n");
      }).join("\n\n");
      const successes = cases.filter((item) => item.status === "ok").length;
      if (mode === "practice") {
        const all = successes === cases.length;
        const saved = all && write(progressKey(topic, "practice"), "1");
        updateProgress();
        showMessage($("#compiler-status"), saved ? `Практика зачтена. Пройдено ${successes} из ${cases.length} наборов.`
          : all ? "Все наборы пройдены, но браузер не смог сохранить зачёт."
            : `Пройдено ${successes} из ${cases.length} наборов. Подробности в консоли.`, saved ? "" : "error");
      } else {
        showMessage($("#compiler-status"), compilerLabels[cases[0].status], successes ? "" : "error");
      }
    } catch (error) {
      if (activeRun === run) showMessage($("#compiler-status"), error instanceof TypeError
        ? "Не удалось подключиться к компилятору. Проверь интернет и запуск сервера курса." : error.message, "error");
    } finally {
      if (activeRun === run) {
        activeRun = null;
        syncNetworkUI();
      }
    }
  }

  $("#run-example").addEventListener("click", () => runCompiler("run", activeTopic.example.code, activeTopic.example.stdin, true));
  $("#compiler-run").addEventListener("click", () => runCompiler("run", $("#compiler-code").value, $("#compiler-stdin").value));
  $("#compiler-form").addEventListener("submit", (event) => {
    event.preventDefault();
    runCompiler("practice", $("#compiler-code").value, "");
  });
  for (const [selector, type] of [["#compiler-code", "draft"], ["#compiler-stdin", "stdin"]]) {
    $(selector).addEventListener("input", (event) => write(progressKey(activeTopic, type), event.target.value));
  }

  function questOfDay(date = new Date()) {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    const index = ((day % topics.length) + topics.length) % topics.length;
    const topic = topics[index];
    return {
      topic, question: topic.quiz[1 + (Math.floor(day / topics.length) % 4 + 4) % 4],
      key: prefix() + "quest:" + new Date(day * 86400000).toISOString().slice(0, 10),
      date: date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })
    };
  }

  function daysWithQuests() {
    const keys = new Set();
    const questPrefix = prefix() + "quest:";
    const legacyPrefix = "saga_activity:" + encodeURIComponent(owner()) + ":quest:";
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index) || "";
        const matchingPrefix = [questPrefix, legacyPrefix].find((item) => key.startsWith(item));
        if (matchingPrefix) keys.add(key.slice(matchingPrefix.length, matchingPrefix.length + 10));
      }
    } catch { return keys.size; }
    return keys.size;
  }

  function showQuest() {
    activeQuest = questOfDay();
    updateProgress();
    $("#quest-date").textContent = `${activeQuest.date} · ${activeQuest.topic.title}`;
    $("#quest-topic").href = topicURL(activeQuest.topic);
    const field = questionField(activeQuest.question, "quest-answer");
    const done = Boolean(read(activeQuest.key));
    field.disabled = done;
    $("#quest-question").replaceChildren(field);
    $("#quest-form button").disabled = done;
    showMessage($("#quest-message"), done ? "Квест уже выполнен. Новое задание появится завтра." : "");
    openModal("quest-modal");
  }

  $("#quest-open").addEventListener("click", showQuest);
  $("#quest-form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (questOfDay().key !== activeQuest.key) {
      showQuest();
      showMessage($("#quest-message"), "Начался новый день. Открыли новое задание.");
      return;
    }
    const form = event.currentTarget;
    const answer = new FormData(form).get("quest-answer");
    if (answer === null) return;
    const question = activeQuest.question;
    if (Number(answer) !== question.correctIndex) {
      showMessage($("#quest-message"), "Попробуй ещё раз или открой тему для подсказки.", "error");
    } else if (write(activeQuest.key, "1")) {
      $("fieldset", form).disabled = true;
      $("button", form).disabled = true;
      showMessage($("#quest-message"), "Квест выполнен. " + question.explanation);
      $("#quest-topic").focus();
      updateProgress();
    } else showMessage($("#quest-message"), "Ответ верный. Браузер не смог сохранить квест.", "error");
  });

  $$("[data-saga-open]").forEach((button) => button.addEventListener("click", () => {
    $("#saga-search").reset();
    $("#saga-context").textContent = "Текущая тема — " + activeTopic.title;
    $("#saga-results").replaceChildren();
    openModal("saga-modal");
  }));

  function resultLink(topic) {
    const link = node("a", topic.title);
    link.href = topicURL(topic);
    return link;
  }
  $("#saga-search").addEventListener("submit", (event) => {
    event.preventDefault();
    const words = $("#saga-query").value.toLowerCase().match(/[\p{L}\d+#]+/gu) || [];
    const hits = topics.map((topic) => {
      const title = topic.title.toLowerCase();
      const text = topic.lecture.toLowerCase();
      return [topic, words.reduce((score, word) => score + (title.includes(word) ? 3 : text.includes(word) ? 1 : 0), 0)];
    }).filter(([, score]) => score > 0).sort((a, b) => b[1] - a[1]).slice(0, 6);
    $("#saga-results").replaceChildren(...(hits.length ? hits.map(([topic]) => resultLink(topic))
      : [node("p", "Совпадений нет. Попробуй название темы или термин из лекции.")]));
  });
  $("#saga-hint").addEventListener("click", () => {
    const firstThought = activeTopic.lecture.split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z])/u)[0];
    $("#saga-results").replaceChildren(node("p", firstThought),
      node("p", "Начни с разбора первого набора: выпиши вход, вычисли ожидаемый результат вручную и сравни с выводом программы."),
      resultLink(activeTopic));
  });

  document.addEventListener("saga:account", () => {
    if (activeTopic) resetLearningForms();
    updateProgress();
  });
  window.addEventListener("storage", (event) => {
    if (event.key?.startsWith(prefix())) updateProgress();
  });
  window.addEventListener("focus", updateProgress);
  window.addEventListener("online", syncNetworkUI);
  window.addEventListener("offline", syncNetworkUI);

  async function loadCourse() {
    $("#course-retry").hidden = true;
    $("#course-status").textContent = "Загружаем программу курса…";
    try {
      const response = await fetch("course.json");
      if (!response.ok) throw new Error("course.json");
      const course = await response.json();
      const index = course.modules.flatMap((module, moduleIndex) =>
        module.topics.map((topic) => ({ ...topic, moduleIndex }))
      );
      if (!index.length || new Set(index.map((topic) => topic.id)).size !== index.length ||
          index.some((topic) => topic.quiz.length !== 5 || !topic.practice.tests.length)) {
        throw new Error("Структура курса");
      }
      modules = course.modules;
      topics = index;
      renderOutline();
      $("#course-status").textContent = `${modules.length} модулей · ${topics.length} микротем · ${course.cppStandard}`;
      $("#quest-open").disabled = false;
      $("#saga-open").disabled = false;
      followRoute();
      if (!activeTopic) displayTopic(firstIncomplete());
    } catch {
      $("#course-status").textContent = location.protocol === "file:"
        ? "Открой проект через локальный сервер, чтобы загрузить course.json."
        : "Не удалось загрузить курс. Проверь подключение и повтори попытку.";
      $("#course-retry").hidden = false;
    }
  }
  $("#course-retry").addEventListener("click", loadCourse);
  loadCourse();
  syncNetworkUI();

  if ("serviceWorker" in navigator) {
    function checkOfflineCache() {
      const controller = navigator.serviceWorker.controller;
      if (!controller) return;
      const channel = new MessageChannel();
      const timer = setTimeout(() => channel.port1.close(), 2000);
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        channel.port1.close();
        offlineReady = true;
        syncNetworkUI();
      };
      controller.postMessage("course-cache-ready", [channel.port2]);
    }
    navigator.serviceWorker.addEventListener("controllerchange", checkOfflineCache);
    navigator.serviceWorker.register("sw.js").then(checkOfflineCache).catch(() => {
      if (navigator.onLine) $("#offline-status").hidden = true;
    });
  }
});

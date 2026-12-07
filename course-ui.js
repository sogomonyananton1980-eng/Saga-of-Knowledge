import { curatedQuestOn } from "./daily-quests.mjs";

document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const { getSession, openModal, closeModal, showMessage } = window.sagaShell;
  const plural = new Intl.PluralRules("ru");
  const countLabel = (count, forms) => `${count} ${forms[plural.select(count)]}`;
  const starterCode = "#include <iostream>\n\nint main() {\n    // Напиши решение здесь.\n    return 0;\n}\n";
  let modules = [];
  let topics = [];
  let dailyQuests = [];
  let courseStatus = "";
  let examples = [];
  let activeTopic;
  let activeQuest;
  let openingQuest = false;
  let checkingQuest = false;
  let activeRun;
  let failedRun;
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
  const api = window.accountStore;
  function passed(topic, part) {
    if (!getSession()) return read(progressKey(topic,part)) === "1";
    const threshold = part==="quiz" ? 0.8 : 1;
    return api.state.progress?.some(row=>row.topic===topic.id && row.kind===part && row.ratio>=threshold)
      || read(prefix()+"pending-pass:"+part+":"+topic.id)==="1";
  }
  function saveStudy(topic,kind,answers,success) {
    if (!getSession()) return !success || write(progressKey(topic,kind),"1");
    try {
      api.enqueue(topic.id,kind,answers);
      if(success) write(prefix()+"pending-pass:"+kind+":"+topic.id,"1");
      return true;
    } catch {return false;}
  }
  $("#theory-read").addEventListener("click",()=>{
    if(!saveStudy(activeTopic,"theory",undefined,true)) showMessage($("#study-progress"),"Не удалось сохранить отметку.","error");
    updateProgress();
  });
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
    $("#study-progress").textContent = `${topicCount} из ${topics.length} тем · ${percent}%`;
    $("#study-meter").max = topics.length;
    $("#study-meter").value = topicCount;
    const stats=api.state;
    $("#profile-summary").textContent = `${topicCount} из ${topics.length} тем · ${stats.xp||0} XP · серия дней обучения: ${stats.streak||0}`;
    const names={quiz:"Тест",practice:"Практика",theory:"Теория",quest:"Квест"};
    const history=(stats.history||[]).map(item=>node("li",new Date(item.created).toLocaleDateString("ru-RU")+" · "+names[item.kind]+" · "+(topics.find(t=>t.id===item.topic)?.title||item.topic)+" · "+item.score+"/"+item.total));
    $("#profile-history").replaceChildren(...(history.length ? history:[node("li","История появится после первого задания.")]));
    const details = $("#progress-details");
    details.replaceChildren(...[
      ["Теория", topics.filter(topic=>passed(topic,"theory")).length+" / "+topics.length],
      ["Тесты", `${quizCount} / ${topics.length}`],
      ["Практика", `${practiceCount} / ${topics.length}`],
      ["Дней с квестом", getSession() ? stats.quests?.length || 0 : daysWithQuests()]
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
      const studied=passed(activeTopic,"theory");
      $("#theory-read").disabled=studied;
      $("#theory-read").textContent=studied ? "Теория прочитана ✓" : "Отметить теорию прочитанной";
      $("#lesson-state").textContent+=" · теория "+(studied?"✓":"—");
      $("#lesson-state").classList.toggle("done", quiz && practice);
      if (activeTopic.practice.type === "theory") {
        $("#practice-confirm").disabled = practice || !$("#practice-review").open;
        $("#practice-confirm").textContent = practice ? "Самопроверка зачтена ✓" : "Сверил ответ";
      }
    }
    $("#quest-card-status").textContent = (getSession()?api.state.quests?.some(q=>q.day===new Date(Date.now()+10800000).toISOString().slice(0,10)):read(questOfDay().key)) ? "Квест на сегодня выполнен." : "Открыть задание дня.";
  }

  // Текст курса выводится целиком. Подсветка использует только текстовые узлы и классы.
  function highlight(code, target = $("#example-code")) {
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
    target.replaceChildren(fragment);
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
    const count = activeTopic.quiz.length;
    $("#quiz-description").textContent = `Для зачёта ответь правильно минимум на ${Math.ceil(count * 0.8)} из ${count} вопросов.`;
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
    const success = score / correct.length >= 0.8;
    const saved = saveStudy(activeTopic,"quiz",activeTopic.quiz.map((_,i)=>Number(answers.get("question-"+i))),success);
    const result = $("#quiz-result");
    const headline = node("h4", `${score} / ${correct.length} · ${success ? (saved ? "Тест зачтён" : "Проходной балл") : "Попробуй ещё раз"}`);
    const summary = node("p", success
      ? (saved ? "Результат сохранён." : "Браузер не смог сохранить результат. Попробуй ещё раз.")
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

  function testCase(test, index) {
    const item = node("div", undefined, "practice-case");
    item.append(node("strong", `Набор ${index + 1}`), node("span", "Ввод"),
      node("pre", test.stdin || "Без ввода"), node("span", "Ожидаемый вывод"), node("pre", test.stdout || "Пустой вывод"));
    return item;
  }

  function renderPractice(topic) {
    const theory = topic.practice.type === "theory";
    $("#practice-title").textContent = theory ? "Теоретическая практика" : "Практика и компилятор C++17";
    $("#practice-link").textContent = theory ? "Самопроверка" : "Практика и компилятор";
    $("#practice-code").hidden = theory;
    $("#practice-self-check").hidden = !theory;
    $("#practice-statement").textContent = topic.practice.statement;
    if (theory) {
      $("#practice-answer").textContent = topic.practice.answer;
    } else {
      $("#practice-cases-title").textContent = `Наборы проверки (${topic.practice.tests.length})`;
      $("#practice-cases").replaceChildren(...topic.practice.tests.map(testCase));
      $("#practice-cases").closest("details").open = false;
    }
  }

  const selectedExample = () => examples[$("#example-select").selectedIndex];
  function renderExample() {
    const example = selectedExample();
    if (!example) return;
    $("#example-stdin").textContent = example.stdin || "Без ввода";
    $("#example-stdout").textContent = example.stdout || "Пустой вывод";
    $("#example-stdin").closest("details").open = false;
    showMessage($("#copy-message"), "");
    highlight(example.code);
  }
  $("#example-select").addEventListener("change", renderExample);

  $("#practice-review").addEventListener("toggle", updateProgress);
  $("#practice-confirm").addEventListener("click", () => {
    if (activeTopic?.practice.type !== "theory" || !$("#practice-review").open || passed(activeTopic, "practice")) return;
    const saved = saveStudy(activeTopic, "practice", true, true);
    showMessage($("#practice-message"), saved ? "Самопроверка сохранена." : "Не удалось сохранить самопроверку.", saved ? "" : "error");
    updateProgress();
  });

  function stopRun() {
    activeRun?.abort();
    activeRun = null;
  }

  function resetLearningForms() {
    stopRun();
    clearDiagnosis();
    renderQuiz();
    $("#compiler-code").value = read(progressKey(activeTopic, "draft")) ?? starterCode;
    $("#compiler-stdin").value = read(progressKey(activeTopic, "stdin")) ?? "";
    paintEditor();
    $("#compiler-console").textContent = "";
    $("#practice-review").open = false;
    showMessage($("#practice-message"), "");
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
      $("#lesson-note").textContent = topic.authorNote || "";
      $("#lesson-note").closest("aside").hidden = !topic.authorNote && !topic.studyNotes?.length;
      $("#lesson-study-notes").replaceChildren(...(topic.studyNotes || []).map(text => node("p", text)));
      $("#lesson-diagram").hidden = !topic.diagram;
      if (topic.diagram) {
        $("#diagram-image").src = `diagrams/${topic.diagram.name}.svg`;
        $("#diagram-image").alt = topic.diagram.title;
        $("#diagram-caption").textContent = topic.diagram.description;
      }
      examples = topic.example ? [topic.example, ...(topic.additionalExamples || [])] : [];
      $("#lesson-example").hidden = !examples.length;
      $('.lesson-jumps a[href="#lesson-example"]').hidden = !examples.length;
      $("#example-choice").hidden = examples.length < 2;
      $("#example-select").replaceChildren(...examples.map(example => new Option(example.title || "Шаги и реализация", "")));
      renderExample();
      $("#lectures").hidden = false;
      $("#lectures").classList.add("is-visible");
      $("#lesson-prev").disabled = index === 0;
      $("#lesson-next").disabled = index === topics.length - 1;
      $(`[data-module="${modules[topic.moduleIndex].id}"]`).open = true;
      renderPractice(topic);
      resetLearningForms();
      updateProgress();
    }
    if (focus) { $("#study-space").classList.remove("outline-open"); $(".outline-toggle").setAttribute("aria-expanded","false"); $("#lesson-title").focus({preventScroll:true}); }
  }

  function focusSection(target) {
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
  }

  function goToTopic(topic) {
    if (!topic) return;
    const hash = topicURL(topic);
    if (location.hash !== hash) history.pushState(null, "", hash);
    $("#course-status").textContent = courseStatus;
    workspace();
    displayTopic(topic, true);
  }

  const firstIncomplete = () => topics.find((topic) => !completed(topic)) || topics[0];

  function workspace() {
    const hash=location.hash;
    const study=/^#(?:topic\/|program$|compiler$|lectures$|lesson-)/.test(hash);
    document.body.classList.toggle("studying", study);
    document.body.classList.toggle("compiler-view",hash==="#compiler");
    $("#study-space").hidden=!study;
    $("#study-title").textContent=hash==="#compiler"?"Компилятор C++17":"Учебное пространство";
    $("#program").classList.add("is-visible");
    if(study) window.scrollTo({top:0,behavior:"instant"});
  }
  $(".outline-toggle").addEventListener("click",event=>{
    const open=$("#study-space").classList.toggle("outline-open");
    event.currentTarget.setAttribute("aria-expanded",String(open));
  });
  function followRoute(focus = true) {
    workspace();
    if (location.hash === "#compiler" && !activeTopic?.example) {
      displayTopic(topics.find(topic => topic.example), false);
      return;
    }
    const id = location.hash.startsWith("#topic/") ? location.hash.slice(7) : "";
    const topic = topics.find((item) => item.id === id);
    if (topic) {
      $("#course-status").textContent = courseStatus;
      displayTopic(topic, focus);
    }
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
    const example = selectedExample();
    if (!example) return;
    try {
      await navigator.clipboard.writeText(example.code);
      if (activeTopic === topic && selectedExample() === example) showMessage($("#copy-message"), "Код скопирован.");
    } catch {
      if (activeTopic !== topic || selectedExample() !== example) return;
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

  function compilerReport(item, label = "") {
    const lines = [label + compilerLabels[item.status]];
    if (item.line) lines.push("Строка, указанная компилятором: " + item.line);
    if (item.explanation) lines.push(item.explanation);
    if (item.status === "wrong_answer") lines.push(`Ввод:\n${item.input || "(пусто)"}`, `Ожидалось:\n${item.expected || "(пусто)"}`);
    if (item.stdout || item.status === "ok" || item.status === "wrong_answer") lines.push(`Вывод:\n${item.stdout || "(пусто)"}`);
    if (item.stderr) lines.push(`Диагностика программы:\n${item.stderr}`);
    if (item.diagnostic) lines.push(item.diagnostic);
    return lines.join("\n");
  }

  function syncNetworkUI() {
    const online = api.canReachServer();
    for (const button of $$("#run-example, #compiler-run, #compiler-check")) button.disabled = !online || Boolean(activeRun);
    $("#compiler-hint").textContent = api.state.localDemo
      ? "GCC выполняет код в локальном контейнере Docker без доступа к сети. Для зачёта используются все наборы задания."
      : online
      ? "Для запуска код и входные данные передаются в изолированный сервис. Для зачёта используются все наборы задания."
      : "Сейчас нет сети. Лекция и тест доступны, для запуска кода нужно подключение.";
    $("#network-banner").hidden=online;
    $("#offline-status").hidden = online && (!offlineReady || !activeTopic);
    $("#offline-status").textContent = online ? "Курс и тесты доступны офлайн в этом браузере."
      : "Офлайн-режим. Компиляция будет доступна после подключения к сети.";
  }

  async function runCompiler(mode, code, stdin, example = false) {
    if (!api.canReachServer() || activeRun) return;
    if (!code.trim()) {
      showMessage($("#compiler-status"), "Введи код решения.", "error");
      $("#compiler-code").focus();
      return;
    }
    const topic = activeTopic;
    const run = new AbortController();
    clearDiagnosis();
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
      const reports = cases.map((item, index) => compilerReport(item, mode === "practice" ? `Набор ${index + 1}. ` : ""));
      $("#compiler-console").textContent = reports.join("\n\n");
      const failed = cases.findIndex(item => ["compile_error", "runtime_error", "time_limit", "wrong_answer"].includes(item.status));
      if (failed >= 0) {
        failedRun = { code, stdin: mode === "practice" ? topic.practice.tests[failed].stdin : stdin, diagnostics: reports[failed] };
        $("#compiler-explain").hidden = false;
        const line = cases[failed].line;
        if (line && $("#compiler-code").value === code) {
          $("#highlighted-code").style.setProperty("--error-offset", (line - 1) + "lh");
          $("#highlighted-code").classList.add("has-error-line");
        }
      }
      const successes = cases.filter((item) => item.status === "ok").length;
      if (mode === "practice") {
        const all = successes === cases.length;
        if (body.account && getSession()?.id===body.account.user?.id) api.apply({...body.account,aiEnabled:api.state.aiEnabled});
        const saved = all && (getSession() ? Boolean(body.account?.user?.id===getSession().id) : write(progressKey(topic,"practice"),"1"));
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

  function clearDiagnosis() {
    failedRun = null;
    $("#compiler-explain").hidden = true;
    $("#highlighted-code").classList.remove("has-error-line");
  }

  $("#compiler-explain").addEventListener("click", () => {
    if (!failedRun) return;
    showSaga();
    sendChat("Разбери ошибку этого запуска на русском языке. Объясни диагностику и предложи способ исправления.", failedRun);
  });
  $("#run-example").addEventListener("click", () => {
    const example = selectedExample();
    if (example) runCompiler("run", example.code, example.stdin, true);
  });
  $("#compiler-run").addEventListener("click", () => runCompiler("run", $("#compiler-code").value, $("#compiler-stdin").value));
  $("#compiler-form").addEventListener("submit", (event) => {
    event.preventDefault();
    runCompiler("practice", $("#compiler-code").value, "");
  });
  for (const [selector, type] of [["#compiler-code", "draft"], ["#compiler-stdin", "stdin"]]) {
    $(selector).addEventListener("input", (event) => write(progressKey(activeTopic, type), event.target.value));
  }

  function paintEditor() {
    const input=$("#compiler-code");
    highlight(input.value+"\n",$("#highlighted-code"));
    $("#line-numbers").textContent=input.value.split("\n").map((_,i)=>i+1).join("\n");
    $(".code-input pre").scrollTop=input.scrollTop;
    $(".code-input pre").scrollLeft=input.scrollLeft;
    $("#line-numbers").scrollTop=input.scrollTop;
  }
  $("#compiler-code").addEventListener("input", () => { clearDiagnosis(); paintEditor(); });
  $("#compiler-stdin").addEventListener("input", clearDiagnosis);
  $("#compiler-code").addEventListener("scroll",()=>{
    const input=$("#compiler-code");
    $(".code-input pre").scrollTop=input.scrollTop;
    $(".code-input pre").scrollLeft=input.scrollLeft;
    $("#line-numbers").scrollTop=input.scrollTop;
  });
  function replaceCode(value) {
    $("#compiler-code").value=value;
    $("#compiler-code").dispatchEvent(new Event("input"));
    $("#compiler-code").focus();
  }
  $("#editor-clear").addEventListener("click",()=>{replaceCode("");$("#compiler-console").textContent="";showMessage($("#compiler-status"),"");});
  $("#editor-reset").addEventListener("click",()=>{const example=selectedExample();if(example) replaceCode(example.code);});
  $("#network-retry").addEventListener("click",async()=>{
    try {await api.request("session");location.reload();}
    catch {$("#network-retry").textContent="Связи пока нет · повторить";}
  });

  function questOfDay(date = new Date()) {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    const isoDay = new Date(day * 86400000).toISOString().slice(0, 10);
    const key = prefix() + "quest:" + isoDay;
    const label = date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" });
    const quest = curatedQuestOn(isoDay, dailyQuests);
    if (quest) return { quest, topic: topics.find(topic => topic.id === quest.topicId), key, date: label };
    const index = ((day % topics.length) + topics.length) % topics.length;
    const studied=topics.filter(topic=>passed(topic,"theory")||passed(topic,"quiz")||passed(topic,"practice"));
    const topic = studied.length ? studied[index % studied.length] : topics[0];
    return {
      topic, question: topic.quiz[1 + (Math.floor(day / topics.length) % 4 + 4) % 4],
      key, date: label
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

  function questReview(summary, answer) {
    const details = node("details", undefined, "practice-cases");
    details.append(node("summary", summary), node("p", answer, "lesson-prose"));
    return details;
  }

  function renderQuestTask(task, done) {
    const target = $("#quest-question");
    const submit = $("#quest-submit");
    submit.disabled = done || checkingQuest;
    if (!task.quest) {
      const field = questionField(task.question, "quest-answer");
      field.disabled = done;
      target.replaceChildren(field);
      submit.textContent = "Проверить ответ";
      return;
    }

    const { quest, topic } = task;
    target.replaceChildren(node("p", quest.task, "lesson-prose"));
    if (quest.type === "theory") {
      const review = questReview("Показать эталонный ответ", topic.practice.answer);
      target.append(review);
      submit.textContent = "Сверил ответ";
      submit.disabled = true;
      review.addEventListener("toggle", () => { submit.disabled = done || checkingQuest || !review.open; });
      return;
    }

    const code = node("textarea");
    code.id = "quest-code";
    code.name = "quest-code";
    code.rows = 7;
    code.maxLength = 32768;
    code.spellcheck = false;
    code.required = true;
    code.disabled = done;
    code.value = read(progressKey(topic, "draft")) ?? "";
    const label = node("label", "Решение на C++17");
    label.htmlFor = code.id;
    const cases = node("details", undefined, "practice-cases");
    cases.append(node("summary", "Наборы проверки"), ...quest.caseIndexes.map((index, number) => testCase(topic.practice.tests[index], number)));
    target.append(cases, label, code);
    if (quest.review) {
      const review = questReview("Сверить объяснение назначения шага", quest.review);
      const confirm = node("input");
      confirm.type = "checkbox";
      confirm.name = "quest-confirm";
      confirm.required = true;
      confirm.disabled = done;
      const row = node("label", undefined, "quest-confirm");
      row.append(confirm, "Сверил объяснение");
      review.append(row);
      target.append(review);
    }
    const output = node("pre", undefined, "compiler-console");
    output.id = "quest-console";
    output.hidden = true;
    target.append(output);
    submit.textContent = "Проверить код";
  }

  async function showQuest() {
    if (!topics.length || openingQuest || checkingQuest) return;
    activeQuest = questOfDay();
    if(getSession()) {
      openingQuest = true;
      try {
        const task=await api.request("quest",{});
        const topic=topics.find(t=>t.id===task.topic);
        const quest = dailyQuests.find(item => item.id === task.questId);
        const question = topic?.quiz[task.question];
        if (!topic || (!quest && !question)) throw new Error("Обнови страницу, чтобы загрузить задание.");
        activeQuest = {topic, quest, question, date:task.day, server:true, done:!!task.done};
      } catch(error) {
        $("#quest-date").textContent="Не удалось открыть задание дня.";
        $("#quest-form").hidden=true;$("#quest-topic").hidden=true;
        showMessage($("#quest-message"),error.message,"error");openModal("quest-modal");return;
      } finally {
        openingQuest = false;
      }
    }
    $("#quest-form").hidden=false;$("#quest-topic").hidden=false;
    const list=(api.state.quests||[]).map(q=>node("li",q.day+" · "+(topics.find(t=>t.id===q.topic)?.title||q.topic)+" · +25 XP"));
    $("#quest-history").replaceChildren(...list);
    $("#quest-reward").textContent=getSession()?"Награда за квест дня — 25 XP · получено "+api.state.xp+" XP":"Гостевой квест · войди для накопления XP и серии дней.";
    updateProgress();
    $("#quest-date").textContent = `${activeQuest.date} · ${activeQuest.topic.title}`;
    $("#quest-topic").href = topicURL(activeQuest.topic);
    const done = activeQuest.server ? activeQuest.done : Boolean(read(activeQuest.key));
    renderQuestTask(activeQuest, done);
    showMessage($("#quest-message"), done ? "Квест уже выполнен. Новое задание появится завтра." : "");
    openModal("quest-modal");
  }

  $("#quest-open").addEventListener("click", showQuest);
  $("#quest-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const task = activeQuest;
    if (!task || checkingQuest || task.done || (!task.server && read(task.key))) return;
    if (!task.server && questOfDay().key !== task.key) {
      await showQuest();
      showMessage($("#quest-message"), "Начался новый день. Открыли новое задание.");
      return;
    }
    const fields = new FormData(event.currentTarget);
    const answer = fields.get("quest-answer");
    const submit = $("#quest-submit");
    checkingQuest = true;
    submit.disabled = true;
    try {
      if (task.quest?.type === "coding") {
        const code = fields.get("quest-code");
        if (!code?.trim()) throw new Error("Введи код решения.");
        showMessage($("#quest-message"), "Проверяем код…");
        const { cases, account } = await api.request("compiler", {
          mode: "quest", questId: task.quest.id, day: task.date, code, confirmed: fields.has("quest-confirm")
        });
        if (activeQuest !== task) return;
        if (!Array.isArray(cases) || cases.length !== task.quest.caseIndexes.length ||
            cases.some(item => !compilerLabels[item?.status])) {
          throw new Error("Сервер компиляции вернул неполный результат.");
        }
        const output = $("#quest-console");
        output.textContent = cases.map((item, index) => compilerReport(item, `Набор ${index + 1}. `)).join("\n\n");
        output.hidden = false;
        if (cases.some(item => item.status !== "ok")) {
          throw new Error("Код не прошёл проверку. Посмотри результаты наборов.");
        }
        if (account && getSession()?.id === account.user.id) api.apply(account);
      } else {
        const confirmed = task.quest?.type === "theory" && Boolean($("#quest-question details")?.open);
        if (task.quest && !confirmed || !task.quest && answer === null) return;
        if (task.server) {
          const account = await api.request("quest-answer", {
            day: task.date, answer: Number(answer), questId: task.quest?.id, confirmed
          });
          if (getSession()?.id === account.user.id) api.apply(account);
        } else if (task.question && Number(answer) !== task.question.correctIndex) {
          throw new Error("Попробуй ещё раз или открой тему для подсказки.");
        }
      }
      if (activeQuest !== task) return;
      if (!task.server && !write(task.key, "1")) throw new Error("Браузер не смог сохранить квест.");
      task.done = true;
      $$("#quest-question :is(fieldset, textarea, input)").forEach(field => { field.disabled = true; });
      const explanation = task.server ? "25 XP засчитаны." : task.question?.explanation || "";
      showMessage($("#quest-message"), `Квест выполнен. ${explanation}`.trim());
      const xp = api.state.xp;
      if (task.server) {
        const title = `${task.date} · ${task.topic.title} · +25 XP`;
        const log = $("#quest-history");
        if (log.firstElementChild?.textContent !== title) log.prepend(node("li", title));
        $("#quest-reward").textContent = `Награда за квест дня — 25 XP · получено ${xp} XP`;
      }
      $("#quest-topic").focus();
      updateProgress();
    } catch (error) {
      if (activeQuest === task) showMessage($("#quest-message"), error.message, "error");
    } finally {
      checkingQuest = false;
      if (activeQuest === task) submit.disabled = Boolean(task.done || task.quest?.type === "theory" && !$("#quest-question details").open);
    }
  });

﻿  let pendingChat;
  let chatError = "";

  const chatStorageKey = () => "saga_chats_v1:" + getSession()?.id;
  function loadChats(key) {
    try { return JSON.parse(read(key)) || { selected: 0, dialogs: [[]] }; }
    catch { return { selected: 0, dialogs: [[]] }; }
  }

  function appendInline(parent, text) {
    const tokens = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;
    for (const part of text.split(tokens)) {
      if (part.startsWith("`") && part.endsWith("`") && part.length > 2) parent.append(node("code", part.slice(1, -1)));
      else if (part.startsWith("**") && part.endsWith("**") && part.length > 4) parent.append(node("b", part.slice(2, -2)));
      else if (part.startsWith("*") && part.endsWith("*") && part.length > 2) parent.append(node("em", part.slice(1, -1)));
      else {
        const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
        if (!link) parent.append(document.createTextNode(part));
        else {
          const anchor = node("a", link[1], "text-link");
          anchor.href = link[2];
          anchor.target = "_blank";
          anchor.rel = "noopener noreferrer";
          parent.append(anchor);
        }
      }
    }
  }

  function codeBlock(source, language) {
    const block = node("div", undefined, "saga-code");
    const button = node("button", "", "saga-copy");
    button.type = "button";
    button.title = "Копировать код";
    button.setAttribute("aria-label", button.title);
    button.setAttribute("aria-live", "polite");
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await navigator.clipboard.writeText(source);
        button.textContent = "Скопировано";
      } catch {
        // Запасной способ для браузеров с ограниченным Clipboard API.
        const selection = window.getSelection();
        const saved = selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
        const range = document.createRange();
        range.selectNodeContents(code);
        selection.removeAllRanges();
        selection.addRange(range);
        try {
          button.textContent = document.execCommand("copy") ? "Скопировано" : "Не удалось скопировать";
        } catch {
          button.textContent = "Не удалось скопировать";
        } finally {
          selection.removeAllRanges();
          if (saved) selection.addRange(saved);
        }
      } finally {
        button.setAttribute("aria-label", button.textContent);
        setTimeout(() => { button.disabled = false; button.textContent = ""; button.setAttribute("aria-label", button.title); }, 1600);
      }
    });
    const pre = node("pre");
    const code = node("code");
    if (!language || /^(cpp|c\+\+|c|cxx)$/i.test(language)) {
      const tokens = /(\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|^\s*#\s*\w+|\b(?:alignas|auto|bool|break|case|char|class|const|constexpr|continue|default|delete|double|else|enum|false|float|for|if|int|long|namespace|new|nullptr|private|public|return|short|signed|sizeof|static|struct|switch|template|true|typename|unsigned|using|void|while)\b|\b\d+(?:\.\d+)?\b)/gm;
      source.split(tokens).forEach((part, index) => {
        if (index % 2) code.append(node("span", part, /^\s*\/\//.test(part) || part.startsWith("/*") ? "saga-comment" : "saga-token"));
        else code.append(document.createTextNode(part));
      });
    } else code.textContent = source;
    pre.append(code);
    block.append(button, pre);
    return block;
  }

  function renderMarkdown(text) {
    // Ответ модели считается обычным текстом. Разметку создаём через DOM.
    const container = node("div", undefined, "saga-markdown");
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    let list;
    let paragraph;
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const fence = /^\s*(`{3,}|~{3,})\s*([^\s]*)\s*$/.exec(line);
      const heading = /^(#{1,6})\s+(.+)$/.exec(line);
      const item = /^\s*(?:([-+*])|(\d+)\.)\s+(.+)$/.exec(line);
      if (!item) list = undefined;
      if (fence || heading || item || !line.trim() || line.startsWith("> ")) paragraph = undefined;
      if (fence) {
        const source = [];
        while (++index < lines.length && !(lines[index].trim().startsWith(fence[1]) && /^[`~]+$/.test(lines[index].trim()))) source.push(lines[index]);
        container.append(codeBlock(source.join("\n"), fence[2]));
      } else if (heading) {
        const title = node("h" + Math.min(heading[1].length + 2, 6));
        appendInline(title, heading[2]);
        container.append(title);
      } else if (item) {
        const tag = item[1] ? "UL" : "OL";
        if (list?.tagName !== tag) {
          list = node(tag.toLowerCase());
          if (item[2]) list.start = Number(item[2]);
          container.append(list);
        }
        const entry = node("li");
        appendInline(entry, item[3]);
        list.append(entry);
      } else if (line.startsWith("> ")) {
        const quote = node("blockquote");
        appendInline(quote, line.slice(2));
        container.append(quote);
      } else if (line.trim()) {
        if (!paragraph) {
          paragraph = node("p");
          container.append(paragraph);
        } else paragraph.append(document.createTextNode("\n"));
        appendInline(paragraph, line);
      }
    }
    return container;
  }

  function renderChat() {
    const key = chatStorageKey();
    const { selected, dialogs } = loadChats(key);
    const history = dialogs[selected];
    const log = $("#saga-results");
    const busy = pendingChat?.key === key;
    $("#compiler-explain").disabled = Boolean(pendingChat);
    const selector = $("#saga-dialog");
    selector.replaceChildren(...dialogs.map((dialog, index) => new Option(
      dialog[0]?.message.slice(0, 48) || "Новый диалог", index, false, selected === index)));
    selector.disabled = busy || !getSession();
    $("#saga-new").disabled = busy || !getSession() || !history.length;
    $("#saga-clear").disabled = busy || !getSession() || !dialogs.some(dialog => dialog.length);
    $("#saga-context").textContent = "Текущая тема — " + activeTopic?.title;
    log.replaceChildren();
    for (const turn of [...history, ...(busy ? [pendingChat.turn] : [])]) {
      const question = node("div", undefined, "chat-entry user");
      question.append(node("strong", "Ты"), node("p", turn.message));
      if (turn.code || turn.diagnostics) question.append(node("small", "Код и диагностика приложены"));
      log.append(question);
      if (turn.answer) {
        const answer = node("div", undefined, "chat-entry assistant");
        answer.append(node("strong", turn.mode === "reference" ? "Saga · локальный справочный режим" : "Saga"));
        if (turn.notice) answer.append(node("p", turn.notice));
        answer.append(renderMarkdown(turn.answer));
        log.append(answer);
      }
    }
    log.scrollTop = log.scrollHeight;
    $("#saga-generating").hidden = !busy;
    const unavailable = !getSession() ? "Войди в аккаунт, чтобы написать Saga."
      : !api.canReachServer() ? "Для общения с Saga нужно подключение к интернету." : "";
    const status = $("#saga-status");
    status.textContent = chatError || unavailable;
    status.hidden = !status.textContent;
    $$("#saga-search button").forEach(button => { button.disabled = Boolean(pendingChat || unavailable); });
  }

  function showSaga() {
    if (!activeTopic) return;
    chatError = "";
    renderChat();
    openModal("saga-modal");
  }

  function saveChats(key, chats) {
    if (write(key, JSON.stringify(chats))) return true;
    chatError = "Браузер не смог сохранить диалог.";
    return false;
  }

  $("#saga-dialog").addEventListener("change", event => {
    const key = chatStorageKey(), chats = loadChats(key);
    chats.selected = Number(event.target.value);
    chatError = "";
    saveChats(key, chats);
    renderChat();
  });
  $("#saga-new").addEventListener("click", () => {
    const key = chatStorageKey(), chats = loadChats(key);
    chats.dialogs = [...chats.dialogs, []];
    chats.selected = chats.dialogs.length - 1;
    chatError = "";
    saveChats(key, chats);
    renderChat();
    $("#saga-query").focus();
  });
  $("#saga-clear").addEventListener("click", () => {
    if (!window.confirm("Удалить все диалоги Saga в этом браузере?")) return;
    chatError = "";
    saveChats(chatStorageKey(), { selected: 0, dialogs: [[]] });
    renderChat();
  });
  $$("[data-saga-open], #nav-saga").forEach(button => button.addEventListener("click", showSaga));
  $("#nav-quest").addEventListener("click", showQuest);

  async function sendChat(message, attachment) {
    if (pendingChat || !message.trim() || !getSession() || !api.canReachServer()) return;
    const key = chatStorageKey(), chats = loadChats(key);
    const history = chats.dialogs[chats.selected];
    const share = $("#saga-share").checked;
    const turn = {
      message,
      code: share ? $("#compiler-code").value.slice(0, 12000) : "",
      diagnostics: share ? $("#compiler-console").textContent.slice(0, 4000) : "",
      ...attachment
    };
    // В запрос уходят последние успешные реплики. Ограничение учитывает UTF-8 и JSON.
    const historyForRequest = history.filter(turn => turn.mode !== "reference").slice(-4);
    const payload = { topic: activeTopic.id, ...turn, history: historyForRequest };
    while (historyForRequest.length && new TextEncoder().encode(JSON.stringify(payload)).length > 96 * 1024) historyForRequest.shift();
    pendingChat = { key, turn };
    chatError = "";
    renderChat();
    const query = $("#saga-query");
    const draft = query.value;
    try {
      const { answer, mode, notice } = await api.request("assistant", payload);
      Object.assign(turn, { answer, mode, notice });
      history.push(turn);
      saveChats(key, chats);
      if (chatStorageKey() === key && query.value === draft && draft.trim() === message) query.value = "";
    } catch (error) {
      if (chatStorageKey() === key) chatError = error.status ? error.message : "Не удалось связаться с сервером Saga. Проверь соединение и повтори запрос.";
    } finally {
      pendingChat = undefined;
      renderChat();
    }
  }
  $("#saga-search").addEventListener("submit", event => {
    event.preventDefault();
    sendChat($("#saga-query").value.trim());
  });
  $("#saga-hint").addEventListener("click", () => sendChat("Дай подсказку к текущей задаче."));
  for (const event of ["online", "offline"]) {
    window.addEventListener(event, () => { if (activeTopic) renderChat(); });
  }
  document.addEventListener("saga:identity", () => {
    if (activeTopic) {
      resetLearningForms();
      chatError = "";
      $("#saga-query").value = "";
      $("#saga-share").checked = false;
      renderChat();
    }
    updateProgress();
  });
  document.addEventListener("saga:stats", () => {
    updateProgress();
    syncNetworkUI();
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
          index.some((topic) => topic.quiz.length < 5 || topic.quiz.length > 7 ||
            (topic.practice.type === "theory" ? !topic.practice.answer : !topic.practice.tests?.length))) {
        throw new Error("Структура курса");
      }
      modules = course.modules;
      topics = index;
      dailyQuests = course.dailyQuests || [];
      renderOutline();
      const modulesCount = countLabel(modules.length, { one: "модуль", few: "модуля", many: "модулей" });
      const topicsCount = countLabel(topics.length, { one: "микротема", few: "микротемы", many: "микротем" });
      courseStatus = `${modulesCount} · ${topicsCount} · ${course.cppStandard}`;
      $("#course-status").textContent = courseStatus;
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
  workspace();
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
    navigator.serviceWorker.register("sw.js",{updateViaCache:"none"}).then(checkOfflineCache).catch(() => {
      if (navigator.onLine) $("#offline-status").hidden = true;
    });
  }
});

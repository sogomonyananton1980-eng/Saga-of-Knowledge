// Интерактивность Saga of Knowledge.
// В этой учебной версии аккаунты и прогресс хранятся локально в браузере.
// Для настоящей авторизации потребуется серверная часть и база данных.
document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  const STORAGE_USERS = "saga_users";
  const STORAGE_SESSION = "saga_session";

  const modules = [
    { title: "Основы C++", description: "Знакомство с языком, структура программы и первые команды.", lessons: ["Что такое C++ и где он применяется", "Структура программы и функция main()", "Переменные и типы данных", "Ввод и вывод: cin и cout"], lectureGroups: [["programming-languages", "language-structure"], ["cpp-program-structure"]], questGroup: "cpp-basics" },
    { title: "Управление программой", description: "Учимся задавать условия, повторять действия и разделять программу на функции.", lessons: ["Условный оператор if / else", "Оператор выбора switch", "Циклы while и for", "Функции и параметры"] },
    { title: "Массивы и структуры", description: "Хранение и обработка нескольких значений.", lessons: ["Одномерные массивы", "Перебор элементов массива", "Строки в C++", "Основы структур"] },
    { title: "ООП и проекты", description: "Первые шаги в объектно-ориентированном программировании.", lessons: ["Понятие класса и объекта", "Поля и методы", "Конструкторы", "Небольшой учебный проект"] }
  ];

  let authMode = "login";

  // Работа с локальными данными.
  function getUsers() {
    try { return JSON.parse(localStorage.getItem(STORAGE_USERS) || "[]"); }
    catch { return []; }
  }
  function saveUsers(users) { localStorage.setItem(STORAGE_USERS, JSON.stringify(users)); }
  function getSession() {
    try { return JSON.parse(localStorage.getItem(STORAGE_SESSION) || "null"); }
    catch { return null; }
  }

  // Окна и уведомления.
  let modalReturnFocus = null;

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal || modal.classList.contains("visible")) return;
    modalReturnFocus = document.activeElement;
    modal.classList.add("visible");
    modal.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
    modal.querySelector(".modal").scrollTop = 0;
    modal.querySelector("[data-close-modal]").focus();
    $$("body > header, body > main, body > footer").forEach((element) => { element.inert = true; });
  }
  function closeModal(modal) {
    if (!modal.classList.contains("visible")) return;
    modal.classList.remove("visible");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
    $$("body > header, body > main, body > footer").forEach((element) => { element.inert = false; });
    const focusTarget = modalReturnFocus?.isConnected && modalReturnFocus.getClientRects().length
      ? modalReturnFocus
      : (modal.id === "lecture-modal" ? $(".lecture-card[data-lecture='" + activeLecture + "']") : getSession() ? $("#profile-open") : $("#auth-open"));
    focusTarget?.focus();
    modalReturnFocus = null;
  }
  $$(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (event) => {
      if (event.target === backdrop) closeModal(backdrop);
    });
  });
  $$("[data-close-modal]").forEach((button) => {
    button.addEventListener("click", () => closeModal(button.closest(".modal-backdrop")));
  });
  document.addEventListener("keydown", (event) => {
    const modal = $(".modal-backdrop.visible");
    if (!modal) return;
    if (event.key === "Escape") closeModal(modal);
    if (event.key !== "Tab") return;
    const controls = [...modal.querySelectorAll("button, input, a[href]")].filter(
      (element) => !element.disabled && element.getClientRects().length
    );
    const first = controls[0];
    const last = controls.at(-1);
    if (!controls.includes(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  });

  function showMessage(element, text, type = "") {
    element.textContent = text;
    element.className = `form-message ${type}`;
  }

  // Переключение между формами входа и регистрации.
  function setAuthMode(mode) {
    authMode = mode;
    const isRegister = mode === "register";
    $("#auth-title").textContent = isRegister ? "Создай аккаунт." : "С возвращением.";
    $("#auth-subtitle").textContent = isRegister ? "Зарегистрируйся, чтобы сохранять свой прогресс." : "Войди, чтобы продолжить обучение.";
    $("#name-field").hidden = !isRegister;
    $("#auth-name").required = isRegister;
    $("#auth-password").autocomplete = isRegister ? "new-password" : "current-password";
    $("#auth-submit").innerHTML = isRegister ? "Создать аккаунт <span>↗</span>" : "Войти <span>↗</span>";
    $$(".auth-tab").forEach((tab) => tab.classList.toggle("active", tab.dataset.authTab === mode));
    showMessage($("#auth-message"), "");
  }
  $$(".auth-tab").forEach((tab) => tab.addEventListener("click", () => setAuthMode(tab.dataset.authTab)));
  $("#auth-open").addEventListener("click", () => { setAuthMode("login"); openModal("auth-modal"); });
  $("#auth-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const email = $("#auth-email").value.trim().toLowerCase();
    const password = $("#auth-password").value;
    const name = $("#auth-name").value.trim();
    const users = getUsers();

    if (password.length < 6) {
      showMessage($("#auth-message"), "Пароль должен содержать не менее 6 символов.", "error");
      return;
    }

    if (authMode === "register") {
      if (name.length < 2) {
        showMessage($("#auth-message"), "Укажи имя длиной не менее двух символов.", "error");
        return;
      }
      if (users.some((user) => user.email === email)) {
        showMessage($("#auth-message"), "Аккаунт с такой почтой уже существует. Попробуй войти.", "error");
        return;
      }
      // Внимание: пароль здесь хранится в браузере только для демонстрации.
      // Не используй реальные пароли. В серверной версии будет хеширование на backend.
      users.push({ name, email, password });
      saveUsers(users);
      localStorage.setItem(STORAGE_SESSION, JSON.stringify({ name, email }));
      $("#auth-form").reset();
      updateAccountUI();
      closeModal($("#auth-modal"));
      return;
    }

    const user = users.find((item) => item.email === email && item.password === password);
    if (!user) {
      showMessage($("#auth-message"), "Неверная почта или пароль. Проверь данные либо зарегистрируйся.", "error");
      return;
    }
    localStorage.setItem(STORAGE_SESSION, JSON.stringify({ name: user.name, email: user.email }));
    $("#auth-form").reset();
    updateAccountUI();
    closeModal($("#auth-modal"));
  });

  function updateAccountUI() {
    const session = getSession();
    $("#auth-open").hidden = Boolean(session);
    $("#user-menu").hidden = !session;
    if (session) {
      $("#user-name").textContent = session.name;
      $("#user-avatar").textContent = session.name.charAt(0).toUpperCase();
    }
    updateProgressUI();
  }

  function logout() {
    localStorage.removeItem(STORAGE_SESSION);
    setAccountMenu(false);
    updateAccountUI();
    closeModal($("#profile-modal"));
    $("#auth-open").focus();
  }
  $("#logout-button").addEventListener("click", logout);
  $("#profile-logout").addEventListener("click", logout);

  function openProfile() {
    const session = getSession();
    if (!session) return;
    $("#profile-name").textContent = session.name;
    $("#profile-email").textContent = session.email;
    $("#profile-avatar").textContent = session.name.charAt(0).toUpperCase();
    openModal("profile-modal");
    setAccountMenu(false);
  }
  $("#profile-open-menu").addEventListener("click", openProfile);
  const accountButton = $("#profile-open");
  const accountMenu = $("#user-menu");
  function setAccountMenu(open) {
    $("#user-dropdown").classList.toggle("show", open);
    accountButton.setAttribute("aria-expanded", String(open));
  }
  accountButton.addEventListener("click", () => setAccountMenu(accountButton.getAttribute("aria-expanded") !== "true"));
  document.addEventListener("click", (event) => {
    if (!accountMenu.contains(event.target)) setAccountMenu(false);
  });
  accountMenu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || accountButton.getAttribute("aria-expanded") !== "true") return;
    setAccountMenu(false);
    accountButton.focus();
  });

  // Тема учебного плана может объединять несколько лекций конспекта.
  function moduleTopics(module) {
    return module.lessons.map((title, index) => ({
      title,
      lectures: (module.lectureGroups?.[index] || []).map((id) => lectures.find((lecture) => lecture.id === id))
    }));
  }

  function moduleComplete(module, progress, topics = moduleTopics(module)) {
    return topics.every((topic) => topic.lectures.length && topic.lectures.every((lecture) => lectureComplete(lecture, progress))
    ) && Boolean(module.questGroup && progress.has(questGroupKey(module.questGroup)));
  }

  function openModule(index) {
    const module = modules[index];
    const progress = getProgress();
    const topics = moduleTopics(module);
    $("#module-kicker").textContent = `МОДУЛЬ ${index + 1} / ${modules.length}`;
    $("#module-title").textContent = module.title;
    $("#module-description").textContent = module.description;
    $("#lesson-list").innerHTML = topics.map((topic) => `
      <section class="module-topic">
        <h3>${topic.title}</h3>
        ${topic.lectures.length ? topic.lectures.map((lecture) => `
          <button class="button button-ghost module-lecture" type="button" data-module-lecture="${lecture.id}">
            <span>${lecture.title}</span><span>${lectureComplete(lecture, progress) ? "Выполнено ✓" : "Открыть ↗"}</span>
          </button>`).join("") : '<p class="form-message">Материалы пока недоступны.</p>'}
      </section>`).join("");
    $$("[data-module-lecture]").forEach((button) => button.addEventListener("click", () => {
      closeModal($("#module-modal"));
      openLecture(lectures.findIndex((lecture) => lecture.id === button.dataset.moduleLecture));
    }));
    const complete = moduleComplete(module, progress, topics);
    const missing = topics.some((topic) => !topic.lectures.length);
    const questDone = module.questGroup && progress.has(questGroupKey(module.questGroup));
    $("#module-quest").hidden = !module.questGroup;
    $("#module-quest").textContent = questDone ? "Квест модуля засчитан · открыть квест дня" : "Выполнить квест модуля";
    showMessage($("#module-message"), complete ? "Модуль завершён." : missing
      ? "Модуль завершится автоматически после прохождения всех тем, тестов, практики и квеста. Часть материалов ещё недоступна."
      : "Модуль завершится автоматически после прохождения всех тем, тестов, практики и квеста.");
    openModal("module-modal");
  }
  $$(".module-button").forEach((button) => button.addEventListener("click", () => openModule(Number(button.dataset.module))));
  $("#module-quest").addEventListener("click", () => {
    closeModal($("#module-modal"));
    openQuest();
  });

  // Учебные материалы: содержание основано на первых восьми страницах
  // загруженного конспекта. Остальные страницы добавляются после расшифровки.
  const lectures = [
    {
      id: "programming-languages", title: "Языки программирования", pages: "Страницы 1–4", time: "8–10 минут",
      summary: "Понятие языка программирования и основные способы классификации.",
      content: `
        <p data-microtopic="definition">Язык программирования — это <strong>формальный язык, предназначенный для записи компьютерных программ</strong>.</p>
        <h3>Классификация языков программирования</h3>
        <p><strong>1. По способу перевода в машинный код:</strong></p>
        <ul data-microtopic="translation"><li><b>Компилируемые</b> — например, C++ и Pascal.</li><li><b>Интерпретируемые</b> — например, Python и JavaScript.</li></ul>
        <p><strong>2. По области применения:</strong></p>
        <ul data-microtopic="application"><li><b>Универсальные</b> — позволяют решать задачи из разных областей. Примеры: Python, C++, Java.</li><li><b>Проблемно-ориентированные</b> — предназначены для решения задач определённой предметной области. В конспекте приведён пример SQL.</li></ul>
        <p><strong>3. По уровню зависимости от аппаратуры:</strong></p>
        <ul data-microtopic="hardware"><li><b>Низкоуровневые</b> — ближе к машинным командам и особенностям компьютера.</li><li><b>Высокоуровневые</b> — используют более понятные человеку конструкции и абстракции.</li></ul>
        <p><strong>4. По организации кода (парадигме):</strong></p>
        <ul data-microtopic="paradigms"><li><b>Императивные</b> — описывают последовательность действий для выполнения алгоритма.</li><li><b>Объектно-ориентированные</b> — строятся вокруг классов и объектов.</li><li><b>Декларативные</b> — описывают, какой результат требуется получить, а не последовательность действий.</li><li><b>Функциональные</b> — делают акцент на функциях и вычислении результатов.</li></ul>
        <p><strong>5. По системе типизации:</strong></p>
        <ul data-microtopic="types"><li><b>Статическая</b> — типы данных определяются до запуска программы.</li><li><b>Динамическая</b> — определение типа связано с выполнением программы.</li><li><b>Сильная и слабая типизация</b> описывают степень строгости правил работы с типами.</li></ul>
        <div class="lecture-callout"><b>Главная мысль</b><span>Один язык можно описать сразу по нескольким признакам: например, по способу перевода, области применения, парадигме и системе типизации.</span></div>
      `,
      questions: [
        { q: "Для чего предназначен язык программирования?", a: ["Для записи компьютерных программ", "Только для оформления документов", "Только для управления файлами"], correct: 0, why: "В конспекте язык программирования определяется как формальный язык для записи компьютерных программ." },
        { q: "Какая пара языков приведена как пример компилируемых?", a: ["Python и JavaScript", "C++ и Pascal", "SQL и HTML"], correct: 1, why: "На странице 2 в качестве компилируемых указаны C++ и Pascal." },
        { q: "Какой язык приведён в конспекте как пример проблемно-ориентированного?", a: ["C++", "Java", "SQL"], correct: 2, why: "В конспекте в этой категории приведён SQL." },
        { q: "Какая пара относится к парадигмам организации кода?", a: ["Императивная и объектно-ориентированная", "Компилируемая и интерпретируемая", "Статическая и динамическая"], correct: 0, why: "Императивная и объектно-ориентированная — способы организации программы; остальные варианты относятся к другим признакам классификации." },
        { q: "Что характеризует статическую типизацию в изложении конспекта?", a: ["Типы определяются только после завершения программы", "Типы данных определяются до запуска программы", "В программе отсутствуют типы данных"], correct: 1, why: "При статической типизации типы определяются до запуска программы." }
      ]
    },
    {
      id: "language-structure", title: "Основные аспекты языка программирования", pages: "Страница 5", time: "6–8 минут",
      summary: "Алфавит, лексика, синтаксис, семантика и прагматика.",
      content: `
        <p>Для описания языка программирования в конспекте выделены несколько основных аспектов. Они отвечают за разные стороны записи и понимания программы.</p>
        <div class="concept-list">
          <div><span class="concept-index">01</span><section data-microtopic="alphabet"><h3>Алфавит</h3><p>Конечный набор символов, которые можно использовать для записи текста программы.</p></section></div>
          <div><span class="concept-index">02</span><section data-microtopic="lexis"><h3>Лексика</h3><p>Набор единиц языка, имеющих самостоятельный смысл: например, ключевые слова, имена переменных и другие элементы.</p></section></div>
          <div><span class="concept-index">03</span><section data-microtopic="syntax"><h3>Синтаксис</h3><p>Набор правил, определяющих построение языковых конструкций и их сочетание.</p></section></div>
          <div><span class="concept-index">04</span><section data-microtopic="semantics"><h3>Семантика</h3><p>Смысл языковых конструкций: что именно означает записанная команда или выражение.</p></section></div>
          <div><span class="concept-index">05</span><section data-microtopic="pragmatics"><h3>Прагматика</h3><p>Правила и способы практического применения языка при решении задач.</p></section></div>
        </div>
        <div class="lecture-callout"><b>Как различать аспекты?</b><span>Алфавит — какие символы доступны; лексика — какие элементы из них образуются; синтаксис — как их правильно соединять; семантика — какой смысл они несут; прагматика — как применять язык на практике.</span></div>
      `,
      questions: [
        { q: "Что такое алфавит языка программирования?", a: ["Набор правил выполнения программы", "Конечный набор символов для записи программы", "Набор готовых алгоритмов"], correct: 1, why: "Алфавит — конечный набор допустимых символов." },
        { q: "Какой аспект описывает правила построения конструкций?", a: ["Синтаксис", "Семантика", "Прагматика"], correct: 0, why: "Синтаксис задаёт правила построения языковых конструкций." },
        { q: "Что описывает семантика?", a: ["Внешний вид редактора", "Смысл языковых конструкций", "Список доступных символов"], correct: 1, why: "Семантика отвечает за смысл конструкций языка." },
        { q: "Что относится к лексике языка?", a: ["Единицы языка, имеющие самостоятельный смысл", "Только правила форматирования текста", "Только результат запуска программы"], correct: 0, why: "Лексика — набор значимых единиц языка." },
        { q: "С каким аспектом связано практическое применение языка?", a: ["Алфавит", "Прагматика", "Синтаксис"], correct: 1, why: "Прагматика связана с применением языка для решения задач." }
      ]
    },
    {
      id: "cpp-program-structure", title: "Структура программы на C++", pages: "Страницы 6–8", time: "8–10 минут",
      summary: "Функция main(), директивы препроцессора и подключение iostream.",
      content: `
        <p>В конспекте рассматривается базовая структура программы на C++. Программа содержит функцию <code>main()</code>, с которой начинается выполнение.</p>
        <h3>Простейший каркас программы</h3>
        <pre data-microtopic="skeleton" class="lecture-code"><code>#include &lt;iostream&gt;
using namespace std;

int main()
{
    // операторы программы
}</code></pre>
        <h3>Функция main()</h3>
        <p data-microtopic="main"><code>main()</code> — главная функция программы. Выполнение начинается с первого оператора внутри её тела. В конспекте отмечено, что функция <code>main()</code> должна присутствовать в программе в одном экземпляре.</p>
        <h3>Директивы препроцессора</h3>
        <p data-microtopic="preprocessor">Директива препроцессора начинается с символа <code>#</code>. Препроцессор обрабатывает исходный текст до передачи программы компилятору.</p>
        <h3>Подключение библиотеки iostream</h3>
        <p data-microtopic="iostream">Директива <code>#include &lt;iostream&gt;</code> подключает заголовочный файл <code>iostream</code>, содержащий средства ввода и вывода. Запись <code>using namespace std;</code> позволяет обращаться к именам стандартной библиотеки без постоянного указания префикса <code>std::</code>.</p>
        <div class="lecture-callout"><b>Запомни</b><span><code>#include</code> — директива подключения; <code>iostream</code> — заголовок для ввода и вывода; <code>main()</code> — точка начала выполнения программы.</span></div>
      `,
      questions: [
        { q: "С какой функции начинается выполнение программы на C++?", a: ["start()", "main()", "iostream()"], correct: 1, why: "Точка входа программы — функция main()." },
        { q: "С какого символа начинается директива препроцессора?", a: ["#", "$", "@"], correct: 0, why: "Директивы препроцессора начинаются с символа #." },
        { q: "Для чего подключают заголовок iostream?", a: ["Для работы с вводом и выводом", "Для создания классов автоматически", "Для запуска браузера"], correct: 0, why: "iostream содержит средства стандартного ввода и вывода." },
        { q: "Когда препроцессор обрабатывает директивы?", a: ["После завершения работы программы", "До передачи исходного кода компилятору", "Только во время ввода данных пользователем"], correct: 1, why: "Препроцессор обрабатывает исходный текст перед компиляцией." },
        { q: "Что делает запись using namespace std; в приведённом примере?", a: ["Объявляет функцию main", "Позволяет не писать std:: перед именами стандартной библиотеки", "Подключает файл iostream вместо include"], correct: 1, why: "Она позволяет использовать имена пространства std без префикса std::." }
      ]
    }
  ];

  // Практика и квесты используют только материал доступных лекций.
  const practices = {
    "programming-languages": { prompt: "Для отчёта нужно выбрать строки из таблицы. Какой проблемно-ориентированный язык из лекции подходит для этой задачи?", answer: "sql", hint: "Вспомни пример языка для работы с данными." },
    "language-structure": { prompt: "Программист переставил части команды, и её запись нарушила правила построения. Как называется аспект языка, к которому относится ошибка?", answer: "синтаксис", hint: "Речь о правилах записи, а смысл команды здесь вторичен." },
    "cpp-program-structure": { prompt: "Восстанови первую строку программы C++, которой нужны средства ввода и вывода. Запиши директиву целиком.", answer: "#include <iostream>", compact: true, hint: "Нужны директива #include и имя заголовка в угловых скобках." }
  };
  const quests = [
    { group: "cpp-basics", prompt: "Дан каркас C++: int ___() { }. Заполни пропуск именем функции, с которой начинается выполнение.", answer: "main", hint: "Посмотри микротему «Функция main()»." },
    { group: "cpp-basics", prompt: "Две команды записаны по правилам, но вызывают разные действия. Как называется аспект языка, который описывает их смысл?", answer: "семантика", hint: "Этот аспект описывает значение конструкции." },
    { group: "cpp-basics", prompt: "Компилятор определяет типы до запуска программы. Назови типизацию одним словом в именительном падеже.", answer: "статическая", hint: "Нужна противоположность динамической типизации." }
  ];
  const questGroups = [...new Set(quests.map((quest) => quest.group))];
  const questGroupKey = (group) => `quest-group:${group}`;
  const quizKey = (lecture) => `quiz:${lecture.id}`;
  const practiceKey = (lecture) => `practice:${lecture.id}`;
  const microtopicKey = (lecture, topic) => `microtopic:${lecture.id}:${topic}`;
  let activeLecture = 0;
  let activeQuest;

  for (const lecture of lectures) {
    lecture.template = document.createElement("template");
    lecture.template.innerHTML = lecture.content;
    lecture.microtopics = [...lecture.template.content.querySelectorAll("[data-microtopic]")]
      .map((element) => microtopicKey(lecture, element.dataset.microtopic));
  }

  function readArray(key) {
    try {
      const data = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(data) ? data : [];
    } catch { return []; }
  }
  function progressOwner() { return getSession()?.email || "guest"; }
  function progressPrefix() { return `saga_activity:${encodeURIComponent(progressOwner())}:`; }

  function getProgress() {
    const prefix = progressPrefix();
    const legacyQuizzes = readArray(`saga_lecture_progress_${progressOwner()}`);
    const progress = new Set();
    try {
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (key?.startsWith(prefix)) progress.add(key.slice(prefix.length));
      }
    } catch {
      // При недоступном хранилище материалы остаются открытыми для чтения.
    }
    for (const lecture of lectures) {
      if (legacyQuizzes.includes(lecture.id)) progress.add(quizKey(lecture));
    }
    for (const key of progress) {
      const [, group] = /^quest:\d{4}-\d{2}-\d{2}:([a-z-]+)$/.exec(key) || [];
      if (questGroups.includes(group)) progress.add(questGroupKey(group));
    }
    return progress;
  }

  function recordProgress(key) {
    try {
      localStorage.setItem(progressPrefix() + key, "1");
    } catch {
      return false;
    }
    updateProgressUI();
    return true;
  }

  function lectureComplete(lecture, progress) {
    return lecture.microtopics.every((key) => progress.has(key))
      && progress.has(quizKey(lecture)) && progress.has(practiceKey(lecture));
  }

  function questOfDay(date = new Date()) {
    // Смена задания в полночь по местному календарю, независимо от переходов времени.
    const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const index = Math.floor(day.getTime() / 86400000) % quests.length;
    const task = quests[index];
    return {
      ...task,
      key: `quest:${day.toISOString().slice(0, 10)}:${task.group}`,
      label: date.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })
    };
  }

  function renderLectureCards() {
    $("#lecture-grid").innerHTML = lectures.map((lecture, index) => `
      <button class="lecture-card tilt-card" type="button" data-lecture="${index}">
        <span class="lecture-card-top"><span>ЛЕКЦИЯ ${index + 1}</span><span class="lecture-card-check" aria-hidden="true">↗</span></span>
        <span class="lecture-card-title">${lecture.title}</span>
        <span class="lecture-card-summary">${lecture.summary}</span>
        <span class="lecture-card-bottom"><span>${lecture.pages}</span><span>${lecture.time}</span></span>
        <span class="lecture-card-status"></span>
      </button>`).join("");
    $$(".lecture-card").forEach((card) => card.addEventListener("click", () => openLecture(Number(card.dataset.lecture))));
  }

  function updateProgressUI() {
    const progress = getProgress();
    const completed = lectures.filter((lecture) => lectureComplete(lecture, progress)).length;
    const moduleCount = modules.filter((module) => moduleComplete(module, progress)).length;
    const questDays = [...progress].filter((key) => /^quest:\d{4}-\d{2}-\d{2}:/.test(key)).length;
    const tracks = [
      ["Микротемы", lectures.flatMap((lecture) => lecture.microtopics)],
      ["Тесты", lectures.map(quizKey)],
      ["Практика", lectures.map(practiceKey)],
      ["Квесты модулей", questGroups.map(questGroupKey)]
    ];
    const keys = tracks.flatMap(([, items]) => items);
    const done = keys.filter((key) => progress.has(key)).length;
    const percent = Math.round(done / keys.length * 100);
    $("#progress-details").innerHTML = tracks.map(([title, items]) =>
      `<div><dt>${title}</dt><dd>${items.filter((key) => progress.has(key)).length} / ${items.length}</dd></div>`
    ).join("") + `<div><dt>Дней с квестом</dt><dd>${questDays}</dd></div>`;
    $("#completed-count").textContent = `${moduleCount} / ${modules.length}`;
    $("#profile-completed").textContent = `${moduleCount} / ${modules.length}`;
    $("#profile-percent").textContent = `${percent}%`;
    $("#dashboard-progress-fill").style.width = `${percent}%`;
    $("#feature-progress").style.width = `${percent}%`;
    $("#dashboard-progress-text").textContent = `Выполнено ${done} из ${keys.length} доступных частей курса (${percent}%).`;
    $("#lecture-progress-fill").style.width = `${Math.round(completed / lectures.length * 100)}%`;
    $("#lecture-progress-caption").textContent = `Пройдено лекций: ${completed} из ${lectures.length}`;
    $("#hero-start-label").textContent = done === 0 ? "Начать первую лекцию" : completed === lectures.length ? "Повторить лекции" : "Продолжить обучение";
    const questDone = progress.has(questOfDay().key);
    $("#quest-card-status").textContent = questDone ? "Квест на сегодня выполнен." : "Открыть задание дня.";
    $("#dashboard-continue").textContent = completed < lectures.length ? "Продолжить обучение →" : questDone ? "Вернуться к лекциям →" : "К квесту дня →";
    $$(".lecture-card").forEach((card) => {
      const lecture = lectures[Number(card.dataset.lecture)];
      const complete = lectureComplete(lecture, progress);
      const read = lecture.microtopics.filter((key) => progress.has(key)).length;
      card.querySelector(".lecture-card-check").textContent = complete ? "✓" : "↗";
      card.querySelector(".lecture-card-status").textContent = complete ? "Лекция завершена"
        : `Микротемы ${read}/${lecture.microtopics.length} · тест ${progress.has(quizKey(lecture)) ? "✓" : "—"} · практика ${progress.has(practiceKey(lecture)) ? "✓" : "—"}`;
    });
  }

  function resumeLecture() {
    const progress = getProgress();
    const next = lectures.findIndex((lecture) => !lectureComplete(lecture, progress));
    if (next < 0) return false;
    openLecture(next);
    return true;
  }

  $("#hero-start").addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (resumeLecture()) event.preventDefault();
  });
  $("#dashboard-continue").addEventListener("click", () => {
    if (resumeLecture()) return;
    if (!getProgress().has(questOfDay().key)) openQuest();
    else {
      const section = $("#lectures");
      section.tabIndex = -1;
      section.focus();
      section.scrollIntoView();
    }
  });
  window.addEventListener("focus", updateProgressUI);
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_SESSION || event.key === null) {
      $$(".modal-backdrop.visible").forEach(closeModal);
      updateAccountUI();
    } else if (event.key.startsWith(progressPrefix())) updateProgressUI();
  });

  function setActivityForm(form, task, completed) {
    form.reset();
    form.querySelector(".activity-prompt").textContent = task.prompt;
    form.querySelector("input").disabled = completed;
    form.querySelector("button").disabled = completed;
    showMessage(form.querySelector(".form-message"), completed ? "Выполнено ✓" : "");
  }

  function checkActivity(event, task, key) {
    event.preventDefault();
    const form = event.currentTarget;
    const input = form.querySelector("input");
    const message = form.querySelector(".form-message");
    const normalize = (value) => task.compact ? value.replace(/\s/g, "") : value.trim().toLowerCase();
    if (normalize(input.value) !== normalize(task.answer)) {
      showMessage(message, `Попробуй ещё раз. ${task.hint}`, "error");
      return;
    }
    if (!recordProgress(key)) {
      showMessage(message, "Ответ верный, но сохранить результат не удалось. Попробуй ещё раз.", "error");
      return;
    }
    showMessage(message, "Выполнено ✓");
    message.tabIndex = -1;
    message.focus({ preventScroll: true });
    input.disabled = true;
    form.querySelector("button").disabled = true;
  }

  function openQuest() {
    activeQuest = questOfDay();
    $("#quest-date").textContent = activeQuest.label;
    setActivityForm($("#quest-form"), activeQuest, getProgress().has(activeQuest.key));
    openModal("quest-modal");
  }
  $("#quest-open").addEventListener("click", openQuest);
  $("#quest-form").addEventListener("submit", (event) => {
    if (activeQuest.key !== questOfDay().key) {
      event.preventDefault();
      openQuest();
      showMessage($("#quest-message"), "Начался новый день. Открыто новое задание.");
      return;
    }
    checkActivity(event, activeQuest, activeQuest.key);
  });
  $("#practice-form").addEventListener("submit", (event) => {
    const lecture = lectures[activeLecture];
    checkActivity(event, practices[lecture.id], practiceKey(lecture));
  });
  function openLecture(index) {
    activeLecture = index;
    const lecture = lectures[index];
    $("#lecture-kicker").textContent = `ЛЕКЦИЯ ${String(index + 1).padStart(2, "0")}`;
    $("#lecture-pages").textContent = lecture.pages;
    $("#lecture-title").textContent = lecture.title;
    const content = lecture.template.content.cloneNode(true);
    const progress = getProgress();
    for (const topic of content.querySelectorAll("[data-microtopic]")) {
      const key = microtopicKey(lecture, topic.dataset.microtopic);
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button-ghost microtopic-button";
      const heading = topic.querySelector("h3") || topic.previousElementSibling;
      const topicName = heading?.textContent.trim() || "Определение языка программирования";
      const setRead = (read) => {
        button.disabled = read;
        button.textContent = read ? "Микротема изучена ✓" : "Отметить микротему изученной";
        button.setAttribute("aria-label", `${button.textContent} · ${topicName}`);
      };
      setRead(progress.has(key));
      button.addEventListener("click", () => {
        if (!recordProgress(key)) {
          showMessage($("#microtopic-message"), "Не удалось сохранить отметку. Попробуй ещё раз.", "error");
          return;
        }
        const remaining = lecture.microtopics.filter((item) => !getProgress().has(item)).length;
        showMessage($("#microtopic-message"), remaining ? `Микротема изучена. Осталось в лекции: ${remaining}.` : "Все микротемы лекции изучены.");
        const buttons = [...$$("#lecture-content .microtopic-button")];
        const next = buttons.slice(buttons.indexOf(button) + 1).find((item) => !item.disabled);
        setRead(true);
        (next || $(".microtopic-button:not(:disabled)") || ($("#lecture-modal-actions").hidden ? $("#quiz-form input") : $("#start-quiz"))).focus();
      });
      if (topic.matches("section")) topic.append(button);
      else topic.after(button);
    }
    $("#lecture-content").replaceChildren(content);
    showMessage($("#microtopic-message"), "");
    setActivityForm($("#practice-form"), practices[lecture.id], progress.has(practiceKey(lecture)));
    $("#quiz-area").hidden = true;
    $("#quiz-result").hidden = true;
    $("#lecture-modal-actions").hidden = false;
    $("#quiz-submit").disabled = false;
    $("#quiz-submit").textContent = "Проверить ответы ↗";
    showMessage($("#quiz-message"), progress.has(quizKey(lecture)) ? "Тест уже засчитан. Его можно повторить." : "");
    $("#quiz-form").innerHTML = lecture.questions.map((question, qIndex) => `
      <fieldset class="quiz-question"><legend><span>${String(qIndex + 1).padStart(2, "0")}</span>${question.q}</legend>
        ${question.a.map((answer, answerIndex) => `<label class="quiz-option"><input type="radio" name="question-${qIndex}" value="${answerIndex}"><span>${answer}</span></label>`).join("")}
      </fieldset>`).join("");
    openModal("lecture-modal");
  }
  $("#start-quiz").addEventListener("click", () => {
    $("#quiz-area").hidden = false;
    $("#lecture-modal-actions").hidden = true;
    $("#quiz-form input").focus({ preventScroll: true });
    $("#quiz-area").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  });
  $("#quiz-submit").addEventListener("click", () => {
    const lecture = lectures[activeLecture];
    let score = 0;
    const unanswered = [];
    const explanations = [];
    lecture.questions.forEach((question, index) => {
      const chosen = $( `input[name="question-${index}"]:checked` );
      if (!chosen) unanswered.push(index + 1);
      else if (Number(chosen.value) === question.correct) score++;
      explanations.push(`<li class="${chosen && Number(chosen.value) === question.correct ? "answer-correct" : "answer-wrong"}"><b>${index + 1}. ${question.q}</b><span>${question.why}</span></li>`);
    });
    if (unanswered.length) {
      $("#quiz-message").textContent = `Ответь на все вопросы. Остались: ${unanswered.join(", ")}.`;
      return;
    }
    const passed = score >= 4;
    const saved = passed && recordProgress(quizKey(lecture));
    const result = $("#quiz-result");
    result.hidden = false;
    result.innerHTML = `<div class="quiz-score ${passed ? "passed" : "retry"}"><strong>${score} / ${lecture.questions.length}</strong><span>${passed ? "Проходной балл" : "Попробуй ещё раз"}</span></div><p>${passed ? "Для завершения лекции также нужно изучить все микротемы и выполнить практику." : "Для зачёта нужно ответить правильно минимум на 4 вопроса из 5."}</p><ol class="answer-review">${explanations.join("")}</ol>`;
    $("#quiz-message").textContent = saved ? "Тест засчитан." : passed ? "Сохранить результат не удалось. Попробуй ещё раз." : "Изучи пояснения и повтори тест.";
    $("#quiz-submit").textContent = saved ? "Тест пройден ✓" : "Проверить снова ↗";
    $("#quiz-submit").disabled = saved;
    result.tabIndex = -1;
    result.focus({ preventScroll: true });
    result.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  });

  renderLectureCards();


  // Интерактивное мобильное меню.
  const menuToggle = $(".menu-toggle");
  const nav = $(".main-nav");
  function setNavigationOpen(open) {
    nav.classList.toggle("open", open);
    menuToggle.setAttribute("aria-expanded", String(open));
  }
  menuToggle.addEventListener("click", () => {
    setNavigationOpen(!nav.classList.contains("open"));
  });
  nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => {
    if (!nav.classList.contains("open")) return;
    const target = $(link.getAttribute("href"));
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    setNavigationOpen(false);
  }));
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !nav.classList.contains("open")) return;
    setNavigationOpen(false);
    menuToggle.focus();
  });

  // Реакция 3D-объекта и карточек на движение курсора.
  const heroArt = $("#hero-art");
  const cppObject = $(".cpp-object");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduceMotion && "IntersectionObserver" in window) document.documentElement.classList.add("reveal-enabled");
  if (!reduceMotion && window.matchMedia("(pointer: fine)").matches) {
    heroArt.addEventListener("pointermove", (event) => {
      const rect = heroArt.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width - .5;
      const y = (event.clientY - rect.top) / rect.height - .5;
      cppObject.style.transform = `translate(calc(-50% + ${x * 13}px), calc(-50% + ${y * 13}px)) rotate(${y * -13 - 12}deg) rotateY(${x * 22 - 20}deg)`;
    });
    heroArt.addEventListener("pointerleave", () => {
      cppObject.style.transform = "translate(-50%, -50%) rotate(-12deg) rotateY(-20deg)";
    });
    $$(".tilt-card").forEach((card) => {
      card.addEventListener("pointermove", (event) => {
        const rect = card.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - .5;
        const y = (event.clientY - rect.top) / rect.height - .5;
        card.style.setProperty("--pointer-x", `${(x + .5) * 100}%`);
        card.style.setProperty("--pointer-y", `${(y + .5) * 100}%`);
        card.style.transform = `perspective(800px) rotateX(${-y * 4}deg) rotateY(${x * 4}deg) translateY(-2px)`;
      });
      card.addEventListener("pointerleave", () => { card.style.transform = ""; });
    });
  }

  // Подсветка текущего раздела в навигации.
  if ("IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    $$(".intro, .program-section, .lectures-section, .features-section, .cta-section, .dashboard-section").forEach((section) => revealObserver.observe(section));
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          nav.querySelectorAll("a").forEach((link) => {
            const current = link.getAttribute("href") === `#${entry.target.id}`;
            link.classList.toggle("active", current);
            if (current) link.setAttribute("aria-current", "location");
            else link.removeAttribute("aria-current");
          });
        }
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    $$("main section[id]").forEach((section) => observer.observe(section));
  }

  updateAccountUI();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then(() => navigator.serviceWorker.ready).then(() => {
      const status = $("#offline-status");
      const updateOfflineStatus = () => {
        status.textContent = navigator.onLine ? "Лекции и тесты доступны офлайн в этом браузере." : "Офлайн-режим. Лекции и тесты доступны.";
        status.hidden = false;
      };
      updateOfflineStatus();
      window.addEventListener("online", updateOfflineStatus);
      window.addEventListener("offline", updateOfflineStatus);
    }).catch((error) => console.warn("Не удалось включить офлайн-доступ.", error));
  }
  console.log("Saga of Knowledge: интерактивная версия загружена.");
});

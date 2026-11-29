// Интерактивность Saga of Knowledge.
// В этой учебной версии аккаунты и прогресс хранятся локально в браузере.
// Для настоящей авторизации потребуется серверная часть и база данных.
document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  const STORAGE_USERS = "saga_users";
  const STORAGE_SESSION = "saga_session";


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
      ? modalReturnFocus : getSession() ? $("#profile-open") : $("#auth-open");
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
    const controls = [...modal.querySelectorAll("button, input, textarea, a[href]")].filter(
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
    document.dispatchEvent(new Event("saga:account"));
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
  window.sagaShell = { getSession, openModal, closeModal, showMessage };
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_SESSION && event.key !== null) return;
    $$(".modal-backdrop.visible").forEach(closeModal);
    updateAccountUI();
  });
});

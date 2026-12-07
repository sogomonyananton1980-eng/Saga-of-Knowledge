document.addEventListener("DOMContentLoaded", () => {
  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => document.querySelectorAll(selector);

  let authMode = "login";
  const api = window.accountStore;
  const getSession = () => api.state.user;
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
    $$("body > header, body > main, body > footer").forEach((element) => { element.inert = true; });
    const closeButton = modal.querySelector("[data-close-modal]");
    // Во время CSS-перехода кнопка ещё может быть скрыта для клавиатуры.
    const focusWhenVisible = () => {
      if (!modal.classList.contains("visible") || modal.contains(document.activeElement)) return;
      if (getComputedStyle(closeButton).visibility === "visible") closeButton.focus({ preventScroll: true });
      else requestAnimationFrame(focusWhenVisible);
    };
    focusWhenVisible();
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
    const controls = [...modal.querySelectorAll("button, input, textarea, select, summary, a[href], [tabindex]:not([tabindex='-1'])")].filter(
      (element) => !element.disabled && element.getClientRects().length
    );
    const first = controls[0];
    const last = controls.at(-1);
    if (!modal.contains(document.activeElement) || document.activeElement === (event.shiftKey ? first : last)) {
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
  $("#auth-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("#auth-submit").disabled = true;
    try {
      const state = await api.request(authMode,{name:$("#auth-name").value,email:$("#auth-email").value,password:$("#auth-password").value});
      api.apply(state); api.notify();
      $("#auth-form").reset();
      closeModal($("#auth-modal"));
      openProfile();
    } catch(error) { showMessage($("#auth-message"),error.message,"error"); }
    finally { $("#auth-submit").disabled = false; }
  });

  function updateAccountUI() {
    const session = getSession();
    $("#auth-open").hidden = Boolean(session);
    $("#user-menu").hidden = !session;
    if (session) {
      $("#user-name").textContent = session.name;
      $("#user-avatar").textContent = session.name.charAt(0).toUpperCase();
    }

  }

  async function logout() {
    try {
      api.apply(await api.request("logout",{})); api.notify();
      setAccountMenu(false);
      closeModal($("#profile-modal"));
      $("#auth-open").focus();
    } catch { openProfile(); showMessage($("#profile-message"),"Для выхода подключись к серверу.","error"); }
  }
  $("#logout-button").addEventListener("click", logout);
  $("#profile-logout").addEventListener("click", logout);

  function openProfile() {
    const session = getSession();
    if (!session) return;
    $("#edit-name").value = session.name;
    showMessage($("#profile-message"),"");
    $("#profile-name").textContent = session.name;
    $("#profile-email").textContent = session.email;
    $("#profile-avatar").textContent = session.name.charAt(0).toUpperCase();
    openModal("profile-modal");
    setAccountMenu(false);
  }
  $("#profile-edit").addEventListener("submit",async event=>{
    event.preventDefault();
    try {
      api.apply(await api.request("profile",{name:$("#edit-name").value}));
      openProfile(); updateAccountUI(); api.notify();
      showMessage($("#profile-message"),"Имя сохранено.");
    } catch(error){ showMessage($("#profile-message"),error.message,"error"); }
  });
  $("#nav-account").addEventListener("click",()=>getSession()?openProfile():$("#auth-open").click());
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
  nav.querySelectorAll("a, button").forEach((link) => link.addEventListener("click", () => {
    if (!nav.classList.contains("open")) return;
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
  document.addEventListener("saga:identity",updateAccountUI);
  document.addEventListener("saga:stats",updateAccountUI);
  api.refresh();
});

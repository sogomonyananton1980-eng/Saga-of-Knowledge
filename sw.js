// Курс и интерфейс кешируются одним набором. Запросы компилятора всегда идут по сети.
const CACHE_PREFIX = `saga-offline:${self.registration.scope}:`;
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const scope = new URL(self.registration.scope);
const indexURL = new URL("index.html", scope).href;
const errorURL = new URL("404.html", scope).href;
const assetURLs = ["style.css", "script.js", "course-ui.js", "course.json"].map((path) => new URL(path, scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const resources = [indexURL, errorURL, ...assetURLs];
    await cache.addAll(resources.map((url) => new Request(url, { cache: "reload" })));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function serveNavigation(request, url) {
  const cache = await caches.open(CACHE_NAME);
  if (url.pathname === scope.pathname || url.pathname === new URL(indexURL).pathname) {
    return (await cache.match(indexURL)) || fetch(request);
  }
  const response = await fetch(request).catch(() => null);
  if (response && response.status !== 404) return response;
  const page = await cache.match(errorURL);
  if (!page) return response || Response.error();
  return new Response(page.body, { status: 404, headers: page.headers });
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== scope.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(serveNavigation(request, url));
  } else if (assetURLs.includes(url.href)) {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) => (await cache.match(request)) || fetch(request)));
  }
});

self.addEventListener("message", (event) => {
  if (event.data === "course-cache-ready") event.ports[0]?.postMessage(true);
});

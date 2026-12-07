// Курс и интерфейс кешируются одним набором. Запросы компилятора всегда идут по сети.
const CACHE_PREFIX = `saga-offline:${self.registration.scope}:`;
const CACHE_NAME = `${CACHE_PREFIX}v13`;
const scope = new URL(self.registration.scope);
const indexURL = new URL("index.html", scope).href;
const errorURL = new URL("404.html", scope).href;
const assetURLs = ["account-ui.js","offline.html","style.css", "script.js", "course-ui.js", "course.json", "daily-quests.mjs",
  ...["quick-sort", "von-neumann", "system-bus", "x86-registers", "instruction-cycle"].map(name => `diagrams/${name}.svg`),
  "fonts/fonts.css", ...["dm-sans-latin", "dm-sans-latin-ext", "manrope-cyrillic", "manrope-cyrillic-ext",
    "manrope-greek", "manrope-vietnamese", "manrope-latin", "manrope-latin-ext"].map(name => `fonts/${name}.woff2`)
].map((path) => new URL(path, scope).href);

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const resources = [indexURL, errorURL, ...assetURLs];
    await cache.addAll(resources.map((url) => new Request(url, { cache: "reload" })));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
    if(keys.some(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME)) {
      const tabs=await self.clients.matchAll({type:"window"});
      for (const tab of tabs.filter(tab=>tab.url.startsWith(scope.href))) tab.navigate(tab.url).catch(()=>{});
    }
  })());
});

async function networkFirst(request, key, navigation) {
  const cache=await caches.open(CACHE_NAME);
  try {
    const response=await fetch(request,{cache:"no-cache"});
    if(response.ok && key) await cache.put(key,response.clone());
    return response;
  } catch {
    const saved=key && await cache.match(key);
    if(saved) return saved;
    if(navigation) {
      const offline=await cache.match(new URL("offline.html",scope).href);
      if(offline) return new Response(offline.body,{status:503,headers:offline.headers});
    }
    return Response.error();
  }
}
self.addEventListener("fetch",event=>{
  const {request}=event;
  const url=new URL(request.url);
  if(request.method!=="GET" || url.origin!==scope.origin || url.pathname.includes("/api/"))return;
  const key=new URL(url.pathname,url.origin).href;
  const root=key===scope.href || key===indexURL;
  const known=root?indexURL:[errorURL,...assetURLs].includes(key)?key:null;
  if(known || request.mode==="navigate")event.respondWith(networkFirst(request,known,request.mode==="navigate"));
});
self.addEventListener("message",event=>{
  if(event.data==="course-cache-ready") event.ports[0]?.postMessage(true);
});

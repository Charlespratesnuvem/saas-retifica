// Service worker do app dos operadores. Escopo: só /operador.
// Guarda a página e os arquivos dela para abrir sem internet. Os lançamentos
// ficam no IndexedDB e são enviados pela própria página, não por aqui.
const CACHE = "operador-v1";
const PAGINA = "/operador";
const estatico = (url) => url.origin === self.location.origin && (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/operador-"));

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// A página avisa quando carregou inteira. Primeiro os arquivos, depois o HTML:
// assim nunca fica guardada uma página sem os arquivos dela.
async function guardar(urls) {
  const html = await fetch(PAGINA, { credentials: "same-origin", redirect: "error" });
  if (!html.ok) return;
  const texto = await html.clone().text();
  const achados = texto.match(/\/_next\/static\/[^"'\\\s)<>]+/g) ?? [];
  const lista = new Set([...urls, ...achados].map((u) => new URL(u, self.location.origin)).filter(estatico).map((u) => u.href));
  const cache = await caches.open(CACHE);
  for (const u of lista) if (!(await cache.match(u))) await cache.add(u);
  await cache.put(PAGINA, html);
  for (const r of await cache.keys()) if (new URL(r.url).pathname !== PAGINA && !lista.has(r.url)) await cache.delete(r);
}

self.addEventListener("message", (e) => {
  if (e.data?.tipo !== "guardar") return;
  e.waitUntil(
    guardar(e.data.urls ?? []).then(
      () => e.source?.postMessage({ tipo: "guardado" }),
      () => {}, // sem internet ou sem sessão: fica a versão anterior
    ),
  );
});

async function abrirPagina(pedido) {
  const guardada = await caches.match(PAGINA);
  if (!guardada) return fetch(pedido);
  // Internet ruim: não deixa o operador esperando mais que 5 segundos.
  const espera = new Promise((ok) => setTimeout(() => ok(guardada), 5000));
  return Promise.race([fetch(pedido).then((r) => (r.status >= 500 ? guardada : r)).catch(() => guardada), espera]);
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (e.request.mode === "navigate" && url.origin === self.location.origin && url.pathname === PAGINA) {
    e.respondWith(abrirPagina(e.request));
  } else if (estatico(url)) {
    e.respondWith(caches.match(e.request).then((r) => r ?? fetch(e.request)));
  }
});

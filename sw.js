// ============================================================
// S.txt — Service Worker
// ============================================================
// Objetivo: app instalável e 100% funcional offline. Não há
// backend nem sincronização — isto aqui só serve os arquivos
// estáticos a partir do cache local do dispositivo.
//
// Estratégia: cache-first para os arquivos do app (eles só mudam
// quando o app é atualizado, e aí o CACHE_NAME abaixo muda junto).
// Pra fontes do Google Fonts (cross-origin), stale-while-revalidate:
// serve do cache na hora, e atualiza em segundo plano se houver rede.
//
// IMPORTANTE: sempre que os arquivos do app forem alterados e
// reimplantados, incrementar o número da versão abaixo. Isso força
// os dispositivos já instalados a baixar a versão nova.
// ============================================================

const CACHE_VERSION = 'v27';
const CACHE_NAME = `stxt-${CACHE_VERSION}`;

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './styles.css',
  './terminal.css',
  './calendar.css',
  './parser.js',
  './occurrences.js',
  './edit-commands.js',
  './store-indexeddb.js',
  './app.js',
  './ui-common.js',
  './ui-principal.js',
  './ui-calendar.js',
  './ui-hoje.js',
  './ui-prioridades.js',
  './main.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;

  if (isSameOrigin) {
    // App shell: cache-first (offline sempre funciona; rede só se faltar algo no cache).
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req)
          .then((res) => {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            return res;
          })
          .catch(() => cached);
      })
    );
  } else {
    // Recursos externos (ex: Google Fonts): stale-while-revalidate.
    event.respondWith(
      caches.match(req).then((cached) => {
        const fetchPromise = fetch(req)
          .then((res) => {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            return res;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    );
  }
});

/* Reymero 3D - Service Worker
   Guarda en caché el catálogo estático (JS/CSS/fuentes) y las imágenes de los
   productos para que una visita repetida no vuelva a descargar lo mismo.
   Los datos de Supabase (productos, precios, stock) SIEMPRE se piden a la red. */

const VERSION = "reymero-v1";
const STATIC_CACHE = VERSION + "-static";
const MEDIA_CACHE = VERSION + "-media";
const PAGE_CACHE = VERSION + "-pages";
const MAX_MEDIA_ENTRIES = 180;
const SUPABASE_HOST = "ylpgluuwxegcmubgqvls.supabase.co";

const PRECACHE = [
  "./sw-register.js",
  "./config.js",
  "./offline-store.js?v=3",
  "./cart.js",
  "./cart-ui.js",
  "./customer.js",
  "./checkout.js",
  "./order.js",
  "./share.js",
  "./jspdf.umd.min.js",
  "./receipt.js",
  "./logo.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(STATIC_CACHE);
    await Promise.all(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: "reload" }));
        if (res && res.ok) await cache.put(url, res);
      } catch (e) { /* si un archivo falta, seguimos igual */ }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keep = new Set([STATIC_CACHE, MEDIA_CACHE, PAGE_CACHE]);
    const names = await caches.keys();
    await Promise.all(names.map((name) => keep.has(name) ? null : caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // API de Supabase (catálogo, auth, RPC): nunca cachear, datos siempre frescos.
  // Las imágenes públicas de Storage sí se cachean como imágenes.
  if (url.hostname === SUPABASE_HOST && !url.pathname.includes("/storage/v1/object/public/")) {
    return;
  }

  // Navegación / HTML: red primero con revalidación (ETag) y respaldo offline.
  if (req.mode === "navigate" || req.destination === "document") {
    event.respondWith(networkFirstPage(event));
    return;
  }

  // Imágenes, videos y fuentes: caché primero (incluye fotos de Supabase/ MakerWorld).
  if (req.destination === "image" || req.destination === "video" || req.destination === "font") {
    event.respondWith(cacheFirstMedia(event));
    return;
  }

  // JS y CSS: sirve lo cacheado al instante y actualiza en segundo plano.
  if (req.destination === "script" || req.destination === "style") {
    event.respondWith(staleWhileRevalidate(event, STATIC_CACHE));
    return;
  }
});

async function networkFirstPage(event) {
  const req = event.request;
  const cache = await caches.open(PAGE_CACHE);
  try {
    const res = await fetch(req, { cache: "no-cache" });
    if (res && res.ok) {
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  } catch (e) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    const fallback = await cache.match("./", { ignoreSearch: true })
      || await cache.match("./tienda.html", { ignoreSearch: true });
    return fallback || new Response("Sin conexión", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
}

async function cacheFirstMedia(event) {
  const req = event.request;
  const cache = await caches.open(MEDIA_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;

  try {
    const res = await fetch(req);
    if (res && (res.ok || res.type === "opaque")) {
      event.waitUntil((async () => {
        try { await cache.put(req, res.clone()); } catch (e) {}
        try { await trimCache(MEDIA_CACHE, MAX_MEDIA_ENTRIES); } catch (e) {}
      })());
    }
    return res;
  } catch (e) {
    return hit || new Response("", { status: 504 });
  }
}

async function staleWhileRevalidate(event, cacheName) {
  const req = event.request;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);

  const network = fetch(req).then((res) => {
    if (res && (res.ok || res.type === "opaque")) {
      cache.put(req, res.clone()).catch(() => {});
    }
    return res;
  }).catch(() => null);

  event.waitUntil(network.then(() => {}).catch(() => {}));
  if (cached) return cached;

  const res = await network;
  return res || new Response("", { status: 504 });
}

async function trimCache(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  if (keys.length <= max) return;
  const excess = keys.length - max;
  for (let i = 0; i < excess; i++) {
    await cache.delete(keys[i]);
  }
}

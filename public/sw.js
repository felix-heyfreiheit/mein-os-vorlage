// Service Worker von Mein OS: Push-Benachrichtigungen und Offline-Betrieb.
// Programmdateien kommen aus dem Cache, Seiten erst aus dem Netz und ohne Netz aus dem Cache.
// Änderungen ohne Netz sammelt die Seite selbst (src/lib/offline), nicht der Service Worker.
const VERSION = "v3";
const OFFLINE = "/offline.html";
const STATIC = "fos-static-" + VERSION;
const PAGES = "fos-pages-" + VERSION;
const NET_TIMEOUT = 2500;
const STATIC_MAX = 600;

// Diese Pfade nie aus dem Cache: Anmeldung, Schnittstellen, Connector
const NEVER = [/^\/api\//, /^\/anmelden/, /^\/oauth/, /^\/mcp/, /^\/\.well-known\//, /^\/sw\.js$/];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC && k !== PAGES).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Bilder aus public (Porträt, Logos): sofort aus dem Cache, im Hintergrund auffrischen
function isImage(url) {
  return !url.pathname.startsWith("/_next/") && /\.(png|jpe?g|webp|svg|gif|ico)$/i.test(url.pathname);
}

async function staleWhileRevalidate(event) {
  const c = await caches.open(STATIC);
  const hit = await c.match(event.request);
  const fresh = fetch(event.request).then(async (res) => {
    if (res.ok && res.type === "basic") await c.put(event.request, res.clone());
    return res;
  });
  if (hit) {
    event.waitUntil(fresh.catch(() => {}));
    return hit;
  }
  return fresh;
}

function isStatic(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/pwa-icon/") ||
    /^\/(icon|apple-icon)[^/]*\.png$/.test(url.pathname) ||
    url.pathname === "/manifest.webmanifest"
  );
}

// Seiten-Cache-Schlüssel: Adresse ohne Anker
function pageKey(url) {
  const u = new URL(url);
  u.hash = "";
  return u.href;
}

function cacheable(res) {
  return (
    res && res.ok && res.status === 200 && !res.redirected && res.type === "basic" &&
    (res.headers.get("content-type") || "").includes("text/html")
  );
}

async function trimStatic() {
  const c = await caches.open(STATIC);
  const keys = await c.keys();
  if (keys.length <= STATIC_MAX) return;
  await Promise.all(keys.slice(0, keys.length - STATIC_MAX).filter((k) => !k.url.endsWith(OFFLINE)).map((k) => c.delete(k)));
}

async function staticFirst(request) {
  const c = await caches.open(STATIC);
  const hit = await c.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === "basic") {
    await c.put(request, res.clone());
    void trimStatic();
  }
  return res;
}

// Programmdateien, auf die eine Seite verweist, gleich mit speichern (damit sie offline vollständig lädt)
async function cacheAssetsOf(html) {
  const urls = new Set();
  // Pfade stehen als <script src> und in den eingebetteten Seitendaten (dort ohne /_next/ davor)
  for (const m of html.matchAll(/(?:\/_next\/)?(static\/(?:chunks|css|media)\/[^"'\s\\]+?\.(?:js|css|woff2?))/g)) urls.add("/_next/" + m[1]);
  for (const m of html.matchAll(/src="(\/[^"/][^"]*\.(?:png|jpe?g|webp|svg))"/g)) urls.add(m[1]);
  const c = await caches.open(STATIC);
  await Promise.all(
    [...urls].map(async (u) => {
      if (await c.match(u)) return;
      try {
        const res = await fetch(u);
        if (res.ok) await c.put(u, res);
      } catch {}
    }),
  );
}

// Speichert die Seite samt Programmdateien und gibt das HTML zurück (leer, wenn nicht speicherbar)
async function savePage(key, res) {
  if (!cacheable(res)) return "";
  const c = await caches.open(PAGES);
  await c.put(key, res.clone());
  const html = await res.text();
  await cacheAssetsOf(html);
  return html;
}

// Unterseiten, denen das Vorwärmen über Links folgt
const DETAIL = /href="(\/projekte\/\d+|\/youtube\/\d+|\/notizen\?n=\d+|\/einstellungen\/[a-z-]+|\/rueckblicke\/[\w-]+)"/g;
const DETAIL_MAX = 120;
const DETAIL_FRESH = 2 * 60 * 60 * 1000;

async function warmOne(path) {
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin || NEVER.some((r) => r.test(url.pathname))) return "";
  try {
    const res = await fetch(url.href, { credentials: "same-origin", headers: { Accept: "text/html" } });
    return await savePage(pageKey(url.href), res);
  } catch {
    return "";
  }
}

// Höchstens vier Seiten gleichzeitig, damit der Server nicht auf einmal überrollt wird
async function inBatches(list, fn, size = 4) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(...(await Promise.all(list.slice(i, i + size).map(fn))));
  return out;
}

async function warm(paths) {
  const top = paths.slice(0, 30);
  const htmls = await inBatches(top, warmOne);
  const found = new Set();
  for (const html of htmls) for (const m of html.matchAll(DETAIL)) if (!top.includes(m[1])) found.add(m[1]);
  // Unterseiten nur, wenn noch nicht gespeichert oder älter als zwei Stunden (die besuchten frischt der Seitenaufruf auf)
  const c = await caches.open(PAGES);
  const stale = [];
  for (const path of [...found].slice(0, DETAIL_MAX)) {
    const hit = await c.match(pageKey(new URL(path, self.location.origin).href));
    const age = hit ? Date.now() - Date.parse(hit.headers.get("date") || "0") : Infinity;
    if (!(age < DETAIL_FRESH)) stale.push(path);
  }
  await inBatches(stale, warmOne);
}

async function cachedPage(url) {
  const c = await caches.open(PAGES);
  return (await c.match(pageKey(url))) || (await c.match(pageKey(url), { ignoreSearch: true }));
}

async function pageNetworkFirst(event) {
  const key = pageKey(event.request.url);
  const network = fetch(event.request);
  // Antwort im Hintergrund speichern (Kopie, bevor der Browser den Inhalt liest)
  event.waitUntil(network.then((res) => savePage(key, res.clone())).catch(() => {}));
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NET_TIMEOUT));
  try {
    // Langsames Netz: nach kurzer Zeit den gespeicherten Stand zeigen, falls vorhanden
    const first = await Promise.race([network, timeout]);
    if (first) return first;
    const cached = await cachedPage(event.request.url);
    return cached || (await network);
  } catch {
    const cached = await cachedPage(event.request.url);
    if (cached) return cached;
    return (await caches.match(OFFLINE)) || Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Abmelden: gespeicherte Seiten sofort vergessen
  if (req.method === "POST" && url.pathname === "/api/auth/logout") {
    event.waitUntil(caches.delete(PAGES));
    return;
  }
  if (req.method !== "GET") return;
  if (NEVER.some((r) => r.test(url.pathname))) return;

  if (isStatic(url)) {
    event.respondWith(staticFirst(req).catch(() => caches.match(req).then((r) => r || Response.error())));
    return;
  }
  if (isImage(url)) {
    event.respondWith(staleWhileRevalidate(event).catch(() => Response.error()));
    return;
  }
  if (req.mode === "navigate") event.respondWith(pageNetworkFirst(event));
  // RSC-Abrufe bei Klicks laufen direkt ans Netz. Ohne Netz fällt Next auf einen normalen
  // Seitenaufruf zurück, und den beantwortet oben der Seiten-Cache.
});

// Die Seite bittet um Vorwärmen (Hauptseiten im Hintergrund laden) oder Leeren
self.addEventListener("message", (event) => {
  const data = event.data || {};
  if (data.type === "warm" && Array.isArray(data.urls)) {
    event.waitUntil(warm(data.urls));
  } else if (data.type === "clear") {
    event.waitUntil(caches.delete(PAGES));
  }
});

self.addEventListener("push", (event) => {
  let data = { title: "Mein OS", body: "", url: "/", tag: "mein-os" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      tag: data.tag,
      icon: "/pwa-icon/192.png",
      badge: "/pwa-icon/badge.png",
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  // Fremde Ziele (etwa ein Gmail-Thread aus einer Routine) im Browser öffnen, nicht im OS-Fenster
  if (!url.startsWith(self.location.origin)) {
    event.waitUntil(self.clients.openWindow(url));
    return;
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.location.origin) && "focus" in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});

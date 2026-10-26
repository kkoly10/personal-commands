const CACHE = 'pc-workspace-shell-ee9a3dddca5ed04223ae';
const RELEASE = '7a81103c11656e78fa4e';
const ASSETS = ['/app/', '/app/index.html', '/app/styles.css', '/app/app.mjs', '/app/model.mjs', '/app/flows.mjs', '/app/manifest.webmanifest', '/app/assets/theme.css', '/app/assets/logo.svg', '/app/assets/logo-dark.svg', '/app/assets/mark.svg', '/app/assets/icon-192.png', '/app/assets/icon-512.png', '/app/assets/icon-180.png', ...['app.mjs','model.mjs','flows.mjs','styles.css'].map(name => '/app/releases/' + RELEASE + '/' + name), ...['layout-dashboard','laptop','monitor','folder','square-terminal','workflow','activity','plug','grid-2x2','refresh-cw','plus','arrow-right','arrow-up-right','chevron-right','check','search','download','sun','moon','menu','file-text','globe','x','log-out','circle-help','wifi-off','copy','hard-drive','code-xml','scan-text','app-window','bell','chevron-down','play','clock-3'].map(name => '/app/assets/icons/' + name + '.svg')];
const allowed = new Set(ASSETS);
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS))));
self.addEventListener('activate', event => event.waitUntil(Promise.all([caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('pc-workspace-shell-') && k !== CACHE).map(k => caches.delete(k)))), self.clients.claim()])));
self.addEventListener('fetch', event => {
  const {request} = event, url = new URL(request.url);
  // This one credential-free online entry also escapes the old key-era
  // worker's query exclusion. Its modules use immutable release paths. Other
  // query strings, callback tokens and API responses remain unintercepted.
  if (request.method === 'GET' && url.origin === self.location.origin && url.pathname === '/app/' && url.search === '?app=1' && request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(() => caches.open(CACHE).then(async cache => await cache.match('/app/') ?? Response.error())));
    return;
  }
  // No API, private data, arbitrary downloads or deferred writes enter a cache.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search || !allowed.has(url.pathname)) return;
  // A worker owns one complete, content-versioned shell. Do not mix new server
  // modules into an older offline cohort or replace a shell during an action.
  event.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(url.pathname); if (cached) return cached;
    try { return await fetch(request); }
    catch { return request.mode === 'navigate' ? await cache.match('/app/') ?? Response.error() : Response.error(); }
  }));
});

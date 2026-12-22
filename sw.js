importScripts('./version.js');
const CACHE='prioritaeten-shell-'+globalThis.PF_VERSION;
const ASSETS=['./','./index.html','./style.css','./app.mjs','./version.js','./logic.mjs','./store.mjs','./api.mjs','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const scope=self.registration.scope;
const known=new Set(ASSETS.map(path=>new URL(path,scope).href));
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(path=>new Request(path,{cache:'reload'})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('prioritaeten-shell-') && key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim()));
});
self.addEventListener('fetch',event=>{
  if (event.request.method!=='GET') return;
  const url=new URL(event.request.url);
  if (!event.request.url.startsWith(scope)) return;
  if (event.request.mode==='navigate' && (url.pathname===new URL(scope).pathname || url.pathname===new URL('index.html',scope).pathname)) {
    event.respondWith(caches.open(CACHE).then(cache=>cache.match(new URL('./',scope)).then(cached=>cached || fetch(event.request))));
  } else if (known.has(url.href)) {
    event.respondWith(caches.open(CACHE).then(cache=>cache.match(event.request).then(cached=>cached || fetch(event.request))));
  }
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil(self.clients.matchAll({type:'window'}).then(clients=>{
    const current=clients.find(client=>client.url.startsWith(scope));
    return current ? current.focus() : self.clients.openWindow(scope);
  }));
});

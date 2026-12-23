const nameOfCache='ql-pages-fec11ab36b479983';
const assets=["./", "./favicon.svg", "./index.html", "./app.js", "./formatter.js", "./editor-tools.js", "./codemirror.js", "./codemirror.css", "./sql.js", "./style.css", "./runner.js", "./mysql-compat.js", "./sql-wasm.js", "./sql-wasm.wasm", "./problems.json"];
self.addEventListener('install',e=>e.waitUntil((async()=>{
 const cache=await caches.open(nameOfCache);
 await cache.addAll(assets.map(x=>new Request(new URL(x,self.location.href),{cache:'reload'})));
 await self.skipWaiting();
})()));
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const key of await caches.keys())if(key.startsWith('ql-pages-')&&key!==nameOfCache)await caches.delete(key);
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const req=e.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==self.location.origin)return;
 e.respondWith((async()=>{
  const cache=await caches.open(nameOfCache);
  return (await cache.match(req,{ignoreSearch:true}))||fetch(req);
 })());
});

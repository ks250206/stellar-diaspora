// Each release caches only its own, content-addressed application bundle.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
const assets = (await readdir("dist/assets")).map((n) => "./assets/" + n);
const version = createHash("sha256")
  .update(assets.join(",") + (await readFile("dist/index.html", "utf8")))
  .digest("hex")
  .slice(0, 16);
await writeFile(
  "dist/sw.js",
  `const cacheName='stellar-diaspora-${version}';
self.addEventListener('install',e=>{e.waitUntil(caches.open(cacheName).then(c=>c.addAll(${JSON.stringify(["./", "./index.html", "./mark.svg", ...assets])})))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('stellar-diaspora-')&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{if(e.request.method==='GET'&&e.request.url.startsWith(self.registration.scope))e.respondWith(caches.open(cacheName).then(async c=>(await c.match(e.request,{ignoreVary:true}))||(e.request.mode==='navigate'&&await c.match('./index.html'))||fetch(e.request)))});
`,
);

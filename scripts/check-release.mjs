// Dependency-free repository preflight; no connection to Firebase.
import assert from "node:assert/strict";
import {readFile,readdir,access} from "node:fs/promises";
import {resolve,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {spawnSync} from "node:child_process";
const root=fileURLToPath(new URL("../",import.meta.url)),read=p=>readFile(resolve(root,p),"utf8");
const rc=JSON.parse(await read(".firebaserc")),firebase=JSON.parse(await read("firebase.json")),index=JSON.parse(await read("firestore.indexes.json")),func=JSON.parse(await read("functions/package.json"));
assert.equal(rc.projects.default,"lumen-network-cb42e");
assert.equal(firebase.firestore.rules,"firestore.rules");assert.equal(firebase.firestore.indexes,"firestore.indexes.json");
assert.equal(firebase.functions.source,"functions");assert.equal(firebase.functions.runtime,"nodejs22");assert.equal(func.engines.node,"22");
assert.ok(!firebase.hosting&&!firebase.storage,"GitHub Pages; no Firebase Hosting or Storage deploy");
assert.ok(firebase.emulators.auth.host==="127.0.0.1"&&firebase.emulators.firestore.host==="127.0.0.1"&&firebase.emulators.functions.host==="127.0.0.1");
const config=await read("docs/assets/firebase-app.mjs");assert.ok(config.includes('projectId: "lumen-network-cb42e"'));
const rules=await read("firestore.rules");assert.ok(rules.includes("match /{document=**}")&&rules.includes("allow read, write: if false;"));
assert.equal((rules.match(/allow create, update, delete: if false;/g)||[]).length,2);
assert.ok(!/allow[^;]+:\s*(true|if\s+true)\s*;/.test(rules),"No public direct grant");
const exports=new Set([...((await read("functions/index.mjs")).matchAll(/export const (network\w+)\s*=/g))].map(m=>m[1]));
assert.equal(exports.size,16);
const callables=new Set();
async function walk(path){
 const d=await readdir(path,{withFileTypes:true}),files=[];
 for(const e of d){if(e.name==="node_modules"||e.name.startsWith("."))continue;const p=resolve(path,e.name);if(e.isDirectory())files.push(...await walk(p));else files.push(p);}
 return files;
}
const sources=(await Promise.all(["docs","functions","tests","scripts"].map(p=>walk(resolve(root,p))))).flat().filter(p=>p.endsWith(".mjs"));
for(const p of sources){
 const check=spawnSync(process.execPath,["--check",p],{encoding:"utf8"});assert.equal(check.status,0,check.stderr||p);
 const text=await readFile(p,"utf8");
 if(p.includes(resolve(root,"docs/assets"))){
  for(const m of text.matchAll(/httpsCallable\([^,]+,\s*"(network\w+)"\)/g))callables.add(m[1]);
  for(const m of text.matchAll(/(?:from\s+|import\s*\(\s*)["'](\.\.?\/[^"']+)["']/g))await access(resolve(dirname(p),m[1]));
  for(const m of text.matchAll(/https:\/\/www\.gstatic\.com\/firebasejs\/([^/]+)\//g))assert.equal(m[1],"13.5.1","Mixed client SDK versions");
 }
}
assert.deepEqual([...callables].sort(),[...exports].sort(),"Callable frontend and backend names must match");
for(const html of ["index.html","portal.html"]){
 const t=await read("docs/"+html);
 assert.ok(t.includes('http-equiv="Content-Security-Policy"')&&t.includes("object-src 'none'")&&t.includes("base-uri 'self'"));
 assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(t),"No inline script; CSP restricts executable sources");
 for(const m of t.matchAll(/(?:src|href)=["'](\.\/[^"']+)["']/g))await access(resolve(root,"docs",m[1]));
 assert.ok(t.includes('content="no-referrer"'));
}
assert.deepEqual(index.indexes,[],"Single equality/array-contains filter plus default document-ID order uses automatic indexes");
const exempt=new Set(index.fieldOverrides.map(e=>e.fieldPath));
for(const p of ["districtId","status","role","name","createdBy","localAccessKeys","reviewChapterId","shared","sharedChapterId","originKey","published","chapterId","initiativeId","committees"]){
 // 'shared' is a nested map in networkDocuments, not the boolean in networkRequests.
 if(p==="shared")continue;assert.ok(!exempt.has(p),"An indexed query field was exempted: "+p);
}
console.log("Release preflight passed: "+sources.length+" JavaScript files, "+exports.size+" matching callables, project/rules/indexes and public/portal assets.");
console.log("This is a repository check, not a Firebase Rules compilation or production connectivity test.");

// Optional local browser smoke test. Requires Playwright and a Chromium binary;
// it intercepts all Firebase imports and uses the real document service with
// in-memory data. No production Firebase requests, invitations or records.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve,extname } from "node:path";
import { createRequire } from "node:module";
import { MemoryDB } from "./memory-db.mjs";
import { createDocumentService } from "../functions/documents-service.mjs";
import { createActionService } from "../functions/actions-service.mjs";
const require=createRequire(import.meta.url),{chromium}=require("playwright");
const root=fileURLToPath(new URL("../docs/",import.meta.url));
const db=new MemoryDB();
const deps={db,FieldPath:{documentId:()=>"_id"},FieldValue:{serverTimestamp:()=>({toDate:()=>new Date("2026-12-29T12:00:00Z")})}};
const service=createDocumentService(deps),actions=createActionService(deps);
const faculty={role:"faculty_representative",scopeType:"chapter",scopeId:"c1",scopeLabel:"Example High School",status:"active"};
const dr={role:"district_representative",scopeType:"district",scopeId:"d1",scopeLabel:"Example district",status:"active"};
for(const [uid,a] of [["faculty",faculty],["dr",dr]]){
 db.rows.set("networkAccounts/"+uid,{status:"active",displayName:uid});
 db.rows.set("networkAccounts/"+uid+"/appointments/"+uid,a);
}
db.rows.set("networkChapters/c1",{name:"Example High School",districtId:"d1",status:"active",version:1});
db.rows.set("networkChapters/c1/leadership/faculty_representative",{uid:"faculty",status:"active"});
db.rows.set("networkDistricts/d1",{name:"Example district",representativeUid:"dr",status:"active"});
const MIME={".html":"text/html",".mjs":"text/javascript",".css":"text/css",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,"."+ (new URL(req.url,"http://localhost").pathname==="/"?"/index.html":new URL(req.url,"http://localhost").pathname));
  if(!path.startsWith(root))throw Error("Outside root");
  const body=await readFile(path);res.writeHead(200,{"Content-Type":MIME[extname(path)]||"application/octet-stream"});res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));
const origin="http://127.0.0.1:"+server.address().port;
let browser;
const errors=[];
const mockAuth=`
const user={uid:globalThis.__mockUid,email:globalThis.__mockUid+"@example.test",emailVerified:true,displayName:globalThis.__mockUid};
const auth={currentUser:user};
export const getAuth=()=>auth;
export function onAuthStateChanged(auth,cb){queueMicrotask(()=>cb(auth.currentUser));return ()=>{}}
export const browserSessionPersistence={};export const setPersistence=async()=>{};
export const signInWithEmailAndPassword=async()=>{},sendPasswordResetEmail=async()=>{},sendEmailVerification=async()=>{},signOut=async()=>{},reload=async()=>{},getIdToken=async()=>{};
`;
const mockFirestore=`
export const getFirestore=()=>({});
export const doc=(db,...p)=>p.join("/");
export const collection=(db,...p)=>p.join("/");
export async function getDocFromServer(path){const data=await globalThis.__mockGet(path,false);return {exists:()=>!!data,data:()=>data}}
export async function getDocsFromServer(path){const list=await globalThis.__mockGet(path,true);return {docs:list.map(r=>({id:r.id,data:()=>r.data}))}}
`;
const mockFunctions=`
export const getFunctions=()=>({});
export const httpsCallable=(func,name)=>async data=>{const r=await globalThis.__mockCall(name,data);if(!r.ok)throw Object.assign(new Error(r.message),{code:"functions/"+r.code});return {data:r.data}}
`;
async function page(uid,width=1280,height=800){
 const context=await browser.newContext({viewport:{width,height}});
 await context.addInitScript(id=>{globalThis.__mockUid=id;},uid);
 const page=await context.newPage();
 page.on("pageerror",e=>errors.push(e.message));
 await page.exposeFunction("__mockGet",(path,list)=>list?[...db.rows].filter(([k])=>k.startsWith(path+"/")&&k.split("/").length===path.split("/").length+1).map(([k,v])=>({id:k.split("/").at(-1),data:v})):db.rows.get(path)||null);
 await page.exposeFunction("__mockCall",async(name,data)=>{
  const req={auth:{uid,token:{email_verified:true}},data};
  try{
   if(name==="networkDocuments")return {ok:true,data:await service.readDocuments(req)};
   if(name==="networkManageDocuments")return {ok:true,data:await service.writeDocuments(req)};
   if(name==="networkManageActions")return {ok:true,data:await actions.writeActions(req)};
   if(name==="networkDirectory")return {ok:true,data:{items:[{id:"c1",name:"Example High School",districtId:"d1"}],nextCursor:null}};
   throw new Error("Unexpected mock function "+name);
  }catch(e){return {ok:false,code:e.code||"internal",message:e.message};}
 });
 await context.route("**/*",async route=>{
  const url=route.request().url();
  if(url.startsWith(origin+"/"))return route.continue();
  if(!url.startsWith("https://www.gstatic.com/firebasejs/"))return route.abort();
  const body=url.endsWith("firebase-app.js")?"export const initializeApp=()=>({});":url.endsWith("firebase-auth.js")?mockAuth:url.endsWith("firebase-firestore.js")?mockFirestore:url.endsWith("firebase-functions.js")?mockFunctions:"";
  await route.fulfill({status:200,contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":"*"},body});
 });
 await page.goto(origin+"/portal.html");
 await page.locator("#document-nav").waitFor({state:"visible"});
 await page.locator("#document-nav").click();
 return page;
}
const detail=p=>p.locator("#document-dialog");
const action=(p,text)=>p.getByRole("button",{name:text,exact:true}).click();
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const local=await page("faculty");
 await action(local,"Add document");
 await detail(local).locator("[name=visibility]").selectOption("reviewable");
 await detail(local).locator("[name=title]").fill("Example bylaws");
 await detail(local).locator("[name=url]").fill("https://docs.google.com/document/d/example/edit");
 await detail(local).locator("[name=documentDate]").fill("2026-12-29");
 await detail(local).locator("[name=note]").fill("A redacted document for review.");
 await action(local,"Save draft");
 await detail(local).getByRole("button",{name:"Submit for review"}).waitFor();
 assert.equal(await detail(local).getByRole("link",{name:"Open online document"}).getAttribute("href"),"https://docs.google.com/document/d/example/edit");
 await action(local,"Submit for review");
 await detail(local).locator("[name=confirm]").check();
 await action(local,"Submit revision");
 await detail(local).getByRole("button",{name:"Withdraw submission"}).waitFor();
 await action(local,"Close");
 const remote=await page("dr",390,844);
 await remote.getByRole("button",{name:"Example bylaws"}).waitFor();
 await action(remote,"Review");
 await action(remote,"Request corrections");
 await detail(remote).locator("[name=note]").fill("Clarify officer responsibilities.");
 await action(remote,"Send correction request");
 await remote.getByText("Correction request recorded.").waitFor();
 await action(local,"Refresh");
 await action(local,"Example bylaws");
 await detail(local).getByText("Clarify officer responsibilities.",{exact:true}).waitFor();
 await action(local,"New revision");
 await detail(local).locator("[name=title]").fill("Example bylaws revised");
 await detail(local).locator("[name=url]").fill("https://docs.google.com/document/d/example2/edit");
 await action(local,"Save revision");
 await detail(local).getByRole("button",{name:"Submit for review"}).waitFor();
 await action(local,"Submit for review");await detail(local).locator("[name=confirm]").check();await action(local,"Submit revision");
 await detail(local).getByRole("button",{name:"Withdraw submission"}).waitFor();
 await action(local,"Close");
 await action(remote,"Refresh");await action(remote,"Example bylaws revised");await action(remote,"Mark reviewed");
 await detail(remote).getByRole("button",{name:"Mark reviewed"}).click();
 await remote.getByText("Review recorded.",{exact:true}).waitFor();
 await action(local,"Refresh");await action(local,"Add document");
 await detail(local).locator("[name=category]").selectOption("membership_records");
 assert.deepEqual(await detail(local).locator("[name=visibility] option").allTextContents(),["Chapter only"]);
 await detail(local).locator("[name=title]").fill("Private membership file");
 await detail(local).locator("[name=url]").fill("https://docs.google.com/document/d/privatesample/edit");
 await action(local,"Save draft");
 await detail(local).getByRole("button",{name:"New revision"}).waitFor();
 assert.equal(await detail(local).getByRole("button",{name:"Submit for review"}).count(),0);
 await action(local,"Close");
 await action(remote,"Chapter records");await remote.locator("#document-chapter").waitFor();await remote.locator("#document-chapter").selectOption("c1");
 await remote.getByRole("button",{name:"Example bylaws revised"}).waitFor();
 assert.equal(await remote.getByText("Private membership file",{exact:true}).count(),0);
 assert.equal(await remote.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.deepEqual(errors,[]);
 if(process.env.DOC_SMOKE_SCREENSHOT){await local.screenshot({path:process.env.DOC_SMOKE_SCREENSHOT+"-desktop.png",fullPage:true});await remote.screenshot({path:process.env.DOC_SMOKE_SCREENSHOT+"-mobile.png",fullPage:true});}
 console.log("Document Center desktop and mobile browser smoke test passed (mock Firebase only).");
}finally{await browser?.close();await new Promise(r=>server.close(r));}

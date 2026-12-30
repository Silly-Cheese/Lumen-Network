// Optional local browser smoke test. Requires Playwright and a Chromium binary;
// it intercepts all Firebase imports and uses the real Action Center service with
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
const admin={role:"executive_admin",scopeType:"network",scopeId:"network",scopeLabel:"Network",status:"active"};
const member={role:"member",scopeType:"chapter",scopeId:"c1",scopeLabel:"Example High School",status:"active",memberId:"m1"};
for(const [uid,a] of [["faculty",faculty],["dr",dr],["admin",admin],["member",member]]){
 db.rows.set("networkAccounts/"+uid,{status:"active",displayName:uid});
 db.rows.set("networkAccounts/"+uid+"/appointments/"+uid,a);
}
db.rows.set("networkChapters/c1",{name:"Example High School",districtId:"d1",status:"active",version:1});
db.rows.set("networkChapters/c1/leadership/faculty_representative",{uid:"faculty",status:"active"});
db.rows.set("networkChapters/c1/members/m1",{status:"active",linkedUid:"member"});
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
   if(name==="networkActions")return {ok:true,data:await actions.readActions(req)};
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
 await page.locator("#portal").waitFor({state:"visible"});
 if(uid==="member")await page.locator('.nav-item[data-page="announcements"]').click();
 else await page.locator("#action-nav").click();
 return page;
}

const dialog=p=>p.locator("#action-dialog");
const click=(p,name)=>p.getByRole("button",{name,exact:true}).click();
const clickDialog=(p,name)=>dialog(p).getByRole("button",{name,exact:true}).click();
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const school=await page("faculty");
 await click(school,"New request");
 await dialog(school).locator("[name=title]").fill("Example service request");
 await dialog(school).locator("[name=description]").fill("Help with supplies for a project.");
 await click(school,"Save draft");
 await dialog(school).getByRole("button",{name:"Submit request",exact:true}).waitFor();
 await click(school,"Submit request");
 await dialog(school).locator("[name=confirm]").check();
 await click(school,"Submit request");
 await dialog(school).getByRole("button",{name:"Reply",exact:true}).waitFor();
 await click(school,"Close");
 const district=await page("dr",390,844);
 await click(district,"Example service request");
 await click(district,"Claim request");
 await click(district,"Assign to me");
 await dialog(district).getByRole("button",{name:"Escalate to Network"}).waitFor();
 await click(district,"Escalate to Network");
 await dialog(district).locator("[name=note]").fill("Needs assistance at the Network level.");
 await click(district,"Escalate");
 await dialog(district).getByText("Network leadership",{exact:true}).waitFor();
 await click(district,"Close");
 const central=await page("admin");
 await click(central,"Example service request");
 await click(central,"Update status");
 await dialog(central).locator("[name=status]").selectOption("resolved");
 await dialog(central).locator("[name=note]").fill("Supplies confirmed.");
 await click(central,"Update status");
 await dialog(central).getByRole("button",{name:"Reopen request"}).waitFor();
 await click(central,"Close");
 await school.locator('.nav-item[data-page="notifications"]').click();
 await school.getByRole("button",{name:"Example service request"}).waitFor();
 await click(school,"Open");
 await dialog(school).getByText("Supplies confirmed.",{exact:true}).waitFor();
 await click(school,"Close");
 await central.locator('.nav-item[data-page="announcements"]').click();
 await click(central,"Publish announcement");
 await dialog(central).locator("[name=audienceType]").selectOption("chapter");
 await dialog(central).locator("[name=audienceId]").selectOption("c1");
 await dialog(central).locator("[name=title]").fill("Chapter notice");
 await dialog(central).locator("[name=message]").fill("Service project resources are ready.");
 await dialog(central).locator("[name=confirm]").check();
 await clickDialog(central,"Publish announcement");
 await dialog(central).getByText("Service project resources are ready.",{exact:true}).waitFor();
 await click(central,"Close");
 const student=await page("member",390,844);
 assert.equal(await student.locator("#action-nav").isVisible(),false);
 await click(student,"Chapter notice");
 await dialog(student).getByText("Service project resources are ready.",{exact:true}).waitFor();
 await click(student,"Close");
 assert.equal(await student.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.deepEqual(errors,[]);
 console.log("Action Center desktop and mobile smoke test passed (mock Firebase only).");
}finally{await browser?.close();await new Promise(r=>server.close(r));}

// Optional local browser smoke test. Requires Playwright and a Chromium binary;
// it intercepts all Firebase imports and uses the real initiative and school finance services with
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
import {createInitiativeService} from "../functions/initiatives-service.mjs";
import {createFinanceService} from "../functions/finance-service.mjs";
const require=createRequire(import.meta.url),{chromium}=require("playwright");
const root=fileURLToPath(new URL("../docs/",import.meta.url));
const db=new MemoryDB();
const deps={db,FieldPath:{documentId:()=>"_id"},FieldValue:{serverTimestamp:()=>({toDate:()=>new Date("2026-12-29T12:00:00Z")})}};
const service=createDocumentService(deps),actions=createActionService(deps),programs=createInitiativeService(deps),financial=createFinanceService(deps);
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
   if(name==="networkInitiatives")return {ok:true,data:await programs.readInitiatives(req)};
   if(name==="networkManageInitiatives")return {ok:true,data:await programs.writeInitiatives(req)};
   if(name==="networkFinances")return {ok:true,data:await financial.readFinances(req)};
   if(name==="networkManageFinances")return {ok:true,data:await financial.writeFinances(req)};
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
 await page.locator('.nav-item[data-page="initiatives"]').click();
 return page;
}


const dialog=p=>p.locator("#program-dialog");
const click=(p,name)=>p.getByRole("button",{name,exact:true}).click();
const clickDialog=(p,name)=>dialog(p).getByRole("button",{name,exact:true}).click();
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const school=await page("faculty");
 await click(school,"New initiative");
 await dialog(school).locator("[name=title]").fill("School supplies initiative");
 await dialog(school).locator("[name=summary]").fill("Prepare school supply kits.");
 await click(school,"Save draft");
 await dialog(school).getByRole("button",{name:"Publish initiative",exact:true}).waitFor();
 await click(school,"Publish initiative");await dialog(school).locator("[name=confirm]").check();await click(school,"Publish initiative");
 await dialog(school).getByRole("button",{name:"Record activity",exact:true}).waitFor();
 await click(school,"Record activity");
 await dialog(school).locator("[name=title]").fill("Packing supplies");
 await dialog(school).locator("[name=date]").fill("2027-01-15");
 await dialog(school).locator("[name=volunteerParticipations]").fill("5");
 await dialog(school).locator("[name=serviceMinutes]").fill("180");
 await dialog(school).locator("[name=peopleServed]").fill("20");
 await click(school,"Record activity");
 await dialog(school).getByRole("button",{name:"View activity records"}).waitFor();
 await click(school,"View activity records");
 await dialog(school).getByText("Packing supplies",{exact:true}).waitFor();
 await click(school,"Back to initiative");await click(school,"Close");
 await school.locator('.nav-item[data-page="finance"]').click();
 await click(school,"Record transaction");
 await dialog(school).locator("[name=count]").fill("7");
 await dialog(school).locator("[name=description]").fill("Aggregate voluntary contributions");
 await dialog(school).locator("[name=date]").fill("2027-01-15");
 await clickDialog(school,"Record transaction");
 await dialog(school).getByText("$14.00",{exact:true}).waitFor();
 await click(school,"Close");
 await click(school,"Resource log");
 await click(school,"Record resource");
 await dialog(school).locator("[name=item]").fill("Supply kits");
 await dialog(school).locator("[name=quantity]").fill("20");
 await dialog(school).locator("[name=unit]").fill("kits");
 await dialog(school).locator("[name=date]").fill("2027-01-15");
 await clickDialog(school,"Record resource");
 await dialog(school).getByText("20 kits",{exact:true}).waitFor();
 await click(school,"Close");
 const central=await page("admin");
 assert.equal(await central.locator("#finance-nav").isVisible(),false);
 await central.locator('.nav-item[data-page="portfolio"]').click();
 await central.getByRole("button",{name:"Open portfolio",exact:true}).waitFor();
 await click(central,"Open portfolio");
 // The read-only portfolio title is rendered in a cell alongside its category.
 // Assert the actual initiative row (rather than exact combined cell text).
 const initiativeRow=central.getByRole("row").filter({has:central.getByRole("cell",{name:/^School supplies initiative\s*Community service$/})});
 await initiativeRow.waitFor({state:"visible"});
 assert.equal(await initiativeRow.count(),1);
 const portfolioCells=initiativeRow.getByRole("cell");
 assert.equal(await portfolioCells.nth(2).innerText(),"1");
 assert.equal(await portfolioCells.nth(3).innerText(),"3 h");
 assert.equal(await portfolioCells.nth(4).innerText(),"20");
 assert.equal(await central.getByText("Aggregate voluntary contributions",{exact:false}).count(),0);
 const member=await page("member",390,844);
 assert.equal(await member.locator("#finance-nav").isVisible(),false);
 await click(member,"School supplies initiative");
 assert.equal(await dialog(member).getByRole("button",{name:"Record activity"}).count(),0);
 await click(member,"Close");
 assert.equal(await member.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
 assert.deepEqual(errors,[]);
 console.log("Initiatives, portfolios and school finance browser smoke test passed (mock Firebase only).");
}finally{await browser?.close();await new Promise(r=>server.close(r));}

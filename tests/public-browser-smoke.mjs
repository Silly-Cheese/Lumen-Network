// Optional end-to-end browser smoke test. All Firebase imports are intercepted;
// it uses actual expansion/directory services over the in-memory Firestore stand-in.
// No requests are sent to the real Firebase project or reCAPTCHA.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {resolve,extname} from "node:path";
import {createRequire} from "node:module";
import {MemoryDB} from "./memory-db.mjs";
import {createPublicService} from "../functions/public-service.mjs";
import {createDirectoryService} from "../functions/service.mjs";
const {chromium}=createRequire(import.meta.url)("playwright");
const root=fileURLToPath(new URL("../docs/",import.meta.url)),db=new MemoryDB();
const deps={db,FieldPath:{documentId:()=>"_id"},FieldValue:{serverTimestamp:()=>({toDate:()=>new Date("2026-12-30T12:00:00Z")})},clock:()=>new Date("2026-12-30T12:00:00Z")};
const expansion=createPublicService(deps),directory=createDirectoryService(deps);
const fixtures={admin:{role:"executive_admin",scopeType:"network",scopeId:"network",scopeLabel:"Network",status:"active"},dr:{role:"district_representative",scopeType:"district",scopeId:"d1",scopeLabel:"Example district",status:"active"},faculty:{role:"faculty_representative",scopeType:"chapter",scopeId:"c1",scopeLabel:"Example High School",status:"active"},student:{role:"student_representative",scopeType:"chapter",scopeId:"c1",scopeLabel:"Example High School",status:"active"}};
for(const [uid,a] of Object.entries(fixtures)){db.rows.set("networkAccounts/"+uid,{status:"active",displayName:uid});db.rows.set("networkAccounts/"+uid+"/appointments/"+uid,a);}
db.rows.set("networkDistricts/d1",{name:"Example district",status:"active",representativeUid:"dr",version:1});
db.rows.set("networkChapters/c1",{name:"Example High School",city:"Tulsa",region:"Oklahoma",country:"United States",districtId:"d1",status:"active",version:1});
db.rows.set("networkChapters/c1/leadership/faculty_representative",{status:"active",uid:"faculty"});
db.rows.set("networkChapters/c1/leadership/student_representative",{status:"active",uid:"student"});
db.rows.set("networkChapterImpact/c1",{activities:4,serviceMinutes:600,timeRecorded:4,peopleServed:12,volunteerParticipations:7});
db.rows.set("networkChapters/c1/members/m1",{name:"PRIVATE STUDENT",status:"active"});
const mime={".html":"text/html",".mjs":"text/javascript",".css":"text/css",".svg":"image/svg+xml"};
const server=createServer(async(req,res)=>{
 try{
  const pathname=new URL(req.url,"http://localhost").pathname,path=resolve(root,"."+(pathname==="/"?"/index.html":pathname));
  if(!path.startsWith(root))throw Error("Outside root");
  // A test-only site key permits the form with a mocked provider. Production key remains blank.
  const body=pathname==="/assets/public-config.mjs"?'export const appCheckSiteKey="test-only";':await readFile(path);
  res.writeHead(200,{"Content-Type":mime[extname(path)]||"application/octet-stream"});res.end(body);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,"127.0.0.1",r));const origin="http://127.0.0.1:"+server.address().port;
const authSdk=`
const uid=globalThis.__uid;
const auth={currentUser:uid?{uid,email:uid+"@example.test",emailVerified:true,displayName:uid}:null};
export const getAuth=()=>auth;
export const onAuthStateChanged=(auth,cb)=>{queueMicrotask(()=>cb(auth.currentUser));return ()=>{}};
export const browserSessionPersistence={};export const setPersistence=async()=>{};
export const signInWithEmailAndPassword=async()=>{},sendPasswordResetEmail=async()=>{},sendEmailVerification=async()=>{},signOut=async()=>{},reload=async()=>{},getIdToken=async()=>{};
`;
const firestoreSdk=`
export const getFirestore=()=>({});
export const doc=(db,...p)=>p.join("/");
export const collection=(db,...p)=>p.join("/");
export async function getDocFromServer(path){const data=await globalThis.__get(path,false);return {exists:()=>!!data,data:()=>data}}
export async function getDocsFromServer(path){return {docs:(await globalThis.__get(path,true)).map(r=>({id:r.id,data:()=>r.data}))}}
`;
const functionsSdk=`
export const getFunctions=()=>({});
export const httpsCallable=(func,name)=>async data=>{const r=await globalThis.__call(name,data);if(!r.ok)throw Object.assign(new Error(r.message),{code:"functions/"+r.code});return {data:r.data}};
`;
const mocks={"firebase-app.js":"export const initializeApp=()=>({});","firebase-auth.js":authSdk,"firebase-firestore.js":firestoreSdk,"firebase-functions.js":functionsSdk,"firebase-app-check.js":"export class ReCaptchaV3Provider{};export const initializeAppCheck=()=>({});"};
let browser;const errors=[];
async function newPage(uid,width=1280){
 const context=await browser.newContext({viewport:{width,height:850}}),page=await context.newPage();
 await context.addInitScript(value=>{globalThis.__uid=value;},uid);
 page.on("pageerror",e=>errors.push(e.message));
 await page.exposeFunction("__get",(path,list)=>list?[...db.rows].filter(([k])=>k.startsWith(path+"/")&&k.split("/").length===path.split("/").length+1).map(([k,v])=>({id:k.split("/").at(-1),data:v})):db.rows.get(path)||null);
 await page.exposeFunction("__call",async(name,data)=>{
  const req={data,auth:uid?{uid,token:{email_verified:true}}:undefined,app:{appId:"test-only"}};
  try{
   const method={networkPublic:expansion.publicRead,networkSubmitEstablishment:expansion.submit,networkExpansion:expansion.manageRead,networkManageExpansion:expansion.manageWrite,networkDirectory:directory.listDirectory}[name];
   if(!method)throw Error("Unexpected callable "+name);
   // Browser bridge cannot carry custom Timestamp functions; service projections
   // already output ISO strings. No raw document is exposed by these callables.
   return {ok:true,data:await method(req)};
  }catch(e){return {ok:false,code:e.code||"internal",message:e.message};}
 });
 await page.route("**/*",route=>{
  const url=route.request().url();if(url.startsWith(origin+"/"))return route.continue();
  const module=url.split("/").at(-1),body=mocks[module];
  if(url.startsWith("https://www.gstatic.com/firebasejs/")&&body)return route.fulfill({status:200,contentType:"text/javascript",headers:{"Access-Control-Allow-Origin":"*"},body});
  return route.abort();
 });
 await page.goto(origin+(uid?"/portal.html":"/"));
 return {context,page};
}
const waitText=(page,value)=>page.getByText(value,{exact:true}).first().waitFor();
async function action(page,name){await page.getByRole("button",{name,exact:true}).click();}
async function selectAllConfirmation(page){for(const input of await page.locator("dialog input[type=checkbox][required]").all())await input.check();}
try{
 browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 const pub=await newPage(null);await waitText(pub.page,"Chapter establishment applications are not currently accepting submissions.");
 assert.equal(await pub.page.locator("#establishment-form").isVisible(),false);
 const admin=await newPage("admin");await admin.page.locator("#establishment-nav").click();await action(admin.page,"Open intake");await selectAllConfirmation(admin.page);
 await admin.page.locator("dialog").getByRole("button",{name:"Open intake",exact:true}).click();await waitText(admin.page,"Changes saved.");
 await pub.page.reload();await pub.page.locator("#establishment-form").waitFor();
 const form=pub.page.locator("#establishment-form");
 for(const [name,value] of Object.entries({name:"Applicant School",city:"Tulsa",region:"Oklahoma",country:"United States",facultyName:"Adult Sponsor",facultyRole:"Teacher",workEmail:"sponsor@school.edu",purpose:"Build a service chapter."}))await form.locator('[name="'+name+'"]').fill(value);
 await form.locator('[name="adultConfirmed"]').check();await form.locator('[name="contactConsent"]').check();await action(pub.page,"Submit chapter application");await waitText(pub.page,"Application received");
 assert.match(await pub.page.locator("#application-success strong").textContent(),/^LN-[0-9a-f-]+$/);
 await action(admin.page,"Refresh");await waitText(admin.page,"Applicant School");await action(admin.page,"Open");await action(admin.page,"Assign district");
 await admin.page.locator('dialog select[name="districtId"]').selectOption("d1");
 await admin.page.locator("dialog").getByRole("button",{name:"Assign district",exact:true}).click();await waitText(admin.page,"Assigned to district");
 const dr=await newPage("dr");await dr.page.locator("#establishment-nav").click();await waitText(dr.page,"Applicant School");await action(dr.page,"Open");await action(dr.page,"Record recommendation");
 await dr.page.locator('dialog select[name="recommendation"]').selectOption("recommend_establishment");await dr.page.locator("dialog textarea").fill("Faculty contact verified.");await dr.page.locator("dialog").getByRole("button",{name:"Save recommendation",exact:true}).click();await waitText(dr.page,"Recommendation recorded");
 await action(admin.page,"Refresh");await waitText(admin.page,"Recommendation recorded");await action(admin.page,"Open");await action(admin.page,"Establish chapter");
 await admin.page.locator('dialog select[name="districtId"]').selectOption("d1");await selectAllConfirmation(admin.page);await action(admin.page,"Create chapter");await waitText(admin.page,"Chapter established");
 const faculty=await newPage("faculty");await faculty.page.locator("#public-profile-nav").click();await action(faculty.page,"Open profile");await action(faculty.page,"Request publication");await faculty.page.locator('dialog input[name="website"]').fill("https://school.edu/");await faculty.page.locator('dialog input[value="community_service"]').check();await faculty.page.locator('dialog input[name="includeImpact"]').check();await selectAllConfirmation(faculty.page);await action(faculty.page,"Submit for review");await waitText(faculty.page,"Pending review");
 await admin.page.locator("#public-profile-nav").click();await waitText(admin.page,"Example High School");await admin.page.getByRole("row").filter({hasText:"Example High School"}).getByRole("button",{name:"Open profile"}).click();await action(admin.page,"Publish listing");await selectAllConfirmation(admin.page);await admin.page.locator("dialog").getByRole("button",{name:"Publish listing",exact:true}).click();await waitText(admin.page,"Published");
 for(const width of [1280,390]){
  const visitor=await newPage(null,width);await waitText(visitor.page,"Example High School");await waitText(visitor.page,"4 recorded service activities");await waitText(visitor.page,"10 recorded volunteer hours");
  const content=await visitor.page.locator("#public-chapters").innerText();assert.ok(!content.includes("PRIVATE STUDENT")&&!content.includes("Adult Sponsor")&&!content.includes("Applicant School")&&!content.includes("sponsor@school.edu"));
  await visitor.page.locator("#public-search").fill("not present");await waitText(visitor.page,"No matching chapters in the loaded results.");
  const noOverflow=await visitor.page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2);assert.equal(noOverflow,true,"Responsive public page overflow");
  await visitor.context.close();
 }
 const student=await newPage("student");await student.page.locator("#portal:not([hidden])").waitFor();assert.equal(await student.page.locator("#establishment-nav").isVisible(),false);assert.equal(await student.page.locator("#public-profile-nav").isVisible(),false);
 await action(faculty.page,"Open profile");await action(faculty.page,"Hide listing");await selectAllConfirmation(faculty.page);await faculty.page.locator("dialog").getByRole("button",{name:"Hide listing",exact:true}).click();await waitText(faculty.page,"Withdrawn");
 await pub.page.reload();await waitText(pub.page,"No public chapter listings are currently available.");
 assert.deepEqual(errors,[]);console.log("Generation 7 public and private browser smoke passed.");
}finally{await browser?.close();await new Promise(r=>server.close(r));}

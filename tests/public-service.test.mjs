import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {MemoryDB} from "./memory-db.mjs";
import {createPublicService} from "../functions/public-service.mjs";
import {applicationFields,profileFields,impactSnapshot} from "../functions/public-domain.mjs";

function setup(){
 const db=new MemoryDB(),now=new Date("2026-12-30T12:00:00Z"),deps={db,FieldPath:{documentId:()=>"_id"},FieldValue:{serverTimestamp:()=>({toDate:()=>now})},clock:()=>now};
 const service=createPublicService(deps),put=(k,v)=>db.rows.set(k,v);
 const d1={name:"District One",status:"active",representativeUid:"dr1"},d2={name:"District Two",status:"active",representativeUid:"dr2"};
 put("networkDistricts/d1",d1);put("networkDistricts/d2",d2);
 put("networkDistricts/closed",{name:"Closed district",status:"archived"});
 const chapter=(name,districtId)=>({name,city:"Tulsa",region:"Oklahoma",country:"United States",districtId,status:"active",version:1});
 put("networkChapters/c1",chapter("Example High School","d1"));put("networkChapters/c2",chapter("Other School","d2"));
 function principal(uid,role,scopeType,scopeId,extra={}){
  put("networkAccounts/"+uid,{status:"active"});
  put("networkAccounts/"+uid+"/appointments/"+uid,{role,scopeType,scopeId,status:"active",...extra});
  if(scopeType==="chapter"&&role!=="member")put("networkChapters/"+scopeId+"/leadership/"+role,{status:"active",uid});
 }
 principal("admin","executive_admin","network","network");principal("director","chapter_operations_director","network","network");put("networkSettings/chapterOperationsDirector",{status:"active",uid:"director"});
 put("networkAccounts/director/appointments/network-chapter-operations-director",{role:"chapter_operations_director",scopeType:"network",scopeId:"network",status:"active"});
 principal("dr1","district_representative","district","d1");principal("dr2","district_representative","district","d2");
 principal("faculty1","faculty_representative","chapter","c1");principal("faculty2","faculty_representative","chapter","c2");principal("student","student_representative","chapter","c1");
 principal("member","member","chapter","c1",{memberId:"m1"});put("networkChapters/c1/members/m1",{status:"active",linkedUid:"member",name:"PRIVATE STUDENT"});
 const auth=uid=>({uid,token:{email_verified:true}});
 const req=(uid,action,payload)=>({auth:auth(uid),data:{appointmentId:uid==="director"?"network-chapter-operations-director":uid,action,payload}});
 const read=(uid,action,payload={})=>service.manageRead(req(uid,action,payload));
 const write=(uid,action,payload)=>service.manageWrite(req(uid,action,payload));
 const publicRead=(action,payload={})=>service.publicRead({data:{action,payload}});
 const submit=(fields=validFields(),id=randomUUID(),contactFax="")=>service.submit({data:{submissionId:id,fields,contactFax}});
 const open=()=>write("admin","setIntake",{accepting:true});
 return {db,put,service,deps,read,write,publicRead,submit,open,chapter,d1,d2,now};
}
const validFields=(overrides={})=>({name:"New School",city:"Tulsa",region:"Oklahoma",country:"United States",facultyName:"Adult Faculty",facultyRole:"Teacher",workEmail:"faculty@school.edu",purpose:"Start a service chapter.",bylawsLink:"https://docs.google.com/document/d/school-draft/edit",adultConfirmed:true,contactConsent:true,...overrides});
const profile=(overrides={})=>({website:"https://school.edu/",recognition:["community_service"],includeImpact:true,schoolPermission:true,...overrides});
const reject=(promise,code)=>assert.rejects(promise,e=>e.code===code);
const receiptId=r=>r.reference.slice(3);

test("public intake fails closed until explicitly reopened for account-free submissions; no personal response",async()=>{
 const f=setup();assert.deepEqual(await f.publicRead("intakeStatus"),{accepting:false,submissionMode:"reviewed-open-form-v1"});
 f.put("networkSettings/publicIntake",{accepting:true});
 assert.equal((await f.publicRead("intakeStatus")).accepting,false);
 await reject(f.submit(),"failed-precondition");await reject(f.write("dr1","setIntake",{accepting:true}),"permission-denied");
 await f.open();assert.deepEqual(await f.publicRead("intakeStatus"),{accepting:true,submissionMode:"reviewed-open-form-v1"});
 await reject(f.submit(validFields(),randomUUID(),"spam"),"invalid-argument");
 assert.equal([...f.db.rows.keys()].filter(k=>k.startsWith("networkPublicIntakeLimits/")).length,0);
 const id=randomUUID(),r=await f.submit(validFields(),id);
 assert.deepEqual(r,{reference:"LN-"+id});assert.deepEqual(await f.submit(validFields(),id),r);
 await reject(f.submit(validFields({purpose:"Different content"}),id),"already-exists");
 assert.equal(f.db.rows.get("networkEstablishmentApplications/"+id).status,"submitted");
 assert.equal([...f.db.rows.keys()].filter(k=>k.startsWith("networkEstablishmentApplications/")).length,1);
 assert.equal(f.db.rows.get("networkPublicIntakeLimits/day-2026-12-30").count,1);
 assert.equal([...f.db.rows.keys()].filter(k=>k.startsWith("networkAccounts/")).length,17);
 await reject(f.publicRead("application",{applicationId:id}),"invalid-argument");
 await f.write("admin","setIntake",{accepting:false});await reject(f.submit(),"failed-precondition");
 assert.deepEqual(await f.submit(validFields(),id),r);
});

test("validation rejects unexpected personal fields, invalid links, missing permissions and forged reference",async()=>{
 const f=setup();await f.open();
 for(const fields of [validFields({studentName:"Do not collect"}),validFields({adultConfirmed:false}),validFields({contactConsent:false}),validFields({workEmail:""}),validFields({bylawsLink:"http://school.edu"}),validFields({purpose:""}),validFields({name:"\u0000"})])await reject(f.submit(fields),"invalid-argument");
 await reject(f.submit(validFields(),"abc"),"invalid-argument");
 assert.equal(applicationFields(validFields({workEmail:"FACULTY@School.Edu"})).workEmail,"faculty@school.edu");
 assert.throws(()=>profileFields(profile({website:"https://docs.google.com/document/d/private"})),e=>e.code==="invalid-argument");
 assert.throws(()=>profileFields(profile({website:"https://school.edu/?secret=123"})),e=>e.code==="invalid-argument");
 assert.throws(()=>profileFields(profile({recognition:["invented"]})),e=>e.code==="invalid-argument");
});

test("public intake bounds daily school and global volume without IP or public applicant lookup",async()=>{
 const f=setup();await f.open();
 for(let i=0;i<3;i++)await f.submit(validFields({name:i===1?" new   SCHOOL ":"New School",workEmail:"faculty"+i+"@school.edu"}));
 await reject(f.submit(validFields()),"resource-exhausted");
 for(let i=0;i<27;i++)await f.submit(validFields({name:"School "+i,workEmail:"other"+i+"@school.edu"}));
 await reject(f.submit(validFields({name:"New unique"})),"resource-exhausted");
 const throttles=[...f.db.rows].filter(([k])=>k.startsWith("networkPublicIntakeLimits/"));
 assert.ok(throttles.every(([,v])=>Object.keys(v).every(k=>["count","day"].includes(k))));
});

test("contact quota is case-insensitive across schools; rejected spam and retries do not consume quota",async()=>{
 const f=setup();await f.open();
 const id=randomUUID(),fields=validFields({name:"School A",workEmail:"Faculty@School.edu"});
 await f.submit(fields,id);await f.submit(fields,id);
 await reject(f.submit(validFields(),randomUUID(),"bot"),"invalid-argument");
 await f.submit(validFields({name:"School B"}));
 await f.submit(validFields({name:"School C",workEmail:"FACULTY@school.edu"}));
 await reject(f.submit(validFields({name:"School D"})),"resource-exhausted");
 assert.equal(f.db.rows.get("networkPublicIntakeLimits/day-2026-12-30").count,3);
 assert.ok([...f.db.rows.keys()].filter(k=>k.startsWith("networkPublicIntakeLimits/")).every(k=>!k.includes("@")));
 assert.equal([...f.db.rows.keys()].filter(k=>k.startsWith("networkEstablishmentApplications/")).length,3);
});

test("central routing scopes DR access, supports recommendations, and invalidates stale/reassigned district access",async()=>{
 const f=setup();await f.open();const id=receiptId(await f.submit());
 assert.equal((await f.read("admin","applications")).items.length,1);
 assert.equal((await f.read("dr1","applications")).items.length,0);
 await reject(f.read("dr1","application",{applicationId:id}),"permission-denied");
 await reject(f.read("faculty1","applications"),"permission-denied");
 await reject(f.write("dr1","route",{applicationId:id,expectedVersion:1,districtId:"d1"}),"permission-denied");
 await reject(f.write("admin","route",{applicationId:id,expectedVersion:1,districtId:"closed"}),"failed-precondition");
 await f.write("director","route",{applicationId:id,expectedVersion:1,districtId:"d1"});
 assert.equal((await f.read("dr1","application",{applicationId:id})).contact.workEmail,"faculty@school.edu");
 await reject(f.read("dr2","application",{applicationId:id}),"permission-denied");
 await reject(f.write("dr1","recommend",{applicationId:id,expectedVersion:1,recommendation:"recommend_establishment",note:"Checked."}),"aborted");
 await f.write("dr1","recommend",{applicationId:id,expectedVersion:2,recommendation:"recommend_establishment",note:"School permission confirmed."});
 assert.equal((await f.read("admin","application",{applicationId:id})).recommendation,"recommend_establishment");
 await reject(f.write("dr1","establish",{applicationId:id,expectedVersion:3,districtId:"d1",note:""}),"permission-denied");
 await f.write("admin","route",{applicationId:id,expectedVersion:3,districtId:"d2"});
 await reject(f.read("dr1","application",{applicationId:id}),"permission-denied");
 const next=await f.read("dr2","application",{applicationId:id});assert.equal(next.recommendation,null);assert.equal(next.reviewNote,"");
 f.put("networkDistricts/d2",{...f.d2,representativeUid:"new-dr"});
 await reject(f.read("dr2","applications"),"permission-denied");
});

test("central establishment atomically creates an establishing chapter, never an account; duplicate guards and contact redaction",async()=>{
 const f=setup();await f.open();const id=receiptId(await f.submit());
 const r=await f.write("admin","establish",{applicationId:id,expectedVersion:1,districtId:"d1",note:"Verified school permission."});
 const c=f.db.rows.get("networkChapters/"+r.chapterId);assert.equal(c.status,"establishing");assert.equal(c.districtId,"d1");assert.equal(c.name,"New School");
 assert.equal(c.facultyName,undefined);assert.equal(c.workEmail,undefined);assert.equal((await f.read("admin","application",{applicationId:id})).status,"established");
 await reject(f.write("admin","establish",{applicationId:id,expectedVersion:2,districtId:"d1",note:""}),"failed-precondition");
 const duplicate=receiptId(await f.submit(validFields({name:" new school "})));
 await reject(f.write("admin","establish",{applicationId:duplicate,expectedVersion:1,districtId:"d2",note:""}),"already-exists");
 const existing=receiptId(await f.submit(validFields({name:"Example High School"})));
 await reject(f.write("admin","establish",{applicationId:existing,expectedVersion:1,districtId:"d1",note:""}),"already-exists");
 await reject(f.write("admin","redact",{applicationId:duplicate,expectedVersion:1}),"failed-precondition");
 await f.write("admin","redact",{applicationId:id,expectedVersion:2});
 const after=await f.read("admin","application",{applicationId:id});assert.equal(after.contact,null);assert.equal(after.purpose,"");assert.equal(after.bylawsLink,"");assert.equal(after.decisionNote,"");assert.equal(after.chapterId,r.chapterId);
 assert.equal(f.db.rows.get("networkEstablishmentApplications/"+id).submissionDigest,null);
 assert.ok([...f.db.rows].filter(([k])=>k.startsWith("networkAuditLogs/")).every(([,v])=>!JSON.stringify(v).includes("faculty@school.edu")&&!JSON.stringify(v).includes("Verified school permission.")));
});

test("only faculty can opt in, only central can publish, and public response is strictly aggregate and allowlisted",async()=>{
 const f=setup();f.put("networkChapterImpact/c1",{activities:4,timeRecorded:3,serviceMinutes:1250,volunteerParticipations:7,peopleServed:99,secret:"private"});
 await reject(f.write("student","submitProfile",{chapterId:"c1",expectedVersion:0,fields:profile()}),"permission-denied");
 await reject(f.write("admin","submitProfile",{chapterId:"c1",expectedVersion:0,fields:profile()}),"permission-denied");
 await reject(f.write("faculty1","submitProfile",{chapterId:"c2",expectedVersion:0,fields:profile()}),"permission-denied");
 await f.write("faculty1","submitProfile",{chapterId:"c1",expectedVersion:0,fields:profile()});
 assert.equal((await f.publicRead("directory")).items.length,0);
 await reject(f.write("dr1","publishProfile",{chapterId:"c1",expectedVersion:1}),"permission-denied");
 assert.equal((await f.read("dr1","profiles")).items.length,1);
 await reject(f.read("dr1","profile",{chapterId:"c2"}),"permission-denied");
 await reject(f.read("member","profiles"),"permission-denied");
 await f.write("admin","publishProfile",{chapterId:"c1",expectedVersion:1});
 const {items}=await f.publicRead("directory");
 assert.deepEqual(items,[{name:"Example High School",city:"Tulsa",region:"Oklahoma",country:"United States",districtName:"District One",website:"https://school.edu/",recognition:["community_service"],impact:{activities:4,serviceHours:20,asOf:"2026-12-30"}}]);
 for(const forbidden of ["uid","faculty","PRIVATE STUDENT","volunteerParticipations","peopleServed","secret","chapterId","districtId","schoolApprovedBy","reviewNote"])assert.ok(!JSON.stringify(items).includes(forbidden),forbidden);
});
test("publication fails safe after transfer, rename, inactivity, revision or withdrawal",async()=>{
 const f=setup();await f.write("faculty1","submitProfile",{chapterId:"c1",expectedVersion:0,fields:profile()});
 const c=f.db.rows.get("networkChapters/c1");f.put("networkChapters/c1",{...c,name:"Renamed school"});
 await reject(f.write("admin","publishProfile",{chapterId:"c1",expectedVersion:1}),"failed-precondition");
 await f.write("faculty1","submitProfile",{chapterId:"c1",expectedVersion:1,fields:profile({includeImpact:false})});
 await f.write("admin","publishProfile",{chapterId:"c1",expectedVersion:2});assert.equal((await f.publicRead("directory")).items[0].impact,null);
 f.put("networkChapters/c1",{...c,name:"Renamed school",districtId:"d2"});assert.equal((await f.publicRead("directory")).items.length,0);
 await f.write("faculty1","submitProfile",{chapterId:"c1",expectedVersion:3,fields:profile()});
 await f.write("admin","publishProfile",{chapterId:"c1",expectedVersion:4});assert.equal((await f.publicRead("directory")).items[0].districtName,"District Two");
 f.put("networkDistricts/d2",{...f.d2,status:"inactive"});assert.equal((await f.publicRead("directory")).items.length,0);
 f.put("networkDistricts/d2",f.d2);
 await f.write("faculty1","submitProfile",{chapterId:"c1",expectedVersion:5,fields:profile()});assert.equal((await f.publicRead("directory")).items.length,0);
 await f.write("admin","returnProfile",{chapterId:"c1",expectedVersion:6,note:"Confirm school link."});assert.equal((await f.publicRead("directory")).items.length,0);
 await f.write("faculty1","submitProfile",{chapterId:"c1",expectedVersion:7,fields:profile()});
 await f.write("admin","publishProfile",{chapterId:"c1",expectedVersion:8});
 await f.write("faculty1","withdrawProfile",{chapterId:"c1",expectedVersion:9});assert.equal((await f.publicRead("directory")).items.length,0);
 assert.deepEqual(impactSnapshot({activities:2,timeRecorded:2,serviceMinutes:999},"2026-12-30"),{activities:2,serviceHours:null,asOf:"2026-12-30"});
});
test("directory pagination filters stale listings without skipping remaining pages; profile list follows district scope",async()=>{
 const f=setup();
 for(let i=0;i<35;i++){
  const id="x"+String(i).padStart(3,"0"),chapter=f.chapter("School "+i,"d1"),identity={name:chapter.name,city:chapter.city,region:chapter.region,country:chapter.country,districtId:"d1",districtName:"District One"};
  f.put("networkChapters/"+id,{...chapter,status:i%2===0?"inactive":"active"});
  f.put("networkPublicProfiles/"+id,{status:"published",fields:profile(),identity,impact:null,version:1});
 }
 let cursor=null,items=[],pages=0;
 do{const r=await f.publicRead("directory",{cursor});items.push(...r.items);cursor=r.nextCursor;pages++;}while(cursor);
 assert.equal(pages,2);assert.equal(items.length,17);assert.equal(new Set(items.map(x=>x.name)).size,17);
 assert.equal((await f.read("dr2","profiles")).items.length,1);
});

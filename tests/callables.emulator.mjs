// SDK/Admin + real HTTPS callable protocol against isolated demo emulators.
// No real account, document, email, billing or deployment.
import {test,after} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID} from "node:crypto";
import {bootstrapExecutive} from "../scripts/bootstrap-admin-core.mjs";
const projectId="demo-lumen-network",authHost=process.env.FIREBASE_AUTH_EMULATOR_HOST,firestoreHost=process.env.FIRESTORE_EMULATOR_HOST;
assert.match(authHost||"",/^127\.0\.0\.1:\d+$/);assert.match(firestoreHost||"",/^127\.0\.0\.1:\d+$/);
const require=createRequire(new URL("../functions/package.json",import.meta.url));
const {initializeApp,deleteApp}=require("firebase-admin/app"),{getFirestore,FieldValue}=require("firebase-admin/firestore"),{getAuth}=require("firebase-admin/auth");
const adminApp=initializeApp({projectId},"release-check-"+randomUUID()),db=getFirestore(adminApp),auth=getAuth(adminApp);
const api="http://127.0.0.1:5001/"+projectId+"/us-central1/";
const password="DemoOnly-"+randomUUID(),users=[];
async function seedUser(name,verified=true){
 const email=name+"-"+randomUUID()+"@example.test",u=await auth.createUser({email,password,emailVerified:verified,displayName:name});users.push(u.uid);
 return {uid:u.uid,displayName:name,email,token:await signIn(email)};
}
async function signIn(email){
 const r=await fetch("http://"+authHost+"/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email,password,returnSecureToken:true}),signal:AbortSignal.timeout(15000)});
 const data=await r.json();assert.ok(r.ok&&data.idToken,"Emulator sign-in failed");return data.idToken;
}
async function call(name,data,token){
 const headers={"Content-Type":"application/json"};if(token)headers.Authorization="Bearer "+token;
 const r=await fetch(api+name,{method:"POST",headers,body:JSON.stringify({data}),signal:AbortSignal.timeout(45000)});
 const result=await r.json();
 if(!r.ok||result.error){const error=new Error(result.error?.message||"Callable failed");error.code=result.error?.status||String(r.status);throw error;}
 return result.result??result.data;
}
const reject=(promise,...codes)=>assert.rejects(promise,e=>codes.includes(e.code),codes.join(" or "));
const manage=(name,actor,aid,action,payload)=>call(name,{appointmentId:aid,action,payload},actor.token);
const adminAid="executive-admin";
after(async()=>{
 // The test project is disposable. Delete test Auth records and close SDK handles.
 for(const uid of users)await auth.deleteUser(uid).catch(()=>{});
 await db.terminate().catch(()=>{});await deleteApp(adminApp);
});
test("cross-module callable integration: actual Firestore transactions, auth, scopes and public privacy", {timeout:240000},async()=>{
 const admin=await seedUser("Admin"),dr=await seedUser("DR"),faculty=await seedUser("Faculty"),student=await seedUser("Student"),outsider=await seedUser("Outsider"),unverified=await seedUser("Unverified",false);
 const bootInput={uid:admin.uid,displayName:"Admin"};
 const ts=()=>FieldValue.serverTimestamp();
 assert.equal(await bootstrapExecutive(db,bootInput,ts),"created");
 assert.equal(await bootstrapExecutive(db,bootInput,ts),"already-complete");
 await assert.rejects(bootstrapExecutive(db,{uid:outsider.uid,displayName:"Outsider"},ts),/No records changed/);
 assert.equal((await db.doc("networkAccounts/"+outsider.uid).get()).exists,false);
 const directory=actor=>call("networkDirectory",{appointmentId:adminAid,kind:"districts"},actor?.token);
 await reject(directory(null),"UNAUTHENTICATED");await reject(directory(outsider),"PERMISSION_DENIED");await reject(directory(unverified),"UNAUTHENTICATED");
 assert.ok(Array.isArray((await directory(admin)).items));
 const districtFields={name:"Demo District",country:"United States",region:"Oklahoma",coverage:"Synthetic demo only",type:"geographical",status:"active"};
 const d=await manage("networkManageDirectory",admin,adminAid,"createDistrict",districtFields);
 const other=await manage("networkManageDirectory",admin,adminAid,"createDistrict",{...districtFields,name:"Other district"});
 const invite=(actor,aid,role,scopeId,user,expectedVersion,memberId)=>manage("networkManagePeople",actor,aid,"invite",{role,scopeId,email:user.email,displayName:user.displayName,expectedVersion,...(memberId?{memberId}:{})});
 await invite(admin,adminAid,"district_representative",d.id,dr,1);
 const drAid="district-"+d.id;
 await reject(manage("networkManageDirectory",dr,drAid,"createDistrict",districtFields),"PERMISSION_DENIED");
 const chapter=await manage("networkManageDirectory",admin,adminAid,"createChapter",{districtId:d.id,fields:{name:"Demo School",city:"Example City",region:"Oklahoma",country:"United States",status:"active"}});
 const facultyAid="chapter-"+chapter.id+"-faculty_representative",studentAid="chapter-"+chapter.id+"-student_representative";
 await invite(dr,drAid,"faculty_representative",chapter.id,faculty,0);
 await invite(faculty,facultyAid,"student_representative",chapter.id,student,0);
 const schoolRead=(service,action,payload={})=>manage(service,faculty,facultyAid,action,payload);
 const studentRead=(service,action,payload={})=>manage(service,student,studentAid,action,payload);
 const oversight=(service,action,payload={})=>manage(service,admin,adminAid,action,payload);
 const drRead=(service,action,payload={})=>manage(service,dr,drAid,action,payload);
 await schoolRead("networkManagePeople","createMembers",{chapterId:chapter.id,members:[{name:"Synthetic member",grade:"10",committees:["community_outreach"],status:"active"}]});
 assert.equal((await studentRead("networkPeople","members",{chapterId:chapter.id})).items.length,1);
 await reject(oversight("networkPeople","members",{chapterId:chapter.id}),"PERMISSION_DENIED");
 const doc=await schoolRead("networkManageDocuments","create",{chapterId:chapter.id,category:"bylaws",committee:null,visibility:"reviewable",fields:{title:"Demo bylaws",url:"https://docs.google.com/document/d/demo/edit",documentDate:"2026-12-30",note:"No real student details"}});
 await reject(drRead("networkDocuments","detail",{documentId:doc.id}),"PERMISSION_DENIED");
 await studentRead("networkManageDocuments","submit",{documentId:doc.id,expectedVersion:1,confirmShare:true});
 assert.ok((await drRead("networkDocuments","queue")).items.some(x=>x.id===doc.id));
 await drRead("networkManageDocuments","review",{documentId:doc.id,revision:1,expectedVersion:2,decision:"reviewed",note:""});
 const req=await schoolRead("networkManageActions","createRequest",{fields:{title:"Demo service request",type:"resources",committee:null,description:"Synthetic request",urgency:"standard",targetDate:"",link:""}});
 await studentRead("networkManageActions","submitRequest",{requestId:req.id,expectedVersion:1,confirmShare:true});
 await drRead("networkManageActions","claim",{requestId:req.id,expectedVersion:2});
 assert.equal((await oversight("networkActions","request",{requestId:req.id})).request.route,"district");
 const p=await schoolRead("networkManageInitiatives","create",{audience:"chapter",fields:{title:"Demo service",type:"community",committee:null,summary:"Synthetic project",startDate:"",endDate:"",link:""}});
 await schoolRead("networkManageInitiatives","publish",{initiativeId:p.id,expectedVersion:1,confirmShare:true});
 await schoolRead("networkManageInitiatives","logImpact",{initiativeId:p.id,fields:{title:"Demo activity",date:"2026-12-30",volunteerParticipations:3,serviceMinutes:60,peopleServed:null,note:"PRIVATE DEMO ACTIVITY NOTE",link:""}});
 assert.equal((await oversight("networkInitiatives","portfolio",{chapterId:chapter.id})).totals.activities,1);
 await reject(oversight("networkInitiatives","impact",{initiativeId:p.id}),"PERMISSION_DENIED");
 await schoolRead("networkManageFinances","create",{kind:"entry",fields:{category:"dues",description:"Synthetic contribution",date:"2026-12-30",amountCents:null,contributionCount:3,note:"",link:""}});
 assert.equal((await schoolRead("networkFinances","list",{kind:"entry"})).totals.inflowCents,600);
 await reject(oversight("networkFinances","list",{kind:"entry"}),"PERMISSION_DENIED");
 assert.equal((await call("networkPublic",{action:"intakeStatus",payload:{}})).accepting,false);
 const publicForm={name:"Synthetic applicant",city:"Example City",region:"Oklahoma",country:"United States",facultyName:"Synthetic adult",workEmail:"faculty@example.test",facultyRole:"Teacher",purpose:"Demo",bylawsLink:"",adultConfirmed:true,contactConsent:true};
 const submissionId=randomUUID(),formData={submissionId,fields:publicForm,contactFax:""};
 await reject(call("networkSubmitEstablishment",formData),"FAILED_PRECONDITION");
 await reject(drRead("networkManageExpansion","setIntake",{accepting:true}),"PERMISSION_DENIED");
 await oversight("networkManageExpansion","setIntake",{accepting:true});
 await reject(call("networkSubmitEstablishment",{...formData,contactFax:"spam"}),"INVALID_ARGUMENT");
 const receipt=await call("networkSubmitEstablishment",formData);
 assert.deepEqual(receipt,{reference:"LN-"+submissionId});
 assert.deepEqual(await call("networkSubmitEstablishment",formData),receipt);
 assert.ok((await oversight("networkExpansion","applications")).items.some(x=>x.id===submissionId));
 await oversight("networkManageExpansion","setIntake",{accepting:false});
 await reject(call("networkSubmitEstablishment",{...formData,submissionId:randomUUID()}),"FAILED_PRECONDITION");
 await schoolRead("networkManageExpansion","submitProfile",{chapterId:chapter.id,expectedVersion:0,fields:{website:"",recognition:["community_service"],includeImpact:true,schoolPermission:true}});
 assert.equal((await call("networkPublic",{action:"directory",payload:{}})).items.length,0);
 await oversight("networkManageExpansion","publishProfile",{chapterId:chapter.id,expectedVersion:1});
 const items=(await call("networkPublic",{action:"directory",payload:{}})).items;assert.ok(items.some(x=>x.name==="Demo School"&&x.impact.activities===1&&x.impact.serviceHours===null));
 assert.ok(!JSON.stringify(items).includes("PRIVATE DEMO ACTIVITY NOTE")&&!JSON.stringify(items).includes("Synthetic member"));
 // Transfer changes live authority; token is unchanged.
 await manage("networkManageDirectory",admin,adminAid,"transferChapter",{chapterId:chapter.id,expectedVersion:1,districtId:other.id});
 await reject(drRead("networkDocuments","detail",{documentId:doc.id}),"PERMISSION_DENIED");
 assert.ok(!(await call("networkPublic",{action:"directory",payload:{}})).items.some(x=>x.name==="Demo School"));
 // Suspension stops all future callable access even with still-valid Auth token.
 await db.doc("networkAccounts/"+faculty.uid).update({status:"suspended"});
 await reject(schoolRead("networkFinances","list",{kind:"entry"}),"PERMISSION_DENIED");
});

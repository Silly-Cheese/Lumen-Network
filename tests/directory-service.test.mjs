import test from "node:test";
import assert from "node:assert/strict";
import { createDirectoryService } from "../functions/service.mjs";

// Integration-style tests exercising actual handlers with an in-memory Firestore
// stand-in. This is not a substitute for Firebase Emulator or deployed tests.
import { MemoryDB } from "./memory-db.mjs";
const fixture=()=>{
 const db=new MemoryDB();
 db.rows.set("networkAccounts/admin",{status:"active",displayName:"Admin"});
 db.rows.set("networkAccounts/admin/appointments/admin",{role:"executive_admin",scopeType:"network",scopeId:"network",status:"active",scopeLabel:"Lumen Network"});
 db.rows.set("networkAccounts/director",{status:"active",displayName:"Director"});
 db.rows.set("networkAccounts/director/appointments/network-chapter-operations-director",{role:"chapter_operations_director",scopeType:"network",scopeId:"network",status:"active",scopeLabel:"Lumen Network"});
 db.rows.set("networkSettings/chapterOperationsDirector",{uid:"director",role:"chapter_operations_director",status:"active",version:1});
 db.rows.set("networkAccounts/repA",{status:"active",displayName:"Representative A"});
 db.rows.set("networkAccounts/repB",{status:"active",displayName:"Representative B"});
 db.rows.set("networkAccounts/student",{status:"active",displayName:"Student Representative"});
 const service=createDirectoryService({db,getAuth:()=>({getUserByEmail:async email=>{const uid={"a@example.com":"repA","b@example.com":"repB"}[email];if(!uid){const e=new Error("Missing");e.code="auth/user-not-found";throw e;}return {uid,disabled:false}}}),FieldPath:{documentId:()=>"_id"},FieldValue:{serverTimestamp:()=>({toDate:()=>new Date("2026-12-29T00:00:00Z")})}});
 const auth=uid=>({uid,token:{email_verified:true}});
 const call=(action,payload,uid="admin",appointmentId="admin")=>service.manageDirectory({auth:auth(uid),data:{appointmentId,action,payload}});
 const list=(kind,uid="admin",appointmentId="admin",options={})=>service.listDirectory({auth:auth(uid),data:{appointmentId,kind,...options}});
 const district=name=>({name,country:"United States",region:"Oklahoma",coverage:"Assigned schools",type:"geographical",status:"active"});
 const chapter=name=>({name,city:"Tulsa",region:"Oklahoma",country:"United States",status:"establishing"});
 return {db,service,call,list,district,chapter};
};
const reject=(promise,code)=>assert.rejects(promise,e=>e.code===code);
test("real service: create, assign DR, create chapter, transfer and audit",async()=>{
 const {db,call,list,district,chapter}=fixture();
 const a=await call("createDistrict",district("North"));
 const b=await call("createDistrict",district("Central"),"director","network-chapter-operations-director");
 assert.notEqual(a.code,b.code);
 await call("assignRepresentative",{districtId:a.id,expectedVersion:1,email:"a@example.com"});
 const appt="district-"+a.id;
 let dr=await list("districts","repA",appt);
 assert.equal(dr.items.length,1);assert.equal(dr.items[0].name,"North");
 assert.equal("representativeUid" in dr.items[0],false);
 await reject(call("createDistrict",district("Unauthorized"),"repA",appt),"permission-denied");
 await reject(list("chapters","repA",appt,{districtId:b.id}),"permission-denied");
 const ch=await call("createChapter",{districtId:a.id,fields:chapter("First School")});
 assert.equal((await list("chapters","repA",appt)).items.length,1);
 db.rows.set("networkAccounts/student/appointments/student",{role:"student_representative",scopeType:"chapter",scopeId:ch.id,status:"active",scopeLabel:"First School"});
 db.rows.set("networkChapters/"+ch.id+"/leadership/student_representative",{uid:"student",status:"active",role:"student_representative",version:1});
 assert.equal((await list("chapters","student","student")).items[0].id,ch.id);
 await reject(call("transferChapter",{chapterId:ch.id,expectedVersion:1,districtId:b.id},"student","student"),"permission-denied");
 await reject(call("editDistrict",{districtId:a.id,expectedVersion:2,fields:{...district("North"),status:"archived"}}),"failed-precondition");
 const transfer=await call("transferChapter",{chapterId:ch.id,expectedVersion:1,districtId:b.id});
 assert.equal(transfer.code,ch.code);
 assert.equal((await list("chapters","repA",appt)).items.length,0);
 assert.equal((await list("chapters","student","student")).items[0].districtId,b.id);
 await reject(call("editChapter",{chapterId:ch.id,expectedVersion:1,fields:chapter("Stale")} ),"aborted");
 await call("assignRepresentative",{districtId:a.id,expectedVersion:2,email:"b@example.com"});
 await reject(list("districts","repA",appt),"permission-denied");
 assert.equal((await list("districts","repB",appt)).items[0].representativeName,"Representative B");
 assert.equal(db.rows.get("networkAccounts/repA/appointments/"+appt).status,"revoked");
 await call("assignRepresentative",{districtId:a.id,expectedVersion:3,email:""});
 await call("editDistrict",{districtId:a.id,expectedVersion:4,fields:{...district("North"),status:"archived"}});
 assert.equal((await list("districts")).items.find(d=>d.id===a.id).status,"archived");
 assert.ok([...db.rows.entries()].some(([k,v])=>k.startsWith("networkAuditLogs/")&&v.action==="transferChapter"&&v.entityId===ch.id));
});
test("real service: list pagination and no unauthorized directory view",async()=>{
 const {call,list,district}=fixture();
 for(let i=0;i<51;i++)await call("createDistrict",district("District "+i));
 const first=await list("districts");
 assert.equal(first.items.length,50);assert.ok(first.nextCursor);
 const second=await list("districts","admin","admin",{cursor:first.nextCursor});
 assert.equal(second.items.length,1);assert.equal(second.nextCursor,null);
 assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,51);
 await reject(list("districts","student","admin"),"permission-denied");
});

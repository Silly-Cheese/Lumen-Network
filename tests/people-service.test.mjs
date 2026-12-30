import test from "node:test";
import assert from "node:assert/strict";
import { MemoryDB } from "./memory-db.mjs";
import { createPeopleService } from "../functions/people-service.mjs";
import { createDirectoryService } from "../functions/service.mjs";

function fixture(){
 const db=new MemoryDB(),users=new Map(),created=[];
 const administrator={uid:"admin",email:"admin@example.test",emailVerified:true,disabled:false};
 users.set(administrator.email,administrator);
 db.rows.set("networkAccounts/admin",{status:"active",displayName:"Administrator"});
 db.rows.set("networkAccounts/admin/appointments/admin",{role:"executive_admin",scopeType:"network",scopeId:"network",status:"active"});
 const auth={
  async getUserByEmail(email){if(users.has(email))return users.get(email);throw Object.assign(new Error("Missing"),{code:"auth/user-not-found"});},
  async createUser({email,displayName,password,emailVerified,disabled}){
   assert.ok(password.length>=40);assert.equal(emailVerified,false);assert.equal(disabled,false);
   const uid=email.split("@")[0];const u={uid,email,displayName,emailVerified,disabled};users.set(email,u);created.push(uid);return u;
  }
 };
 const deps={db,getAuth:()=>auth,FieldPath:{documentId:()=>"_id"},FieldValue:{serverTimestamp:()=>({toDate:()=>new Date("2026-12-29T00:00:00Z")})}};
 const service=createPeopleService(deps),directory=createDirectoryService(deps);
 for(const [id,districtId] of [["c1","d1"],["c2","d2"]])db.rows.set("networkChapters/"+id,{name:id, districtId,status:"active",version:1});
 for(const id of ["d1","d2"])db.rows.set("networkDistricts/"+id,{name:id,status:"active",version:1,representativeUid:null,representativeName:null});
 const req=(uid,appointmentId,data,verified=true)=>({auth:{uid,token:{email_verified:verified}},data:{appointmentId,...data}});
 const write=(action,payload,uid="admin",aid="admin")=>service.writePeople(req(uid,aid,{action,payload}));
 const read=(action,payload,uid="admin",aid="admin")=>service.readPeople(req(uid,aid,{action,payload}));
 const invite=(role,scopeId,email,expectedVersion,uid="admin",aid="admin",extra={})=>write("invite",{role,scopeId,email:email+"@example.test",displayName:email,expectedVersion,...extra},uid,aid);
 return {db,users,created,write,read,invite,service,directory,req};
}
const reject=(p,code)=>assert.rejects(p,e=>e.code===code);
const pos=(chapter,role)=>"chapter-"+chapter+"-"+role;
const director="network-chapter-operations-director";
const student=pos("c1","student_representative"),faculty=pos("c1","faculty_representative"),outreach=pos("c1","community_outreach_officer");
const row=(name,committees=[],status="active",grade="10")=>({name,committees,status,grade});
test("assign and replace singleton director, DR and chapter roles with live scoped authority",async()=>{
 const {db,invite,read,write,created}=fixture();
 await invite("chapter_operations_director","network","director",0);
 assert.equal((await read("invitations",{})).directorPosition.displayName,"director");
 const d=await invite("district_representative","d1","dr",1,"director",director);
 assert.equal(d.setupRequired,true);
 await reject(invite("district_representative","d2","bad",1,"dr","district-d1"),"permission-denied");
 await reject(invite("faculty_representative","c2","bad",0,"dr","district-d1"),"permission-denied");
 assert.ok(!created.includes("bad"));
 await invite("faculty_representative","c1","faculty",0,"dr","district-d1");
 await invite("student_representative","c1","student",0,"faculty",faculty);
 await reject(invite("faculty_representative","c1","student",1,"student",student),"permission-denied");
 await reject(invite("deputy_student_representative","c1","student",0,"student",student),"permission-denied");
 await invite("community_outreach_officer","c1","officer",0,"student",student);
 assert.equal((await read("chapter",{chapterId:"c1"},"student",student)).positions.filter(x=>x.assigned).length,3);
 await reject(read("chapter",{chapterId:"c2"},"student",student),"permission-denied");
 await reject(invite("student_representative","c1","stale",0,"faculty",faculty),"aborted");
 assert.ok(!created.includes("stale"));
 db.rows.set("networkAccounts/student/appointments/other",{role:"member",status:"active"});
 await invite("student_representative","c1","replacement",1,"faculty",faculty);
 assert.equal(db.rows.get("networkAccounts/student/appointments/"+student).status,"revoked");
 assert.equal(db.rows.get("networkAccounts/student/appointments/other").status,"active");
 await reject(read("chapter",{chapterId:"c1"},"student",student),"permission-denied");
 await write("releasePosition",{role:"chapter_operations_director",scopeId:"network",expectedVersion:1});
 await reject(read("invitations",{},"director",director),"permission-denied");
 assert.ok([...db.rows].some(([k,v])=>k.startsWith("networkAuditLogs/")&&v.action==="release_appointment"));
});
test("member records do not require accounts; privacy, committee filtering, counters and lifecycle",async()=>{
 const {db,invite,read,write}=fixture();
 await invite("faculty_representative","c1","faculty",0);
 await invite("student_representative","c1","student",0);
 await invite("community_outreach_officer","c1","officer",0,"student",student);
 await write("createMembers",{chapterId:"c1",members:[row("Student A",["community_outreach"]),row("Student B",["international_affairs"]),row("Student C",["community_outreach","international_affairs"])]},"faculty",faculty);
 const roster=await read("members",{chapterId:"c1"},"student",student);
 assert.equal(roster.items.length,3);assert.ok(roster.items.every(x=>x.hasAccount===false));
 const member=roster.items[0],a=(await read("chapter",{chapterId:"c1"}));
 assert.equal(a.activeCount,3);assert.equal(a.committees[0].count,2);
 await reject(read("members",{chapterId:"c1"}),"permission-denied");
 const committeeRoster=await read("members",{chapterId:"c1"},"officer",outreach);
 assert.equal(committeeRoster.items.length,2);assert.ok(committeeRoster.items.every(x=>!("hasAccount" in x)));
 await reject(write("createMembers",{chapterId:"c1",members:[row("No")]}, "officer",outreach),"permission-denied");
 await reject(write("createMembers",{chapterId:"c1",members:[row("Invalid",[],"active","13")]},"student",student),"invalid-argument");
 await invite("member","c1","member",member.version,"student",student,{memberId:member.id});
 const ma="member-c1-"+member.id;
 assert.deepEqual((await read("members",{chapterId:"c1"},"member",ma)).items.map(m=>m.id),[member.id]);
 await reject(read("invitations",{},"member",ma),"permission-denied");
 await reject(write("editMember",{chapterId:"c1",memberId:member.id,expectedVersion:1,fields:row("A")},"student",student),"aborted");
 await write("editMember",{chapterId:"c1",memberId:member.id,expectedVersion:2,fields:row("Student A",["community_outreach"],"graduated")},"student",student);
 assert.equal((await read("chapter",{chapterId:"c1"})).activeCount,2);
 assert.equal((await read("members",{chapterId:"c1"},"officer",outreach)).items.length,1);
 await reject(read("members",{chapterId:"c1"},"member",ma),"permission-denied");
 assert.equal(db.rows.get("networkAccounts/member/appointments/"+ma).status,"revoked");
 await write("releasePosition",{role:"member",scopeId:"c1",memberId:member.id,expectedVersion:3},"student",student);
 assert.equal(db.rows.get("networkChapters/c1/members/"+member.id).linkedUid,null);
});
test("invitation setup dispatch protects scope/version and never persists credentials",async()=>{
 const {db,invite,read,write,service,req}=fixture();
 await invite("district_representative","d1","dr",1);
 const r=await invite("faculty_representative","c1","faculty",0,"dr","district-d1");
 const id=r.invitationId;
 assert.equal(r.setupRequired,true);
 assert.deepEqual(Object.keys(r).sort(),["displayName","invitationId","setupRequired"]);
 const invitationDb=db.rows.get("networkInvitations/"+id);
 assert.equal(invitationDb.dispatchStatus,"not_requested");
 assert.equal("password" in invitationDb,false);
 assert.equal((await read("invitations",{},"dr","district-d1")).items.length,1);
 await reject(service.readPeople(req("dr","district-d1",{action:"invitations",payload:{}},false)),"unauthenticated");
 const prep=await write("prepareEmail",{invitationId:id},"dr","district-d1");
 assert.equal(prep.email,"faculty@example.test");
 await reject(write("reportEmail",{invitationId:id,attemptId:"fake",result:"requested"},"dr","district-d1"),"aborted");
 await write("reportEmail",{invitationId:id,attemptId:prep.attemptId,result:"requested"},"dr","district-d1");
 assert.equal(db.rows.get("networkInvitations/"+id).dispatchStatus,"reset_requested");
 await reject(write("prepareEmail",{invitationId:id},"dr","district-d1"),"resource-exhausted");
 db.rows.set("networkChapters/c1",{...db.rows.get("networkChapters/c1"),districtId:"d2"});
 assert.equal((await read("invitations",{},"dr","district-d1")).items.length,0);
 await reject(write("prepareEmail",{invitationId:id},"dr","district-d1"),"permission-denied");
});

test("Network and district invitation history never exposes ordinary member identities",async()=>{
 const {db,invite,read,write}=fixture();
 await invite("faculty_representative","c1","faculty",0);
 await invite("district_representative","d1","dr",1);
 await write("createMembers",{chapterId:"c1",members:[row("Local Student")]}, "faculty",faculty);
 const member=(await read("members",{chapterId:"c1"},"faculty",faculty)).items[0];
 const result=await invite("member","c1","student-private",member.version,"faculty",faculty,{memberId:member.id});
 const local=await read("invitations",{},"faculty",faculty);
 assert.ok(local.items.some(x=>x.id===result.invitationId));
 assert.ok(!(await read("invitations",{})).items.some(x=>x.id===result.invitationId));
 assert.ok(!(await read("invitations",{},"dr","district-d1")).items.some(x=>x.id===result.invitationId));
 await reject(write("prepareEmail",{invitationId:result.invitationId}),"permission-denied");
 assert.equal(db.rows.get("networkInvitations/"+result.invitationId).role,"member");
});

test("invitation attempts reserve quota before the external Auth side effect, even if a later grant is denied",async()=>{
 const {db,users,invite,created}=fixture();
 const day=new Date().toISOString().slice(0,10);
 db.rows.set("networkInvitationLimits/admin",{day,count:29});
 // Existing Auth account is suspended in Network; second transaction denies,
 // but the attempt still consumes quota before any further Auth operation.
 users.set("suspended@example.test",{uid:"suspended",email:"suspended@example.test",emailVerified:true,disabled:false});
 db.rows.set("networkAccounts/suspended",{status:"suspended",displayName:"Suspended"});
 await reject(invite("faculty_representative","c1","suspended",0),"failed-precondition");
 assert.equal(db.rows.get("networkInvitationLimits/admin").count,30);
 await reject(invite("faculty_representative","c1","rate-limited",0),"resource-exhausted");
 assert.ok(!created.includes("rate-limited"));
 assert.ok(!db.rows.has("networkChapters/c1/leadership/faculty_representative"));
});

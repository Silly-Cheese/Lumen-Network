// Actual Firestore Rules tests; never run against a production project.
import {test,before,after} from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {initializeTestEnvironment,assertSucceeds,assertFails} from "@firebase/rules-unit-testing";
import {doc,collection,collectionGroup,getDoc,getDocs,setDoc,updateDoc,deleteDoc,writeBatch} from "firebase/firestore";
const projectId="demo-lumen-network";
const endpoint=process.env.FIRESTORE_EMULATOR_HOST;
assert.match(endpoint||"",/^127\.0\.0\.1:\d+$/,"Use the loopback Firestore emulator; never a live project.");
const [host,port]=endpoint.split(":");let env;
const bare={role:"executive_admin",scopeType:"network",scopeId:"network",scopeLabel:"Network",status:"active"};
const locked=["networkDistricts/d1","networkChapters/c1","networkChapters/c1/leadership/faculty_representative","networkChapters/c1/members/m1","networkChapterMetrics/c1","networkInvitations/i1","networkInvitationLimits/owner","networkSettings/publicIntake","networkSettings/initialExecutiveBootstrap","networkDocuments/doc1","networkDocuments/doc1/revisions/r1","networkRequests/r1","networkRequests/r1/thread/t1","networkAnnouncements/a1","networkAccounts/owner/actionReceipts/owner/items/n1","networkInitiatives/i1","networkInitiativeMetrics/i1","networkInitiativeParticipations/p1","networkInitiativeParticipations/p1/impact/i1","networkChapterImpact/c1","networkChapterFinances/c1","networkChapterFinances/c1/entries/e1","networkChapterFinances/c1/resources/r1","networkEstablishmentApplications/a1","networkPublicIntakeLimits/day","networkEstablishedSchools/claim","networkPublicProfiles/c1","networkAuditLogs/a1"];
before(async()=>{
 env=await initializeTestEnvironment({projectId,firestore:{host,port:Number(port),rules:await readFile(new URL("../firestore.rules",import.meta.url),"utf8")}});
 await env.clearFirestore();
 await env.withSecurityRulesDisabled(async context=>{
  const db=context.firestore(),b=writeBatch(db);
  for(const uid of ["owner","other","suspended"]){b.set(doc(db,"networkAccounts",uid),{displayName:uid,status:uid==="suspended"?"suspended":"active"});b.set(doc(db,"networkAccounts",uid,"appointments","initial"),bare);}
  b.set(doc(db,"networkAccounts/orphan/appointments/initial"),bare);
  for(const path of locked)b.set(doc(db,path),{synthetic:"private test fixture",status:"published"});
  await b.commit();
 });
});
after(async()=>{await env?.clearFirestore();await env?.cleanup();});
const verified=uid=>env.authenticatedContext(uid,{email_verified:true}).firestore();
const unverified=uid=>env.authenticatedContext(uid,{email_verified:false}).firestore();
test("verified owners only: own account lookup and active own appointment collection",async()=>{
 const db=verified("owner");await assertSucceeds(getDoc(doc(db,"networkAccounts/owner")));
 await assertSucceeds(getDocs(collection(db,"networkAccounts/owner/appointments")));
 await assertFails(getDocs(collection(db,"networkAccounts")));
 await assertFails(getDoc(doc(db,"networkAccounts/other")));
 await assertFails(getDocs(collection(db,"networkAccounts/other/appointments")));
 await assertFails(getDocs(collectionGroup(db,"appointments")));
 await assertFails(getDoc(doc(unverified("owner"),"networkAccounts/owner")));
 await assertFails(getDocs(collection(unverified("owner"),"networkAccounts/owner/appointments")));
 const suspended=verified("suspended");
 await assertSucceeds(getDoc(doc(suspended,"networkAccounts/suspended")));
 await assertFails(getDocs(collection(suspended,"networkAccounts/suspended/appointments")));
 await assertFails(getDoc(doc(verified("orphan"),"networkAccounts/orphan/appointments/initial")));
 await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),"networkAccounts/owner")));
});
test("no account, role, ownership or schema escalation via client create/update/delete/batch",async()=>{
 const db=verified("owner"),account=doc(db,"networkAccounts/owner"),appt=doc(db,"networkAccounts/owner/appointments/initial");
 await assertFails(setDoc(doc(verified("stranger"),"networkAccounts/stranger"),{status:"active",role:"executive_admin"}));
 await assertFails(updateDoc(account,{status:"active",displayName:"x".repeat(800000),isAdmin:true}));
 await assertFails(updateDoc(appt,{role:"district_representative",scopeId:"someoneElse",createdAt:1}));
 await assertFails(setDoc(doc(db,"networkAccounts/owner/appointments/forged"),bare));
 await assertFails(deleteDoc(appt));await assertFails(deleteDoc(account));
 const batch=writeBatch(db);batch.set(doc(db,"networkAccounts/owner/appointments/forged"),bare);batch.set(doc(db,"networkAuditLogs/forged"),{role:"admin"});await assertFails(batch.commit());
 await assertFails(setDoc(doc(db,"networkAccounts/other"),{status:"active"}));
});
test("all operational and public-profile paths are private even to owner/admin or anonymous users",async()=>{
 const db=verified("owner"),guest=env.unauthenticatedContext().firestore();
 for(const path of locked){
  await assertFails(getDoc(doc(db,path)));
  await assertFails(getDoc(doc(guest,path)));
  await assertFails(setDoc(doc(db,path),{status:"active",uid:"owner",extra:"forged"}));
 }
 for(const name of ["networkChapters","networkEstablishmentApplications","networkPublicProfiles","networkAuditLogs","networkInvitations"])await assertFails(getDocs(collection(guest,name)));
 await assertFails(getDocs(collectionGroup(db,"members")));
});

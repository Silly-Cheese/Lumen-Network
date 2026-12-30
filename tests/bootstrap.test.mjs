import test from "node:test";
import assert from "node:assert/strict";
import {bootstrapInput,bootstrapDecision,bootstrapExecutive,EXECUTIVE_APPOINTMENT,PROJECT_ID} from "../scripts/bootstrap-admin-core.mjs";

const uid="MyFirebaseUid",active={status:"active"},initial={uid,account:null,appointment:null,marker:null,anyAccount:false};
test("bootstrap input accepts a valid copied UID and bounded name, rejects traversal",()=>{
 assert.deepEqual(bootstrapInput(" MyFirebaseUid "," Lumen Admin "),{uid,displayName:"Lumen Admin"});
 assert.throws(()=>bootstrapInput("../evil","Name"));
 assert.throws(()=>bootstrapInput(uid,""));
 assert.throws(()=>bootstrapInput(uid,"x".repeat(141)));
 assert.equal(PROJECT_ID,"lumen-network-cb42e");
});
test("bootstrap creates only on an empty Network, idempotently recognizes the original active role",()=>{
 assert.equal(bootstrapDecision(initial),"create");
 assert.equal(bootstrapDecision({...initial,account:active,appointment:EXECUTIVE_APPOINTMENT,marker:{uid},anyAccount:true}),"already-complete");
 for(const partial of [{anyAccount:true},{account:active},{appointment:EXECUTIVE_APPOINTMENT},{marker:{uid}},{marker:{uid:"other"}},{account:{status:"suspended"},appointment:EXECUTIVE_APPOINTMENT},{account:active,appointment:{...EXECUTIVE_APPOINTMENT,status:"inactive"}}]){
  assert.throws(()=>bootstrapDecision({...initial,...partial}),/No records changed/);
 }
});
test("bootstrap writes both records and one-time marker in a single transaction, never updates an existing account",async()=>{
 const writes=[],records=new Map();
 const ref=path=>({path,collection:n=>ref(path+"/"+n),doc:n=>ref(path+"/"+n),limit:()=>({path,query:true})});
 const tx={get:async r=>r.query?{empty:![...records.keys()].some(p=>/^networkAccounts\/[^/]+$/.test(p))}:{exists:records.has(r.path),data:()=>records.get(r.path)},create:(r,d)=>{assert.ok(!records.has(r.path));writes.push([r.path,d]);}};
 const db={collection:n=>ref(n),runTransaction:async fn=>{const result=await fn(tx);for(const [path,data] of writes)records.set(path,data);return result}};
 assert.equal(await bootstrapExecutive(db,{uid,displayName:"Admin"},()=>123),"created");
 assert.deepEqual(records.get("networkAccounts/"+uid),{displayName:"Admin",status:"active",createdAt:123});
 assert.deepEqual(records.get("networkAccounts/"+uid+"/appointments/executive-admin"),{...EXECUTIVE_APPOINTMENT,createdAt:123});
 assert.deepEqual(records.get("networkSettings/initialExecutiveBootstrap"),{uid,createdAt:123});
 assert.equal(writes.length,3);
 assert.equal(await bootstrapExecutive(db,{uid,displayName:"Different name"},()=>456),"already-complete");
 await assert.rejects(()=>bootstrapExecutive(db,{uid:"OtherUID",displayName:"Other"},()=>456),/No records changed/);
 assert.equal(writes.length,3);
});

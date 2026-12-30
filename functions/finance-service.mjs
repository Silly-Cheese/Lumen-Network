import { fail,checkedRecord,safeId,assertVersion } from "./domain.mjs";
import { loadPrincipal } from "./access.mjs";
import { noteText } from "./documents-domain.mjs";
import { assertFinance,entryInput,resourceInput,emptyFinance,applyFinanceDelta,DUES_CENTS } from "./finance-domain.mjs";

export function createFinanceService({db,FieldPath,FieldValue}){
 const chapters=db.collection("networkChapters"),finances=db.collection("networkChapterFinances"),audit=db.collection("networkAuditLogs");
 const PAGE=40,ts=()=>FieldValue.serverTimestamp();
 const iso=x=>x?.toDate instanceof Function?x.toDate().toISOString():null;
 function body(s,label){if(!s.exists)fail("not-found",label+" not found.");return s.data();}
 async function principal(tx,req,id){
  const p=await loadPrincipal(tx,db,req.auth,id);assertFinance(p);
  const chapter=body(await tx.get(chapters.doc(p.scopeId)),"Chapter");
  return {p,chapter,ref:finances.doc(p.scopeId)};
 }
 function collection(ref,kind){
  if(kind!=="entry"&&kind!=="resource")fail("invalid-argument","Choose finance ledger or resource log.");
  return ref.collection(kind==="entry"?"entries":"resources");
 }
 function auditWrite(tx,p,action,kind,id,v){
  tx.create(audit.doc(),{actorUid:p.uid,appointmentId:p.appointmentId,role:p.role,action,entity:"school_finance",entityId:id,details:{chapterId:p.scopeId,kind,version:v},createdAt:ts()});
 }
 function view(s){const r=s.data();return {id:s.id,...r.fields,status:r.status,version:r.version,voidReason:r.voidReason||"",createdAt:iso(r.createdAt),voidedAt:iso(r.voidedAt)};}
 async function readFinances(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const {chapter,p,ref}=await principal(tx,req,appointmentId);
   if(action==="list"){
    checkedRecord(payload,["kind"],["cursor"]);let q=collection(ref,payload.kind).orderBy(FieldPath.documentId());
    if(payload.cursor!=null)q=q.startAfter(safeId(payload.cursor,"Cursor"));
    const [records,total]=await Promise.all([tx.get(q.limit(PAGE+1)),tx.get(ref)]),visible=records.docs.slice(0,PAGE);
    return {chapter:{id:p.scopeId,name:chapter.name,status:chapter.status},totals:Object.fromEntries(Object.keys(emptyFinance()).map(k=>[k,total.exists?total.data()[k]??0:0])),items:visible.map(view),nextCursor:records.docs.length>PAGE?visible.at(-1).id:null,canWrite:chapter.status!=="archived",currency:"USD",duesCents:DUES_CENTS};
   }
   if(action==="detail"){
    checkedRecord(payload,["kind","recordId"]);const row=await tx.get(collection(ref,payload.kind).doc(safeId(payload.recordId,"Record")));
    if(!row.exists)fail("not-found","Record not found.");return {record:view(row),canWrite:chapter.status!=="archived"};
   }
   fail("invalid-argument","Unknown finance query.");
  },{readOnly:true});
 }
 async function writeFinances(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const {chapter,p,ref}=await principal(tx,req,appointmentId);
   if(chapter.status==="archived")fail("failed-precondition","Archived chapter financial records are read-only.");
   if(action==="create"){
    checkedRecord(payload,["kind","fields"]);const entries=collection(ref,payload.kind),fields=payload.kind==="entry"?entryInput(payload.fields):resourceInput(payload.fields);
    const total=await tx.get(ref),next=applyFinanceDelta(total.exists?total.data():emptyFinance(),payload.kind,fields,1),r=entries.doc();
    tx.create(r,{fields,status:"active",version:1,createdBy:p.uid,createdAt:ts(),updatedAt:ts()});
    tx.set(ref,{...next,updatedAt:ts()});auditWrite(tx,p,"finance_record",payload.kind,r.id,1);
    return {id:r.id,version:1};
   }
   if(action==="void"){
    checkedRecord(payload,["kind","recordId","expectedVersion","reason"]);const r=collection(ref,payload.kind).doc(safeId(payload.recordId,"Record")),snap=await tx.get(r),old=body(snap,"Record");
    assertVersion(old.version,payload.expectedVersion);
    if(old.status!=="active")fail("failed-precondition","This record is already void.");
    const reason=noteText(payload.reason,"Void reason",500,1),total=await tx.get(ref),next=applyFinanceDelta(total.exists?total.data():emptyFinance(),payload.kind,old.fields,-1);
    tx.update(r,{status:"void",version:old.version+1,voidReason:reason,voidedBy:p.uid,voidedAt:ts(),updatedAt:ts()});
    tx.set(ref,{...next,updatedAt:ts()});auditWrite(tx,p,"finance_void",payload.kind,r.id,old.version+1);
    return {id:r.id,version:old.version+1};
   }
   fail("invalid-argument","Unknown finance operation.");
  });
 }
 return {readFinances,writeFinances};
}

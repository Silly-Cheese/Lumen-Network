import { fail, checkedRecord, safeId, assertVersion } from "./domain.mjs";
import { loadPrincipal } from "./access.mjs";
import { assertChapterAccess } from "./people-domain.mjs";
import { assertDocumentUser,isReviewer,categoryAccess,assertLocalRecord,makeOptions,localAccessKeys,metadataInput,revisionInput,reviewInput,revisionId,documentActions,assertAction } from "./documents-domain.mjs";

export function createDocumentService({db,FieldPath,FieldValue}){
 const docs=db.collection("networkDocuments"),chapters=db.collection("networkChapters"),audit=db.collection("networkAuditLogs");
 const PAGE=50,ts=()=>FieldValue.serverTimestamp();
 const iso=x=>x?.toDate instanceof Function?x.toDate().toISOString():null;
 function body(s,label){if(!s.exists)fail("not-found",label+" not found.");return s.data();}
 async function principal(tx,req,aid){const p=await loadPrincipal(tx,db,req.auth,aid);assertDocumentUser(p);return p;}
 async function chapter(tx,p,id){
  const ref=chapters.doc(safeId(id,"Chapter")),snap=await tx.get(ref),c=snap.exists?snap.data():null;
  assertChapterAccess(p,ref.id,c);
  return c;
 }
 function paging(q,cursor){
  q=q.orderBy(FieldPath.documentId());
  if(cursor!=null)q=q.startAfter(safeId(cursor,"Cursor"));
  return q.limit(PAGE+1);
 }
 function split(rows){const visible=rows.slice(0,PAGE);return {visible,nextCursor:rows.length>PAGE?visible.at(-1).id:null};}
 function auditWrite(tx,p,action,docId,chapterId,details={}){
  tx.create(audit.doc(),{actorUid:p.uid,appointmentId:p.appointmentId,role:p.role,action,entity:"document",entityId:docId,details:{chapterId,...details},createdAt:ts()});
 }
 function visibleTo(p,r){
  // Reviewers never get a school's private draft or membership document.
  if(isReviewer(p))return r.visibility==="reviewable"&&r.category!=="membership_records"&&!!r.sharedRevision&&!!r.shared;
  return categoryAccess(p,r.category,r.committee);
 }
 function summary(id,r,p,c){
  const reviewer=isReviewer(p),fields=reviewer?r.shared:r.current;
  const status=reviewer?r.reviewStatus:r.status;
  // No disclosure of a later private draft, its revision counter, or time.
  return {id,chapterId:r.chapterId,chapterName:c.name,category:r.category,committee:r.committee,visibility:r.visibility,title:fields.title,documentDate:fields.documentDate,revision:reviewer?r.sharedRevision:r.currentRevision,status,updatedAt:iso(reviewer?r.sharedUpdatedAt:r.updatedAt),...(reviewer?{}:{lastSubmittedRevision:r.sharedRevision||null,lastReviewStatus:r.sharedRevision?r.reviewStatus:null}),actions:documentActions(p,r,c)};
 }
 function revView(s){
  const r=s.data();
  return {number:r.number,...r.fields,createdAt:iso(r.createdAt),submitted:r.submitted===true,submittedAt:iso(r.submittedAt),reviewStatus:r.reviewStatus||null,reviewNote:r.reviewNote||"",reviewedAt:iso(r.reviewedAt)};
 }
 async function lookup(tx,p,id){
  const ref=docs.doc(safeId(id,"Document")),r=body(await tx.get(ref),"Document");
  const c=await chapter(tx,p,r.chapterId);
  if(!visibleTo(p,r))fail("permission-denied","This document is not available to your appointment.");
  return {ref,r,c};
 }
 // Page a district queue by its live chapters, not by a cached district ID
 // or by scanning another district's submissions. The cursor is a position,
 // not an authorization grant. A transfer is checked again on each request.
 async function districtQueue(tx,p,cursor){
  let resume=null;
  if(cursor!=null){
   if(typeof cursor!=="string"||cursor.length>304)fail("invalid-argument","Invalid queue cursor.");
   const parts=cursor.split(":");
   if(parts.length!==2)fail("invalid-argument","Invalid queue cursor.");
   resume={chapterId:safeId(parts[0],"Queue chapter"),docId:parts[1]?safeId(parts[1],"Queue document"):null};
  }
  let cq=chapters.where("districtId","==",p.scopeId).orderBy(FieldPath.documentId());
  if(resume)cq=cq.startAfter(resume.chapterId);
  const snapshots=(await tx.get(cq.limit(21))).docs;
  const entries=snapshots.slice(0,20).map(s=>({id:s.id,chapter:s.data(),after:null}));
  const moreChapters=snapshots.length>20;
  if(resume?.docId){
   const current=await tx.get(chapters.doc(resume.chapterId));
   if(current.exists&&current.data().districtId===p.scopeId)entries.unshift({id:resume.chapterId,chapter:current.data(),after:resume.docId});
  }
  const items=[];
  for(let i=0;i<entries.length;i++){
   const entry=entries[i],last=i===entries.length-1;
   if(entry.chapter.status==="archived")continue;
   let q=docs.where("pendingChapterId","==",entry.id).orderBy(FieldPath.documentId());
   if(entry.after)q=q.startAfter(entry.after);
   const remaining=PAGE-items.length;
   const rows=(await tx.get(q.limit(remaining+1))).docs;
   for(const s of rows.slice(0,remaining)){
    const r=s.data();
    if(r.chapterId===entry.id&&r.reviewStatus==="submitted"&&visibleTo(p,r))items.push(summary(s.id,r,p,entry.chapter));
   }
   if(rows.length>remaining)return {items,nextCursor:entry.id+":"+rows[remaining-1].id};
   if(items.length>=PAGE)return {items,nextCursor:!last||moreChapters?entry.id+":":null};
  }
  return {items,nextCursor:moreChapters?entries.at(-1).id+":":null};
 }
 async function readDocuments(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,appointmentId);
   if(action==="list"){
    checkedRecord(payload,["chapterId"],["cursor"]);
    const id=safeId(payload.chapterId,"Chapter"),c=await chapter(tx,p,id);
    const q=isReviewer(p)?docs.where("reviewChapterId","==",id):docs.where("localAccessKeys","array-contains",id+"|"+p.role);
    const {visible,nextCursor}=split((await tx.get(paging(q,payload.cursor))).docs);
    const items=visible.filter(s=>s.data().chapterId===id&&visibleTo(p,s.data())).map(s=>summary(s.id,s.data(),p,c));
    // A page can be empty when records are outside this role. Its cursor is
    // just a pagination boundary, never an authorization credential.
    return {items,nextCursor,chapter:{id,name:c.name,status:c.status},createOptions:c.status==="archived"?[]:makeOptions(p)};
   }
   if(action==="queue"){
    checkedRecord(payload,[],["cursor"]);
    if(!isReviewer(p))fail("permission-denied","Only district and Network reviewers may view the review queue.");
    if(p.scope==="district")return districtQueue(tx,p,payload.cursor);
    const {visible,nextCursor}=split((await tx.get(paging(docs.where("reviewStatus","==","submitted"),payload.cursor))).docs);
    const chapterIds=[...new Set(visible.map(s=>s.data().chapterId))];
    const related=await Promise.all(chapterIds.map(async id=>[id,await tx.get(chapters.doc(safeId(id,"Chapter")))]));
    const map=new Map(related.filter(([,s])=>s.exists).map(([id,s])=>[id,s.data()]));
    const items=visible.filter(s=>{const r=s.data(),c=map.get(r.chapterId);return c&&c.status!=="archived"&&visibleTo(p,r)&&(p.scope==="network"||c.districtId===p.scopeId);}).map(s=>summary(s.id,s.data(),p,map.get(s.data().chapterId)));
    return {items,nextCursor};
   }
   if(action==="detail"){
    checkedRecord(payload,["documentId"],["cursor"]);
    const {ref,r,c}=await lookup(tx,p,payload.documentId),reviewer=isReviewer(p);
    let q=ref.collection("revisions");
    if(reviewer)q=q.where("submitted","==",true);
    const {visible,nextCursor}=split((await tx.get(paging(q,payload.cursor))).docs);
    const revisionNumber=reviewer?r.sharedRevision:r.currentRevision;
    const revision=body(await tx.get(ref.collection("revisions").doc(revisionId(revisionNumber))),"Current revision");
    if(reviewer&&revision.submitted!==true)fail("permission-denied","This revision has not been submitted.");
    return {document:{...summary(ref.id,r,p,c),notificationVersion:r.sharedVersion||null,url:revision.fields.url,note:revision.fields.note,reviewNote:revision.reviewNote||"",reviewedAt:iso(revision.reviewedAt),submittedAt:iso(revision.submittedAt),revisionCreatedAt:iso(revision.createdAt),...(reviewer&&!documentActions(p,r,c).review?{}:{version:r.version}),...(!reviewer&&r.sharedRevision&&r.currentRevision!==r.sharedRevision?{lastReviewNote:r.sharedReviewNote||""}:{})},revisions:visible.map(revView),nextCursor};
   }
   fail("invalid-argument","Unknown Document Center query.");
  },{readOnly:true});
 }
 async function writeDocuments(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,appointmentId);
   if(action==="create"){
    checkedRecord(payload,["chapterId","category","committee","visibility","fields"]);
    const id=safeId(payload.chapterId,"Chapter"),c=await chapter(tx,p,id);
    if(c.status==="archived")fail("failed-precondition","Archived chapter records are read-only.");
    const meta=metadataInput(p,payload.category,payload.committee,payload.visibility),fields=revisionInput(payload.fields),ref=docs.doc();
    tx.create(ref,{chapterId:id,...meta,localAccessKeys:localAccessKeys(id,meta.category,meta.committee),reviewChapterId:null,pendingChapterId:null,current:fields,currentRevision:1,status:"draft",shared:null,sharedRevision:null,sharedVersion:null,localReviewKeys:[],reviewableNotice:false,reviewStatus:"unsubmitted",sharedReviewNote:"",version:1,createdBy:p.uid,createdAt:ts(),updatedAt:ts()});
    tx.create(ref.collection("revisions").doc(revisionId(1)),{number:1,fields,createdBy:p.uid,createdAt:ts(),submitted:false});
    auditWrite(tx,p,"document_create",ref.id,id,{revision:1,category:meta.category,visibility:meta.visibility});
    return {id:ref.id,version:1};
   }
   const extra=action==="revise"?["fields"]:action==="submit"?["confirmShare"]:action==="review"?["revision","decision","note"]:action==="changeVisibility"?["visibility"]:[];
   if(!["revise","submit","review","withdraw","archive","restore","changeVisibility"].includes(action))fail("invalid-argument","Unknown Document Center operation.");
   checkedRecord(payload,["documentId","expectedVersion",...extra]);
   const {ref,r,c}=await lookup(tx,p,payload.documentId);
   if(action!=="review")assertLocalRecord(p,r);
   else if(!isReviewer(p))fail("permission-denied","Only authorized district or Network reviewers may review submissions.");
   assertVersion(r.version,payload.expectedVersion);assertAction(p,r,c,action);
   const nextVersion=r.version+1,common={version:nextVersion,updatedAt:ts(),updatedBy:p.uid};
   if(action==="changeVisibility"){
    const meta=metadataInput(p,r.category,r.committee,payload.visibility);
    if(meta.visibility===r.visibility)fail("failed-precondition","This document already uses that sharing scope.");
    tx.update(ref,{...common,visibility:meta.visibility});
    auditWrite(tx,p,"document_change_visibility",ref.id,r.chapterId,{visibility:meta.visibility});
   }else if(action==="revise"){
    const fields=revisionInput(payload.fields),number=r.currentRevision+1;
    const rev=ref.collection("revisions").doc(revisionId(number));
    tx.create(rev,{number,fields,createdBy:p.uid,createdAt:ts(),submitted:false});
    tx.update(ref,{...common,current:fields,currentRevision:number,status:"draft"});
    auditWrite(tx,p,"document_revise",ref.id,r.chapterId,{revision:number});
   }else if(action==="submit"){
    if(payload.confirmShare!==true)fail("invalid-argument","Confirm that this link and its contents are appropriate for district and Network review.");
    // Check the stored snapshot again: membership documentation cannot be shared.
    if(r.category==="membership_records"||r.visibility!=="reviewable")fail("permission-denied","This record must remain local.");
    const rev=ref.collection("revisions").doc(revisionId(r.currentRevision));
    const current=body(await tx.get(rev),"Current revision");
    if(current.submitted)fail("failed-precondition","Create a new revision before resubmitting.");
    tx.update(rev,{submitted:true,submittedAt:ts(),submittedBy:p.uid,reviewStatus:"submitted",reviewNote:""});
    tx.update(ref,{...common,status:"submitted",reviewStatus:"submitted",reviewChapterId:r.chapterId,pendingChapterId:r.chapterId,sharedRevision:r.currentRevision,sharedVersion:nextVersion,localReviewKeys:r.localAccessKeys,reviewableNotice:true,shared:r.current,sharedUpdatedAt:ts(),sharedReviewNote:""});
    auditWrite(tx,p,"document_submit",ref.id,r.chapterId,{revision:r.currentRevision});
   }else if(action==="review"){
    if(payload.revision!==r.sharedRevision)fail("aborted","This revision changed. Refresh before reviewing.");
    const result=reviewInput(payload.decision,payload.note),rev=ref.collection("revisions").doc(revisionId(r.sharedRevision));
    const current=body(await tx.get(rev),"Submitted revision");
    if(!current.submitted||current.reviewStatus!=="submitted")fail("failed-precondition","This revision is no longer awaiting review.");
    tx.update(rev,{reviewStatus:result.decision,reviewNote:result.note,reviewedAt:ts(),reviewedBy:p.uid,reviewerRole:p.role});
    tx.update(ref,{...common,status:result.decision,reviewStatus:result.decision,pendingChapterId:null,sharedVersion:nextVersion,sharedReviewNote:result.note,sharedUpdatedAt:ts()});
    auditWrite(tx,p,"document_review",ref.id,r.chapterId,{revision:r.sharedRevision,decision:result.decision});
   }else if(action==="withdraw"){
    const rev=ref.collection("revisions").doc(revisionId(r.sharedRevision));
    const current=body(await tx.get(rev),"Submitted revision");
    if(!current.submitted||current.reviewStatus!=="submitted")fail("failed-precondition","This revision is no longer awaiting review.");
    tx.update(rev,{reviewStatus:"withdrawn",withdrawnAt:ts(),withdrawnBy:p.uid});
    tx.update(ref,{...common,status:"withdrawn",reviewStatus:"withdrawn",pendingChapterId:null,sharedVersion:nextVersion,sharedUpdatedAt:ts()});
    auditWrite(tx,p,"document_withdraw",ref.id,r.chapterId,{revision:r.sharedRevision});
   }else if(action==="archive"){
    tx.update(ref,{...common,status:"archived",preArchiveStatus:r.status,preArchiveReviewStatus:r.reviewStatus,...(r.sharedRevision?{reviewStatus:"archived",sharedVersion:nextVersion,sharedUpdatedAt:ts()}:{}),archivedAt:ts()});
    auditWrite(tx,p,"document_archive",ref.id,r.chapterId);
   }else{
    if(!["draft","reviewed","changes_requested","withdrawn"].includes(r.preArchiveStatus))fail("failed-precondition","This record cannot be restored.");
    tx.update(ref,{...common,status:r.preArchiveStatus,reviewStatus:r.preArchiveReviewStatus,...(r.sharedRevision?{sharedVersion:nextVersion,sharedUpdatedAt:ts()}:{}),archivedAt:null,restoredAt:ts()});
    auditWrite(tx,p,"document_restore",ref.id,r.chapterId);
   }
   if(["submit","review","withdraw"].includes(action)||r.sharedRevision&&["archive","restore"].includes(action)){
    tx.set(db.collection("networkAccounts").doc(p.uid).collection("actionReceipts").doc(p.appointmentId).collection("items").doc("document-"+ref.id),{seenVersion:nextVersion,updatedAt:ts()});
   }
   return {id:ref.id,version:nextVersion};
  });
 }
 return {readDocuments,writeDocuments};
}

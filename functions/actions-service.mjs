import { fail,checkedRecord,safeId,assertVersion,version } from "./domain.mjs";
import { loadPrincipal } from "./access.mjs";
import { ROLE_LABELS,OFFICER_COMMITTEE } from "./people-domain.mjs";
import { noteText,assertDocumentUser,isReviewer as isDocumentReviewer,categoryAccess as documentCategoryAccess } from "./documents-domain.mjs";
import { REQUEST_TYPES,OPEN_STATES,isNetwork,isDistrict,isLiaison,canRequests,canOriginate,assertRequests,requestAccessKeys,requestFields,requestOrigin,canSeeRequest,requestActions,requestedStatus,threadInput,canPublish,announcementAudience,announcementFields,announcementActions,canSeeAnnouncement } from "./actions-domain.mjs";

export function createActionService({db,FieldPath,FieldValue}){
 const documents=db.collection("networkDocuments"),requests=db.collection("networkRequests"),announcements=db.collection("networkAnnouncements"),chapters=db.collection("networkChapters"),districts=db.collection("networkDistricts"),accounts=db.collection("networkAccounts"),audit=db.collection("networkAuditLogs");
 const PAGE=40,CHAPTER_SCAN=15,ts=()=>FieldValue.serverTimestamp();
 const iso=x=>x?.toDate instanceof Function?x.toDate().toISOString():null;
 const label=p=>ROLE_LABELS[p.role]||"Network representative";
 function body(s,name){if(!s.exists)fail("not-found",name+" not found.");return s.data();}
 const principal=(tx,req,id)=>loadPrincipal(tx,db,req.auth,id);
 function cache(tx){
  const memo=new Map();
  return async (kind,id)=>{
   if(!id)return null;
   id=safeId(id,kind);
   const key=kind+"|"+id;
   if(!memo.has(key))memo.set(key,tx.get((kind==="chapter"?chapters:districts).doc(id)).then(s=>s.exists?s.data():null));
   return memo.get(key);
  };
 }
 async function requestContext(get,r){
  const chapter=r.originType==="chapter"?await get("chapter",r.originId):null;
  const district=await get("district",r.originType==="district"?r.originId:chapter?.districtId);
  return {chapter,district};
 }
 async function announceContext(get,p,a){
  const [currentChapter,audienceChapter,audienceDistrict,originChapter,originDistrict]=await Promise.all([
   p.scope==="chapter"?get("chapter",p.scopeId):null,a.audienceType==="chapter"?get("chapter",a.audienceId):null,
   a.audienceType==="district"?get("district",a.audienceId):null,a.originType==="chapter"?get("chapter",a.originId):null,a.originType==="district"?get("district",a.originId):null
  ]);
  const originActive=a.originType==="network"||a.originType==="chapter"&&!!originChapter&&originChapter.status!=="archived"||a.originType==="district"&&!!originDistrict&&originDistrict.status!=="archived";
  const targetActive=a.audienceType==="network"||a.audienceType==="district"&&!!audienceDistrict&&audienceDistrict.status!=="archived"||
   a.audienceType==="chapter"&&!!audienceChapter&&audienceChapter.status!=="archived"&&(a.originType!=="district"||audienceChapter.districtId===a.originId);
  return {currentChapter,audienceChapter,audienceDistrict,originChapter,originDistrict,originActive,targetActive};
 }
 function paging(q,cursor,limit){
  q=q.orderBy(FieldPath.documentId());
  if(cursor!=null)q=q.startAfter(safeId(cursor,"Cursor"));
  return q.limit(limit+1);
 }
 async function pageSimple(tx,q,cursor,project,limit=PAGE){
  const rows=(await tx.get(paging(q,cursor,limit))).docs,visible=rows.slice(0,limit);
  const mapped=await Promise.all(visible.map(project));
  return {items:mapped.filter(Boolean),nextCursor:rows.length>limit?visible.at(-1).id:null};
 }
 // District pagination begins with the district-level feed, then follows
 // live chapter ownership. No district transfer requires rewriting records.
 async function pageDistrict(tx,p,baseQuery,chapterQuery,cursor,project){
  let phase="base",baseCursor=null,chapterCursor=null,recordCursor=null;
  if(cursor!=null){
   if(typeof cursor!=="string"||cursor.length>304)fail("invalid-argument","Invalid district feed cursor.");
   const parts=cursor.split(":");
   if(parts.length===2&&parts[0]==="b")baseCursor=safeId(parts[1],"Feed cursor");
   else if(parts.length===3&&parts[0]==="c"){
    phase="chapters";chapterCursor=parts[1]?safeId(parts[1],"Chapter cursor"):null;recordCursor=parts[2]?safeId(parts[2],"Record cursor"):null;
    if(recordCursor&&!chapterCursor)fail("invalid-argument","Invalid district feed cursor.");
   }else fail("invalid-argument","Invalid district feed cursor.");
  }
  const items=[];
  if(phase==="base"&&baseQuery){
   const first=await pageSimple(tx,baseQuery,baseCursor,project);
   items.push(...first.items);
   if(first.nextCursor)return {items,nextCursor:"b:"+first.nextCursor};
   if(items.length===PAGE)return {items,nextCursor:"c::"};
  }
  let cq=chapters.where("districtId","==",p.scopeId).orderBy(FieldPath.documentId());
  if(chapterCursor)cq=cq.startAfter(chapterCursor);
  const snapshots=(await tx.get(cq.limit(CHAPTER_SCAN+1))).docs;
  const entries=snapshots.slice(0,CHAPTER_SCAN).map(s=>({id:s.id,chapter:s.data(),after:null}));
  const hasMore=snapshots.length>CHAPTER_SCAN;
  if(recordCursor){
   const snap=await tx.get(chapters.doc(chapterCursor));
   if(snap.exists&&snap.data().districtId===p.scopeId)entries.unshift({id:snap.id,chapter:snap.data(),after:recordCursor});
  }
  for(let i=0;i<entries.length;i++){
   const e=entries[i],remaining=PAGE-items.length;
   const result=await pageSimple(tx,chapterQuery(e.id),e.after,project,remaining);
   items.push(...result.items);
   if(result.nextCursor)return {items,nextCursor:"c:"+e.id+":"+result.nextCursor};
   if(items.length>=PAGE)return {items,nextCursor:i<entries.length-1||hasMore?"c:"+e.id+":":null};
  }
  return {items,nextCursor:hasMore?"c:"+entries.at(-1).id+":":null};
 }
 function receiptRef(p,kind,id){return accounts.doc(p.uid).collection("actionReceipts").doc(p.appointmentId).collection("items").doc(kind+"-"+id);}
 async function receipts(tx,p,kind,items){
  return Promise.all(items.map(async r=>{
   if(!r.notifiable)return {...r,unread:false};
   const snap=await tx.get(receiptRef(p,kind,r.id)),seen=snap.exists?snap.data().seenVersion:0;
   return {...r,unread:!(Number.isSafeInteger(seen)&&seen>=r.version)};
  }));
 }
 function seenWrite(tx,p,kind,id,v){tx.set(receiptRef(p,kind,id),{seenVersion:v,updatedAt:ts()});}
 function auditWrite(tx,p,action,kind,id,details={}){
  tx.create(audit.doc(),{actorUid:p.uid,appointmentId:p.appointmentId,role:p.role,action,entity:kind,entityId:id,details,createdAt:ts()});
 }
 function assignee(r,ctx){
  const a=r.assignment;
  if(!a)return null;
  if(a.scope==="district"&&(r.route!=="district"||a.scopeId!==ctx.chapter?.districtId||a.uid!==ctx.district?.representativeUid))return null;
  if(a.scope==="network"&&r.route!=="network")return null;
  return {name:a.name,role:a.role};
 }
 function requestView(id,r,p,ctx){
  return {id,originType:r.originType,originId:r.originId,originName:ctx.chapter?.name||ctx.district?.name||r.originName,chapterDistrictName:r.originType==="chapter"?ctx.district?.name||"District unavailable":null,
   title:r.fields.title,type:r.fields.type,committee:r.fields.committee,urgency:r.fields.urgency,targetDate:r.fields.targetDate,status:r.status,route:r.route||null,assignment:assignee(r,ctx),version:r.version,
   updatedAt:iso(r.updatedAt),createdAt:iso(r.createdAt),submittedAt:iso(r.submittedAt),lastEvent:r.lastEvent||"Draft saved",notifiable:r.shared===true,actions:requestActions(p,r,ctx)};
 }
 function announcementView(id,a,p,ctx){
  const audience=a.audienceType==="network"?"Entire Network":ctx.audienceChapter?.name||ctx.audienceDistrict?.name||a.audienceName;
  return {id,title:a.fields.title,originType:a.originType,originName:ctx.originChapter?.name||ctx.originDistrict?.name||a.originName,audienceType:a.audienceType,audienceId:a.audienceId,audienceName:audience,status:a.status,version:a.version,updatedAt:iso(a.updatedAt),createdAt:iso(a.createdAt),lastEvent:a.status==="retracted"?"Announcement retracted":a.version===1?"Announcement published":"Announcement updated",notifiable:a.status==="published",actions:announcementActions(p,a,ctx)};
 }
 async function lookupRequest(tx,p,get,id){
  assertRequests(p);const ref=requests.doc(safeId(id,"Request")),r=body(await tx.get(ref),"Request"),ctx=await requestContext(get,r);
  if(!canSeeRequest(p,r,ctx.chapter))fail("permission-denied","This request is outside your current appointment.");
  return {ref,r,ctx};
 }
 async function lookupAnnouncement(tx,p,get,id){
  const ref=announcements.doc(safeId(id,"Announcement")),a=body(await tx.get(ref),"Announcement"),ctx=await announceContext(get,p,a);
  if(!canSeeAnnouncement(p,a,ctx.currentChapter,ctx.audienceChapter))fail("permission-denied","This announcement is outside your current appointment.");
  return {ref,a,ctx};
 }
 async function listRequests(tx,p,get,cursor,noticeOnly){
  assertRequests(p);
  const project=async s=>{
   const r=s.data(),ctx=await requestContext(get,r);
   return canSeeRequest(p,r,ctx.chapter)&&(!noticeOnly||r.shared)?requestView(s.id,r,p,ctx):null;
  };
  let result;
  if(isNetwork(p))result=await pageSimple(tx,requests.where("shared","==",true),cursor,project);
  else if(isDistrict(p))result=await pageDistrict(tx,p,requests.where(noticeOnly?"sharedDistrictOriginId":"districtOriginId","==",p.scopeId),id=>requests.where("sharedChapterId","==",id),cursor,project);
  else result=await pageSimple(tx,requests.where(noticeOnly?"localNotifiedKeys":"localAccessKeys","array-contains",p.scopeId+"|"+p.role),cursor,project);
  result.items=await receipts(tx,p,"request",result.items);
  return result;
 }
 async function listAnnouncements(tx,p,get,cursor,noticeOnly){
  const project=async s=>{
   const a=s.data(),ctx=await announceContext(get,p,a);
   return canSeeAnnouncement(p,a,ctx.currentChapter,ctx.audienceChapter)&&(!noticeOnly||a.status==="published")?announcementView(s.id,a,p,ctx):null;
  };
  let result;
  if(isNetwork(p))result=await pageSimple(tx,announcements.where("oversight","==",true),cursor,project);
  else if(isDistrict(p))result=await pageDistrict(tx,p,announcements.where("districtFeedKey","in",["network","district|"+p.scopeId]),id=>announcements.where("networkChapterFeedKey","==",id),cursor,project);
  else{
   const c=await get("chapter",p.scopeId);
   if(!c)fail("permission-denied","The chapter is unavailable.");
   const keys=["network","chapter|"+p.scopeId];if(c.districtId)keys.push("district|"+c.districtId);
   result=await pageSimple(tx,announcements.where("audienceKey","in",keys),cursor,project);
  }
  result.items=await receipts(tx,p,"announcement",result.items);
  return result;
 }
 async function documentNotice(tx,p,get,s){
  const r=s.data(),c=await get("chapter",r.chapterId);
  if(!c||r.visibility!=="reviewable"||r.category==="membership_records"||!r.sharedRevision||!r.shared||!Number.isSafeInteger(r.sharedVersion)||r.sharedVersion<1)return null;
  const visible=isDocumentReviewer(p)?p.scope==="network"||c.districtId===p.scopeId:p.scope==="chapter"&&p.scopeId===r.chapterId&&documentCategoryAccess(p,r.category,r.committee);
  if(!visible)return null;
  return {id:s.id,chapterId:r.chapterId,originName:c.name,title:r.shared.title,status:r.reviewStatus,version:r.sharedVersion,
   updatedAt:iso(r.sharedUpdatedAt),lastEvent:({submitted:"Document submitted",reviewed:"Document reviewed",changes_requested:"Document corrections requested",withdrawn:"Document submission withdrawn",archived:"Document archived"})[r.reviewStatus]||"Document updated",
   notifiable:true};
 }
 async function listDocumentUpdates(tx,p,get,cursor){
  assertDocumentUser(p);
  const project=s=>documentNotice(tx,p,get,s);
  let result;
  if(p.scope==="network")result=await pageSimple(tx,documents.where("reviewableNotice","==",true),cursor,project);
  else if(p.scope==="district")result=await pageDistrict(tx,p,null,id=>documents.where("reviewChapterId","==",id),cursor,project);
  else result=await pageSimple(tx,documents.where("localReviewKeys","array-contains",p.scopeId+"|"+p.role),cursor,project);
  result.items=await receipts(tx,p,"document",result.items);
  return result;
 }
 function threadView(s){
  const m=s.data();
  return {id:s.id,event:m.event,actorRole:m.actorRole,actorScope:m.actorScope,actorLabel:m.actorLabel,message:m.message||"",link:m.link||"",createdAt:iso(m.createdAt)};
 }
 async function readActions(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,appointmentId),get=cache(tx);
   if(action==="requests"||action==="announcements"){
    checkedRecord(payload,[],["cursor"]);
    const result=action==="requests"?await listRequests(tx,p,get,payload.cursor,false):await listAnnouncements(tx,p,get,payload.cursor,false);
    const own=p.scope==="network"?{status:"active"}:await get(p.scope,p.scopeId);
    return {...result,canCreate:!!own&&own.status!=="archived"&&(action==="requests"?canOriginate(p):canPublish(p)),
     ...(action==="requests"?{committee:isDistrict(p)?null:OFFICER_COMMITTEE[p.role]||null}:{} )};
   }
   if(action==="notifications"){
    checkedRecord(payload,["kind"],["cursor"]);
    if(payload.kind==="request")return listRequests(tx,p,get,payload.cursor,true);
    if(payload.kind==="announcement")return listAnnouncements(tx,p,get,payload.cursor,true);
    if(payload.kind==="document")return listDocumentUpdates(tx,p,get,payload.cursor);
    fail("invalid-argument","Choose request, document, or announcement updates.");
   }
   if(action==="request"){
    checkedRecord(payload,["requestId"],["cursor"]);
    const {ref,r,ctx}=await lookupRequest(tx,p,get,payload.requestId);
    const rows=(await tx.get(paging(ref.collection("thread"),payload.cursor,PAGE))).docs,visible=rows.slice(0,PAGE);
    return {request:{...requestView(ref.id,r,p,ctx),description:r.fields.description,link:r.fields.link},thread:visible.map(threadView),nextCursor:rows.length>PAGE?visible.at(-1).id:null};
   }
   if(action==="announcement"){
    checkedRecord(payload,["announcementId"]);
    const {ref,a,ctx}=await lookupAnnouncement(tx,p,get,payload.announcementId);
    return {announcement:{...announcementView(ref.id,a,p,ctx),message:a.fields.message,link:a.fields.link}};
   }
   fail("invalid-argument","Unknown Action Center query.");
  },{readOnly:true});
 }
 function eventWrite(tx,ref,p,v,event,message="",link=""){
  tx.create(ref.collection("thread").doc("v"+String(v).padStart(12,"0")),{event,actorRole:p.role,actorScope:p.scope,actorLabel:label(p),message,link,createdAt:ts()});
 }
 async function createRequest(tx,p,get,payload){
  assertRequests(p);if(!canOriginate(p))fail("permission-denied","This appointment cannot originate requests.");
  checkedRecord(payload,["fields"]);
  const fields=requestFields(payload.fields,p),ctx=await requestContext(get,{originType:p.scope,originId:p.scopeId}),origin=ctx.chapter||ctx.district;
  if(!origin||origin.status==="archived")fail("failed-precondition","Archived or unavailable workspaces cannot create requests.");
  const ref=requests.doc(),keys=p.scope==="chapter"?requestAccessKeys(p.scopeId,fields.committee):[];
  tx.create(ref,{originType:p.scope,originId:p.scopeId,originName:origin.name,fields,localAccessKeys:keys,localNotifiedKeys:[],districtOriginId:isDistrict(p)?p.scopeId:null,sharedDistrictOriginId:null,sharedChapterId:null,
   version:1,createdBy:p.uid,createdAt:ts(),updatedAt:ts(),status:"draft",route:null,assignment:null,shared:false,lastEvent:"Draft saved"});
  auditWrite(tx,p,"request_create","request",ref.id,{originType:p.scope,originId:p.scopeId,category:fields.type});
  return {id:ref.id,version:1};
 }
 async function manageRequest(tx,p,get,action,payload){
  const extra={editRequest:["fields"],submitRequest:["confirmShare"],reply:["message","link"],setStatus:["status","note"],escalate:["note"],returnDistrict:["note"],reopen:["note"],withdraw:["note"],claim:[],release:[]}[action];
  checkedRecord(payload,["requestId","expectedVersion",...extra]);
  const {ref,r,ctx}=await lookupRequest(tx,p,get,payload.requestId);
  assertVersion(r.version,payload.expectedVersion);
  const op={editRequest:"edit",submitRequest:"submit",setStatus:"status"}[action]||action;
  if(!requestActions(p,r,ctx)[op])fail("failed-precondition","This action is not available for your appointment or the request's current status.");
  const v=r.version+1,patch={version:v,updatedAt:ts(),updatedBy:p.uid};
  let event=action,message="",link="",lastEvent="",shared=r.shared===true;
  if(action==="editRequest"){patch.fields=requestFields(payload.fields,p,r.fields.committee);lastEvent="Draft edited";}
  else if(action==="submitRequest"){
   if(payload.confirmShare!==true)fail("invalid-argument","Confirm that the request is appropriate for its district and Network audience.");
   shared=true;Object.assign(patch,{shared:true,submittedAt:ts(),status:"submitted",route:r.originType==="district"||!ctx.district?.representativeUid?"network":"district",sharedChapterId:r.originType==="chapter"?r.originId:null,sharedDistrictOriginId:r.originType==="district"?r.originId:null,localNotifiedKeys:r.localAccessKeys});
   event="submitted";lastEvent="Request submitted";
  }else if(action==="reply"){
   const input=threadInput({message:payload.message,link:payload.link});message=input.message;link=input.link;
   lastEvent="New reply";
   if(r.status==="waiting"&&requestOrigin(p,r,ctx.chapter)){patch.status="in_progress";lastEvent="Origin replied; request in progress";}
  }else if(action==="claim"){
   const account=body(await tx.get(accounts.doc(p.uid)),"Account");
   patch.assignment={uid:p.uid,appointmentId:p.appointmentId,role:p.role,scope:p.scope,scopeId:p.scopeId,name:typeof account.displayName==="string"?account.displayName.slice(0,140):label(p)};
   lastEvent="Handler assigned";
  }else if(action==="release"){patch.assignment=null;lastEvent="Handler released";}
  else if(action==="setStatus"){
   const input=requestedStatus(payload.status,r.status,payload.note);patch.status=input.status;message=input.note;
   lastEvent={in_progress:"Work in progress",waiting:"Waiting for origin response",resolved:"Request resolved"}[input.status];event=input.status;
  }else if(action==="escalate"||action==="returnDistrict"){
   message=noteText(payload.note,"Routing note",1500,1);patch.route=action==="escalate"?"network":"district";patch.assignment=null;patch.status="submitted";
   lastEvent=action==="escalate"?"Escalated to Network":"Returned to district";
  }else if(action==="reopen"){
   message=noteText(payload.note,"Reopening note",1500,1);patch.status="submitted";patch.assignment=null;lastEvent="Request reopened";
  }else if(action==="withdraw"){
   message=noteText(payload.note,"Withdrawal note",1500);patch.status="withdrawn";patch.assignment=null;lastEvent="Request withdrawn";
  }
  patch.lastEvent=lastEvent;
  tx.update(ref,patch);
  if(shared){
   eventWrite(tx,ref,p,v,event,message,link);seenWrite(tx,p,"request",ref.id,v);
  }
  auditWrite(tx,p,"request_"+action,"request",ref.id,{version:v,originId:r.originId,...(patch.route?{route:patch.route}:{}),...(patch.status?{status:patch.status}:{})});
  return {id:ref.id,version:v};
 }
 async function publish(tx,p,get,payload){
  checkedRecord(payload,["audienceType","audienceId","fields","confirmShare"]);
  if(payload.confirmShare!==true)fail("invalid-argument","Confirm that the announcement is appropriate for its audience.");
  const audience=announcementAudience(p,payload.audienceType,safeId(payload.audienceId,"Audience")),fields=announcementFields(payload.fields);
  // Projection fields are generated by the server; readers independently check
  // the live target and the sender's origin scope before returning content.
  const originType=p.scope,originId=p.scopeId,raw={originType,originId,audienceType:audience.type,audienceId:audience.id};
  const ctx=await announceContext(get,p,raw);
  if(isDistrict(p)&&audience.type==="chapter"&&ctx.audienceChapter?.districtId!==p.scopeId)fail("permission-denied","This chapter is outside your district.");
  if(!ctx.originActive||!ctx.targetActive)fail("failed-precondition","Choose an active, authorized audience.");
  const originName=ctx.originChapter?.name||ctx.originDistrict?.name||"Lumen Network";
  const audienceName=ctx.audienceChapter?.name||ctx.audienceDistrict?.name||"Entire Network";
  const districtFeedKey=audience.type==="network"?"network":audience.type==="district"?"district|"+audience.id:originType==="district"?"district|"+originId:null;
  const ref=announcements.doc();
  tx.create(ref,{...raw,originName,audienceName,audienceKey:audience.key,districtFeedKey,networkChapterFeedKey:originType==="network"&&audience.type==="chapter"?audience.id:null,oversight:originType!=="chapter",fields,status:"published",version:1,createdBy:p.uid,createdAt:ts(),updatedAt:ts()});
  seenWrite(tx,p,"announcement",ref.id,1);auditWrite(tx,p,"announcement_publish","announcement",ref.id,{audienceType:audience.type,audienceId:audience.id});
  return {id:ref.id,version:1};
 }
 async function manageAnnouncement(tx,p,get,action,payload){
  checkedRecord(payload,["announcementId","expectedVersion",...(action==="editAnnouncement"?["fields","confirmShare"]:[])]);
  const {ref,a,ctx}=await lookupAnnouncement(tx,p,get,payload.announcementId);assertVersion(a.version,payload.expectedVersion);
  const allow=announcementActions(p,a,ctx);
  if(!allow[action==="editAnnouncement"?"edit":"retract"])fail("permission-denied","Your appointment cannot make this announcement change.");
  const patch={version:a.version+1,updatedAt:ts(),updatedBy:p.uid};
  if(action==="editAnnouncement"){
   if(payload.confirmShare!==true)fail("invalid-argument","Confirm that the announcement is appropriate for its audience.");
   patch.fields=announcementFields(payload.fields);
  }else{patch.status="retracted";patch.retractedAt=ts();patch.retractedBy=p.uid;}
  tx.update(ref,patch);seenWrite(tx,p,"announcement",ref.id,patch.version);
  auditWrite(tx,p,action,"announcement",ref.id,{version:patch.version});
  return {id:ref.id,version:patch.version};
 }
 async function markRead(tx,p,get,payload){
  checkedRecord(payload,["kind","id","seenVersion"]);
  let current,id;
  if(payload.kind==="request"){const {ref,r}=await lookupRequest(tx,p,get,payload.id);if(!r.shared)fail("failed-precondition","Drafts do not generate notifications.");current=r.version;id=ref.id;}
  else if(payload.kind==="announcement"){const {ref,a}=await lookupAnnouncement(tx,p,get,payload.id);current=a.version;id=ref.id;}
  else if(payload.kind==="document"){
   assertDocumentUser(p);const snap=await tx.get(documents.doc(safeId(payload.id,"Document")));if(!snap.exists)fail("not-found","Document not found.");
   const record=await documentNotice(tx,p,get,snap);if(!record)fail("permission-denied","This document update is outside your current appointment.");current=record.version;id=snap.id;
  }
  else fail("invalid-argument","Unknown notification type.");
  const v=version(payload.seenVersion);if(v>current)fail("invalid-argument","Cannot acknowledge a future update.");
  const old=await tx.get(receiptRef(p,payload.kind,id));
  if(!old.exists||old.data().seenVersion<v)seenWrite(tx,p,payload.kind,id,v);
  return {seenVersion:v};
 }
 async function writeActions(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,appointmentId),get=cache(tx);
   if(action==="createRequest")return createRequest(tx,p,get,payload);
   if(["editRequest","submitRequest","reply","setStatus","claim","release","escalate","returnDistrict","reopen","withdraw"].includes(action))return manageRequest(tx,p,get,action,payload);
   if(action==="publishAnnouncement")return publish(tx,p,get,payload);
   if(["editAnnouncement","retractAnnouncement"].includes(action))return manageAnnouncement(tx,p,get,action,payload);
   if(action==="markRead")return markRead(tx,p,get,payload);
   fail("invalid-argument","Unknown Action Center operation.");
  });
 }
 return {readActions,writeActions};
}

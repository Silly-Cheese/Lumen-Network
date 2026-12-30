import { fail,checkedRecord,safeId,assertVersion } from "./domain.mjs";
import { loadPrincipal } from "./access.mjs";
import { OFFICER_COMMITTEE } from "./people-domain.mjs";
import { noteText } from "./documents-domain.mjs";
import { canCreateInitiative,projectManager,initiativeAudience,initiativeFields,participantId,emptyTotals,emptyInitiativeTotals,applyImpactDelta,applyParticipationDelta,impactInput,canSeeInitiative,eligibleChapter,initiativeActions,canManageChapterImpact } from "./initiatives-domain.mjs";

export function createInitiativeService({db,FieldPath,FieldValue}){
 const initiatives=db.collection("networkInitiatives"),participants=db.collection("networkInitiativeParticipations"),metrics=db.collection("networkInitiativeMetrics"),chapterTotals=db.collection("networkChapterImpact"),chapters=db.collection("networkChapters"),districts=db.collection("networkDistricts"),audit=db.collection("networkAuditLogs");
 const PAGE=30,SCAN=15,ts=()=>FieldValue.serverTimestamp();
 const iso=x=>x?.toDate instanceof Function?x.toDate().toISOString():null;
 const ownKey=p=>p.scope==="network"?"network":p.scope+"|"+p.scopeId;
 const zeroChapter=()=>({...emptyTotals(),participatingProjects:0,activeEnrollments:0});
 const totalsView=(base,defaults)=>Object.fromEntries(Object.keys(defaults).map(k=>[k,base?.[k]??defaults[k]]));
 function body(s,label){if(!s.exists)fail("not-found",label+" not found.");return s.data();}
 function data(s,fallback){return s.exists?s.data():fallback;}
 function cache(tx){
  const memo=new Map();
  return async(kind,id)=>{
   if(!id)return null;
   id=safeId(id,kind);const key=kind+"|"+id;
   if(!memo.has(key))memo.set(key,tx.get((kind==="chapter"?chapters:kind==="district"?districts:initiatives).doc(id)).then(s=>s.exists?s.data():null));
   return memo.get(key);
  };
 }
 async function context(get,p,r){
  const [originChapter,originDistrict,currentChapter]=await Promise.all([r.originType==="chapter"?get("chapter",r.originId):null,r.originType==="district"?get("district",r.originId):null,p.scope==="chapter"?get("chapter",p.scopeId):null]);
  return {originChapter,originDistrict,currentChapter,originActive:r.originType==="network"||!!(originChapter||originDistrict)&&(originChapter||originDistrict).status!=="archived"};
 }
 async function chapterAccess(get,p,id){
  const c=await get("chapter",safeId(id,"Chapter"));
  if(!c)fail("not-found","Chapter not found.");
  if(p.scope==="network"||p.scope==="district"&&c.districtId===p.scopeId||p.scope==="chapter"&&id===p.scopeId)return c;
  fail("permission-denied","This chapter is outside your current appointment.");
 }
 function partRef(id,chapterId){return participants.doc(participantId(id,chapterId));}
 async function currentPart(tx,p,id){
  if(p.scope!=="chapter")return null;
  const s=await tx.get(partRef(id,p.scopeId));return s.exists?s.data():null;
 }
 function auditWrite(tx,p,action,entity,id,details={}){
  tx.create(audit.doc(),{actorUid:p.uid,appointmentId:p.appointmentId,role:p.role,action,entity,entityId:id,details,createdAt:ts()});
 }
 function paging(q,cursor,n=PAGE){
  q=q.orderBy(FieldPath.documentId());if(cursor!=null)q=q.startAfter(safeId(cursor,"Cursor"));return q.limit(n+1);
 }
 async function page(tx,q,cursor,project,n=PAGE){
  const rows=(await tx.get(paging(q,cursor,n))).docs,visible=rows.slice(0,n);
  const items=(await Promise.all(visible.map(project))).filter(Boolean);
  return {items,nextCursor:rows.length>n?visible.at(-1).id:null};
 }
 // A district overview starts with Network/district projects, then pages
 // projects from current chapters. There is no cached district ownership.
 async function districtPage(tx,p,cursor,project){
  let phase="base",after=null,chapterAfter=null,projectAfter=null;
  if(cursor!=null){
   if(typeof cursor!=="string"||cursor.length>304)fail("invalid-argument","Invalid district cursor.");
   const a=cursor.split(":");
   if(a.length===2&&a[0]==="b")after=safeId(a[1],"Cursor");
   else if(a.length===3&&a[0]==="c"){phase="chapter";chapterAfter=a[1]?safeId(a[1],"Chapter cursor"):null;projectAfter=a[2]?safeId(a[2],"Project cursor"):null;if(projectAfter&&!chapterAfter)fail("invalid-argument","Invalid district cursor.");}
   else fail("invalid-argument","Invalid district cursor.");
  }
  const items=[];
  if(phase==="base"){
   const r=await page(tx,initiatives.where("districtFeedKey","in",["network","district|"+p.scopeId]),after,project);
   items.push(...r.items);if(r.nextCursor)return {items,nextCursor:"b:"+r.nextCursor};
   if(items.length===PAGE)return {items,nextCursor:"c::"};
  }
  let q=chapters.where("districtId","==",p.scopeId).orderBy(FieldPath.documentId());if(chapterAfter)q=q.startAfter(chapterAfter);
  const raw=(await tx.get(q.limit(SCAN+1))).docs,cs=raw.slice(0,SCAN).map(s=>({id:s.id,after:null})),more=raw.length>SCAN;
  if(projectAfter){const s=await tx.get(chapters.doc(chapterAfter));if(s.exists&&s.data().districtId===p.scopeId)cs.unshift({id:s.id,after:projectAfter});}
  for(let i=0;i<cs.length;i++){
   const c=cs[i],r=await page(tx,initiatives.where("publishedOriginChapterId","==",c.id),c.after,project,PAGE-items.length);
   items.push(...r.items);
   if(r.nextCursor)return {items,nextCursor:"c:"+c.id+":"+r.nextCursor};
   if(items.length===PAGE)return {items,nextCursor:i<cs.length-1||more?"c:"+c.id+":":null};
  }
  return {items,nextCursor:more?"c:"+cs.at(-1).id+":":null};
 }
 const partView=r=>r?{status:r.status,version:r.version,totals:totalsView(r.totals,emptyTotals()),joinedAt:iso(r.joinedAt)}:null;
 function summary(id,r,p,ctx,part,total){
  return {id,title:r.fields.title,type:r.fields.type,committee:r.fields.committee,startDate:r.fields.startDate,endDate:r.fields.endDate,originType:r.originType,originId:r.originId,originName:ctx.originChapter?.name||ctx.originDistrict?.name||r.originName,audience:r.audience,status:r.status,version:r.version,published:r.published===true,
   totals:totalsView(total,emptyInitiativeTotals()),participation:partView(part),createdAt:iso(r.createdAt),updatedAt:iso(r.updatedAt),actions:initiativeActions(p,r,ctx,part)};
 }
 async function lookup(tx,p,get,id){
  const ref=initiatives.doc(safeId(id,"Initiative")),r=body(await tx.get(ref),"Initiative"),ctx=await context(get,p,r),part=await currentPart(tx,p,ref.id);
  if(!canSeeInitiative(p,r,ctx,part))fail("permission-denied","This initiative is outside your authorized workspace.");
  return {ref,r,ctx,part};
 }
 async function listInitiatives(tx,p,get,mode,cursor){
  const projection=async s=>{
   const r=s.data(),ctx=await context(get,p,r),part=await currentPart(tx,p,s.id);
   if(mode==="managed"&&!projectManager(p,r)||mode==="available"&&p.scope==="chapter"&&!eligibleChapter(r,ctx.currentChapter,p.scopeId,ctx.originChapter)||!canSeeInitiative(p,r,ctx,part))return null;
   const total=data(await tx.get(metrics.doc(s.id)),emptyInitiativeTotals());
   return summary(s.id,r,p,ctx,part,total);
  };
  if(mode==="managed"){
   if(!canCreateInitiative(p))fail("permission-denied","This appointment cannot manage initiatives.");
   return page(tx,initiatives.where("originKey","==",ownKey(p)),cursor,projection);
  }
  if(mode==="joined"){
   if(p.scope!=="chapter")fail("permission-denied","Only chapter workspaces have their own participation records.");
   return page(tx,participants.where("chapterId","==",p.scopeId),cursor,async s=>{
    const part=s.data(),r=await get("initiative",part.initiativeId);if(!r?.published)return null;
    const ctx=await context(get,p,r),total=data(await tx.get(metrics.doc(part.initiativeId)),emptyInitiativeTotals());
    return summary(part.initiativeId,r,p,ctx,part,total);
   });
  }
  if(mode!=="available")fail("invalid-argument","Choose an initiative list.");
  if(p.scope==="network")return page(tx,initiatives.where("published","==",true),cursor,projection);
  if(p.scope==="district")return districtPage(tx,p,cursor,projection);
  const chapter=await get("chapter",p.scopeId);
  if(!chapter)fail("permission-denied","Chapter unavailable.");
  const keys=["network","chapter|"+p.scopeId];if(chapter.districtId)keys.push("district|"+chapter.districtId);
  return page(tx,initiatives.where("discoveryKey","in",keys),cursor,projection);
 }
 async function portfolio(tx,p,get,chapterId,cursor){
  const c=await chapterAccess(get,p,chapterId);
  const total=data(await tx.get(chapterTotals.doc(chapterId)),zeroChapter());
  const r=await page(tx,participants.where("chapterId","==",chapterId),cursor,async s=>{
   const part=s.data(),i=await get("initiative",part.initiativeId);if(!i?.published)return null;
   return {id:part.initiativeId,title:i.fields.title,type:i.fields.type,committee:i.fields.committee,status:i.status,participationStatus:part.status,startDate:i.fields.startDate,endDate:i.fields.endDate,totals:totalsView(part.totals,emptyTotals()),joinedAt:iso(part.joinedAt)};
  });
  return {...r,chapter:{id:chapterId,name:c.name,status:c.status},totals:totalsView(total,zeroChapter())};
 }
 async function portfolioOverview(tx,p,cursor){
  if(p.scope==="chapter")fail("permission-denied","Chapter workspaces can view only their own portfolio.");
  const q=p.scope==="district"?chapters.where("districtId","==",p.scopeId):chapters;
  return page(tx,q,cursor,async doc=>{
   const c=doc.data(),t=data(await tx.get(chapterTotals.doc(doc.id)),zeroChapter());
   return {id:doc.id,chapterName:c.name,status:c.status,totals:totalsView(t,zeroChapter())};
  });
 }
 async function participantSummaries(tx,p,get,id,cursor){
  if(p.scope==="chapter")fail("permission-denied","Chapter workspaces can view only their own participation details.");
  if(p.scope==="network")return page(tx,participants.where("initiativeId","==",id),cursor,async s=>{
   const r=s.data(),c=await get("chapter",r.chapterId);
   return c?{chapterId:r.chapterId,chapterName:c.name,...partView(r)}:null;
  });
  return page(tx,chapters.where("districtId","==",p.scopeId),cursor,async s=>{
   const part=await tx.get(partRef(id,s.id));
   return part.exists?{chapterId:s.id,chapterName:s.data().name,...partView(part.data())}:null;
  });
 }
 function impactView(s){const r=s.data();return {id:s.id,...r.fields,status:r.status,version:r.version,voidReason:r.voidReason||"",createdAt:iso(r.createdAt),updatedAt:iso(r.updatedAt)};}
 async function readInitiatives(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await loadPrincipal(tx,db,req.auth,appointmentId),get=cache(tx);
   if(action==="list"){
    checkedRecord(payload,["mode"],["cursor"]);
    const result=await listInitiatives(tx,p,get,payload.mode,payload.cursor);
    const own=p.scope==="network"?{status:"active"}:await get(p.scope,p.scopeId);
    return {...result,canCreate:canCreateInitiative(p)&&!!own&&own.status!=="archived",committee:OFFICER_COMMITTEE[p.role]||null};
   }
   if(action==="detail"){
    checkedRecord(payload,["initiativeId"]);
    const {ref,r,ctx,part}=await lookup(tx,p,get,payload.initiativeId),total=data(await tx.get(metrics.doc(ref.id)),emptyInitiativeTotals());
    return {initiative:{...summary(ref.id,r,p,ctx,part,total),summary:r.fields.summary,link:r.fields.link,closureNote:r.closureNote||""}};
   }
   if(action==="portfolioOverview"){checkedRecord(payload,[],["cursor"]);return portfolioOverview(tx,p,payload.cursor);}
   if(action==="portfolio"){
    checkedRecord(payload,["chapterId"],["cursor"]);return portfolio(tx,p,get,safeId(payload.chapterId,"Chapter"),payload.cursor);
   }
   if(action==="participants"){
    checkedRecord(payload,["initiativeId"],["cursor"]);
    const {ref,r}=await lookup(tx,p,get,payload.initiativeId);if(!r.published)fail("failed-precondition","Drafts have no participants.");
    return participantSummaries(tx,p,get,ref.id,payload.cursor);
   }
   if(action==="impact"){
    checkedRecord(payload,["initiativeId"],["cursor"]);
    const {ref,r,part}=await lookup(tx,p,get,payload.initiativeId);
    if(p.scope!=="chapter"||!part||!canManageChapterImpact(p,r.fields.committee))fail("permission-denied","Detailed impact records are restricted to authorized personnel in the participating chapter.");
    return page(tx,partRef(ref.id,p.scopeId).collection("impact"),payload.cursor,s=>impactView(s));
   }
   fail("invalid-argument","Unknown initiative query.");
  },{readOnly:true});
 }
 async function create(tx,p,get,payload){
  checkedRecord(payload,["audience","fields"]);
  const audience=initiativeAudience(p,payload.audience),fields=initiativeFields(payload.fields,p),ctx=await context(get,p,{originType:p.scope,originId:p.scopeId});
  if(!ctx.originActive)fail("failed-precondition","Archived or unavailable workspaces cannot create initiatives.");
  const ref=initiatives.doc(),originName=ctx.originChapter?.name||ctx.originDistrict?.name||"Lumen Network";
  tx.create(ref,{originType:p.scope,originId:p.scopeId,originKey:ownKey(p),originName,audience,audienceDistrictId:null,discoveryKey:null,districtFeedKey:null,publishedOriginChapterId:null,published:false,status:"draft",fields,version:1,createdBy:p.uid,createdAt:ts(),updatedAt:ts()});
  tx.create(metrics.doc(ref.id),{...emptyInitiativeTotals(),updatedAt:ts()});
  auditWrite(tx,p,"initiative_create","initiative",ref.id,{originType:p.scope,originId:p.scopeId,audience});
  return {id:ref.id,version:1};
 }
 async function readParticipationTotals(tx,id,chapterId){
  const pr=partRef(id,chapterId),mr=metrics.doc(id),cr=chapterTotals.doc(chapterId);
  const [ps,ms,cs]=await Promise.all([tx.get(pr),tx.get(mr),tx.get(cr)]);
  return {pr,mr,cr,part:ps.exists?ps.data():null,mt:data(ms,emptyInitiativeTotals()),ct:data(cs,zeroChapter())};
 }
 function chapterEnrollment(base,created,delta){
  const out={...zeroChapter(),...base,participatingProjects:(base.participatingProjects||0)+(created?1:0),activeEnrollments:(base.activeEnrollments||0)+delta};
  if(!Number.isSafeInteger(out.participatingProjects)||!Number.isSafeInteger(out.activeEnrollments)||out.activeEnrollments<0||out.activeEnrollments>out.participatingProjects)fail("failed-precondition","Chapter enrollment totals need reconciliation.");
  return out;
 }
 function enrollWrite(tx,p,id,chapterId,x){
  const created=!x.part;
  if(created)tx.create(x.pr,{initiativeId:id,chapterId,status:"active",version:1,totals:emptyTotals(),joinedBy:p.uid,joinedAt:ts(),updatedAt:ts()});
  else tx.update(x.pr,{status:"active",version:x.part.version+1,updatedBy:p.uid,updatedAt:ts()});
  const ct=chapterEnrollment(x.ct,created,1);
  tx.set(x.cr,{...ct,updatedAt:ts()});tx.set(x.mr,{...applyParticipationDelta(x.mt,created,1),updatedAt:ts()});
 }
 async function manage(tx,p,get,action,payload){
  const extra=action==="edit"?["fields","confirmShare"]:action==="publish"?["confirmShare"]:["complete","cancel"].includes(action)?["note"]:[];
  checkedRecord(payload,["initiativeId","expectedVersion",...extra]);
  const {ref,r,ctx,part}=await lookup(tx,p,get,payload.initiativeId);assertVersion(r.version,payload.expectedVersion);
  if(!initiativeActions(p,r,ctx,part)[action])fail("failed-precondition","This action is not available for your appointment or initiative status.");
  const patch={version:r.version+1,updatedAt:ts(),updatedBy:p.uid};
  let automatic=null;
  if(action==="edit"){if(r.published&&payload.confirmShare!==true)fail("invalid-argument","Confirm that the updated project and its link are appropriate for the audience.");patch.fields=initiativeFields(payload.fields,p,r.fields.committee);}
  else if(action==="publish"){
   if(payload.confirmShare!==true)fail("invalid-argument","Confirm that this project and its link are appropriate for its audience and operational oversight.");
   const audienceDistrictId=r.audience==="district"?(r.originType==="district"?r.originId:ctx.originChapter?.districtId):null;
   if(r.audience==="district"){const district=await get("district",audienceDistrictId);if(!district||district.status==="archived")fail("failed-precondition","The collaboration district is unavailable.");}
   Object.assign(patch,{published:true,status:"open",publishedAt:ts(),audienceDistrictId,discoveryKey:r.audience==="network"?"network":r.audience==="district"?"district|"+audienceDistrictId:"chapter|"+r.originId,districtFeedKey:r.originType==="network"?"network":r.originType==="district"?"district|"+r.originId:null,publishedOriginChapterId:r.originType==="chapter"?r.originId:null});
   if(r.originType==="chapter"){automatic=await readParticipationTotals(tx,ref.id,r.originId);if(automatic.part)fail("failed-precondition","An unexpected participation already exists.");}
  }else{
   patch.status=action==="complete"?"completed":"cancelled";patch.closureNote=noteText(payload.note,"Closure note",1500);patch.closedAt=ts();
  }
  tx.update(ref,patch);if(automatic)enrollWrite(tx,p,ref.id,r.originId,automatic);
  auditWrite(tx,p,"initiative_"+action,"initiative",ref.id,{version:patch.version,...(patch.status?{status:patch.status}:{})});
  return {id:ref.id,version:patch.version};
 }
 async function enrollment(tx,p,get,action,payload){
  checkedRecord(payload,["initiativeId","expectedVersion","expectedParticipationVersion"]);
  const {ref,r,ctx,part}=await lookup(tx,p,get,payload.initiativeId);assertVersion(r.version,payload.expectedVersion);
  if(!initiativeActions(p,r,ctx,part)[action])fail("failed-precondition","This participation action is not available.");
  if(!Number.isSafeInteger(payload.expectedParticipationVersion)||payload.expectedParticipationVersion<0)fail("invalid-argument","Invalid participation version.");
  if((part?.version||0)!==payload.expectedParticipationVersion)fail("aborted","Participation changed. Refresh and try again.");
  const x=await readParticipationTotals(tx,ref.id,p.scopeId);
  if(action==="join")enrollWrite(tx,p,ref.id,p.scopeId,x);
  else{
   const ct=chapterEnrollment(x.ct,false,-1);
   tx.update(x.pr,{status:"withdrawn",version:part.version+1,withdrawnAt:ts(),updatedBy:p.uid,updatedAt:ts()});
   tx.set(x.cr,{...ct,updatedAt:ts()});tx.set(x.mr,{...applyParticipationDelta(x.mt,false,-1),updatedAt:ts()});
  }
  auditWrite(tx,p,"initiative_"+action,"initiative",ref.id,{chapterId:p.scopeId});
  return {id:ref.id};
 }
 async function impact(tx,p,get,action,payload){
  const create=action==="logImpact",edit=action==="editImpact";
  checkedRecord(payload,create?["initiativeId","fields"]:["initiativeId","impactId","expectedVersion",edit?"fields":"reason"]);
  const {ref,r,ctx,part}=await lookup(tx,p,get,payload.initiativeId),allowed=initiativeActions(p,r,ctx,part);
  if(!(create?allowed.logImpact:allowed.correctImpact))fail("permission-denied","This appointment cannot write these impact records.");
  const x=await readParticipationTotals(tx,ref.id,p.scopeId);
  const ir=create?x.pr.collection("impact").doc():x.pr.collection("impact").doc(safeId(payload.impactId,"Activity"));
  let old=null,after;
  if(!create){old=body(await tx.get(ir),"Activity");assertVersion(old.version,payload.expectedVersion);if(old.status!=="active")fail("failed-precondition","Voided activity records cannot be changed.");}
  if(create||edit)after={status:"active",fields:impactInput(payload.fields)};
  else{noteText(payload.reason,"Void reason",500,1);after={status:"void",fields:old.fields};}
  const pt=applyImpactDelta(x.part.totals,old,after),mt=applyImpactDelta(x.mt,old,after),ct=applyImpactDelta(x.ct,old,after);
  if(create)tx.create(ir,{...after,version:1,createdBy:p.uid,createdAt:ts(),updatedAt:ts()});
  else tx.update(ir,{...after,version:old.version+1,updatedAt:ts(),updatedBy:p.uid,...(!edit?{voidReason:payload.reason.trim(),voidedAt:ts()}: {})});
  tx.update(x.pr,{totals:pt,version:x.part.version+1,updatedAt:ts()});
  tx.set(x.mr,{...mt,updatedAt:ts()});tx.set(x.cr,{...ct,updatedAt:ts()});
  auditWrite(tx,p,action,"impact",ir.id,{initiativeId:ref.id,chapterId:p.scopeId});
  return {id:ref.id,impactId:ir.id};
 }
 async function writeInitiatives(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await loadPrincipal(tx,db,req.auth,appointmentId),get=cache(tx);
   if(action==="create")return create(tx,p,get,payload);
   if(["edit","publish","complete","cancel"].includes(action))return manage(tx,p,get,action,payload);
   if(["join","withdraw"].includes(action))return enrollment(tx,p,get,action,payload);
   if(["logImpact","editImpact","voidImpact"].includes(action))return impact(tx,p,get,action,payload);
   fail("invalid-argument","Unknown initiative operation.");
  });
 }
 return {readInitiatives,writeInitiatives};
}

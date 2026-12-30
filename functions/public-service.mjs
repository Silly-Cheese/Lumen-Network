import {fail,checkedRecord,safeId,assertVersion,assertDestination,chapterInput} from "./domain.mjs";
import {loadPrincipal} from "./access.mjs";
import {noteText} from "./documents-domain.mjs";
import {applicationFields,applicationId,schoolKey,digest,faculty,network,CLOSED,profileFields,publicIdentity,sameIdentity,impactSnapshot,publicProjection} from "./public-domain.mjs";

const OPEN_FORM_MODE="reviewed-open-form-v1";
const intakeOpen=config=>config?.accepting===true&&config?.submissionMode===OPEN_FORM_MODE;

export function createPublicService({db,FieldPath,FieldValue,clock=()=>new Date()}){
 const apps=db.collection("networkEstablishmentApplications"),profiles=db.collection("networkPublicProfiles"),settings=db.collection("networkSettings").doc("publicIntake"),
  chapters=db.collection("networkChapters"),districts=db.collection("networkDistricts"),totals=db.collection("networkChapterImpact"), audit=db.collection("networkAuditLogs"),
  limits=db.collection("networkPublicIntakeLimits"),established=db.collection("networkEstablishedSchools");
 const PAGE=30,ts=()=>FieldValue.serverTimestamp(),iso=v=>v?.toDate instanceof Function?v.toDate().toISOString():null;
 const read=async(tx,ref)=>{const s=await tx.get(ref);return s.exists?s.data():null;};
 const required=async(tx,ref,label)=>{const r=await read(tx,ref);if(!r)fail("not-found",label+" not found.");return r;};
 function auditWrite(tx,p,action,entity,id,details={}){
  tx.create(audit.doc(),{actorUid:p.uid,appointmentId:p.appointmentId,role:p.role,action,entity,entityId:id,details,createdAt:ts()});
 }
 function paging(q,cursor){q=q.orderBy(FieldPath.documentId());if(cursor!=null)q=q.startAfter(safeId(cursor,"Cursor"));return q.limit(PAGE+1);}
 async function page(tx,q,cursor,project){
  const rows=(await tx.get(paging(q,cursor))).docs,visible=rows.slice(0,PAGE);
  return {items:(await Promise.all(visible.map(project))).filter(Boolean),nextCursor:rows.length>PAGE?visible.at(-1).id:null};
 }
 const set=(tx,ref,exists,v)=>exists?tx.update(ref,v):tx.create(ref,v);
 async function publicRead(req){
  const {action,payload}=checkedRecord(req.data,["action","payload"]);
  return db.runTransaction(async tx=>{
   if(action==="intakeStatus"){
    checkedRecord(payload,[]);const s=await read(tx,settings);return {accepting:intakeOpen(s),submissionMode:OPEN_FORM_MODE};
   }
   if(action==="directory"){
    checkedRecord(payload,[],["cursor"]);
    return page(tx,profiles.where("status","==","published"),payload.cursor,async s=>{
     const r=s.data(),c=await read(tx,chapters.doc(s.id));if(!c)return null;
     const d=await read(tx,districts.doc(safeId(c.districtId,"District")));
     // No stale public school identities: transfer, rename or inactivity hides the
     // listing until another school-authorized, central-reviewed publication.
     return sameIdentity(r,c,d)?publicProjection(r):null;
    });
   }
   fail("invalid-argument","Unknown public query.");
  },{readOnly:true});
 }
 async function submit(req){
  // Deliberately public, account-free intake. A spam trap is not proof of
  // identity; enforce bounded writes, staff review, and a central kill switch.
  const {submissionId,fields,contactFax}=checkedRecord(req.data,["submissionId","fields","contactFax"]);
  if(contactFax!=="")fail("invalid-argument","Application could not be accepted. Reload the form and try again.");
  const id=applicationId(submissionId),values=applicationFields(fields),ref=apps.doc(id),
   day=clock().toISOString().slice(0,10),key=schoolKey(values),globalRef=limits.doc("day-"+day),schoolRef=limits.doc("school-"+day+"-"+key),
   contactRef=limits.doc("contact-"+day+"-"+digest(values.workEmail));
  return db.runTransaction(async tx=>{
   const [config,prior,global,school,contact]=await Promise.all([read(tx,settings),read(tx,ref),read(tx,globalRef),read(tx,schoolRef),read(tx,contactRef)]);
   if(prior){
    // Retry the same high-entropy receipt after transport failure, without reading
    // or returning applicant details. A different request cannot replace it.
    if(prior.redacted||prior.submissionDigest!==digest(values))fail("already-exists","This application reference has already been used.");
    return {reference:"LN-"+id};
   }
   if(!intakeOpen(config))fail("failed-precondition","Chapter applications are not currently accepting submissions.");
   if((global?.count||0)>=30||(school?.count||0)>=3||(contact?.count||0)>=3)fail("resource-exhausted","The application intake limit has been reached. Try again on another day.");
   tx.create(ref,{fields:values,schoolKey:key,submissionDigest:digest(values),status:"submitted",districtId:null,chapterId:null,reviewNote:"",recommendation:null,decisionNote:"",redacted:false,version:1,createdAt:ts(),updatedAt:ts()});
   set(tx,globalRef,!!global,{count:(global?.count||0)+1,day});
   set(tx,schoolRef,!!school,{count:(school?.count||0)+1,day});
   set(tx,contactRef,!!contact,{count:(contact?.count||0)+1,day});
   return {reference:"LN-"+id};
  });
 }
 function canApplications(p){if(!network(p)&&p.scope!=="district")fail("permission-denied","Only Network and assigned District Representatives may review establishment applications.");}
 function canProfile(p){if(!network(p)&&!faculty(p)&&p.scope!=="district")fail("permission-denied","This appointment cannot manage public profiles.");}
 function appScope(p,r){canApplications(p);if(p.scope==="district"&&r.districtId!==p.scopeId)fail("permission-denied","This application is not assigned to your district.");}
 function appView(id,r,districtName){
  return {id,reference:"LN-"+id,school:{name:r.fields.name,city:r.fields.city,region:r.fields.region,country:r.fields.country},contact:r.redacted?null:{facultyName:r.fields.facultyName,workEmail:r.fields.workEmail,facultyRole:r.fields.facultyRole},purpose:r.redacted?"":r.fields.purpose,bylawsLink:r.redacted?"":r.fields.bylawsLink,status:r.status,districtId:r.districtId,districtName,chapterId:r.chapterId,reviewNote:r.reviewNote||"",recommendation:r.recommendation,decisionNote:r.decisionNote||"",redacted:r.redacted===true,version:r.version,createdAt:iso(r.createdAt),updatedAt:iso(r.updatedAt)};
 }
 async function chapterScope(tx,p,id){
  canProfile(p);const c=await required(tx,chapters.doc(safeId(id,"Chapter")),"Chapter");
  if(p.scope==="district"&&c.districtId!==p.scopeId||p.scope==="chapter"&&p.scopeId!==id)fail("permission-denied","This chapter is outside your appointment.");
  const d=await read(tx,districts.doc(safeId(c.districtId,"District")));return {c,d};
 }
 function profileView(id,r,c,d){
  return {chapterId:id,name:c.name,status:c.status,city:c.city,region:c.region,country:c.country,districtName:d?.name||"District unavailable",districtId:c.districtId,profile:r?{status:r.status,version:r.version,fields:r.fields,identity:r.identity,impact:r.impact||null,updatedAt:iso(r.updatedAt),visible:r.status==="published"&&sameIdentity(r,c,d),reviewNote:r.reviewNote||""}:null,eligible:c.status==="active"&&d?.status==="active"};
 }
 async function manageRead(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await loadPrincipal(tx,db,req.auth,appointmentId);
   if(action==="applications"){
    checkedRecord(payload,[],["cursor"]);canApplications(p);
    const q=network(p)?apps:apps.where("districtId","==",p.scopeId);
    return {...await page(tx,q,payload.cursor,async s=>{const r=s.data(),district=r.districtId?await read(tx,districts.doc(safeId(r.districtId,"District"))):null;return {id:s.id,name:r.fields.name,city:r.fields.city,region:r.fields.region,country:r.fields.country,status:r.status,districtId:r.districtId,districtName:district?.name||null,chapterId:r.chapterId,redacted:r.redacted===true,createdAt:iso(r.createdAt)};}),accepting:network(p)?intakeOpen(await read(tx,settings)):null};
   }
   if(action==="application"){
    checkedRecord(payload,["applicationId"]);canApplications(p);const id=applicationId(payload.applicationId),r=await required(tx,apps.doc(id),"Application");appScope(p,r);const d=r.districtId?await read(tx,districts.doc(safeId(r.districtId,"District"))):null;return appView(id,r,d?.name||null);
   }
   if(action==="profiles"){
    checkedRecord(payload,[],["cursor"]);canProfile(p);
    if(faculty(p)){if(payload.cursor)return {items:[],nextCursor:null};const {c,d}=await chapterScope(tx,p,p.scopeId);return {items:[profileView(p.scopeId,await read(tx,profiles.doc(p.scopeId)),c,d)],nextCursor:null};}
    const q=network(p)?chapters:chapters.where("districtId","==",p.scopeId);
    return page(tx,q,payload.cursor,async s=>{const c=s.data(),d=await read(tx,districts.doc(safeId(c.districtId,"District")));return profileView(s.id,await read(tx,profiles.doc(s.id)),c,d);});
   }
   if(action==="profile"){
    checkedRecord(payload,["chapterId"]);const id=safeId(payload.chapterId,"Chapter"),{c,d}=await chapterScope(tx,p,id);return profileView(id,await read(tx,profiles.doc(id)),c,d);
   }
   fail("invalid-argument","Unknown expansion query.");
  },{readOnly:true});
 }
 async function manageWrite(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await loadPrincipal(tx,db,req.auth,appointmentId);
   if(action==="setIntake"){
    checkedRecord(payload,["accepting"]);if(!network(p))fail("permission-denied","Only Network leadership can control intake.");
    if(typeof payload.accepting!=="boolean")fail("invalid-argument","Choose open or closed.");
    const old=await read(tx,settings);set(tx,settings,!!old,{accepting:payload.accepting,submissionMode:OPEN_FORM_MODE,updatedAt:ts(),updatedBy:p.uid});auditWrite(tx,p,action,"settings","publicIntake",{accepting:payload.accepting});return {ok:true};
   }
   if(["route","recommend","followup","decline","establish","redact"].includes(action)){
    canApplications(p);
    const additional=action==="route"?["districtId"]:action==="recommend"?["recommendation","note"]:action==="establish"?["districtId","note"]:action==="redact"?[]:["note"];
    checkedRecord(payload,["applicationId","expectedVersion",...additional]);
    const id=applicationId(payload.applicationId),ref=apps.doc(id),r=await required(tx,ref,"Application");appScope(p,r);assertVersion(r.version,payload.expectedVersion);
    if(action!=="recommend"&&!network(p))fail("permission-denied","Only Network leadership can route, decide or redact an application.");
    const closed=CLOSED.includes(r.status);
    if(action==="redact"){
     if(!closed||r.redacted)fail("failed-precondition","Only a closed application with contact information can be redacted.");
     const {name,city,region,country}=r.fields;
     tx.update(ref,{fields:{name,city,region,country},submissionDigest:null,reviewNote:"",decisionNote:"",redacted:true,version:r.version+1,updatedAt:ts()});
     auditWrite(tx,p,action,"application",id);return {id};
    }
    if(closed)fail("failed-precondition","This application has already been closed.");
    const updates={version:r.version+1,updatedAt:ts()};
    if(action==="route"||action==="establish"){
     const districtId=safeId(payload.districtId,"District");assertDestination(await read(tx,districts.doc(districtId)));
     updates.districtId=districtId;
     if(action==="route"){Object.assign(updates,{status:"assigned",recommendation:null,reviewNote:"",decisionNote:""});}
     else{
      updates.decisionNote=noteText(payload.note,"Establishment note",1500);
      // Serialize application-created schools by normalized canonical school identity.
      // Also catch existing exact-name directory entries with matching geography.
      const key=schoolKey(r.fields),claim=established.doc(key),prior=await read(tx,claim);
      const matches=(await tx.get(chapters.where("name","==",r.fields.name))).docs;
      if(prior||matches.some(s=>schoolKey(s.data())===key))fail("already-exists","A matching school chapter exists. Review the directory before establishing a duplicate.");
      const chapter=chapters.doc(),{name,city,region,country}=r.fields,
       fields=chapterInput({name,city,region,country,status:"establishing"},true);
      Object.assign(updates,{status:"established",chapterId:chapter.id});
      tx.create(chapter,{...fields,districtId,code:"LCN-CH-"+chapter.id,version:1,createdBy:p.uid,updatedBy:p.uid,createdAt:ts(),updatedAt:ts()});
      tx.create(claim,{chapterId:chapter.id,applicationId:id,createdAt:ts()});
     }
    }else if(action==="recommend"){
     if(p.scope!=="district"||!["assigned","recommended","needs_followup"].includes(r.status))fail("permission-denied","Only the assigned District Representative may record a recommendation.");
     if(!["recommend_establishment","needs_followup","not_recommended"].includes(payload.recommendation))fail("invalid-argument","Choose a recommendation.");
     Object.assign(updates,{status:"recommended",recommendation:payload.recommendation,reviewNote:noteText(payload.note,"Recommendation note",1500,1)});
    }else if(action==="followup"){
     Object.assign(updates,{status:"needs_followup",decisionNote:noteText(payload.note,"Follow-up note",1500,1)});
    }else if(action==="decline"){
     Object.assign(updates,{status:"declined",decisionNote:noteText(payload.note,"Reason",1500,1)});
    }
    tx.update(ref,updates);auditWrite(tx,p,action,"application",id,{status:updates.status,districtId:updates.districtId??r.districtId,chapterId:updates.chapterId??null});return {id,chapterId:updates.chapterId??null};
   }
   if(["submitProfile","publishProfile","returnProfile","withdrawProfile"].includes(action)){
    const add=action==="submitProfile"?["fields"]:action==="returnProfile"?["note"]:[];
    checkedRecord(payload,["chapterId","expectedVersion",...add]);const id=safeId(payload.chapterId,"Chapter"),{c,d}=await chapterScope(tx,p,id),ref=profiles.doc(id),old=await read(tx,ref);
    if(old)assertVersion(old.version,payload.expectedVersion);else if(payload.expectedVersion!==0)fail("aborted","This profile changed. Refresh and try again.");
    if(action==="submitProfile"){
     if(!faculty(p))fail("permission-denied","Only the chapter's Faculty Representative may approve public sharing on behalf of the school.");
     if(c.status!=="active"||d?.status!=="active")fail("failed-precondition","Both chapter and district must be active before requesting publication.");
     const fields=profileFields(payload.fields),t=fields.includeImpact?await read(tx,totals.doc(id)):null;
     const record={fields,identity:publicIdentity(c,d),impact:fields.includeImpact?impactSnapshot(t,clock().toISOString().slice(0,10)):null,status:"pending",version:(old?.version||0)+1,reviewNote:"",approvedBy:null,schoolApprovedBy:p.uid,updatedAt:ts()};
     set(tx,ref,!!old,record);
    }else{
     if(!old)fail("not-found","No public profile has been requested.");
     if(action==="publishProfile"){
      if(!network(p))fail("permission-denied","Only Network leadership can publish a school-approved profile.");
      if(old.status!=="pending"||!old.fields.schoolPermission||!sameIdentity(old,c,d))fail("failed-precondition","Obtain an up-to-date school-approved submission before publishing.");
      tx.update(ref,{status:"published",version:old.version+1,approvedBy:p.uid,reviewNote:"",updatedAt:ts()});
     }else if(action==="returnProfile"){
      if(!network(p)||old.status!=="pending")fail("permission-denied","Only Network leadership may return a pending profile.");
      tx.update(ref,{status:"changes_requested",version:old.version+1,reviewNote:noteText(payload.note,"Review note",1000,1),approvedBy:null,updatedAt:ts()});
     }else{
      if(!network(p)&&!faculty(p))fail("permission-denied","Only the school Faculty Representative or Network leadership may hide a profile.");
      tx.update(ref,{status:"withdrawn",version:old.version+1,approvedBy:null,updatedAt:ts()});
     }
    }
    auditWrite(tx,p,action,"publicProfile",id);return {id};
   }
   fail("invalid-argument","Unknown expansion action.");
  });
 }
 return {publicRead,submit,manageRead,manageWrite};
}

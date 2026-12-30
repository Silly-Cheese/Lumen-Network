import { DomainError, fail, safeId, checkedRecord, assertVersion, districtInput, chapterInput, repEmail, verifiedUid, assertAppointment, assertManager, assertAssignedDistrict, assertDestination, assertArchiveAllowed, drAppointmentId, isMatchingDRAppointment, directoryRequest } from "./domain.mjs";

export function createDirectoryService({db, getAuth, FieldPath, FieldValue}) {
const directory=db.collection("networkDistricts");
const chapters=db.collection("networkChapters");
const accounts=db.collection("networkAccounts");
const audit=db.collection("networkAuditLogs");
const PAGE=50;
const ts=()=>FieldValue.serverTimestamp();
const iso=value=>value?.toDate instanceof Function?value.toDate().toISOString():null;
function requireDoc(snapshot,label){
  if(!snapshot.exists)fail("not-found",label+" could not be found.");
  return snapshot.data();
}
async function principal(tx, auth, appointmentId){
  const uid=verifiedUid(auth), aid=safeId(appointmentId,"Appointment");
  const accountRef=accounts.doc(uid);
  const [a,p]=await Promise.all([tx.get(accountRef),tx.get(accountRef.collection("appointments").doc(aid))]);
  const authority=assertAppointment(a.exists?a.data():null,p.exists?p.data():null,aid);
  if(authority.scope==="district"){
    const d=await tx.get(directory.doc(authority.scopeId));
    assertAssignedDistrict(authority,d.exists?d.data():null,uid);
  }
  return {...authority,uid,appointmentId:aid};
}
function writeAudit(tx, actor, action, entity, id, fields){
  tx.create(audit.doc(),{actorUid:actor.uid,appointmentId:actor.appointmentId,role:actor.role,action,entity,entityId:id,details:fields,createdAt:ts()});
}
function districtView(s, manager) {
  const x=s.data();
  const result={id:s.id,code:x.code,name:x.name,country:x.country,region:x.region,coverage:x.coverage,type:x.type,status:x.status,version:x.version,representativeName:x.representativeName||null,updatedAt:iso(x.updatedAt)};
  if(manager)result.representativeAssigned=Boolean(x.representativeUid);
  return result;
}
function chapterView(s,district) {
  const x=s.data();
  return {id:s.id,code:x.code,name:x.name,city:x.city,region:x.region,country:x.country,status:x.status,version:x.version,districtId:x.districtId,districtName:district?.name||"District unavailable",representativeName:district?.representativeName||null,updatedAt:iso(x.updatedAt)};
}
function paginateQuery(base, cursor){
  let q=base.orderBy(FieldPath.documentId());
  if(cursor)q=q.startAfter(cursor);
  return q.limit(PAGE+1);
}
async function getChapterDistricts(tx, rows){
  const ids=[...new Set(rows.map(s=>s.data().districtId).filter(Boolean))];
  const snaps=await Promise.all(ids.map(id=>tx.get(directory.doc(safeId(id,"District identifier")))));
  return new Map(snaps.filter(s=>s.exists).map(s=>[s.id,s.data()]));
}
async function listDirectory(req){
    const input=directoryRequest(req.data);
    return await db.runTransaction(async tx=>{
      const p=await principal(tx,req.auth,input.appointmentId),manager=p.scope==="network";
      if(input.kind==="districts"){
        let results;
        if(manager){
          const r=await tx.get(paginateQuery(directory,input.cursor));results=r.docs;
        } else if(input.cursor)results=[];
        else if(p.scope==="district"){
          const ds=await tx.get(directory.doc(p.scopeId));results=ds.exists?[ds]:[];
        }else{
          const cs=await tx.get(chapters.doc(p.scopeId));if(!cs.exists)return {items:[],nextCursor:null};
          const d=await tx.get(directory.doc(safeId(cs.data().districtId,"District identifier")));results=d.exists?[d]:[];
        }
        const rows=results.slice(0,PAGE);
        return {items:rows.map(x=>districtView(x,manager)),nextCursor:results.length>PAGE?rows.at(-1).id:null};
      }
      let results;
      if(p.scope==="chapter"){
        if(input.cursor){results=[];}else{
          const cs=await tx.get(chapters.doc(p.scopeId));
          if(cs.exists&&(!input.districtId||cs.data().districtId===input.districtId))results=[cs];else results=[];
        }
      }else{
        const filter=p.scope==="district"?p.scopeId:input.districtId;
        if(p.scope==="district"&&input.districtId&&input.districtId!==p.scopeId)fail("permission-denied","You may only view chapters in your assigned district.");
        const q=filter?chapters.where("districtId","==",filter):chapters;
        results=(await tx.get(paginateQuery(q,input.cursor))).docs;
      }
      const rows=results.slice(0,PAGE),ds=await getChapterDistricts(tx,rows);
      return {items:rows.map(x=>chapterView(x,ds.get(x.data().districtId))),nextCursor:results.length>PAGE?rows.at(-1).id:null};
    },{readOnly:true});
}

async function manageDirectory(req){
    const data=checkedRecord(req.data,["appointmentId","action","payload"]);
    const aid=safeId(data.appointmentId,"Appointment");
    const action=data.action;
    if(!["createDistrict","editDistrict","assignRepresentative","createChapter","editChapter","transferChapter"].includes(action))fail("invalid-argument","Unknown management action.");
    // A preflight is only needed for Auth email lookup. Every mutation repeats
    // the live authorization check in its own Firestore transaction.
    let target=null;
    if(action==="assignRepresentative"){
      checkedRecord(data.payload,["districtId","expectedVersion","email"]);
      await db.runTransaction(async tx=>assertManager(await principal(tx,req.auth,aid)),{readOnly:true});
      const email=repEmail(data.payload.email);
      if(email){
        try{
          const user=await getAuth().getUserByEmail(email);
          if(user.disabled)fail("failed-precondition","That account is disabled.");
          target={uid:safeId(user.uid,"Representative account")};
        }catch(err){
          if(err instanceof DomainError)throw err;
          if(err?.code==="auth/user-not-found")fail("not-found","No Firebase account exists with that email. Provision the account before assignment.");
          throw err;
        }
      }
    }
    return await db.runTransaction(async tx=>{
      const actor=await principal(tx,req.auth,aid);assertManager(actor);
      const payload=data.payload;
      if(action==="createDistrict"){
        const values=districtInput(payload,true),ref=directory.doc();
        const record={...values,code:"LCN-D-"+ref.id,version:1,representativeUid:null,representativeName:null,createdBy:actor.uid,updatedBy:actor.uid,createdAt:ts(),updatedAt:ts()};
        tx.create(ref,record);writeAudit(tx,actor,action,"district",ref.id,{name:record.name,status:record.status});
        return {id:ref.id,code:record.code};
      }
      if(action==="editDistrict"){
        checkedRecord(payload,["districtId","expectedVersion","fields"]);
        const ref=directory.doc(safeId(payload.districtId,"District")),snap=await tx.get(ref),old=requireDoc(snap,"District");
        assertVersion(old.version,payload.expectedVersion);const fields=districtInput(payload.fields);
        let hasChapters=false;
        if(fields.status==="archived"&&old.status!=="archived"){
          hasChapters=!(await tx.get(chapters.where("districtId","==",ref.id).limit(1))).empty;
        }
        assertArchiveAllowed(old,fields.status,hasChapters);
        let repRef=null,repSnap=null;
        if(old.representativeUid&&fields.name!==old.name){
          repRef=accounts.doc(safeId(old.representativeUid,"Representative account")).collection("appointments").doc(drAppointmentId(ref.id));
          repSnap=await tx.get(repRef);
        }
        tx.update(ref,{...fields,version:old.version+1,updatedBy:actor.uid,updatedAt:ts()});
        if(repSnap?.exists&&isMatchingDRAppointment(repSnap.data(),ref.id))tx.update(repRef,{scopeLabel:fields.name,updatedAt:ts()});
        writeAudit(tx,actor,action,"district",ref.id,{previousName:old.name,name:fields.name,previousStatus:old.status,status:fields.status});
        return {id:ref.id};
      }
      if(action==="assignRepresentative"){
        const ref=directory.doc(safeId(payload.districtId,"District")),old=requireDoc(await tx.get(ref),"District");
        assertVersion(old.version,payload.expectedVersion);
        if(target&&old.status==="archived")fail("failed-precondition","Archived districts cannot receive new representatives.");
        let newAccount=null,newRef=null,newAppointment=null,previousRef=null,previousAppointment=null;
        if(target){
          newAccount=requireDoc(await tx.get(accounts.doc(target.uid)),"Provisioned Network account");
          if(newAccount.status!=="active")fail("failed-precondition","The representative must have an active Network account.");
          newRef=accounts.doc(target.uid).collection("appointments").doc(drAppointmentId(ref.id));
          newAppointment=await tx.get(newRef);
          if(newAppointment.exists&&!isMatchingDRAppointment(newAppointment.data(),ref.id))fail("failed-precondition","The destination appointment conflicts with another assignment.");
        }
        if(old.representativeUid&&old.representativeUid!==target?.uid){
          previousRef=accounts.doc(safeId(old.representativeUid,"Representative account")).collection("appointments").doc(drAppointmentId(ref.id));
          previousAppointment=await tx.get(previousRef);
        }
        if(previousAppointment?.exists&&isMatchingDRAppointment(previousAppointment.data(),ref.id))tx.update(previousRef,{status:"revoked",updatedAt:ts(),revokedBy:actor.uid});
        const label=target?(typeof newAccount.displayName==="string"&&newAccount.displayName.trim()?newAccount.displayName.trim().slice(0,140):"District Representative"):null;
        if(target){
          const appointment={role:"district_representative",scopeType:"district",scopeId:ref.id,scopeLabel:old.name,status:"active",updatedAt:ts(),assignedBy:actor.uid};
          if(newAppointment.exists)tx.set(newRef,appointment,{merge:true});
          else tx.create(newRef,{...appointment,createdAt:ts()});
        }
        tx.update(ref,{representativeUid:target?.uid||null,representativeName:label,version:old.version+1,updatedBy:actor.uid,updatedAt:ts()});
        writeAudit(tx,actor,action,"district",ref.id,{previousRepresentativeUid:old.representativeUid||null,representativeUid:target?.uid||null});
        return {id:ref.id,representativeName:label};
      }
      if(action==="createChapter"){
        checkedRecord(payload,["districtId","fields"]);
        const districtId=safeId(payload.districtId,"District"),d=requireDoc(await tx.get(directory.doc(districtId)),"District");
        assertDestination(d);const fields=chapterInput(payload.fields,true),ref=chapters.doc();
        const record={...fields,districtId,code:"LCN-CH-"+ref.id,version:1,createdBy:actor.uid,updatedBy:actor.uid,createdAt:ts(),updatedAt:ts()};
        tx.create(ref,record);writeAudit(tx,actor,action,"chapter",ref.id,{name:record.name,districtId,status:record.status});
        return {id:ref.id,code:record.code};
      }
      if(action==="editChapter"){
        checkedRecord(payload,["chapterId","expectedVersion","fields"]);
        const ref=chapters.doc(safeId(payload.chapterId,"Chapter")),old=requireDoc(await tx.get(ref),"Chapter");
        assertVersion(old.version,payload.expectedVersion);const fields=chapterInput(payload.fields);
        if(old.status!=="active"&&fields.status==="active"){
          const d=requireDoc(await tx.get(directory.doc(safeId(old.districtId,"District"))),"District");assertDestination(d);
        }
        tx.update(ref,{...fields,version:old.version+1,updatedBy:actor.uid,updatedAt:ts()});
        writeAudit(tx,actor,action,"chapter",ref.id,{previousName:old.name,name:fields.name,previousStatus:old.status,status:fields.status});
        return {id:ref.id};
      }
      checkedRecord(payload,["chapterId","expectedVersion","districtId"]);
      const ref=chapters.doc(safeId(payload.chapterId,"Chapter")),old=requireDoc(await tx.get(ref),"Chapter");
      assertVersion(old.version,payload.expectedVersion);
      const newDistrict=safeId(payload.districtId,"Destination district");
      if(newDistrict===old.districtId)fail("invalid-argument","Choose a different district.");
      assertDestination(requireDoc(await tx.get(directory.doc(newDistrict)),"Destination district"));
      tx.update(ref,{districtId:newDistrict,version:old.version+1,updatedBy:actor.uid,updatedAt:ts()});
      writeAudit(tx,actor,action,"chapter",ref.id,{previousDistrictId:old.districtId,districtId:newDistrict});
      return {id:ref.id,code:old.code};
    });
}
return {listDirectory,manageDirectory};
}

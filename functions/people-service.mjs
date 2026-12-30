import { randomBytes, randomUUID } from "node:crypto";
import { DomainError, fail, safeId, checkedRecord, assertVersion, drAppointmentId } from "./domain.mjs";
import { loadPrincipal } from "./access.mjs";
import { COMMITTEES, POSITIONS, ROLE_LABELS, roleScope, assertChapterAccess, canAppoint, assertAppoint, rosterAccess, assertRosterManager, assertSlotVersion, chapterAppointmentId, memberAppointmentId, matchingAppointment, inviteInput, memberInput, emptyMetrics, applyMembershipDelta } from "./people-domain.mjs";

export function createPeopleService({db,getAuth,FieldPath,FieldValue}){
 const accounts=db.collection("networkAccounts"),chapters=db.collection("networkChapters"),districts=db.collection("networkDistricts");
 const invites=db.collection("networkInvitations"),metrics=db.collection("networkChapterMetrics"),audit=db.collection("networkAuditLogs"),limits=db.collection("networkInvitationLimits");
 const director=db.collection("networkSettings").doc("chapterOperationsDirector");
 const ts=()=>FieldValue.serverTimestamp();
 const iso=x=>x?.toDate instanceof Function?x.toDate().toISOString():null;
 const PAGE=50;
 const day=()=>new Date().toISOString().slice(0,10);
 const principal=(tx,req,aid)=>loadPrincipal(tx,db,req.auth,aid);
 function found(s,label){if(!s.exists)fail("not-found",label+" not found.");return s.data();}
 function auditWrite(tx,p,action,entity,entityId,details={}){tx.create(audit.doc(),{actorUid:p.uid,appointmentId:p.appointmentId,role:p.role,action,entity,entityId,details,createdAt:ts()});}
 async function chapterScope(tx,p,id){const ref=chapters.doc(safeId(id,"Chapter")),snapshot=await tx.get(ref);const c=snapshot.exists?snapshot.data():null;assertChapterAccess(p,ref.id,c);return {ref,data:c};}
 function pageQuery(query,cursor){let q=query.orderBy(FieldPath.documentId());if(cursor)q=q.startAfter(safeId(cursor,"Cursor"));return q.limit(PAGE+1);}
 function memberView(s,canManage){const m=s.data();return {id:s.id,name:m.name,grade:m.grade,committees:m.committees,status:m.status,version:m.version,joinedAt:iso(m.joinedAt),...(canManage?{hasAccount:Boolean(m.linkedUid)}:{})};}
 function inviteView(s){const x=s.data();return {id:s.id,email:x.email,displayName:x.displayName,role:x.role,scopeLabel:x.scopeLabel,setupRequired:x.setupRequired,dispatchStatus:x.dispatchStatus,createdAt:iso(x.createdAt),lastDispatchAt:iso(x.lastDispatchAt)};}
 async function readPeople(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,appointmentId);
   if(action==="chapter"){
    checkedRecord(payload,["chapterId"]);
    const {ref,data}=await chapterScope(tx,p,payload.chapterId);
    const [m,...positions]=await Promise.all([tx.get(metrics.doc(ref.id)),...Object.keys(POSITIONS).map(role=>tx.get(ref.collection("leadership").doc(role)))]);
    const counts=m.exists?m.data():emptyMetrics(),access=rosterAccess(p),activeChapter=data.status!=="archived";
    return {chapter:{id:ref.id,name:data.name,status:data.status},positions:positions.map((snap,i)=>{
     const role=Object.keys(POSITIONS)[i],x=snap.exists?snap.data():null;
     return {role,label:POSITIONS[role],displayName:x?.status==="active"?x.displayName:null,assigned:x?.status==="active",version:x?.version||0,canAssign:activeChapter&&canAppoint(p,role),canRelease:canAppoint(p,role)};
    }),committees:Object.entries(COMMITTEES).map(([key,label])=>({key,label,count:counts.committeeCounts?.[key]||0})),activeCount:counts.activeCount||0,rosterMode:access.mode,canManageMembers:access.manage&&activeChapter,canInviteMember:canAppoint(p,"member")&&activeChapter};
   }
   if(action==="members"){
    checkedRecord(payload,["chapterId"],["cursor"]);
    const {ref,data}=await chapterScope(tx,p,payload.chapterId),access=rosterAccess(p);
    if(access.mode==="aggregate")fail("permission-denied","Named membership records are restricted to authorized local chapter personnel.");
    let rows=[];
    if(access.mode==="self"){
      if(!payload.cursor){const snap=await tx.get(ref.collection("members").doc(p.memberId));if(snap.exists)rows=[snap];}
    }else{
      let q=ref.collection("members");
      if(access.mode==="committee")q=q.where("committees","array-contains",access.committee);
      rows=(await tx.get(pageQuery(q,payload.cursor))).docs;
    }
    const visible=rows.slice(0,PAGE);
    const permitted=access.mode==="committee"?visible.filter(s=>s.data().status==="active"):visible;
    return {items:permitted.map(s=>memberView(s,access.manage)),nextCursor:rows.length>PAGE?visible.at(-1).id:null};
   }
   if(action==="invitations"){
    checkedRecord(payload,[],["cursor"]);
    const canInvite=Object.keys(ROLE_LABELS).filter(role=>canAppoint(p,role)).length>0;
    if(!canInvite)fail("permission-denied","You cannot manage invitations.");
    const q=p.scope==="network"?invites:invites.where("createdBy","==",p.uid);
    const rows=(await tx.get(pageQuery(q,payload.cursor))).docs;
    const visible=rows.slice(0,PAGE);
    const scoped=[];
    for(const s of visible){
      const x=s.data();
      // Network oversight must not expose optional student-member invitations.
      if(!canAppoint(p,x.role))continue;
      if(p.scope==="network"){scoped.push(s);continue;}
      if(x.creatorAppointmentId!==p.appointmentId)continue;
      if(p.scope==="chapter"&&x.scopeType==="chapter"&&x.scopeId===p.scopeId){scoped.push(s);continue;}
      if(p.scope==="district"&&x.scopeType==="chapter"){
        const c=await tx.get(chapters.doc(safeId(x.scopeId,"Chapter")));
        if(c.exists&&c.data().districtId===p.scopeId)scoped.push(s);
      }
    }
    let directorPosition=null;
    if(canAppoint(p,"chapter_operations_director")){
     const s=await tx.get(director),x=s.exists?s.data():null;
     directorPosition={version:x?.version||0,assigned:x?.status==="active",displayName:x?.status==="active"?x.displayName:null};
    }
    return {items:scoped.map(inviteView),nextCursor:rows.length>PAGE?visible.at(-1).id:null,directorPosition};
   }
   fail("invalid-argument","Unknown people query.");
  },{readOnly:true});
 }

 // Resolve a position with its canonical owner, scope and immutable appointment ID.
 // All callers read this in a transaction and repeat authorization before mutation.
 async function resolveSlot(tx,p,role,scopeId,memberId,release=false){
  assertAppoint(p,role);
  const scope=roleScope(role);
  if(scope==="network"){
   if(scopeId!=="network")fail("invalid-argument","Network scope is required.");
   const snapshot=await tx.get(director),x=snapshot.exists?snapshot.data():null;
   return {ref:director,record:x,version:x?.version||0,previousUid:x?.status==="active"?x.uid:null,scope,scopeId,label:"Lumen Network",appointmentId:"network-chapter-operations-director"};
  }
  if(scope==="district"){
   const ref=districts.doc(safeId(scopeId,"District")),x=found(await tx.get(ref),"District");
   if(!release&&x.status==="archived")fail("failed-precondition","Cannot appoint a representative to an archived district.");
   return {ref,record:x,version:x.version,previousUid:x.representativeUid||null,scope,scopeId,label:x.name,appointmentId:drAppointmentId(scopeId)};
  }
  const {ref:chapterRef,data:c}=await chapterScope(tx,p,scopeId);
  if(!release&&c.status==="archived")fail("failed-precondition","Archived chapters cannot receive new appointments.");
  if(role==="member"){
   assertRosterManager(p);
   const ref=chapterRef.collection("members").doc(safeId(memberId,"Member")),m=found(await tx.get(ref),"Membership record");
   if(!release&&m.status!=="active")fail("failed-precondition","Only active members may receive an account invitation.");
   if(!release&&m.linkedUid)fail("failed-precondition","This member already has a linked account. Release that link before assigning another.");
   return {ref,record:m,version:m.version,previousUid:m.linkedUid||null,scope,scopeId,label:c.name,memberId,appointmentId:memberAppointmentId(scopeId,memberId)};
  }
  const ref=chapterRef.collection("leadership").doc(role),s=await tx.get(ref),x=s.exists?s.data():null;
  return {ref,record:x,version:x?.version||0,previousUid:x?.status==="active"?x.uid:null,scope,scopeId,label:c.name,appointmentId:chapterAppointmentId(scopeId,role)};
 }
 async function readLimit(tx,uid,dayKey){
  const ref=limits.doc(uid),snap=await tx.get(ref),old=snap.exists?snap.data():null,count=old?.day===dayKey?old.count:0;
  if(!Number.isSafeInteger(count)||count<0||count>=30)fail("resource-exhausted","Daily invitation limit reached. Try again later.");
  return {ref,count};
 }
 async function ensureAuth(input){
  try{
   const user=await getAuth().getUserByEmail(input.email);
   if(user.disabled)fail("failed-precondition","That Firebase account is disabled.");
   return {user,created:false};
  }catch(err){
   if(err instanceof DomainError)throw err;
   if(err?.code!=="auth/user-not-found")throw err;
  }
  try{
   const user=await getAuth().createUser({email:input.email,displayName:input.displayName,password:randomBytes(32).toString("base64url")+"!a9",emailVerified:false,disabled:false});
   return {user,created:true};
  }catch(err){
   if(err?.code!=="auth/email-already-exists")throw err;
   const user=await getAuth().getUserByEmail(input.email);
   if(user.disabled)fail("failed-precondition","That Firebase account is disabled.");
   return {user,created:false};
  }
 }
 async function invite(req,aid,payload){
  const input=inviteInput(payload);
  // Reserve the daily attempt before any Auth lookup/creation. Concurrent
  // requests cannot bypass the quota via a slot/version race. Failed attempts
  // after reservation count too; an orphan Auth account grants no Network access.
  const dayKey=day();
  await db.runTransaction(async tx=>{
   const p=await principal(tx,req,aid);
   const slot=await resolveSlot(tx,p,input.role,input.scopeId,input.memberId);
   assertSlotVersion(slot.version,input.expectedVersion);
   const limiter=await readLimit(tx,p.uid,dayKey);
   tx.set(limiter.ref,{day:dayKey,count:limiter.count+1,updatedAt:ts()});
  });
  const target=await ensureAuth(input),uid=safeId(target.user.uid,"Invited account");
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,aid),slot=await resolveSlot(tx,p,input.role,input.scopeId,input.memberId);
   assertSlotVersion(slot.version,input.expectedVersion);
   if(uid===p.uid&&p.scope!=="network")fail("permission-denied","You cannot appoint yourself to another local position.");
   const ar=accounts.doc(uid),a=await tx.get(ar);
   if(a.exists&&a.data().status!=="active")fail("failed-precondition","The existing Network account is not active.");
   const apptRef=ar.collection("appointments").doc(slot.appointmentId),newAppt=await tx.get(apptRef);
   if(newAppt.exists&&!matchingAppointment(newAppt.data(),input.role,slot.scope,slot.scopeId,slot.memberId))fail("failed-precondition","The appointment ID conflicts with another role.");
   let oldRef=null,oldAppt=null;
   if(slot.previousUid&&slot.previousUid!==uid){
    oldRef=accounts.doc(safeId(slot.previousUid,"Previous account")).collection("appointments").doc(slot.appointmentId);
    oldAppt=await tx.get(oldRef);
   }
   if(slot.previousUid===uid&&newAppt.exists&&newAppt.data().status==="active")fail("failed-precondition","This account already holds the position.");
   const displayName=a.exists&&typeof a.data().displayName==="string"&&a.data().displayName.trim()?a.data().displayName.trim().slice(0,140):input.displayName;
   if(!a.exists)tx.create(ar,{displayName,status:"active",createdAt:ts()});
   if(oldAppt?.exists&&matchingAppointment(oldAppt.data(),input.role,slot.scope,slot.scopeId,slot.memberId))tx.update(oldRef,{status:"revoked",revokedBy:p.uid,updatedAt:ts()});
   const appt={role:input.role,scopeType:slot.scope,scopeId:slot.scopeId,scopeLabel:slot.label,status:"active",assignedBy:p.uid,updatedAt:ts(),...(slot.memberId?{memberId:slot.memberId}:{})};
   if(newAppt.exists)tx.set(apptRef,appt,{merge:true});else tx.create(apptRef,{...appt,createdAt:ts()});
   if(slot.scope==="district"){
    tx.update(slot.ref,{representativeUid:uid,representativeName:displayName,version:slot.version+1,updatedBy:p.uid,updatedAt:ts()});
   }else if(input.role==="member"){
    tx.update(slot.ref,{linkedUid:uid,version:slot.version+1,updatedBy:p.uid,updatedAt:ts()});
   }else{
    tx.set(slot.ref,{role:input.role,uid,displayName,status:"active",version:slot.version+1,assignedBy:p.uid,updatedAt:ts()},{merge:true});
   }
   // Existing verified accounts already have credentials. New or previously
   // unprovisioned, unverified accounts can request a Firebase setup/reset email.
   const setupRequired=target.created||target.user.emailVerified!==true;
   const ref=invites.doc();
   tx.create(ref,{email:input.email,displayName,recipientUid:uid,role:input.role,scopeType:slot.scope,scopeId:slot.scopeId,scopeLabel:slot.label,memberId:slot.memberId||null,recipientAppointmentId:slot.appointmentId,createdBy:p.uid,creatorAppointmentId:p.appointmentId,setupRequired,dispatchStatus:setupRequired?"not_requested":"existing_account",createdAt:ts()});
   auditWrite(tx,p,"invite_assign",slot.scope,slot.scopeId,{role:input.role,recipientUid:uid,previousUid:slot.previousUid||null,invitationId:ref.id});
   return {invitationId:ref.id,setupRequired,displayName};
  });
 }
 async function releasePosition(tx,p,payload){
  checkedRecord(payload,["role","scopeId","expectedVersion"],["memberId"]);
  const scopeId=safeId(payload.scopeId,"Scope"),role=payload.role;
  const slot=await resolveSlot(tx,p,role,scopeId,payload.memberId||null,true);
  assertSlotVersion(slot.version,payload.expectedVersion);
  if(!slot.previousUid)fail("failed-precondition","This position is already vacant.");
  const ar=accounts.doc(safeId(slot.previousUid,"Account")).collection("appointments").doc(slot.appointmentId),a=await tx.get(ar);
  if(a.exists&&matchingAppointment(a.data(),role,slot.scope,scopeId,slot.memberId))tx.update(ar,{status:"revoked",revokedBy:p.uid,updatedAt:ts()});
  if(slot.scope==="district")tx.update(slot.ref,{representativeUid:null,representativeName:null,version:slot.version+1,updatedAt:ts(),updatedBy:p.uid});
  else if(role==="member")tx.update(slot.ref,{linkedUid:null,version:slot.version+1,updatedBy:p.uid,updatedAt:ts()});
  else tx.update(slot.ref,{uid:null,displayName:null,status:"vacant",version:slot.version+1,updatedAt:ts(),releasedBy:p.uid});
  auditWrite(tx,p,"release_appointment",slot.scope,scopeId,{role,previousUid:slot.previousUid,memberId:slot.memberId||null});
  return {released:true};
 }
 async function writeMembership(tx,p,action,payload){
  const create=action==="createMembers";
  checkedRecord(payload,create?["chapterId","members"]:["chapterId","memberId","expectedVersion","fields"]);
  const {ref,data}=await chapterScope(tx,p,payload.chapterId);assertRosterManager(p);
  if(data.status==="archived")fail("failed-precondition","Archived chapter records are read-only.");
  const mr=metrics.doc(ref.id),ms=await tx.get(mr);let m=ms.exists?ms.data():emptyMetrics();
  if(create){
   if(!Array.isArray(payload.members)||payload.members.length<1||payload.members.length>50)fail("invalid-argument","Register between one and 50 members at a time.");
   const rows=payload.members.map(x=>memberInput(x,true));
   for(const row of rows)m=applyMembershipDelta(m,null,row);
   for(const row of rows)tx.create(ref.collection("members").doc(),{...row,linkedUid:null,version:1,joinedAt:ts(),createdBy:p.uid,updatedBy:p.uid,updatedAt:ts()});
   tx.set(mr,{...m,updatedAt:ts()});
   auditWrite(tx,p,"register_members","chapter",ref.id,{count:rows.length});
   return {count:rows.length};
  }
  const r=ref.collection("members").doc(safeId(payload.memberId,"Member")),old=found(await tx.get(r),"Membership record");
  assertVersion(old.version,payload.expectedVersion);
  const fields=memberInput(payload.fields);
  m=applyMembershipDelta(m,old,fields);
  let ar=null,as=null;
  if(old.linkedUid&&old.status!==fields.status){
   ar=accounts.doc(safeId(old.linkedUid,"Member account")).collection("appointments").doc(memberAppointmentId(ref.id,r.id));as=await tx.get(ar);
  }
  if(as?.exists&&matchingAppointment(as.data(),"member","chapter",ref.id,r.id)){
   tx.update(ar,{status:fields.status==="active"?"active":"revoked",updatedAt:ts()});
  }
  tx.update(r,{...fields,version:old.version+1,updatedBy:p.uid,updatedAt:ts()});tx.set(mr,{...m,updatedAt:ts()});
  auditWrite(tx,p,"update_membership","chapter",ref.id,{memberId:r.id,previousStatus:old.status,status:fields.status,committees:fields.committees});
  return {id:r.id};
 }
 async function authorizeInvitation(tx,p,invitationId){
  const ref=invites.doc(safeId(invitationId,"Invitation")),x=found(await tx.get(ref),"Invitation");
  if(p.scope!=="network"&&(x.createdBy!==p.uid||x.creatorAppointmentId!==p.appointmentId))fail("permission-denied","This invitation belongs to another administrator.");
  assertAppoint(p,x.role);
  if(x.scopeType==="chapter")await chapterScope(tx,p,x.scopeId);
  if(!x.setupRequired)fail("failed-precondition","This invitation is for an existing account; no setup email is required.");
  const ar=accounts.doc(safeId(x.recipientUid,"Recipient")).collection("appointments").doc(safeId(x.recipientAppointmentId,"Appointment"));
  const appointment=await tx.get(ar);
  if(!appointment.exists||appointment.data().status!=="active"||!matchingAppointment(appointment.data(),x.role,x.scopeType,x.scopeId,x.memberId))fail("failed-precondition","The invitation's appointment is no longer active.");
  return {ref,data:x};
 }
 async function dispatch(tx,p,action,payload){
  checkedRecord(payload,action==="prepareEmail"?["invitationId"]:["invitationId","attemptId","result"]);
  const {ref,data}=await authorizeInvitation(tx,p,payload.invitationId);
  if(action==="prepareEmail"){
   const last=data.lastDispatchMillis||0,time=Date.now();
   if(time-last<60000)fail("resource-exhausted","Wait one minute before requesting another setup email.");
   const attemptId=randomUUID();
   tx.update(ref,{dispatchStatus:"prepared",dispatchAttemptId:attemptId,dispatchActorUid:p.uid,lastDispatchMillis:time,lastDispatchAt:ts()});
   return {email:data.email,attemptId};
  }
  if(data.dispatchStatus!=="prepared"||data.dispatchAttemptId!==payload.attemptId||data.dispatchActorUid!==p.uid)fail("aborted","The setup email attempt is no longer current.");
  if(!["requested","failed"].includes(payload.result))fail("invalid-argument","Unknown dispatch result.");
  tx.update(ref,{dispatchStatus:payload.result==="requested"?"reset_requested":"reset_failed",dispatchReportedAt:ts()});
  return {status:payload.result};
 }
 async function writePeople(req){
  const {appointmentId,action,payload}=checkedRecord(req.data,["appointmentId","action","payload"]);
  if(action==="invite")return invite(req,appointmentId,payload);
  return db.runTransaction(async tx=>{
   const p=await principal(tx,req,appointmentId);
   if(action==="releasePosition")return releasePosition(tx,p,payload);
   if(action==="createMembers"||action==="editMember")return writeMembership(tx,p,action,payload);
   if(action==="prepareEmail"||action==="reportEmail")return dispatch(tx,p,action,payload);
   fail("invalid-argument","Unknown people operation.");
  });
 }
 return {readPeople,writePeople};
}

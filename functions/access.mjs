import { safeId, verifiedUid, assertAppointment, assertAssignedDistrict, fail } from "./domain.mjs";

export async function loadPrincipal(tx,db,auth,appointmentId){
 const uid=verifiedUid(auth),id=safeId(appointmentId,"Appointment"),accountRef=db.collection("networkAccounts").doc(uid);
 const [account,appointment]=await Promise.all([tx.get(accountRef),tx.get(accountRef.collection("appointments").doc(id))]);
 const appt=appointment.exists?appointment.data():null;
 const authority=assertAppointment(account.exists?account.data():null,appt,id);
 if(authority.role==="chapter_operations_director"){
  const slot=await tx.get(db.collection("networkSettings").doc("chapterOperationsDirector"));
  if(!slot.exists||slot.data().status!=="active"||slot.data().uid!==uid||id!=="network-chapter-operations-director")fail("permission-denied","The director appointment is no longer assigned to your account.");
 }
 if(authority.scope==="district"){
  const d=await tx.get(db.collection("networkDistricts").doc(authority.scopeId));
  assertAssignedDistrict(authority,d.exists?d.data():null,uid);
 }
 if(authority.scope==="chapter"){
  const ref=db.collection("networkChapters").doc(authority.scopeId),c=await tx.get(ref);
  if(!c.exists)fail("permission-denied","The chapter for this appointment is unavailable.");
  if(authority.role==="member"){
   const memberId=safeId(appt.memberId,"Membership record");
   const member=await tx.get(ref.collection("members").doc(memberId));
   if(!member.exists||member.data().status!=="active"||member.data().linkedUid!==uid)fail("permission-denied","This membership appointment is no longer active.");
   authority.memberId=memberId;
  }else{
   const position=await tx.get(ref.collection("leadership").doc(authority.role));
   if(!position.exists||position.data().status!=="active"||position.data().uid!==uid)fail("permission-denied","This chapter position is no longer assigned to your account.");
  }
 }
 return {...authority,uid,appointmentId:id};
}

// Local-only provisioning for a new Network, never imported by a public page
// or a deployed callable. The caller must already have Google Cloud IAM access.
import {safeId,boundedText} from "../functions/domain.mjs";

export const PROJECT_ID="lumen-network-cb42e";
export const APPOINTMENT_ID="executive-admin";
export const MARKER_ID="initialExecutiveBootstrap";
export const EXECUTIVE_APPOINTMENT=Object.freeze({
 role:"executive_admin",scopeType:"network",scopeId:"network",
 scopeLabel:"Lumen Network",status:"active"
});

export function bootstrapInput(uid,displayName){
 return {uid:safeId(uid?.trim(),"Firebase Authentication UID"),
  displayName:boundedText(displayName,"Administrator name",140)};
}
export function bootstrapDecision({uid,account,appointment,marker,anyAccount}){
 if(marker && marker.uid!==uid)throw new Error("Initial administrator provisioning was already completed for a different UID. No records changed.");
 if(account?.status==="active" && appointment &&
    Object.entries(EXECUTIVE_APPOINTMENT).every(([k,v])=>appointment[k]===v)){
  return "already-complete";
 }
 if(marker || account || appointment || anyAccount){
  throw new Error("The Network is not empty or a partial bootstrap exists. No records changed; ask an authorized operator to review it.");
 }
 return "create";
}

export async function bootstrapExecutive(db,input,timestamp){
 const {uid,displayName}=bootstrapInput(input.uid,input.displayName);
 const accounts=db.collection("networkAccounts");
 const account=accounts.doc(uid);
 const appointment=account.collection("appointments").doc(APPOINTMENT_ID);
 const marker=db.collection("networkSettings").doc(MARKER_ID);
 return db.runTransaction(async tx=>{
  const [a,p,m,existing]=await Promise.all([
   tx.get(account),tx.get(appointment),tx.get(marker),tx.get(accounts.limit(1))
  ]);
  const outcome=bootstrapDecision({uid,account:a.exists?a.data():null,
   appointment:p.exists?p.data():null,marker:m.exists?m.data():null,
   anyAccount:!existing.empty});
  if(outcome==="already-complete")return outcome;
  tx.create(account,{displayName,status:"active",createdAt:timestamp()});
  tx.create(appointment,{...EXECUTIVE_APPOINTMENT,createdAt:timestamp()});
  tx.create(marker,{uid,createdAt:timestamp()});
  return "created";
 });
}

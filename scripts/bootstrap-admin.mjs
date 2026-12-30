// Run from the checked-out repository: node scripts/bootstrap-admin.mjs
// Requires locally authenticated Google Cloud Application Default Credentials
// with permission to write to the dedicated production Firestore database.
import {createRequire} from "node:module";
import {createInterface} from "node:readline/promises";
import {stdin,stdout} from "node:process";
import {PROJECT_ID,bootstrapInput,bootstrapExecutive} from "./bootstrap-admin-core.mjs";

async function main(){
 for(const key of ["FIRESTORE_EMULATOR_HOST","FIREBASE_AUTH_EMULATOR_HOST","GOOGLE_APPLICATION_CREDENTIALS"]){
  if(process.env[key])throw new Error("Unset "+key+" before running the keyless production bootstrap.");
 }
 if(!stdin.isTTY || !stdout.isTTY)throw new Error("Run interactively in your own PowerShell terminal.");
 const rl=createInterface({input:stdin,output:stdout});
 let input;
 try{
  console.log("Lumen Network | One-time Executive Administrator setup");
  console.log("Target: "+PROJECT_ID+" / (default) Firestore database");
  console.log("Use Authentication > Users in this exact project. Confirm the UID belongs only to your own, enabled email/password account.");
  input=bootstrapInput(await rl.question("Paste your Firebase Authentication UID: "),
   await rl.question("Enter your administrator display name: "));
  console.log("This script does not query Authentication or mark email verified. Check the account in the Console before continuing.");
  const confirmation=await rl.question("Re-enter the exact UID from the Console to authorize full Network administration: ");
  if(confirmation.trim()!==input.uid)throw new Error("UID confirmation did not match. No records changed.");
  if((await rl.question("Type BOOTSTRAP to authorize the first administrator for "+PROJECT_ID+": ")).trim()!=="BOOTSTRAP"){
   throw new Error("Bootstrap canceled. No records changed.");
  }
 }finally{rl.close()}
 const require=createRequire(new URL("../functions/package.json",import.meta.url));
 const {initializeApp,applicationDefault,deleteApp}=require("firebase-admin/app");
 const {getFirestore,FieldValue}=require("firebase-admin/firestore");
 const app=initializeApp({projectId:PROJECT_ID,credential:applicationDefault()});
 try{
  const db=getFirestore(app);
  const result=await bootstrapExecutive(db,input,()=>FieldValue.serverTimestamp());
  console.log(result==="created"?"Created first Executive Administrator account and appointment.":"The same executive appointment already exists; no records changed.");
  console.log("UID: "+input.uid);
  console.log("Sign in to the Network portal and verify your email before using the account.");
 }finally{await deleteApp(app)}
}
main().catch(err=>{console.error("Bootstrap stopped: "+(err?.message??"Unknown error"));process.exitCode=1});

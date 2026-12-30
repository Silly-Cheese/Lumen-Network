import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldPath, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { DomainError } from "./domain.mjs";
import { createDirectoryService } from "./service.mjs";

initializeApp();
const service=createDirectoryService({db:getFirestore(),getAuth,FieldPath,FieldValue});
const OPTIONS={region:"us-central1",maxInstances:10,timeoutSeconds:30};
function callable(handler){
  return onCall(OPTIONS,async req=>{
    try{return await handler(req);}
    catch(err){
      if(err instanceof DomainError)throw new HttpsError(err.code,err.message);
      if(err instanceof HttpsError)throw err;
      // Log only the error class/code; do not emit student or account records.
      console.error("Network directory operation failed",err?.name,err?.code);
      throw new HttpsError("internal","The Network operation could not be completed.");
    }
  });
}
export const networkDirectory=callable(service.listDirectory);
export const networkManageDirectory=callable(service.manageDirectory);

import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldPath, FieldValue } from "firebase-admin/firestore";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { DomainError } from "./domain.mjs";
import { createDirectoryService } from "./service.mjs";
import { createPeopleService } from "./people-service.mjs";
import { createDocumentService } from "./documents-service.mjs";
import { createActionService } from "./actions-service.mjs";
import { createInitiativeService } from "./initiatives-service.mjs";
import { createFinanceService } from "./finance-service.mjs";
import { createPublicService } from "./public-service.mjs";

initializeApp();
const deps={db:getFirestore(),getAuth,FieldPath,FieldValue};
const service=createDirectoryService(deps);
const people=createPeopleService(deps);
const documents=createDocumentService(deps);
const actions=createActionService(deps);
const initiatives=createInitiativeService(deps);
const finances=createFinanceService(deps);
const expansion=createPublicService(deps);
const OPTIONS={region:"us-central1",maxInstances:3,concurrency:10,timeoutSeconds:30};
function callable(handler,options={}){
  return onCall({...OPTIONS,...options},async req=>{
    try{return await handler(req);}
    catch(err){
      if(err instanceof DomainError)throw new HttpsError(err.code,err.message);
      if(err instanceof HttpsError)throw err;
      // Log only the error class/code; do not emit student or account records.
      console.error("Network operation failed",err?.name,err?.code);
      throw new HttpsError("internal","The Network operation could not be completed.");
    }
  });
}
export const networkDirectory=callable(service.listDirectory);
export const networkManageDirectory=callable(service.manageDirectory);

export const networkPeople=callable(people.readPeople);
export const networkManagePeople=callable(people.writePeople);

export const networkDocuments=callable(documents.readDocuments);
export const networkManageDocuments=callable(documents.writeDocuments);

export const networkActions=callable(actions.readActions);
export const networkManageActions=callable(actions.writeActions);

export const networkInitiatives=callable(initiatives.readInitiatives);
export const networkManageInitiatives=callable(initiatives.writeInitiatives);
export const networkFinances=callable(finances.readFinances);
export const networkManageFinances=callable(finances.writeFinances);

export const networkPublic=callable(expansion.publicRead,{maxInstances:2});
export const networkSubmitEstablishment=callable(expansion.submit,{enforceAppCheck:false,maxInstances:2});
export const networkExpansion=callable(expansion.manageRead);
export const networkManageExpansion=callable(expansion.manageWrite);

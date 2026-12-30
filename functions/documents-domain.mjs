import { fail, checkedRecord, boundedText } from "./domain.mjs";
import { COMMITTEES, OFFICER_COMMITTEE } from "./people-domain.mjs";

export const CATEGORIES=Object.freeze({
 bylaws:"Chapter bylaws",
 establishment:"Chapter establishment",
 meeting_minutes:"Meeting minutes",
 membership_records:"Membership documentation (private)",
 committee_records:"Committee records",
 other:"Other chapter documents"
});
export const VISIBILITIES=["local_only","reviewable"];
export const REVIEW_ROLES=["executive_admin","chapter_operations_director","district_representative"];
const LIAISONS=["faculty_representative","student_representative","deputy_student_representative"];

export const isReviewer=p=>REVIEW_ROLES.includes(p?.role)&&(p.scope==="network"||p.scope==="district");
export const isLiaison=p=>p.scope==="chapter"&&LIAISONS.includes(p.role);
export const canUseDocuments=p=>isReviewer(p)||isLiaison(p)||(p.scope==="chapter"&&Object.hasOwn(OFFICER_COMMITTEE,p.role));
export function assertDocumentUser(p){if(!canUseDocuments(p))fail("permission-denied","This appointment cannot access the Document Center.");}
export function categoryAccess(p,category,committee){
 if(p.scope!=="chapter")return false;
 if(isLiaison(p))return true;
 if(p.role==="membership_engagement_officer"&&category==="membership_records")return true;
 return category==="committee_records"&&Object.hasOwn(OFFICER_COMMITTEE,p.role)&&OFFICER_COMMITTEE[p.role]===committee;
}
export function localAccessKeys(chapterId,category,committee){
 const roles=[...LIAISONS,...Object.keys(OFFICER_COMMITTEE)];
 return roles.filter(role=>categoryAccess({role,scope:"chapter"},category,committee)).map(role=>chapterId+"|"+role);
}
export function assertLocalRecord(p,r){
 if(!categoryAccess(p,r.category,r.committee))fail("permission-denied","This document is outside your chapter responsibilities.");
}
export function makeOptions(p){
 if(!canUseDocuments(p)||isReviewer(p))return [];
 return Object.entries(CATEGORIES).filter(([id])=>id==="committee_records"?Object.keys(COMMITTEES).some(c=>categoryAccess(p,id,c)):categoryAccess(p,id,null)).map(([id,label])=>({id,label,allowedCommittees:id==="committee_records"?Object.entries(COMMITTEES).filter(([c])=>categoryAccess(p,id,c)).map(([id,label])=>({id,label})):[],allowedVisibilities:id==="membership_records"?["local_only"]:[...VISIBILITIES]}));
}
export function metadataInput(p,category,committee,visibility){
 if(typeof category!=="string"||!Object.hasOwn(CATEGORIES,category))fail("invalid-argument","Select a valid document category.");
 if(category==="committee_records"){
  if(typeof committee!=="string"||!Object.hasOwn(COMMITTEES,committee))fail("invalid-argument","Select a valid committee.");
 }else if(committee!==null)fail("invalid-argument","A committee is only applicable to committee records.");
 if(!VISIBILITIES.includes(visibility))fail("invalid-argument","Select a document sharing scope.");
 if(category==="membership_records"&&visibility!=="local_only")fail("invalid-argument","Membership documentation must remain local to the school.");
 assertLocalRecord(p,{category,committee});
 return {category,committee,visibility};
}
export function onlineLink(value){
 const s=boundedText(value,"Document link",2000);
 if(!/^https:\/\//i.test(s)||/[\s\\]/.test(s))fail("invalid-argument","Enter a valid HTTPS online document link.");
 let u;
 try{u=new URL(s);}catch{fail("invalid-argument","Enter a valid HTTPS online document link.");}
 const h=u.hostname.toLowerCase();
 // Never fetch the link from the backend. Only ordinary public-host HTTPS
 // URLs are accepted; reject alternate ports, IP literals, and local hosts.
 if(u.protocol!=="https:"||u.username||u.password||u.port||!h.includes(".")||!/[a-z]$/.test(h)||!/^([a-z0-9-]+\.)+[a-z0-9-]+$/.test(h)||/\.(local|localhost|internal|lan|home|test|example|invalid|onion)$/.test(h))fail("invalid-argument","Use an HTTPS document link on an online document provider, without credentials or a private-host address.");
 return s;
}
export function noteText(value,label,max=1500,min=0){
 if(typeof value!=="string")fail("invalid-argument",label+" must be text.");
 const s=value.trim();
 if(s.length<min||s.length>max||/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(s))fail("invalid-argument",label+" is invalid.");
 return s;
}
export function documentDate(value){
 if(value==="")return "";
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))fail("invalid-argument","Use a valid document date.");
 const d=new Date(value+"T00:00:00Z");
 if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==value||value<"1900-01-01")fail("invalid-argument","Use a valid document date.");
 return value;
}
export function revisionInput(data){
 checkedRecord(data,["title","url","documentDate","note"]);
 return {title:boundedText(data.title,"Document title",150),url:onlineLink(data.url),documentDate:documentDate(data.documentDate),note:noteText(data.note,"Document note")};
}
export const REVIEWS=["reviewed","changes_requested"];
export function reviewInput(decision,note){
 if(!REVIEWS.includes(decision))fail("invalid-argument","Choose Reviewed or Request corrections.");
 return {decision,note:noteText(note,"Review note",1500,decision==="changes_requested"?1:0)};
}
export function revisionId(number){
 if(!Number.isSafeInteger(number)||number<1||number>99999999)fail("failed-precondition","The revision number is invalid.");
 return "r"+String(number).padStart(8,"0");
}
export function documentActions(p,r,chapter){
 const active=chapter.status!=="archived";
 if(isReviewer(p))return {review:active&&r.visibility==="reviewable"&&r.status==="submitted"&&r.sharedRevision===r.currentRevision};
 const edit=active&&categoryAccess(p,r.category,r.committee);
 const liaison=isLiaison(p),shared=!!r.sharedRevision;
 return {changeVisibility:edit&&liaison&&r.category!=="membership_records"&&!shared&&r.status==="draft",revise:edit&&["draft","reviewed","changes_requested","withdrawn"].includes(r.status),submit:edit&&liaison&&r.visibility==="reviewable"&&r.status==="draft",withdraw:edit&&liaison&&r.status==="submitted",archive:edit&&r.status!=="submitted"&&r.status!=="archived"&&(!shared||liaison),restore:edit&&r.status==="archived"&&(!shared||liaison)};
}
export function assertAction(p,r,chapter,action){
 if(!documentActions(p,r,chapter)[action])fail("failed-precondition","This action is not available for your role or the document's current status.");
}

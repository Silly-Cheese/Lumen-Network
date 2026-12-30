import { fail, checkedRecord, boundedText } from "./domain.mjs";
import { COMMITTEES,OFFICER_COMMITTEE } from "./people-domain.mjs";
import { onlineLink,noteText,documentDate } from "./documents-domain.mjs";

export const REQUEST_TYPES=Object.freeze({
 service:"Service project support",resources:"Resources or materials",assistance:"Assistance or guidance",
 collaboration:"Chapter collaboration",operations:"Operational question",correspondence:"General correspondence",other:"Other request"
});
export const REQUEST_STATES=["draft","submitted","in_progress","waiting","resolved","withdrawn"];
export const OPEN_STATES=["submitted","in_progress","waiting"];
const LIAISONS=["faculty_representative","student_representative","deputy_student_representative"];
export const isNetwork=p=>p.scope==="network";
export const isDistrict=p=>p.scope==="district";
export const isLiaison=p=>p.scope==="chapter"&&LIAISONS.includes(p.role);
export const isOfficer=p=>p.scope==="chapter"&&Object.hasOwn(OFFICER_COMMITTEE,p.role);
export const canRequests=p=>isNetwork(p)||isDistrict(p)||isLiaison(p)||isOfficer(p);
export const canOriginate=p=>isDistrict(p)||isLiaison(p)||isOfficer(p);
export function assertRequests(p){if(!canRequests(p))fail("permission-denied","Your appointment cannot access operational requests.");}
export function chapterCommitteeAccess(p,committee){return isLiaison(p)||(isOfficer(p)&&committee===OFFICER_COMMITTEE[p.role]);}
export function requestAccessKeys(id,committee){
 return [...LIAISONS,...Object.keys(OFFICER_COMMITTEE)].filter(role=>chapterCommitteeAccess({scope:"chapter",role},committee)).map(role=>id+"|"+role);
}
export function requestFields(data,p,committeeLocked=undefined){
 checkedRecord(data,["title","type","committee","description","urgency","targetDate","link"]);
 if(typeof data.type!=="string"||!Object.hasOwn(REQUEST_TYPES,data.type))fail("invalid-argument","Choose a request category.");
 if(data.committee!==null&&(typeof data.committee!=="string"||!Object.hasOwn(COMMITTEES,data.committee)))fail("invalid-argument","Choose an appropriate committee.");
 if(isDistrict(p)&&data.committee!==null)fail("invalid-argument","District requests are not assigned to a school committee.");
 if(p.scope==="chapter"&&!chapterCommitteeAccess(p,data.committee))fail("permission-denied","You can only prepare requests for your own committee.");
 if(committeeLocked!==undefined&&data.committee!==committeeLocked)fail("invalid-argument","The committee cannot be changed after the draft is created.");
 if(!["standard","time_sensitive"].includes(data.urgency))fail("invalid-argument","Choose a valid priority.");
 return {title:boundedText(data.title,"Request title",150),type:data.type,committee:data.committee,description:noteText(data.description,"Request description",3000,1),urgency:data.urgency,targetDate:documentDate(data.targetDate),link:data.link===""?"":onlineLink(data.link)};
}
export function requestOrigin(p,r,chapter){
 if(r.originType==="district")return isDistrict(p)&&p.scopeId===r.originId;
 return p.scope==="chapter"&&p.scopeId===r.originId&&!!chapter&&chapterCommitteeAccess(p,r.fields.committee);
}
export function requestLiaison(p,r,chapter){return requestOrigin(p,r,chapter)&&(isDistrict(p)||isLiaison(p));}
export function canSeeRequest(p,r,chapter){
 if(!canRequests(p))return false;
 if(requestOrigin(p,r,chapter))return true;
 if(!r.shared)return false;
 if(isNetwork(p))return true;
 return isDistrict(p)&&r.originType==="chapter"&&chapter?.districtId===p.scopeId;
}
export function canHandle(p,r,chapter){
 if(!r.shared)return false;
 if(r.route==="network")return isNetwork(p);
 return r.route==="district"&&r.originType==="chapter"&&isDistrict(p)&&chapter?.districtId===p.scopeId;
}
export function requestActions(p,r,context){
 const {chapter,district}=context;
 const mutable=r.originType==="chapter"?!!chapter&&chapter.status!=="archived":!!district&&district.status!=="archived";
 const origin=requestOrigin(p,r,chapter),liaison=requestLiaison(p,r,chapter),handle=canHandle(p,r,chapter);
 const open=r.shared&&OPEN_STATES.includes(r.status),active=mutable&&canSeeRequest(p,r,chapter);
 const hasDr=!!district?.representativeUid&&district.status!=="archived";
 return {
  edit:active&&origin&&r.status==="draft",submit:active&&liaison&&r.status==="draft",
  withdraw:active&&(liaison&&(r.status==="draft"||open)||origin&&!r.shared&&r.status==="draft"),
  reply:active&&open,claim:active&&open&&handle,release:active&&open&&handle&&!!r.assignment,
  status:active&&open&&handle,reopen:active&&r.status==="resolved"&&r.shared&&(liaison||handle),
  escalate:active&&open&&r.originType==="chapter"&&r.route==="district"&&(handle||isNetwork(p)),
  returnDistrict:active&&open&&r.originType==="chapter"&&r.route==="network"&&isNetwork(p)&&hasDr
 };
}
export function requestedStatus(value,previous,note){
 if(!["in_progress","waiting","resolved"].includes(value)||value===previous)fail("invalid-argument","Choose a different, valid request status.");
 return {status:value,note:noteText(note,"Status note",1500,value==="waiting"||value==="resolved"?1:0)};
}
export function threadInput(data){
 checkedRecord(data,["message","link"]);
 return {message:noteText(data.message,"Message",3000,1),link:data.link===""?"":onlineLink(data.link)};
}
export const canPublish=p=>isNetwork(p)||isDistrict(p)||isLiaison(p);
export function announcementAudience(p,type,id){
 if(!["network","district","chapter"].includes(type))fail("invalid-argument","Choose an announcement audience.");
 if(type==="network"&&id!=="network")fail("invalid-argument","Invalid Network audience.");
 if(!canPublish(p))fail("permission-denied","Only designated representatives may publish announcements.");
 if(isLiaison(p)&&(type!=="chapter"||id!==p.scopeId))fail("permission-denied","School representatives may publish to their own chapter only.");
 if(isDistrict(p)&&(type==="network"||type==="district"&&id!==p.scopeId))fail("permission-denied","District announcements must be within the assigned district.");
 return {type,id,key:type==="network"?"network":type+"|"+id};
}
export function announcementFields(data){
 checkedRecord(data,["title","message","link"]);
 return {title:boundedText(data.title,"Announcement title",150),message:noteText(data.message,"Announcement message",3000,1),link:data.link===""?"":onlineLink(data.link)};
}
export function announcementOwner(p,a){
 return canPublish(p)&&p.scope===a.originType&&p.scopeId===a.originId;
}
export function announcementActions(p,a,context){
 const own=announcementOwner(p,a),moderator=isNetwork(p)&&a.originType!=="chapter";
 const originStillActive=context.originActive!==false;
 const targetStillActive=context.targetActive!==false;
 return {edit:own&&a.status==="published"&&originStillActive&&targetStillActive,retract:(own||moderator)&&a.status==="published"};
}
export function canSeeAnnouncement(p,a,currentChapter,audienceChapter){
 const own=announcementOwner(p,a);
 if(own||isNetwork(p)&&a.originType!=="chapter")return true;
 if(a.status!=="published")return false;
 if(isDistrict(p)){
  if(a.originType==="chapter")return false;
  return a.audienceType==="network"||a.audienceType==="district"&&a.audienceId===p.scopeId||
    a.audienceType==="chapter"&&audienceChapter?.districtId===p.scopeId&&(a.originType==="network"||a.originId===p.scopeId);
 }
 if(p.scope!=="chapter"||!currentChapter)return false;
 if(a.audienceType==="network")return true;
 if(a.audienceType==="district")return a.audienceId===currentChapter.districtId;
 return a.audienceType==="chapter"&&a.audienceId===p.scopeId&&(a.originType!=="district"||a.originId===currentChapter.districtId);
}

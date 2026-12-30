import { createHash } from "node:crypto";
import { fail,checkedRecord,boundedText,safeId } from "./domain.mjs";
import { COMMITTEES,OFFICER_COMMITTEE } from "./people-domain.mjs";
import { noteText,onlineLink,documentDate } from "./documents-domain.mjs";

export const INITIATIVE_TYPES=Object.freeze({community:"Community service",international:"International outreach",fundraising:"Fundraising project",education:"Education & awareness",collaboration:"Chapter collaboration",other:"Other initiative"});
const LIAISONS=["faculty_representative","student_representative","deputy_student_representative"];
export const isLiaison=p=>p.scope==="chapter"&&LIAISONS.includes(p.role);
export const isOfficer=p=>p.scope==="chapter"&&Object.hasOwn(OFFICER_COMMITTEE,p.role);
export const canCreateInitiative=p=>p.scope==="network"||p.scope==="district"||isLiaison(p)||isOfficer(p);
export const canManageChapterImpact=(p,committee)=>isLiaison(p)||isOfficer(p)&&OFFICER_COMMITTEE[p.role]===committee;
export const projectOwner=(p,r)=>p.scope===r.originType&&p.scopeId===r.originId;
export const projectManager=(p,r)=>projectOwner(p,r)&&canCreateInitiative(p)&&(p.scope!=="chapter"||canManageChapterImpact(p,r.fields.committee));
export const canPublishInitiative=p=>p.scope!=="chapter"||isLiaison(p);
export function initiativeAudience(p,audience){
 const expected=p.scope==="network"?["network"]:p.scope==="district"?["district"]:["chapter","district"];
 if(!expected.includes(audience))fail("invalid-argument","Choose an initiative audience appropriate to your appointment.");
 if(!canCreateInitiative(p))fail("permission-denied","Your appointment cannot create initiatives.");
 return audience;
}
export function initiativeFields(data,p,committeeLocked=undefined){
 checkedRecord(data,["title","type","committee","summary","startDate","endDate","link"]);
 if(typeof data.type!=="string"||!Object.hasOwn(INITIATIVE_TYPES,data.type))fail("invalid-argument","Choose an initiative category.");
 if(data.committee!==null&&(typeof data.committee!=="string"||!Object.hasOwn(COMMITTEES,data.committee)))fail("invalid-argument","Choose a valid committee.");
 if(p.scope==="chapter"&&!canManageChapterImpact(p,data.committee))fail("permission-denied","Committee officers can manage their own committee initiatives only.");
 if(committeeLocked!==undefined&&data.committee!==committeeLocked)fail("invalid-argument","The assigned committee cannot be changed.");
 const startDate=documentDate(data.startDate),endDate=documentDate(data.endDate);
 if(startDate&&endDate&&endDate<startDate)fail("invalid-argument","The end date cannot precede the start date.");
 return {title:boundedText(data.title,"Initiative title",150),type:data.type,committee:data.committee,summary:noteText(data.summary,"Initiative summary",3000,1),startDate,endDate,link:data.link===""?"":onlineLink(data.link)};
}
export function participantId(initiativeId,chapterId){return createHash("sha256").update(JSON.stringify([safeId(initiativeId,"Initiative"),safeId(chapterId,"Chapter")])).digest("hex");}
// All fields are optional counts except title/date. Counts are per activity,
// never individual service-hour obligations or unique-person measurements.
export const TOTAL_FIELDS=["activities","volunteerParticipations","serviceMinutes","peopleServed","volunteersRecorded","timeRecorded","peopleRecorded"];
export const emptyTotals=()=>Object.fromEntries(TOTAL_FIELDS.map(k=>[k,0]));
export const emptyInitiativeTotals=()=>({...emptyTotals(),participatingChapters:0,activeChapters:0});
function optionalCount(v,label,max){
 if(v===null)return null;
 if(!Number.isSafeInteger(v)||v<0||v>max)fail("invalid-argument",label+" must be a whole number in the supported range.");
 return v;
}
export function impactInput(data){
 checkedRecord(data,["title","date","volunteerParticipations","serviceMinutes","peopleServed","note","link"]);
 const date=documentDate(data.date);
 if(!date)fail("invalid-argument","Enter the activity date.");
 return {title:boundedText(data.title,"Activity title",150),date,volunteerParticipations:optionalCount(data.volunteerParticipations,"Volunteer participations",100000),serviceMinutes:optionalCount(data.serviceMinutes,"Total volunteer minutes",10000000),peopleServed:optionalCount(data.peopleServed,"Estimated people served",1000000),note:noteText(data.note,"Activity note",1500),link:data.link===""?"":onlineLink(data.link)};
}
export function applyImpactDelta(base,before,after){
 const out={...emptyTotals(),...(base||{})};
 for(const [r,sign] of [[before,-1],[after,1]])if(r&&r.status==="active"){
  out.activities+=sign;
  for(const [k,recorded] of [["volunteerParticipations","volunteersRecorded"],["serviceMinutes","timeRecorded"],["peopleServed","peopleRecorded"]]){
   if(r.fields[k]!==null){out[k]+=sign*r.fields[k];out[recorded]+=sign;}
  }
 }
 for(const k of TOTAL_FIELDS)if(!Number.isSafeInteger(out[k])||out[k]<0)fail("failed-precondition","Impact totals require reconciliation.");
 return out;
}
export function applyParticipationDelta(base,created,activeDelta){
 const out={...emptyInitiativeTotals(),...(base||{})};
 out.participatingChapters+=created?1:0;out.activeChapters+=activeDelta;
 if(!Number.isSafeInteger(out.participatingChapters)||!Number.isSafeInteger(out.activeChapters)||out.activeChapters<0||out.activeChapters>out.participatingChapters)fail("failed-precondition","Participation totals require reconciliation.");
 return out;
}
// District collaboration is anchored when the initiative is published.
// Transfers do not revoke an existing participant's own historical records;
// they do prevent new opt-ins outside the original eligible district.
export function eligibleChapter(r,c,chapterId,originChapter){
 if(!r.published||!c||c.status==="archived")return false;
 if(r.originType==="chapter"&&r.originId===chapterId)return true;
 if(r.audience==="network")return true;
 if(r.audience==="district"){
  if(r.originType==="chapter"&&(originChapter?.districtId!==r.audienceDistrictId||originChapter?.status==="archived"))return false;
  return c.districtId===r.audienceDistrictId;
 }
 return false;
}
export function canSeeInitiative(p,r,context,participation){
 if(projectManager(p,r))return true;
 if(!r.published)return false;
 if(p.scope==="network")return true;
 if(p.scope==="district")return r.originType==="network"||r.originType==="district"&&r.originId===p.scopeId||r.originType==="chapter"&&context.originChapter?.districtId===p.scopeId;
 if(p.scope==="chapter")return !!participation||eligibleChapter(r,context.currentChapter,p.scopeId,context.originChapter);
 return false;
}
export function initiativeActions(p,r,context,part){
 const owner=projectManager(p,r),active=context.originActive!==false;
 const localMutable=p.scope==="chapter"&&context.currentChapter?.status!=="archived"&&!!context.currentChapter;
 const liaison=localMutable&&isLiaison(p);
 const eligible=localMutable&&eligibleChapter(r,context.currentChapter,p.scopeId,context.originChapter);
 const canImpact=localMutable&&!!part&&canManageChapterImpact(p,r.fields.committee)&&r.published;
 return {
  edit:owner&&active&&(r.status==="draft"||r.status==="open"&&canPublishInitiative(p)),
  publish:owner&&active&&canPublishInitiative(p)&&r.status==="draft",
  complete:owner&&active&&canPublishInitiative(p)&&r.status==="open",
  cancel:owner&&active&&canPublishInitiative(p)&&["draft","open"].includes(r.status),
  join:!!liaison&&eligible&&r.status==="open"&&(!part||part.status==="withdrawn"),
  withdraw:!!liaison&&part?.status==="active"&&r.status==="open"&&!(r.originType==="chapter"&&r.originId===p.scopeId),
  logImpact:!!canImpact&&part.status==="active"&&["open","completed"].includes(r.status),
  viewImpact:p.scope==="chapter"&&!!part&&canManageChapterImpact(p,r.fields.committee),
  correctImpact:!!canImpact
 };
}

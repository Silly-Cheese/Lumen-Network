import { fail, safeId, checkedRecord, boundedText, repEmail } from "./domain.mjs";
export const COMMITTEES=Object.freeze({
  community_outreach:"Community Outreach",
  international_affairs:"International Affairs",
  finance_development:"Finance & Development",
  membership_engagement:"Membership & Engagement"
});
export const POSITIONS=Object.freeze({
  faculty_representative:"Faculty Representative",
  student_representative:"Student Representative",
  deputy_student_representative:"Deputy Student Representative",
  community_outreach_officer:"Community Outreach Officer",
  international_affairs_officer:"International Affairs Officer",
  finance_development_officer:"Finance & Development Officer",
  membership_engagement_officer:"Membership & Engagement Officer"
});
export const OFFICER_COMMITTEE=Object.freeze({
  community_outreach_officer:"community_outreach",international_affairs_officer:"international_affairs",finance_development_officer:"finance_development",membership_engagement_officer:"membership_engagement"
});
const CHAPTER_MANAGERS=["faculty_representative","student_representative","deputy_student_representative","membership_engagement_officer"];
export const MEMBERSHIP_STATUS=["active","departed","graduated"];
export const ROLE_LABELS=Object.freeze({...POSITIONS,executive_admin:"Executive Administrator",chapter_operations_director:"Director of Chapter Operations",district_representative:"District Representative",member:"Chapter Member"});
export function roleScope(role){
  if(role==="chapter_operations_director")return "network";
  if(role==="district_representative")return "district";
  if(Object.hasOwn(POSITIONS,role)||role==="member")return "chapter";
  fail("invalid-argument","Unsupported invitation role.");
}
export function assertChapterAccess(principal, chapterId, chapter){
  if(!chapter)fail("not-found","Chapter not found.");
  if(principal.scope==="network")return;
  if(principal.scope==="district"&&chapter.districtId===principal.scopeId)return;
  if(principal.scope==="chapter"&&chapterId===principal.scopeId)return;
  fail("permission-denied","This chapter is outside your authorized scope.");
}
export function canAppoint(principal, role){
  if(role==="chapter_operations_director")return principal.role==="executive_admin"&&principal.scope==="network";
  if(role==="district_representative")return principal.scope==="network"&&["executive_admin","chapter_operations_director"].includes(principal.role);
  if(role==="member")return principal.scope==="chapter"&&CHAPTER_MANAGERS.includes(principal.role);
  if(!Object.hasOwn(POSITIONS,role))return false;
  if(principal.scope==="network"||principal.scope==="district")return true;
  if(principal.scope!=="chapter")return false;
  if(principal.role==="faculty_representative")return role!=="faculty_representative";
  if(principal.role==="student_representative")return role==="deputy_student_representative"||Object.hasOwn(OFFICER_COMMITTEE,role);
  return false;
}
export function assertAppoint(principal,role){if(!canAppoint(principal,role))fail("permission-denied","Your appointment cannot assign or release this position.");}
export function rosterAccess(principal){
  if(principal.scope!=="chapter")return {mode:"aggregate",manage:false};
  if(CHAPTER_MANAGERS.includes(principal.role))return {mode:"all",manage:true};
  if(Object.hasOwn(OFFICER_COMMITTEE,principal.role))return {mode:"committee",manage:false,committee:OFFICER_COMMITTEE[principal.role]};
  if(principal.role==="member")return {mode:"self",manage:false};
  return {mode:"aggregate",manage:false};
}
export function assertRosterManager(principal){if(!rosterAccess(principal).manage)fail("permission-denied","Only authorized local chapter personnel may edit the membership register.");}
export function versionZero(value){if(!Number.isSafeInteger(value)||value<0)fail("invalid-argument","Invalid position version.");return value;}
export function assertSlotVersion(current,expected){if((current||0)!==versionZero(expected))fail("aborted","This position changed. Refresh before making another assignment.");}
export function chapterAppointmentId(chapterId,role){
  return "chapter-"+safeId(chapterId,"Chapter")+ "-"+role;
}
export function memberAppointmentId(chapterId,memberId){return "member-"+safeId(chapterId,"Chapter")+"-"+safeId(memberId,"Member");}
export function matchingAppointment(a,role,scopeType,scopeId,memberId=null){return a?.role===role&&a.scopeType===scopeType&&a.scopeId===scopeId&&(role!=="member"||a.memberId===memberId);}
export function inviteInput(data){
 checkedRecord(data,["role","scopeId","email","displayName","expectedVersion"],["memberId"]);
 const role=data.role,scope=roleScope(role),scopeId=safeId(data.scopeId,"Scope");
 if(scope==="network"&&scopeId!=="network")fail("invalid-argument","Network scope is required.");
 const memberId=role==="member"?safeId(data.memberId,"Member"):null;
 if(role!=="member"&&data.memberId!=null)fail("invalid-argument","A member ID is only valid for member appointments.");
 const email=repEmail(data.email);
 if(!email)fail("invalid-argument","An invitation email is required.");
 return {role,scope,scopeId,email,displayName:boundedText(data.displayName,"Name",140),expectedVersion:versionZero(data.expectedVersion),memberId};
}
export function memberInput(data,creating=false){
 checkedRecord(data,["name","grade","committees","status"]);
 const grade=boundedText(data.grade,"Grade",12,0);
 if(!["","9","10","11","12"].includes(grade))fail("invalid-argument","Select a grade from 9 to 12, or leave it blank.");
 const committees=data.committees;
 if(!Array.isArray(committees)||committees.length>4||new Set(committees).size!==committees.length||committees.some(x=>typeof x!=="string"||!Object.hasOwn(COMMITTEES,x)))fail("invalid-argument","Select valid standing committees.");
 if(!(creating?["active"]:MEMBERSHIP_STATUS).includes(data.status))fail("invalid-argument","Invalid membership status.");
 return {name:boundedText(data.name,"Member name",140),grade,committees:[...committees],status:data.status};
}
export function emptyMetrics(){return {activeCount:0,committeeCounts:Object.fromEntries(Object.keys(COMMITTEES).map(k=>[k,0]))};}
export function applyMembershipDelta(metrics,before,after){
 const out={activeCount:metrics?.activeCount??0,committeeCounts:{...emptyMetrics().committeeCounts,...(metrics?.committeeCounts||{})}};
 for(const [m,f] of [[before,-1],[after,1]])if(m?.status==="active"){
   out.activeCount+=f;for(const k of m.committees||[])if(Object.hasOwn(COMMITTEES,k))out.committeeCounts[k]+=f;
 }
 if(!Number.isSafeInteger(out.activeCount)||out.activeCount<0||Object.keys(COMMITTEES).some(k=>!Number.isSafeInteger(out.committeeCounts[k])||out.committeeCounts[k]<0))fail("failed-precondition","Membership counters require reconciliation.");
 return out;
}

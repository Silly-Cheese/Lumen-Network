import {createHash} from "node:crypto";
import {fail,checkedRecord,boundedText,chapterInput,repEmail} from "./domain.mjs";
import {noteText,onlineLink} from "./documents-domain.mjs";

export const RECOGNITIONS=Object.freeze({
 community_service:"Community service",international_outreach:"International outreach",chapter_collaboration:"Chapter collaboration",student_leadership:"Student leadership"
});
export const CLOSED=["established","declined"];
export const digest=value=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
const normalized=s=>String(s??"").normalize("NFKC").trim().replace(/\s+/g," ").toLowerCase();
export const schoolKey=fields=>digest([fields.name,fields.city,fields.region,fields.country].map(normalized));
export const faculty=p=>p.scope==="chapter"&&p.role==="faculty_representative";
export const network=p=>p.scope==="network";
export function applicationFields(input){
 checkedRecord(input,["name","city","region","country","facultyName","workEmail","facultyRole","purpose","bylawsLink","adultConfirmed","contactConsent"]);
 if(input.adultConfirmed!==true||input.contactConsent!==true)fail("invalid-argument","An adult school representative must confirm permission to submit and receive follow-up.");
 const {status,...school}=chapterInput({name:input.name,city:input.city,region:input.region,country:input.country,status:"establishing"},true);
 const workEmail=repEmail(input.workEmail).toLowerCase();
 if(!workEmail)fail("invalid-argument","Enter your school work email.");
 return {...school,facultyName:boundedText(input.facultyName,"Faculty contact name",120),workEmail,facultyRole:boundedText(input.facultyRole,"School role",100),purpose:noteText(input.purpose,"Reason for establishment",1500,1),bylawsLink:input.bylawsLink===""?"":onlineLink(input.bylawsLink),adultConfirmed:true,contactConsent:true};
}
export function applicationId(input){
 if(typeof input!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input))fail("invalid-argument","Invalid submission reference. Reload the application form.");
 return input.toLowerCase();
}
export function profileFields(input){
 checkedRecord(input,["website","recognition","includeImpact","schoolPermission"]);
 if(input.schoolPermission!==true||typeof input.includeImpact!=="boolean")fail("invalid-argument","Confirm school permission and your impact-sharing preference.");
 if(!Array.isArray(input.recognition)||input.recognition.length>4||new Set(input.recognition).size!==input.recognition.length||input.recognition.some(k=>typeof k!=="string"||!Object.hasOwn(RECOGNITIONS,k)))fail("invalid-argument","Choose valid chapter recognition themes.");
 let website="";
 if(input.website!==""){
  website=onlineLink(input.website);const u=new URL(website);
  // No document or invitation links, credentials, queries or fragments in public profiles.
  if(u.search||u.hash||/(^|\.)(docs\.google\.com|drive\.google\.com|forms\.gle|dropbox\.com|onedrive\.live\.com|notion\.so)$/i.test(u.hostname))fail("invalid-argument","Use the school's official public website, not a document or private link.");
 }
 return {website,recognition:[...input.recognition],includeImpact:input.includeImpact,schoolPermission:true};
}
export function publicIdentity(chapter,district){
 return {name:chapter.name,city:chapter.city,region:chapter.region,country:chapter.country,districtId:chapter.districtId,districtName:district.name};
}
export function sameIdentity(profile,chapter,district){
 if(!chapter||!district||chapter.status!=="active"||district.status!=="active"||!profile?.identity)return false;
 const now=publicIdentity(chapter,district);
 return Object.keys(now).every(k=>typeof now[k]==="string"&&now[k]===profile.identity[k]);
}
function nonnegative(n){return Number.isSafeInteger(n)&&n>=0?n:0;}
export function impactSnapshot(totals,asOf){
 // Activity count is not an individual count. Avoid person/recipient counts entirely;
 // total hours are rounded down and suppressed unless time is recorded for >=3 activities.
 const activities=nonnegative(totals?.activities),timeRecorded=nonnegative(totals?.timeRecorded);
 return {activities,serviceHours:activities>=3&&timeRecorded>=3?Math.floor(nonnegative(totals?.serviceMinutes)/60):null,asOf};
}
export function publicProjection(profile){
 const i=profile.identity;
 return {name:i.name,city:i.city,region:i.region,country:i.country,districtName:i.districtName,website:profile.fields.website,recognition:profile.fields.recognition.filter(k=>Object.hasOwn(RECOGNITIONS,k)),impact:profile.fields.includeImpact&&profile.impact?{activities:profile.impact.activities,serviceHours:profile.impact.serviceHours,asOf:profile.impact.asOf}:null};
}

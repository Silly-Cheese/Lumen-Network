import {app} from "./firebase-app.mjs";
import {getFunctions,httpsCallable} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import {appCheckSiteKey} from "./public-config.mjs";

const labels={community_service:"Community service",international_outreach:"International outreach",chapter_collaboration:"Chapter collaboration",student_leadership:"Student leadership"};
const $=id=>document.getElementById(id);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const number=v=>Number(v).toLocaleString();
let rows=[],cursor=null,loading=false,started=false,submissionId=null,appCheckPromise=null;
async function initCheck(){
 if(!appCheckSiteKey)throw Error("Verification not configured.");
 if(!appCheckPromise)appCheckPromise=import("https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js").then(({initializeAppCheck,ReCaptchaV3Provider})=>initializeAppCheck(app,{provider:new ReCaptchaV3Provider(appCheckSiteKey),isTokenAutoRefreshEnabled:true})).catch(e=>{appCheckPromise=null;throw e;});
 return appCheckPromise;
}
// Initialize (when configured) before creating the Functions service. Discovery
// remains available if the optional public-write attestation cannot initialize.
if(appCheckSiteKey)await initCheck().catch(()=>{});
const fns=getFunctions(app,"us-central1"),call=httpsCallable(fns,"networkPublic"),submit=httpsCallable(fns,"networkSubmitEstablishment");
function safeWebsite(s){try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&!u.search&&!u.hash?u.href:"";}catch{return "";}}
function render(){
 const term=$("public-search").value.trim().toLowerCase(),visible=rows.filter(r=>[r.name,r.city,r.region,r.country,r.districtName].join(" ").toLowerCase().includes(term));
 $("public-count").textContent=rows.length?visible.length+" of "+rows.length+" loaded chapter"+(rows.length===1?"":"s"):"";
 $("public-chapters").innerHTML=visible.map(r=>{
  const website=safeWebsite(r.website);
  return '<article class="public-chapter-card"><div class="public-card-mark"><img src="./assets/lumen-mark.svg" alt="" width="36" height="36"></div><h3>'+esc(r.name)+'</h3><p class="muted">'+esc([r.city,r.region,r.country].filter(Boolean).join(", "))+'</p><p class="public-chapter-district">'+esc(r.districtName)+'</p>'+
  (r.recognition?.length?'<div class="public-recognition">'+r.recognition.filter(k=>Object.hasOwn(labels,k)).map(k=>'<span>'+esc(labels[k])+'</span>').join("")+'</div>':"")+
  (r.impact?'<div class="public-card-impact"><strong>'+number(r.impact.activities)+' recorded service '+(r.impact.activities===1?"activity":"activities")+'</strong>'+(r.impact.serviceHours==null?"":'<strong>'+number(r.impact.serviceHours)+' recorded volunteer hours</strong>')+'<small>School-approved snapshot · '+esc(r.impact.asOf)+'</small></div>':"")+
  (website?'<a class="public-website" href="'+esc(website)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">School website ↗</a>':"")+'</article>';
 }).join("");
 const statuses=$("public-directory-status");
 if(started&&!loading&&statuses.dataset.error!=="true"){
  statuses.hidden=visible.length>0;
  statuses.textContent=rows.length===0?(cursor?"No public listings in this page. Load more chapters to continue.":"No public chapter listings are currently available."):term?"No matching chapters in the loaded results.":"";
 }
 $("public-more").hidden=!cursor;$("public-more").disabled=loading;
 $("public-search").disabled=!rows.length;
 const impacts=rows.filter(r=>r.impact),impact=$("public-impact");
 impact.hidden=impacts.length===0;
 if(impacts.length){
  const counts=impacts.reduce((n,r)=>n+r.impact.activities,0);
  impact.innerHTML='<div><strong>'+number(impacts.length)+'</strong><span>Loaded chapters sharing impact</span></div><div><strong>'+number(counts)+'</strong><span>Recorded service activities</span></div><p>From approved chapter snapshots, not Network-wide or real-time totals.</p>';
 }
}
async function loadDirectory(reset=false){
 if(loading)return;loading=true;const status=$("public-directory-status");status.dataset.error="false";status.hidden=false;status.textContent="Loading chapters…";$("public-retry").hidden=true;$("public-more").disabled=true;
 if(reset){rows=[];cursor=null;started=false;}
 try{
  const r=(await call({action:"directory",payload:{cursor}})).data;
  rows.push(...r.items);cursor=r.nextCursor;started=true;
 }catch{status.dataset.error="true";status.textContent="The chapter directory is temporarily unavailable. No unverified listings are displayed.";$("public-retry").hidden=false;}
 finally{loading=false;render();}
}
async function availability(){
 const status=$("intake-status"),form=$("establishment-form");form.hidden=true;status.hidden=false;status.textContent="Checking application availability…";$("intake-retry").hidden=true;
 try{
  const r=(await call({action:"intakeStatus",payload:{}})).data;
  if(!r.accepting){status.textContent="Chapter establishment applications are not currently accepting submissions.";return;}
  if(!appCheckSiteKey){status.textContent="Application verification is not configured. Submissions are unavailable until setup is complete.";return;}
  await initCheck();status.hidden=true;form.hidden=false;
 }catch{status.textContent="Application availability could not be verified. Please try again later.";$("intake-retry").hidden=false;}
}
$("public-search").addEventListener("input",render);
$("public-more").addEventListener("click",()=>loadDirectory());
$("public-retry").addEventListener("click",()=>loadDirectory(true));
$("intake-retry").addEventListener("click",availability);
$("establishment-form").addEventListener("submit",async e=>{
 e.preventDefault();const form=e.currentTarget,button=$("public-submit"),msg=$("application-message");button.disabled=true;msg.hidden=false;msg.classList.remove("error");msg.textContent="Submitting your application…";
 try{
  await initCheck();submissionId??=crypto.randomUUID();
  const f=new FormData(form),fields=Object.fromEntries(["name","city","region","country","facultyName","facultyRole","workEmail","purpose","bylawsLink"].map(k=>[k,String(f.get(k)||"").trim()]));fields.adultConfirmed=f.has("adultConfirmed");fields.contactConsent=f.has("contactConsent");
  const r=(await submit({submissionId,fields})).data;
  form.reset();form.hidden=true;const success=$("application-success");success.hidden=false;success.replaceChildren();
  const h=document.createElement("h3");h.textContent="Application received";const p=document.createElement("p");p.textContent="Save this reference for future communication with Network leadership. No account is created and no automated email is sent.";const code=document.createElement("strong");code.textContent=r.reference;success.append(h,p,code);
 }catch(e){msg.classList.add("error");msg.textContent=e.code==="functions/resource-exhausted"?"The daily application limit has been reached. Please try another day.":e.code==="functions/failed-precondition"?"Application intake or verification is unavailable. Please try again later.":e.code==="functions/invalid-argument"?e.message:"We could not confirm receipt. Retry with the same form details; the submission reference is preserved.";}
 finally{button.disabled=false;}
});
loadDirectory();availability();

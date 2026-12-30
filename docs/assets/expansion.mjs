import {app} from "./firebase.mjs";
import {getFunctions,httpsCallable} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
const f=getFunctions(app,"us-central1"),read=httpsCallable(f,"networkExpansion"),write=httpsCallable(f,"networkManageExpansion"),dir=httpsCallable(f,"networkDirectory");
const label={submitted:"Submitted",assigned:"Assigned to district",recommended:"Recommendation recorded",needs_followup:"Follow-up needed",declined:"Declined",established:"Chapter established",pending:"Pending review",published:"Published",changes_requested:"Changes requested",withdrawn:"Withdrawn",recommend_establishment:"Recommend establishment",not_recommended:"Do not recommend",private:"Private / not submitted",intake_open:"Open",intake_closed:"Closed"};
const recognition={community_service:"Community service",international_outreach:"International outreach",chapter_collaboration:"Chapter collaboration",student_leadership:"Student leadership"};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const btn=(name,action,cls="secondary",id="")=>'<button type="button" class="'+cls+'" data-expansion-action="'+esc(action)+'" '+(id?'data-id="'+esc(id)+'"':"")+'>'+esc(name)+'</button>';
const badge=s=>'<span class="directory-badge '+(["established","published","intake_open"].includes(s)?"active":["submitted","assigned","recommended","needs_followup","pending","changes_requested"].includes(s)?"planning":"archived")+'">'+esc(label[s]||s)+'</span>';
const fmtdate=d=>d?new Date(d).toLocaleDateString():"—";
const textArea=(title,name,value="",required=false)=>'<label class="directory-field">'+esc(title)+'<textarea name="'+esc(name)+'" rows="4" maxlength="1500" '+(required?"required":"")+'>'+esc(value)+'</textarea></label>';
const safeLink=(url,text)=>{try{const u=new URL(url);if(u.protocol!=="https:"||u.username||u.password)return"";return '<a class="document-external" href="'+esc(u.href)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+esc(text)+' ↗</a>';}catch{return"";}};
const sel=(title,name,xs,current="")=>'<label class="directory-field">'+esc(title)+'<select name="'+esc(name)+'" required><option value="">Select…</option>'+xs.map(([id,n])=>'<option value="'+esc(id)+'" '+(id===current?"selected":"")+'>'+esc(n)+'</option>').join("")+'</select></label>';
const errorText=e=>e?.code==="functions/aborted"?"This record was changed by someone else. Close and refresh the page.":e?.code==="functions/permission-denied"?"Access denied for this appointment. Refresh your workspace.":e?.code?.startsWith("functions/")&&e.code!=="functions/internal"?e.message:"Unable to complete the request. Try again.";
export const canViewEstablishment=a=>!!a&&["network","district"].includes(a.scopeType);
export const canViewProfiles=a=>canViewEstablishment(a)||a?.role==="faculty_representative";
const table=(heads,rows)=>'<div class="directory-table-wrap"><table class="directory-table"><thead><tr>'+heads.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
const field=(name,value)=>'<div class="profile-field"><small>'+esc(name)+'</small><strong>'+esc(value||"—")+'</strong></div>';
export function createExpansionController({container,dialog,activeAppointment,navigate}){
 let s=null,run=0,modal=0,ctx=null;
 const current=t=>s&&run===t&&activeAppointment()?.id===s.a.id;
 const central=()=>s?.a.scopeType==="network", faculty=()=>s?.a.role==="faculty_representative";
 function close(){modal++;ctx=null;if(dialog.open)dialog.close();dialog.replaceChildren();}
 function cancel(){run++;s=null;close();}
 function open(title,body,footer=""){
  modal++;ctx=null;dialog.innerHTML='<div class="directory-dialog-head"><h2>'+esc(title)+'</h2><button type="button" class="directory-close" data-expansion-action="close" aria-label="Close dialog">×</button></div><div class="directory-dialog-body">'+body+'</div>'+(footer?'<div class="directory-dialog-footer">'+footer+'</div>':"");
  if(!dialog.open)dialog.showModal();
 }
 function form(title,body,action,build,submit,back){
  open(title,'<form class="directory-form" id="expansion-form">'+body+'<p class="directory-form-error" role="alert" hidden></p></form>',btn("Cancel","close")+'<button class="primary" type="submit" form="expansion-form">'+esc(submit)+'</button>');
  ctx={action,build,back,aid:s.a.id,loading:false};
 }
 async function query(action,payload){return (await read({appointmentId:s.a.id,action,payload})).data;}
 function render(){
  if(!s)return;const apps=s.page==="establishment",title=apps?"Establishment applications":"Public chapter profiles";
  let h='<div class="crumb">Network / '+esc(title)+'</div><div class="directory-page-head"><div><h1 class="page-title">'+esc(title)+'</h1><p class="directory-subtitle">'+esc(apps?"Private chapter intake, district routing and establishment decisions.":"School-approved discovery listings, chapter recognition and optional public impact snapshots.")+'</p></div><div class="directory-toolbar-actions">'+btn("Refresh","refresh")+'<a class="secondary expansion-public-link" href="./" target="_blank" rel="noopener noreferrer">View public site ↗</a></div></div>';
  if(s.notice)h+='<p class="directory-notice" role="status">'+esc(s.notice)+'</p>';
  if(s.error)h+='<p class="directory-error" role="alert">'+esc(s.error)+'</p>';
  if(apps&&central()&&s.accepting!==null)h+='<section class="document-scope expansion-intake"><div><h2>Public application intake</h2><p>'+esc(s.accepting?"Applications are open. Submission limits apply; verify school contacts before establishment.":"Intake is closed. Confirm that the public application workflow is ready before opening.")+'</p></div><div>'+badge(s.accepting?"intake_open":"intake_closed")+' '+btn(s.accepting?"Close intake":"Open intake","intake",s.accepting?"secondary":"primary")+'</div></section>';
  if(apps&&s.a.scopeType==="district")h+='<p class="directory-note">You see only applications routed to your current district. Record a recommendation or follow-up need; Network leadership makes the establishment decision.</p>';
  if(!apps)h+='<p class="directory-note">'+esc(faculty()?"Only you may confirm school permission and request publication. Network leadership reviews the listing before it is public. Editing a published listing hides it until reviewed again.":central()?"Review school-authorized listings. Publication never exposes individual membership or financial information. If a school changes identity or district, an updated faculty request is required.":"You can review public profile status for chapters in your district; publication remains with Network leadership.")+'</p>';
  h+='<div class="directory-listbar"><label class="directory-search">Search loaded records<input id="expansion-search" type="search" placeholder="School or location" value="'+esc(s.search)+'"></label><span class="directory-count">'+s.rows.length+' loaded</span></div><div id="expansion-list"></div>';
  h+='<p class="people-privacy-note">'+esc(apps?"Application records and adult contact details are restricted to authorized Network staff and the assigned DR. No automatic messages, account creation or applicant status lookup.":"Public listings include only school identity, approved website and themes, and optionally a dated aggregate service snapshot. Personal student records, raw document links and financial records are never included.")+'</p>';
  container.innerHTML=h;renderList();
 }
 function renderList(){
  if(!s)return;const output=container.querySelector("#expansion-list");if(!output)return;
  const rows=s.rows.filter(r=>[r.name,r.city,r.region,r.country,r.districtName,r.status,r.profile?.status].join(" ").toLowerCase().includes(s.search.toLowerCase()));
  if(s.loading&&!s.rows.length)output.innerHTML='<div class="directory-empty">Loading authorized records…</div>';
  else if(!rows.length)output.innerHTML='<div class="directory-empty">'+esc(s.cursor?"No matching loaded records. Load more to continue.":s.error?"No records loaded.":"No matching records yet.")+'</div>';
  else if(s.page==="establishment")output.innerHTML=table(["School","Location","District","Status","Received","Actions"],rows.map(r=>['<strong>'+esc(r.name)+'</strong>',esc([r.city,r.region,r.country].filter(Boolean).join(", ")),esc(r.districtName||"Unassigned"),badge(r.status)+(r.redacted?'<small>Contact redacted</small>':""),esc(fmtdate(r.createdAt)),btn("Open","application","secondary",r.id)]));
  else output.innerHTML=table(["Chapter","District","Chapter status","Public listing","Actions"],rows.map(r=>['<strong>'+esc(r.name)+'</strong><small>'+esc(r.city||"")+'</small>',esc(r.districtName),esc(r.status),badge(r.profile?.status||"private")+(r.profile?.status==="published"&&!r.profile.visible?'<small>Hidden: identity or status changed</small>':""),btn("Open profile","profile","secondary",r.chapterId)]));
  if(s.cursor)output.innerHTML+='<div class="directory-load">'+(s.loading?"Loading…":btn("Load more","more"))+'</div>';
 }
 async function load(append=false){
  if(!s||s.loading)return;const t=run,st=s;st.loading=true;st.error="";
  if(!append){st.rows=[];st.cursor=null;st.accepting=null;}render();
  try{const r=await query(st.page==="establishment"?"applications":"profiles",{...(append&&st.cursor?{cursor:st.cursor}:{})});if(!current(t))return;st.rows=append?[...st.rows,...r.items]:r.items;st.cursor=r.nextCursor||null;st.accepting=r.accepting??null;}
  catch(e){if(current(t))st.error=errorText(e);}finally{if(current(t)){st.loading=false;render();}}
 }
 async function show(page,a){cancel();s={page,a,rows:[],cursor:null,search:"",loading:false,accepting:null,error:"",notice:""};await load();}
 function appDetails(r){
  let h='<div class="directory-detail-status">'+badge(r.status)+'<span>'+esc(r.reference)+'</span></div><div class="profile-grid directory-detail-grid">'+field("School",r.school.name)+field("Location",[r.school.city,r.school.region,r.school.country].filter(Boolean).join(", "))+field("Received",fmtdate(r.createdAt))+field("Assigned district",r.districtName||"Unassigned")+field("Chapter ID",r.chapterId)+'</div>';
  if(r.contact)h+='<section class="directory-section"><h3>Adult school contact</h3><div class="profile-grid directory-detail-grid">'+field("Name",r.contact.facultyName)+field("School role",r.contact.facultyRole)+field("School work email",r.contact.workEmail)+'</div></section><section class="directory-section"><h3>Purpose</h3><p class="document-note-text">'+esc(r.purpose)+'</p>'+(r.bylawsLink?'<p>'+safeLink(r.bylawsLink,"Open proposed bylaws")+'</p>':"")+'</section>';
  else h+='<p class="directory-note">Personal contact and narrative fields have been redacted.</p>';
  if(r.recommendation)h+='<section class="directory-section"><h3>District recommendation</h3><p>'+esc(label[r.recommendation])+'</p><p class="document-note-text">'+esc(r.reviewNote)+'</p></section>';
  if(r.decisionNote)h+='<section class="directory-section"><h3>Network review / decision note</h3><p class="document-note-text">'+esc(r.decisionNote)+'</p></section>';
  const closed=["established","declined"].includes(r.status);
  let buttons=btn("Close","close");
  if(central()&&!closed)buttons=btn("Assign district","route")+btn("Record follow-up","followup")+btn("Decline","decline")+btn("Establish chapter","establish","primary");
  if(central()&&closed&&!r.redacted)buttons+=btn("Redact contact details","redact");
  if(!central()&&!closed)buttons+=btn("Record recommendation","recommend","primary");
  if(r.chapterId&&central())buttons+=btn("Open chapters","chapters");
  open(r.school.name,h,buttons);ctx={record:r,kind:"application"};
 }
 function profileDetails(r){
  const p=r.profile;
  let h='<div class="directory-detail-status">'+badge(p?.status||"private")+'<span>'+esc(r.districtName)+'</span></div><p>'+esc([r.city,r.region,r.country].filter(Boolean).join(", "))+'</p>';
  if(!r.eligible)h+='<p class="directory-note">Both chapter and district must be active before publication is available.</p>';
  if(p){
   if(p.status==="published"&&!p.visible)h+='<p class="directory-note">The published listing is hidden because the chapter/district identity or status changed. Submit a new request.</p>';
   h+='<section class="directory-section"><h3>Proposed public listing</h3><div class="profile-grid directory-detail-grid">'+field("School",p.identity.name)+field("District",p.identity.districtName)+field("Location",[p.identity.city,p.identity.region,p.identity.country].filter(Boolean).join(", "))+field("Recognition themes",p.fields.recognition.map(k=>recognition[k]).filter(Boolean).join(", "))+'</div>'+(p.fields.website?safeLink(p.fields.website,"Official school website"):"")+'</section>';
   if(p.fields.includeImpact&&p.impact)h+='<section class="directory-section"><h3>Approved snapshot preview</h3><p>'+esc(p.impact.activities)+' recorded service activities.</p><p>'+esc(p.impact.serviceHours==null?"Volunteer hours withheld (insufficient aggregate activity data).":p.impact.serviceHours+" recorded volunteer hours.")+'</p><p>As of '+esc(p.impact.asOf)+'</p></section>';
   if(p.reviewNote)h+='<section class="directory-section"><h3>Review note</h3><p class="document-note-text">'+esc(p.reviewNote)+'</p></section>';
  }else h+='<div class="directory-empty">This school has not submitted a public listing.</div>';
  let buttons=btn("Close","close");
  if(faculty()&&r.eligible)buttons+=btn(p?"Submit updated listing":"Request publication","submit-profile","primary");
  if(central()&&p?.status==="pending")buttons+=btn("Request corrections","return-profile")+btn("Publish listing","publish-profile","primary");
  if((central()||faculty())&&p&&p.status!=="withdrawn")buttons+=btn("Hide listing","withdraw-profile");
  open(r.name,h,buttons);ctx={record:r,kind:"profile"};
 }
 async function detail(kind,id){
  const t=run;open("Loading record",'<p class="muted">Loading authorized record…</p>');const m=modal;
  try{const r=await query(kind,kind==="application"?{applicationId:id}:{chapterId:id});if(!current(t)||m!==modal)return;kind==="application"?appDetails(r):profileDetails(r);}
  catch(e){if(current(t)&&m===modal)open("Unable to open record",'<p class="directory-error">'+esc(errorText(e))+'</p>',btn("Close","close"));}
 }
 async function chooseDistrict(action,r){
  const t=run;open(action==="route"?"Assign application to a district":"Establish a school chapter",'<p class="muted">Loading available districts…</p>');const m=modal,a=s.a.id;const districts=[];let cursor=null;
  try{do{const response=(await dir({appointmentId:a,kind:"districts",...(cursor?{cursor}:{})})).data;if(!current(t)||m!==modal)return;districts.push(...response.items.filter(d=>["active","planning"].includes(d.status)));cursor=response.nextCursor;}while(cursor);
   if(!districts.length){open("No available districts",'<p>Create a planning or active district before assigning or establishing the application.</p>',btn("Close","close"));return;}
   const body=sel("Destination district","districtId",districts.map(d=>[d.id,d.name+" · "+d.status]),r.districtId||"")+(action==="establish"?'<p class="directory-note">This creates an establishing chapter in the directory. Confirm school permission and check for an existing or similarly named chapter. Representatives must be invited separately.</p>'+textArea("Establishment note (optional)","note")+'<label class="document-confirm"><input type="checkbox" required> I have reviewed the school and checked for duplicates.</label>':"<p>Routing makes this application and its adult contact available to the assigned District Representative. No email is sent.</p>");
   form(action==="route"?"Assign district":"Establish chapter",body,action,f=>({applicationId:r.id,expectedVersion:r.version,districtId:f.get("districtId"),...(action==="establish"?{note:f.get("note")}: {})}),action==="route"?"Assign district":"Create chapter","application");
  }catch(e){if(current(t)&&m===modal)open("Unable to load districts",'<p class="directory-error">'+esc(errorText(e))+'</p>',btn("Close","close"));}
 }
 function command(action,r){
  const base={applicationId:r.id,expectedVersion:r.version};
  if(action==="route"||action==="establish"){chooseDistrict(action,r);return;}
  if(action==="recommend")form("Record district recommendation",sel("Recommendation","recommendation",["recommend_establishment","needs_followup","not_recommended"].map(k=>[k,label[k]]),r.recommendation||"")+textArea("Recommendation note","note",r.reviewNote,true),action,f=>({...base,recommendation:f.get("recommendation"),note:f.get("note")}),"Save recommendation","application");
  if(action==="followup"||action==="decline")form(action==="followup"?"Record follow-up need":"Decline application",'<p>No message is sent automatically. Contact the school using its institutional contact details as appropriate.</p>'+textArea(action==="followup"?"Follow-up note":"Reason for declining","note","",true),action,f=>({...base,note:f.get("note")}),action==="followup"?"Record follow-up":"Decline application","application");
  if(action==="redact")form("Redact closed application",'<p>Remove the adult contact, application narrative, document link and review notes permanently from this record. School identity and final disposition remain.</p><label class="document-confirm"><input type="checkbox" required> I understand this cannot be undone through the portal.</label>',action,()=>base,"Redact contact details","application");
 }
 function profileCommand(action,r){
  const p=r.profile,base={chapterId:r.chapterId,expectedVersion:p?.version||0};
  if(action==="submit-profile"){
   const fields=p?.fields;
   form("Request public chapter listing",'<p>Only the following school information can be published. The public directory never shows student, representative, membership or finance records.</p><div class="profile-grid directory-detail-grid">'+field("School",r.name)+field("District",r.districtName)+field("Location",[r.city,r.region,r.country].filter(Boolean).join(", "))+'</div><label class="directory-field">Official school website (optional)<input name="website" type="url" maxlength="2000" value="'+esc(fields?.website||"")+'" placeholder="https://"></label><fieldset class="people-checks"><legend>Recognition themes (optional)</legend>'+Object.entries(recognition).map(([id,l])=>'<label><input type="checkbox" name="recognition" value="'+esc(id)+'" '+(fields?.recognition.includes(id)?"checked":"")+'>'+esc(l)+'</label>').join("")+'</fieldset><label class="document-confirm"><input name="includeImpact" type="checkbox" '+(fields?.includeImpact?"checked":"")+'> Include a dated snapshot of recorded service activities and eligible aggregate volunteer hours.</label><label class="document-confirm"><input type="checkbox" name="schoolPermission" required> I have school permission to publish the information selected above and confirm that the school website is public and appropriate.</label><p>Editing or resubmitting removes the previous public listing until Network review.</p>',"submitProfile",f=>({...base,fields:{website:f.get("website"),recognition:f.getAll("recognition"),includeImpact:f.has("includeImpact"),schoolPermission:f.has("schoolPermission")}}),"Submit for review","profile");
  }
  if(action==="publish-profile")form("Publish school-approved listing",'<p>Confirm that the preview is appropriate for public release. This makes the school identity, approved themes, optional website and optional dated impact snapshot visible without signing in.</p><label class="document-confirm"><input type="checkbox" required> I have reviewed the complete listing and approve publication.</label>',"publishProfile",()=>base,"Publish listing","profile");
  if(action==="return-profile")form("Request profile corrections",textArea("Review note","note","",true),"returnProfile",f=>({...base,note:f.get("note")}),"Return to school","profile");
  if(action==="withdraw-profile")form("Hide public profile",'<p>The listing will no longer be publicly available. The Faculty Representative may submit another request later.</p><label class="document-confirm"><input type="checkbox" required> Hide this listing.</label>',"withdrawProfile",()=>base,"Hide listing","profile");
 }
 container.addEventListener("input",e=>{if(s&&e.target.id==="expansion-search"){s.search=e.target.value;renderList();}});
 container.addEventListener("click",e=>{
  const b=e.target.closest("[data-expansion-action]");if(!b||!s)return;const a=b.dataset.expansionAction;
  if(a==="refresh")load();if(a==="more")load(true);if(["application","profile"].includes(a))detail(a,b.dataset.id);
  if(a==="intake"&&central()){const accepting=!s.accepting;form(accepting?"Open public intake":"Close public intake",'<p>'+esc(accepting?"Open account-free applications with daily submission limits and manual school verification. Monitor for spam and close intake if necessary.":"Stop accepting new public submissions. Existing applications remain in the review workspace.")+'</p><label class="document-confirm"><input type="checkbox" required> '+(accepting?"I have reviewed the submission process and will verify school authorization. Open intake.":"Close intake.")+'</label>',"setIntake",()=>({accepting}),accepting?"Open intake":"Close intake",null);}
 });
 dialog.addEventListener("click",e=>{
  const b=e.target.closest("[data-expansion-action]");if(!b||!s)return;const a=b.dataset.expansionAction;
  if(a==="close"){close();return;}if(a==="chapters"){close();navigate("chapters");return;}
  if(ctx?.kind==="application")command(a,ctx.record);if(ctx?.kind==="profile")profileCommand(a,ctx.record);
 });
 dialog.addEventListener("cancel",e=>{e.preventDefault();close();});
 dialog.addEventListener("submit",async e=>{
  if(e.target.id!=="expansion-form"||!ctx?.build||!s)return;e.preventDefault();const c=ctx,t=run,m=modal;if(c.loading)return;c.loading=true;
  const button=dialog.querySelector('button[type="submit"]'),error=e.target.querySelector(".directory-form-error");button.disabled=true;error.hidden=true;
  try{const payload=c.build(new FormData(e.target)),r=(await write({appointmentId:c.aid,action:c.action,payload})).data;if(!current(t)||modal!==m)return;close();s.notice=r.chapterId&&c.action==="establish"?"Chapter established. Open Chapters to manage leadership and invite representatives.":"Changes saved.";await load();}
  catch(e){if(current(t)&&modal===m){error.hidden=false;error.textContent=errorText(e);button.disabled=false;c.loading=false;}}
 });
 return {show,cancel};
}

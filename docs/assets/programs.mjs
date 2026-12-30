import {app} from "./firebase.mjs";
import {getFunctions,httpsCallable} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
const fns=getFunctions(app,"us-central1"),iRead=httpsCallable(fns,"networkInitiatives"),iWrite=httpsCallable(fns,"networkManageInitiatives"),fRead=httpsCallable(fns,"networkFinances"),fWrite=httpsCallable(fns,"networkManageFinances"),dir=httpsCallable(fns,"networkDirectory");
const TYPES={community:"Community service",international:"International outreach",fundraising:"Fundraising project",education:"Education & awareness",collaboration:"Chapter collaboration",other:"Other initiative"};
const COM={community_outreach:"Community Outreach",international_affairs:"International Affairs",finance_development:"Finance & Development",membership_engagement:"Membership & Engagement"};
const MONEY={dues:"Optional $2 membership contributions",fundraising:"Fundraising proceeds",school_allocation:"School allocation",opening_balance:"Opening balance recorded",other_income:"Other local inflow",project_supplies:"Project supplies",event_costs:"Event costs",other_expense:"Other local outflow"};
const stat={draft:"Draft",open:"Open",completed:"Completed",cancelled:"Cancelled",active:"Enrolled / active",withdrawn:"Withdrawn",void:"Voided",received:"Received",used:"Used"};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const canViewFinances=a=>!!a&&a.scopeType==="chapter"&&["faculty_representative","student_representative","deputy_student_representative","finance_development_officer"].includes(a.role);
const btn=(name,action,cls="secondary",id="")=>'<button type="button" class="'+cls+'" data-program-action="'+esc(action)+'" '+(id?'data-id="'+esc(id)+'"':"")+'>'+esc(name)+'</button>';
const badge=s=>'<span class="directory-badge '+(["open","completed","active","received"].includes(s)?"active":["draft","used"].includes(s)?"planning":"archived")+'">'+esc(stat[s]||s)+'</span>';
const options=(xs,value="")=>xs.map(([id,l])=>'<option value="'+esc(id)+'" '+(id===value?"selected":"")+'>'+esc(l)+'</option>').join("");
const select=(label,name,items,value="")=>'<label class="directory-field"><span>'+esc(label)+'</span><select name="'+esc(name)+'">'+options(items,value)+'</select></label>';
const input=(label,name,value="",type="text",max=150,required=true,placeholder="")=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><input name="'+esc(name)+'" type="'+type+'" value="'+esc(value)+'" '+(type==="date"?'min="1900-01-01"':'maxlength="'+max+'"')+' '+(required?"required":"")+' placeholder="'+esc(placeholder)+'"></label>';
const number=(label,name,value="",step="1",min="0",required=false)=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><input type="number" name="'+esc(name)+'" value="'+esc(value)+'" min="'+min+'" step="'+step+'" '+(required?"required":"")+'></label>';
const area=(label,name,value="",required=false,max=1500)=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><textarea name="'+esc(name)+'" rows="4" maxlength="'+max+'" '+(required?"required":"")+'>'+esc(value)+'</textarea></label>';
const confirmBox=t=>'<label class="document-confirm"><input type="checkbox" name="confirm" required> '+esc(t)+'</label>';
const empty=t=>'<div class="directory-empty">'+esc(t)+'</div>';
const fmt=v=>Number(v||0).toLocaleString();
const usd=c=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(c||0)/100);
const duration=m=>Math.floor(m/60)+" h"+(m%60?" "+m%60+" m":"");

const projectType=r=>[TYPES[r.type]||r.type,r.committee?COM[r.committee]:null].filter(Boolean).join(" · ");
const audience=r=>r.audience==="network"?"Network-wide":r.audience==="district"?(r.originType==="chapter"?"District collaboration":"District-wide"):"Chapter project";
const err=e=>["permission-denied","invalid-argument","failed-precondition","not-found","aborted","unauthenticated","resource-exhausted"].map(k=>"functions/"+k).includes(e?.code)&&typeof e.message==="string"&&e.message.length<400?e.message:"Unable to complete this operation. The Firebase backend may not be deployed yet.";
const plainInt=(v,label,optional=false)=>{if(v===""&&optional)return null;if(!/^\d+$/.test(v)||!Number.isSafeInteger(Number(v)))throw Error(label+" must be a whole number.");return Number(v);};
const cents=v=>{if(!/^\d+(?:\.\d{1,2})?$/.test(v))throw Error("Enter a dollar amount with no more than two decimal places.");const [d,m=""]=v.split(".");const c=Number(d)*100+Number(m.padEnd(2,"0"));if(!Number.isSafeInteger(c)||c<=0)throw Error("Enter a positive dollar amount.");return c;};
function safeLink(v,label="Open supporting document"){
 if(!v)return "";
 try{const u=new URL(v);if(u.protocol!=="https:"||u.username||u.password)return "";return '<a class="document-external" href="'+esc(v)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+esc(label)+' ↗</a>';}catch{return "";}
}
function metric(label,value,sub=""){return '<div class="program-stat"><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong>'+(sub?'<span>'+esc(sub)+'</span>':"")+'</div>';}
function impactStats(t,extra=""){
 return '<div class="program-stats">'+extra+metric("Activities recorded",fmt(t.activities))+metric("Volunteer participations",t.volunteersRecorded?fmt(t.volunteerParticipations):"—","Not unique individuals")+metric("Total volunteer time",t.timeRecorded?duration(t.serviceMinutes):"—","Optional aggregate")+metric("Estimated people served",t.peopleRecorded?fmt(t.peopleServed):"—","May include repeat recipients")+'</div>';
}
function table(headers,rows){return '<div class="directory-table-wrap"><table class="directory-table program-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(c=>'<td>'+c+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';}
const privacy='<p class="people-privacy-note">Use aggregate information only. Do not enter individual student names, service-hour requirements, or private records. Keep supporting links restricted at their document provider.</p>';
const financePrivacy='<p class="people-privacy-note">This is a school-held recordkeeping ledger, not a bank account, payment processor, official accounting statement, or dues collection system. Never enter payer names, bank details, card information, or student records.</p>';

export function createProgramsController({container,dialog,activeAppointment,navigate}){
 let state=null,run=0,serial=0,modal=null,detail=null;
 const current=t=>state&&run===t&&activeAppointment()?.id===state.appointment.id;
 function close(){serial++;modal=null;detail=null;if(dialog.open)dialog.close();}
 function cancel(){run++;state=null;close();}
 function open(title,body,footer="",ctx=null){
  serial++;modal=ctx;dialog.innerHTML='<div class="directory-dialog-head"><div><div class="directory-eyebrow">LUMEN NETWORK</div><h2>'+esc(title)+'</h2></div><button class="directory-close" type="button" aria-label="Close dialog" data-program-action="close">×</button></div><div class="directory-dialog-body">'+body+'</div>'+(footer?'<div class="directory-dialog-footer">'+footer+'</div>':"");
  if(!dialog.open)dialog.showModal();
 }
 function form(title,body,action,build,submit,service="initiative"){
  open(title,'<form id="program-form" class="directory-form">'+body+'<p class="directory-form-error" role="alert" hidden></p></form>',btn("Cancel","close")+'<button type="submit" class="primary" form="program-form">'+esc(submit)+'</button>',{service,action,build,submit,aid:state.appointment.id,loading:false});
 }
 const query=async(service,action,payload)=>(await (service==="finance"?fRead:iRead)({appointmentId:state.appointment.id,action,payload})).data;
 const mutate=async(service,action,payload,aid)=>(await (service==="finance"?fWrite:iWrite)({appointmentId:aid,action,payload})).data;
 function pageTitle(s){return s.page==="initiatives"?"Initiatives":s.page==="portfolio"?"Impact portfolio":"School finances";}
 function render(){
  if(!state)return;const s=state,local=s.appointment.scopeType==="chapter",title=pageTitle(s);
  const description=s.page==="initiatives"?"Plan projects, discover opportunities, and support shared service initiatives.":s.page==="portfolio"?"A chapter’s project participation and aggregate service accomplishments.":"Maintain school-held contributions, inflows, expenses and resource records.";
  const create=s.canCreate&&!s.loading?(s.page==="initiatives"?btn("New initiative","create","primary"):s.page==="finance"?btn(s.kind==="entry"?"Record transaction":"Record resource","create","primary"):""):"";
  let h='<div class="crumb">Network / '+esc(title)+'</div><div class="directory-page-head"><div><h1 class="page-title">'+esc(title)+'</h1><p class="directory-subtitle">'+esc(description)+'</p></div><div class="directory-toolbar-actions">'+create+btn("Refresh","refresh")+'</div></div>';
  if(s.notice)h+='<p class="directory-notice" role="status">'+esc(s.notice)+'</p>';
  if(s.error)h+='<p class="directory-error" role="alert">'+esc(s.error)+'</p>';
  if(s.page==="initiatives"){
   const tabs=[["available",local?"Available initiatives":"Initiative overview"],...(local?[["joined","My chapter projects"]]:[]),...(s.appointment.role!=="member"?[["managed","Manage initiatives"]]:[])];
   h+='<div class="directory-tabs">'+tabs.map(([id,l])=>'<button type="button" class="'+(s.mode===id?"selected":"")+'" data-program-action="mode" data-id="'+id+'">'+esc(l)+'</button>').join("")+'</div>';
   h+='<div class="document-scope"><div><h2>'+esc(tabs.find(([id])=>id===s.mode)?.[1]||title)+'</h2><p>'+esc(s.mode==="managed"?"Create and maintain initiatives owned by this workspace. Drafts remain private until published.":s.mode==="joined"?"Your chapter retains its participation history and impact records even after projects close or district assignments change.":"Chapters may opt in voluntarily. No participation quotas, elections, or renewals apply.")+'</p></div></div>';
  }else if(s.page==="portfolio"){
   if(!local)h+='<div class="people-chapter-picker"><label for="program-chapter">Chapter</label><select id="program-chapter" '+(s.loading?"disabled":"")+'>'+options([["","All chapters overview"],...s.choices.map(c=>[c.id,c.name])],s.chapterId||"")+'</select>'+(s.chapterCursor?btn("Load more chapters","more-chapters"):"")+'</div>';
   if(!s.chapterId&&s.totals)h+='<div class="document-scope"><div><h2>'+esc(s.appointment.scopeType==="district"?"District impact overview":"Network impact overview")+'</h2><p>'+esc(s.cursor?"Totals below cover loaded chapters only. Load more to include additional chapters.":"Totals below cover all chapters in your current workspace.")+'</p></div><span class="directory-badge">'+esc(fmt(s.rows.length)+" chapters loaded")+'</span></div>'+impactStats(s.totals,metric("Chapter project enrollments",fmt(s.totals.participatingProjects),"Not distinct Network projects"));
   if(s.chapter&&s.totals)h+='<div class="document-scope"><div><h2>'+esc(s.chapter.name)+'</h2><p>Aggregate service accomplishments from recorded activities. Individual activity notes and supporting links remain restricted.</p></div></div>'+impactStats(s.totals,metric("Projects participated in",fmt(s.totals.participatingProjects)));
  }else{
   if(s.chapter&&s.totals)h+='<div class="document-scope"><div><h2>'+esc(s.chapter.name)+'</h2><p>Optional membership contributions are exactly $2 each, recorded in aggregate, and retained entirely by the school. Membership is never conditional on payment.</p></div><span class="directory-badge">USD</span></div><div class="program-stats">'+metric("Recorded inflows",usd(s.totals.inflowCents))+metric("Recorded outflows",usd(s.totals.outflowCents))+metric("Net recorded movement",usd(s.totals.inflowCents-s.totals.outflowCents),"Not a bank balance")+metric("Optional contributions",usd(s.totals.duesCount*200),fmt(s.totals.duesCount)+" voluntary $2 contributions")+'</div>';
   h+='<div class="directory-tabs"><button type="button" class="'+(s.kind==="entry"?"selected":"")+'" data-program-action="finance-kind" data-id="entry">Financial ledger</button><button type="button" class="'+(s.kind==="resource"?"selected":"")+'" data-program-action="finance-kind" data-id="resource">Resource log</button></div>';
  }
  h+='<div class="program-filters"><label class="directory-search"><span>Search loaded records</span><input id="program-search" type="search" placeholder="Search records" value="'+esc(s.search)+'"></label>';
  if(s.page==="initiatives")h+='<label class="directory-field"><span>Category</span><select id="program-type">'+options([["all","All categories"],...Object.entries(TYPES)],s.type)+'</select></label><label class="directory-field"><span>Status</span><select id="program-status">'+options([["all","All statuses"],["draft","Draft"],["open","Open"],["completed","Completed"],["cancelled","Cancelled"]],s.status)+'</select></label>';
  if(s.page==="finance")h+='<label class="directory-field"><span>Record status</span><select id="program-status">'+options([["all","All records"],["active","Recorded"],["void","Voided"]],s.status)+'</select></label>';
  h+='</div>';
  const rows=s.rows.filter(r=>(s.status==="all"||r.status===s.status)&&(s.type==="all"||r.type===s.type)&&(!s.search||[r.title,r.originName,r.chapterName,r.description,r.item,r.purpose,r.category?MONEY[r.category]:null,r.type?projectType(r):null].filter(Boolean).join(" ").toLowerCase().includes(s.search.toLowerCase())));
  if(s.loading&&!s.rows.length)h+=empty("Loading authorized records…");
  else if(!rows.length)h+=empty(s.error?"No records loaded.":s.cursor?"No matching records in this loaded page. Load more to continue.":"No matching records yet.");
  else if(s.page==="initiatives")h+=table(["Initiative","Origin / audience","Dates","Status","Impact","Actions"],rows.map(r=>['<button type="button" class="directory-name" data-program-action="detail" data-id="'+esc(r.id)+'">'+esc(r.title)+'</button><small>'+esc(projectType(r))+'</small>',esc(r.originName)+'<small>'+esc(audience(r))+'</small>',esc(r.startDate||"—")+'<small>'+esc(r.endDate||"")+'</small>',badge(r.status)+(r.participation?'<small>'+esc(stat[r.participation.status])+'</small>':""),esc(fmt(r.totals.activities))+' activities<small>'+esc(fmt(r.totals.participatingChapters))+' participating chapters</small>',btn("Open","detail","secondary",r.id)]));
  else if(s.page==="portfolio"&&!s.chapterId)h+=table(["Chapter","Project enrollments","Activities","Volunteer time","Estimated served","Actions"],rows.map(r=>[esc(r.chapterName),fmt(r.totals.participatingProjects),fmt(r.totals.activities),r.totals.timeRecorded?duration(r.totals.serviceMinutes):"—",r.totals.peopleRecorded?fmt(r.totals.peopleServed):"—",btn("Open portfolio","chapter-portfolio","secondary",r.id)]));
  else if(s.page==="portfolio")h+=table(["Initiative","Participation","Activities","Volunteer time","Estimated served"],rows.map(r=>[local?'<button class="directory-name" type="button" data-program-action="detail" data-id="'+esc(r.id)+'">'+esc(r.title)+'</button><small>'+esc(projectType(r))+'</small>':esc(r.title)+'<small>'+esc(projectType(r))+'</small>',badge(r.participationStatus)+'<small>'+esc(stat[r.status])+'</small>',fmt(r.totals.activities),r.totals.timeRecorded?duration(r.totals.serviceMinutes):"—",r.totals.peopleRecorded?fmt(r.totals.peopleServed):"—"]));
  else if(s.kind==="entry")h+=table(["Date","Transaction","Direction","Amount","Status","Actions"],rows.map(r=>[esc(r.date),'<button class="directory-name" type="button" data-program-action="detail" data-id="'+esc(r.id)+'">'+esc(r.description)+'</button><small>'+esc(MONEY[r.category])+'</small>',r.direction==="inflow"?"Inflow":"Outflow",'<strong class="'+(r.direction==="outflow"?"program-outflow":"program-inflow")+'">'+esc((r.direction==="outflow"?"−":"+")+usd(r.amountCents))+'</strong>',r.status==="active"?'<span class="directory-badge active">Recorded</span>':badge(r.status),btn("Open","detail","secondary",r.id)]));
  else h+=table(["Date","Resource","Movement","Quantity","Purpose","Status","Actions"],rows.map(r=>[esc(r.date),'<button class="directory-name" type="button" data-program-action="detail" data-id="'+esc(r.id)+'">'+esc(r.item)+'</button>',badge(r.direction),esc(fmt(r.quantity)+" "+r.unit),esc(r.purpose||"—"),r.status==="active"?'<span class="directory-badge active">Recorded</span>':badge(r.status),btn("Open","detail","secondary",r.id)]));
  if(s.cursor)h+='<div class="directory-load">'+(s.loading?"Loading…":btn("Load more","more"))+'</div>';
  if(s.page==="finance"&&s.kind==="resource")h+='<p class="people-privacy-note">The resource log records receipts and uses by item and unit. It does not infer an inventory balance or value across unrelated resources.</p>';
  h+=s.page==="finance"?financePrivacy:privacy;container.innerHTML=h;
 }
 async function loadChoices(append=false,t=run){
  const s=state;const data=(await dir({appointmentId:s.appointment.id,kind:"chapters",...(append&&s.chapterCursor?{cursor:s.chapterCursor}:{})})).data;
  if(!current(t))return;s.choices=append?[...s.choices,...data.items]:data.items;s.chapterCursor=data.nextCursor||null;
 }
 async function load(append=false,choices=false){
  if(!state||state.loading)return;const s=state,t=run;s.loading=true;s.error="";
  if(!append){s.rows=[];s.cursor=null;s.canCreate=false;}render();
  try{
   if(choices&&s.appointment.scopeType!=="chapter"){await loadChoices(false,t);if(!current(t))return;}
   const overview=s.page==="portfolio"&&!s.chapterId;
   const payload=s.page==="initiatives"?{mode:s.mode}:s.page==="portfolio"?(overview?{}:{chapterId:s.chapterId}):{kind:s.kind};
   if(append&&s.cursor)payload.cursor=s.cursor;
   const result=await query(s.page==="finance"?"finance":"initiative",s.page==="portfolio"?(overview?"portfolioOverview":"portfolio"):"list",payload);
   if(!current(t))return;
   s.rows=append?[...s.rows,...result.items]:result.items;s.cursor=result.nextCursor||null;s.canCreate=!!(s.page==="finance"?result.canWrite:result.canCreate);s.committee=result.committee||null;s.totals=result.totals||null;s.chapter=result.chapter||null;
   if(overview){
    s.totals={activities:0,volunteerParticipations:0,serviceMinutes:0,peopleServed:0,volunteersRecorded:0,timeRecorded:0,peopleRecorded:0,participatingProjects:0,activeEnrollments:0};
    for(const row of s.rows)for(const k of Object.keys(s.totals))s.totals[k]+=row.totals[k]||0;
   }
   if(s.chapter&&!s.choices.some(c=>c.id===s.chapter.id))s.choices=[{id:s.chapter.id,name:s.chapter.name},...s.choices];
  }catch(e){if(current(t))s.error=err(e);}
  finally{if(current(t)){s.loading=false;render();}}
 }
 function show(page,appointment,context={}){
  cancel();if(!appointment||page==="finance"&&!canViewFinances(appointment))return;
  state={page,appointment,mode:"available",kind:"entry",rows:[],cursor:null,canCreate:false,committee:null,chapterId:appointment.scopeType==="chapter"?appointment.scopeId:context.chapterId||null,choices:[],chapterCursor:null,totals:null,chapter:null,search:"",type:"all",status:"all",loading:false,error:"",notice:""};
  load(false,page==="portfolio"&&appointment.scopeType!=="chapter");
 }
 function initiativeForm(r=null){
  const s=state,scope=s.appointment.scopeType,locked=!!r||!!s.committee;
  const committee=r?r.committee:s.committee;
  const committeeField=locked?'<input type="hidden" name="committee" value="'+esc(committee||"")+'"><p class="people-privacy-note">Committee: '+esc(committee?COM[committee]:"General project")+'</p>':select("Committee (optional)","committee",[["","General project"],...Object.entries(COM)],committee||"");
  const audiences=scope==="network"?[["network","Entire Network"]]:scope==="district"?[["district","District-wide"]]:[["chapter","My chapter only"],["district","District collaboration"]];
  const aud=r?'<div class="directory-note">Audience: '+esc(audience(r))+' (fixed)</div>':select("Audience","audience",audiences,scope);
  form(r?"Edit initiative":"Create initiative",aud+input("Initiative title","title",r?.title||"")+select("Category","type",Object.entries(TYPES),r?.type||"community")+committeeField+'<div class="directory-form-grid">'+input("Start date (optional)","startDate",r?.startDate||"","date",10,false)+input("End date (optional)","endDate",r?.endDate||"","date",10,false)+'</div>'+area("Project summary","summary",r?.summary||"",true,3000)+input("Supporting document link (optional)","link",r?.link||"","url",2000,false)+(r?.published?confirmBox("This updated project and its link are appropriate for the published audience."):"")+privacy,r?"edit":"create",v=>({...(r?{initiativeId:r.id,expectedVersion:r.version,confirmShare:v.confirm==="on"}:{audience:v.audience}),fields:{title:v.title,type:v.type,committee:v.committee||null,summary:v.summary,startDate:v.startDate,endDate:v.endDate,link:v.link}}),r?"Save changes":"Save draft");
 }
 function financeForm(){
  const s=state;
  if(s.kind==="entry"){
   form("Record a local transaction",select("Category","category",Object.entries(MONEY),"dues")+'<div id="program-amount-field"></div>'+input("Description","description","")+input("Transaction date","date","","date",10,true)+area("Local note (optional)","note","")+input("Restricted supporting document link (optional)","link","","url",2000,false)+financePrivacy,"create",v=>({kind:"entry",fields:{category:v.category,description:v.description,date:v.date,amountCents:v.category==="dues"?null:cents(v.amount),contributionCount:v.category==="dues"?plainInt(v.count,"Contribution count"):null,note:v.note,link:v.link}}),"Record transaction","finance");
   amountField("dues");
  }else form("Record a resource movement",input("Resource name","item","")+select("Movement","direction",[["received","Received"],["used","Used"]])+number("Quantity","quantity","","1","1",true)+input("Unit (e.g., kits, boxes)","unit","", "text",40)+input("Movement date","date","","date",10,true)+input("Purpose or related project (optional)","purpose","", "text",150,false)+area("Local note (optional)","note")+input("Restricted supporting document link (optional)","link","","url",2000,false)+financePrivacy,"create",v=>({kind:"resource",fields:{item:v.item,direction:v.direction,quantity:plainInt(v.quantity,"Quantity"),unit:v.unit,date:v.date,purpose:v.purpose,note:v.note,link:v.link}}),"Record resource","finance");
 }
 function amountField(category){const n=dialog.querySelector("#program-amount-field");if(n)n.innerHTML=category==="dues"?number("Number of voluntary $2 contributions","count","","1","1",true)+'<p class="people-privacy-note">Record the aggregate number of contributions, never the names of payers. The amount is calculated at $2 per contribution.</p>':number("Amount in USD","amount","","0.01","0.01",true);}
 async function showDetail(id){
  const t=run,s=state;detail=null;open(s.page==="finance"?"Local record":"Initiative",empty("Loading authorized record…"),btn("Close","close"));const mt=serial;
  try{
   if(s.page==="finance"){const r=await query("finance","detail",{kind:s.kind,recordId:id});if(!current(t)||serial!==mt)return;detail={...r,kind:s.kind,service:"finance"};renderFinanceDetail();}
   else{const r=await query("initiative","detail",{initiativeId:id});if(!current(t)||serial!==mt)return;detail={...r,service:"initiative",records:[],recordCursor:null,subpage:null};renderInitiativeDetail();}
  }catch(e){if(current(t)&&serial===mt)open("Record unavailable",'<p class="directory-error">'+esc(err(e))+'</p>',btn("Close","close"));}
 }
 function renderFinanceDetail(){
  if(!detail)return;const r=detail.record,k=detail.kind;
  open(k==="entry"?r.description:r.item,'<div class="directory-detail-status">'+(r.status==="active"?'<span class="directory-badge active">Recorded</span>':badge(r.status))+'<span>'+esc(r.date)+'</span></div><div class="program-stats">'+(k==="entry"?metric("Category",MONEY[r.category])+metric(r.direction==="inflow"?"Recorded inflow":"Recorded outflow",usd(r.amountCents))+(r.category==="dues"?metric("Voluntary contributions",fmt(r.contributionCount)):""):metric("Movement",stat[r.direction])+metric("Quantity",fmt(r.quantity)+" "+r.unit)+(r.purpose?metric("Purpose",r.purpose):""))+'</div>'+(r.note?'<div class="directory-section"><h3>Local note</h3><p class="document-note-text">'+esc(r.note)+'</p></div>':"")+safeLink(r.link)+(r.voidReason?'<div class="directory-note">Void reason: '+esc(r.voidReason)+'</div>':"")+financePrivacy+(detail.canWrite&&r.status==="active"?'<div class="directory-detail-actions">'+btn("Void record","void-finance")+'</div>':""),btn("Close","close"));
 }
 function renderInitiativeDetail(){
  if(!detail)return;const r=detail.initiative,a=r.actions||{};
  const actions=(a.edit?btn("Edit initiative","edit-initiative"):"")+(a.publish?btn("Publish initiative","publish","primary"):"")+(a.join?btn("Join initiative","join","primary"):"")+(a.withdraw?btn("Withdraw participation","withdraw"):"")+(a.complete?btn("Complete initiative","complete"):"")+(a.cancel?btn("Cancel initiative","cancel"):"")+(a.logImpact?btn("Record activity","log-impact","primary"):"")+(a.viewImpact?btn("View activity records","impact"):"")+(r.published&&state.appointment.scopeType!=="chapter"?btn("Participating chapters","participants"):"");
  let body='<div class="directory-detail-status">'+badge(r.status)+'<span>'+esc(projectType(r))+'</span></div><div class="action-detail-summary"><div><small>Initiative origin</small><strong>'+esc(r.originName)+'</strong></div><div><small>Audience</small><strong>'+esc(audience(r))+'</strong></div><div><small>Start date</small><strong>'+esc(r.startDate||"Not scheduled")+'</strong></div><div><small>End date</small><strong>'+esc(r.endDate||"Not scheduled")+'</strong></div></div><div class="action-detail-body"><h3>Project details</h3><p class="document-note-text">'+esc(r.summary)+'</p>'+safeLink(r.link)+'</div>';
  if(r.closureNote)body+='<div class="directory-note">'+esc(r.closureNote)+'</div>';
  if(r.published)body+='<div class="directory-section"><h3>Combined initiative impact</h3>'+impactStats(r.totals,metric("Participating chapters",fmt(r.totals.participatingChapters),"Historical participants"))+'</div>';
  if(r.participation)body+='<div class="directory-section"><h3>My chapter’s participation '+badge(r.participation.status)+'</h3>'+impactStats(r.participation.totals)+'</div>';
  if(actions)body+='<div class="directory-detail-actions">'+actions+'</div>';
  if(!r.published)body+='<div class="directory-note">This initiative has not been published. Its draft is visible only to designated personnel in the originating workspace.</div>';
  body+=privacy;
  detail.subpage=null;open(r.title,body,btn("Close","close"));
 }
 async function loadSubpage(kind,append=false){
  if(!detail||detail.service!=="initiative")return;
  const old=detail,t=run;
  if(!append){old.records=[];old.recordCursor=null;}
  old.subpage=kind;
  open(kind==="impact"?"Chapter activity records":"Participating chapters",empty("Loading authorized records…"),btn("Back to initiative","back-detail"));const mt=serial;
  try{
   const data=await query("initiative",kind,{initiativeId:old.initiative.id,...(append&&old.recordCursor?{cursor:old.recordCursor}:{})});
   if(!current(t)||serial!==mt)return;
   old.records=append?[...old.records,...data.items]:data.items;old.recordCursor=data.nextCursor||null;detail=old;renderSubpage();
  }catch(e){if(current(t)&&serial===mt)open("Unable to load records",'<p class="directory-error">'+esc(err(e))+'</p>',btn("Back to initiative","back-detail"));}
 }
 function renderSubpage(){
  const d=detail,r=d.initiative,impact=d.subpage==="impact";
  let h='<div class="directory-detail-status"><span>'+esc(r.title)+'</span>'+(impact&&r.actions.logImpact?btn("Record activity","log-impact","primary"):"")+'</div>';
  if(!d.records.length)h+=empty(d.recordCursor?"No records in this page. Load more to continue.":"No recorded activities or participation yet.");
  else if(impact)h+='<div class="action-feed">'+d.records.map(x=>'<article class="action-feed-row"><div><strong>'+esc(x.title)+'</strong><p>'+esc(x.date)+' · '+(x.status==="active"?"Recorded":"Voided")+'</p><small>'+esc(x.volunteerParticipations===null?"Volunteer count not recorded":fmt(x.volunteerParticipations)+" volunteer participations")+' · '+esc(x.serviceMinutes===null?"Time not recorded":duration(x.serviceMinutes))+' · '+esc(x.peopleServed===null?"People served not recorded":fmt(x.peopleServed)+" estimated served")+'</small>'+(x.note?'<p class="document-note-text">'+esc(x.note)+'</p>':"")+safeLink(x.link)+(x.voidReason?'<p>Void reason: '+esc(x.voidReason)+'</p>':"")+'</div><div class="action-feed-buttons">'+(r.actions.correctImpact&&x.status==="active"?btn("Edit","edit-impact","secondary",x.id)+btn("Void","void-impact","secondary",x.id):"")+'</div></article>').join("")+'</div>';
  else h+=table(["Chapter","Participation","Activities","Service time","Estimated served"],d.records.map(x=>[esc(x.chapterName),badge(x.status),fmt(x.totals.activities),x.totals.timeRecorded?duration(x.totals.serviceMinutes):"—",x.totals.peopleRecorded?fmt(x.totals.peopleServed):"—"]));
  if(d.recordCursor)h+='<div class="directory-load">'+btn("Load more","more-subpage")+'</div>';
  h+=privacy;open(impact?"Chapter activity records":"Participating chapters",h,btn("Back to initiative","back-detail"));
 }
 function impactForm(r=null){
  const i=detail.initiative;
  form(r?"Edit activity record":"Record an activity",input("Activity title","title",r?.title||"")+input("Activity date","date",r?.date||"","date",10,true)+number("Volunteer participations (optional)","volunteerParticipations",r?.volunteerParticipations??"")+number("Total volunteer minutes (optional)","serviceMinutes",r?.serviceMinutes??"")+number("Estimated people served (optional)","peopleServed",r?.peopleServed??"")+area("Private local note (optional)","note",r?.note||"")+input("Restricted supporting document link (optional)","link",r?.link||"","url",2000,false)+'<div class="directory-note">These are optional per-activity totals. Service time is the combined volunteer time in minutes. A blank field means not recorded. Do not enter individual member records.</div>',r?"editImpact":"logImpact",v=>({initiativeId:i.id,...(r?{impactId:r.id,expectedVersion:r.version}:{}),fields:{title:v.title,date:v.date,volunteerParticipations:plainInt(v.volunteerParticipations,"Volunteer participations",true),serviceMinutes:plainInt(v.serviceMinutes,"Volunteer minutes",true),peopleServed:plainInt(v.peopleServed,"Estimated recipients",true),note:v.note,link:v.link}}),r?"Save correction":"Record activity");
 }
 function detailAction(action,id){
  if(!detail)return;
  if(detail.service==="finance"){
   if(action==="void-finance"&&detail.canWrite&&detail.record.status==="active"){
    const r=detail.record,k=detail.kind;form("Void local record","<p>Remove this recorded amount or resource movement from the totals while preserving its original record. Record a replacement if needed.</p>"+area("Reason","reason","",true,500),"void",v=>({kind:k,recordId:r.id,expectedVersion:r.version,reason:v.reason}),"Void record","finance");
   }
   return;
  }
  const r=detail.initiative,base={initiativeId:r.id,expectedVersion:r.version},a=r.actions;
  if(action==="edit-initiative"&&a.edit){initiativeForm(r);return;}
  if(action==="publish"&&a.publish){
   form("Publish initiative",'<p>Publish <strong>'+esc(r.title)+'</strong> as a '+esc(audience(r))+'? Published summaries and aggregate outcomes are visible to appropriate district and Network leadership.</p>'+confirmBox("The initiative summary and link are appropriate for its audience. Participation is voluntary."),"publish",v=>({...base,confirmShare:v.confirm==="on"}),"Publish initiative");return;
  }
  if(["join","withdraw"].includes(action)&&a[action]){
   form(action==="join"?"Join initiative":"Withdraw participation",'<p>'+esc(action==="join"?"Opt your chapter into this initiative. Participation is voluntary; no individual service-hour requirement is created.":"Withdraw the chapter from active participation. Existing recorded accomplishments remain in the chapter’s portfolio.")+'</p>',action,()=>({...base,expectedParticipationVersion:r.participation?.version||0}),action==="join"?"Join initiative":"Withdraw participation");return;
  }
  if(["complete","cancel"].includes(action)&&a[action]){
   form(action==="complete"?"Complete initiative":"Cancel initiative",'<p>'+esc(action==="complete"?"Close the initiative to new enrollment. Participating chapters can still record their completed activities.":"Cancel this initiative and prevent new participation or activity logging. Existing history remains.")+'</p>'+area("Closure note (optional)","note",""),action,v=>({...base,note:v.note}),action==="complete"?"Complete initiative":"Cancel initiative");return;
  }
  if(action==="impact"&&a.viewImpact){loadSubpage("impact");return;}
  if(action==="participants"&&state.appointment.scopeType!=="chapter"){loadSubpage("participants");return;}
  if(action==="more-subpage"&&detail.subpage){loadSubpage(detail.subpage,true);return;}
  if(action==="back-detail"){renderInitiativeDetail();return;}
  if(action==="log-impact"&&a.logImpact){impactForm();return;}
  if(["edit-impact","void-impact"].includes(action)&&a.correctImpact){
   const row=detail.records.find(x=>x.id===id);if(!row||row.status!=="active")return;
   if(action==="edit-impact")impactForm(row);
   else form("Void activity record","<p>Remove this activity from the aggregate totals while keeping the original record in the chapter history.</p>"+area("Reason","reason","",true,500),"voidImpact",v=>({initiativeId:r.id,impactId:row.id,expectedVersion:row.version,reason:v.reason}),"Void activity");
  }
 }
 async function save(f){
  const ctx=modal,t=run,mt=serial;if(!ctx?.build||ctx.loading||ctx.aid!==activeAppointment()?.id)return;
  const error=f.querySelector(".directory-form-error"),button=dialog.querySelector('button[type="submit"]');
  let payload;try{payload=ctx.build(Object.fromEntries(new FormData(f)));}catch(e){error.textContent=e.message;error.hidden=false;return;}
  ctx.loading=true;button.disabled=true;button.textContent="Saving…";error.hidden=true;
  try{
   const result=await mutate(ctx.service,ctx.action,payload,ctx.aid);if(!current(t)||serial!==mt)return;
   close();state.notice=ctx.service==="finance"?(ctx.action==="void"?"Record voided; totals updated.":"Local record saved."):"Initiative workspace updated.";
   if(ctx.service==="initiative"&&ctx.action==="create"&&state.page==="initiatives")state.mode="managed";
   await load();if(current(t)&&result.id)showDetail(result.id);
  }catch(e){if(current(t)&&serial===mt){error.textContent=err(e);error.hidden=false;}}
  finally{if(current(t)&&serial===mt){ctx.loading=false;button.disabled=false;button.textContent=ctx.submit;}}
 }
 async function handle(action,id){
  if(action==="close"){close();return;}
  if(!state)return;const s=state;
  if(action==="refresh"){s.notice="";await load(false,s.page==="portfolio"&&s.appointment.scopeType!=="chapter");return;}
  if(action==="more"){await load(true);return;}
  if(action==="more-chapters"&&s.chapterCursor&&!s.loading){const t=run;s.loading=true;render();try{await loadChoices(true,t);}catch(e){if(current(t))s.error=err(e);}finally{if(current(t)){s.loading=false;render();}}return;}
  if(action==="mode"&&["available","managed","joined"].includes(id)&&id!==s.mode){run++;close();s.mode=id;s.loading=false;s.search="";s.status="all";s.type="all";s.notice="";await load();return;}
  if(action==="finance-kind"&&["entry","resource"].includes(id)&&id!==s.kind){run++;close();s.kind=id;s.loading=false;s.search="";s.status="all";s.notice="";await load();return;}
  if(action==="create"&&s.canCreate&&!s.loading){s.page==="finance"?financeForm():initiativeForm();return;}
  if(action==="chapter-portfolio"&&s.page==="portfolio"&&!s.chapterId&&s.rows.some(r=>r.id===id)){
   run++;close();s.chapterId=id;s.chapter=null;s.totals=null;s.loading=false;s.search="";s.notice="";await load();return;
  }
  if(action==="detail"&&s.rows.some(r=>r.id===id)){showDetail(id);return;}
  detailAction(action,id);
 }
 const clicked=e=>{const b=e.target.closest("[data-program-action]");if(b)handle(b.dataset.programAction,b.dataset.id);};
 container.addEventListener("click",clicked);dialog.addEventListener("click",clicked);
 container.addEventListener("change",async e=>{
  if(!state)return;const s=state,id=e.target.id;
  if(id==="program-chapter"){run++;close();s.chapterId=e.target.value||null;s.chapter=null;s.totals=null;s.loading=false;s.search="";s.notice="";await load();}
  else if(id==="program-type"){s.type=e.target.value;render();}
  else if(id==="program-status"){s.status=e.target.value;render();}
 });
 container.addEventListener("input",e=>{if(e.target.id!=="program-search"||!state)return;const pos=e.target.selectionStart;state.search=e.target.value;render();const el=container.querySelector("#program-search");if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch{}}});
 dialog.addEventListener("change",e=>{if(e.target.name==="category"&&modal?.service==="finance"&&modal?.action==="create")amountField(e.target.value);});
 dialog.addEventListener("submit",e=>{if(e.target.id==="program-form"){e.preventDefault();save(e.target);}});
 dialog.addEventListener("cancel",()=>{serial++;modal=null;detail=null;});
 return {show,cancel};
}

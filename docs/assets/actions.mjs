import { app } from "./firebase.mjs";
import { getFunctions,httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import { roleTitle } from "./appointments.mjs";
const functions=getFunctions(app,"us-central1"),readCall=httpsCallable(functions,"networkActions"),writeCall=httpsCallable(functions,"networkManageActions"),directoryCall=httpsCallable(functions,"networkDirectory");
const TYPES={service:"Service project support",resources:"Resources or materials",assistance:"Assistance or guidance",collaboration:"Chapter collaboration",operations:"Operational question",correspondence:"General correspondence",other:"Other request"};
const COMMITTEES={community_outreach:"Community Outreach",international_affairs:"International Affairs",finance_development:"Finance & Development",membership_engagement:"Membership & Engagement"};
const STATUS={draft:"Draft",submitted:"Submitted",in_progress:"In progress",waiting:"Awaiting origin response",resolved:"Resolved",withdrawn:"Withdrawn",published:"Published",retracted:"Retracted"};
const EVENTS={submitted:"Request submitted",reply:"Reply",claim:"Handler assigned",release:"Handler released",in_progress:"Work in progress",waiting:"Awaiting origin response",resolved:"Resolved",escalate:"Escalated to Network",returnDistrict:"Returned to district",reopen:"Reopened",withdraw:"Withdrawn"};
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const canViewRequests=a=>!!a&&a.role!=="member";
const badge=s=>'<span class="directory-badge '+(["resolved","published"].includes(s)?"active":["submitted","waiting","in_progress"].includes(s)?"planning":["withdrawn","retracted"].includes(s)?"archived":"")+'">'+esc(STATUS[s]||s)+'</span>';
const btn=(name,act,cls="secondary",id="",kind="")=>'<button type="button" class="'+cls+'" data-action-center="'+esc(act)+'" '+(id?'data-id="'+esc(id)+'"':"")+' '+(kind?'data-kind="'+esc(kind)+'"':"")+'>'+esc(name)+'</button>';
const opt=(xs,v="")=>xs.map(([k,l])=>'<option value="'+esc(k)+'" '+(k===v?"selected":"")+'>'+esc(l)+'</option>').join("");
const select=(label,name,items,value="")=>'<label class="directory-field"><span>'+esc(label)+'</span><select name="'+esc(name)+'">'+opt(items,value)+'</select></label>';
const input=(label,name,value="",type="text",max=150,required=true,placeholder="")=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><input name="'+esc(name)+'" type="'+type+'" value="'+esc(value)+'" '+(type==="date"?'min="1900-01-01"':'maxlength="'+max+'"')+' '+(required?"required":"")+' placeholder="'+esc(placeholder)+'"></label>';
const area=(label,name,value="",required=true,max=3000)=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><textarea name="'+esc(name)+'" rows="4" maxlength="'+max+'" '+(required?"required":"")+'>'+esc(value)+'</textarea></label>';
const dateTime=x=>{try{return x?new Date(x).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}):"—";}catch{return "—";}};
const empty=t=>'<div class="directory-empty">'+esc(t)+'</div>';
const formData=f=>Object.fromEntries(new FormData(f).entries());
const routeName=r=>r==="network"?"Network leadership":r==="district"?"District Representative":"Not submitted";
const requestKind=r=>[TYPES[r.type]||r.type,r.committee?COMMITTEES[r.committee]:null].filter(Boolean).join(" · ");
const noticeDot=r=>r.unread?'<span class="action-unread"><span aria-hidden="true"></span>Unread</span>':"";
const confirmBox=text=>'<label class="document-confirm"><input type="checkbox" name="confirm" required> '+esc(text)+'</label>';
const privacy='<p class="people-privacy-note">Use operational information only. Do not include confidential student records, contact details, or emergency reports. Use a restricted online document link if supporting material is needed.</p>';
function safeLink(url,label="Open supporting document"){
 if(!url)return "";
 try{const u=new URL(url);if(u.protocol!=="https:"||u.username||u.password)return "";return '<a class="document-external" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+esc(label)+' ↗</a>';}catch{return "";}
}
function errText(e){
 const known=["permission-denied","invalid-argument","failed-precondition","not-found","aborted","unauthenticated","resource-exhausted"].map(k=>"functions/"+k);
 if(known.includes(e?.code)&&typeof e.message==="string"&&e.message.length<400)return e.message;
 return "The Action Center could not complete this request. The Firebase backend may not be deployed yet.";
}
export function createActionController({container,dialog,activeAppointment,navigate}){
 let state=null,run=0,modalRun=0,modal=null,detail=null;
 function current(t){return state&&t===run&&activeAppointment()?.id===state.appointment.id;}
 function close(){modalRun++;modal=null;detail=null;if(dialog.open)dialog.close();}
 function cancel(){run++;state=null;close();}
 function open(title,body,footer="",ctx=null){
  modalRun++;modal=ctx;
  dialog.innerHTML='<div class="directory-dialog-head"><div><div class="directory-eyebrow">LUMEN NETWORK</div><h2>'+esc(title)+'</h2></div><button type="button" class="directory-close" data-action-center="close" aria-label="Close dialog">×</button></div><div class="directory-dialog-body">'+body+'</div>'+(footer?'<div class="directory-dialog-footer">'+footer+'</div>':"");
  if(!dialog.open)dialog.showModal();
 }
 function form(title,body,action,build,submit,extra={}){
  open(title,'<form id="action-form" class="directory-form">'+body+'<p class="directory-form-error" role="alert" hidden></p></form>',btn("Cancel","close")+'<button type="submit" class="primary" form="action-form">'+esc(submit)+'</button>',{action,build,submit,appointmentId:state.appointment.id,loading:false,...extra});
 }
 const query=async(action,payload)=>(await readCall({appointmentId:state.appointment.id,action,payload})).data;
 const mutate=async(action,payload,aid=state.appointment.id)=>(await writeCall({appointmentId:aid,action,payload})).data;
 function titleFor(page){return {actions:"Action Center",announcements:"Announcements",notifications:"Notifications"}[page];}
 function render(){
  if(!state)return;const s=state,isReq=s.page==="actions",isNotice=s.page==="notifications",kind=isReq?"request":s.page==="announcements"?"announcement":s.kind;
  const title=titleFor(s.page),desc=isReq?"Submit requests, communicate with your liaison, and follow progress.":isNotice?"Review the latest updates in your assigned workspace.":"Share operational notices with your authorized audience.";
  const create=s.canCreate&&!s.loading&&!isNotice?btn(isReq?"New request":"Publish announcement","create","primary"):"";
  let h='<div class="crumb">Network / '+esc(title)+'</div><div class="directory-page-head"><div><h1 class="page-title">'+esc(title)+'</h1><p class="directory-subtitle">'+esc(desc)+'</p></div><div class="directory-toolbar-actions">'+create+btn("Refresh","refresh")+'</div></div>';
  if(s.notice)h+='<p class="directory-notice" role="status">'+esc(s.notice)+'</p>';
  if(s.error)h+='<p class="directory-error" role="alert">'+esc(s.error)+'</p>';
  if(isReq){
   h+='<div class="document-scope"><div><h2>'+esc(s.appointment.scopeType==="chapter"?"Chapter requests":s.appointment.scopeType==="district"?"District & chapter requests":"Network requests")+'</h2><p>'+esc(s.appointment.scopeType==="chapter"?"Requests are routed through your District Representative; central leadership handles escalations.":s.appointment.scopeType==="district"?"Handle requests from your currently assigned chapters or send your own district requests to Network leadership.":"Monitor submitted requests and manage those routed to Network leadership.")+'</p></div></div>';
  }
  if(isNotice){
   h+='<div class="directory-tabs">'+(canViewRequests(s.appointment)?'<button class="'+(s.kind==="request"?"selected":"")+'" data-action-center="feed" data-id="request" type="button">Request updates</button><button class="'+(s.kind==="document"?"selected":"")+'" data-action-center="feed" data-id="document" type="button">Document updates</button>':"")+'<button class="'+(s.kind==="announcement"?"selected":"")+'" data-action-center="feed" data-id="announcement" type="button">Announcements</button></div>';
  }
  h+='<div class="action-filters"><label class="directory-search"><span>Search loaded '+(isNotice?"updates":"records")+'</span><input id="action-search" type="search" placeholder="Title, origin, category" value="'+esc(s.search)+'"></label>';
  if(isReq)h+='<label class="directory-field"><span>Status</span><select id="action-status">'+opt([["all","All statuses"],...Object.entries(STATUS).filter(([k])=>!["published","retracted"].includes(k))],s.status)+'</select></label><label class="directory-field"><span>Routing</span><select id="action-route">'+opt([["all","All routes"],["mine","Needs my handling"],["district","District"],["network","Network"]],s.route)+'</select></label>';
  if(isNotice)h+='<label class="action-filter-check"><input type="checkbox" id="action-unread" '+(s.unreadOnly?"checked":"")+'> Unread only</label>';
  h+='</div>';
  const rows=s.rows.filter(r=>(!s.search||[r.title,r.originName,r.audienceName,r.chapterDistrictName,r.type?requestKind(r):"",r.lastEvent].filter(Boolean).join(" ").toLowerCase().includes(s.search.toLowerCase()))&&(!isNotice||!s.unreadOnly||r.unread)&&(!isReq||s.status==="all"||r.status===s.status)&&(!isReq||s.route==="all"||(s.route==="mine"?r.actions?.claim:r.route===s.route)));
  if(s.loading&&!s.rows.length)h+=empty("Loading authorized records…");
  else if(!rows.length)h+=empty(s.error?"No records loaded.":s.cursor?"No matching records in the loaded page. Load more to continue.":isNotice?"No matching updates.":isReq?"No matching requests.":"No announcements in this workspace.");
  else if(isNotice){
   h+='<div class="action-feed">'+rows.map(r=>'<article class="action-feed-row '+(r.unread?"unread":"")+'"><div><button type="button" class="directory-name" data-action-center="detail" data-id="'+esc(r.id)+'" data-kind="'+esc(kind)+'">'+esc(r.title)+'</button><p>'+esc(r.lastEvent)+' · '+esc(r.originName)+'</p><small>'+esc(dateTime(r.updatedAt))+'</small></div><div class="action-feed-buttons">'+noticeDot(r)+btn("Open","detail","secondary",r.id,kind)+(r.unread?btn("Mark read","read","secondary",r.id,kind):"")+'</div></article>').join("")+'</div>';
  }else if(isReq){
   h+='<div class="directory-table-wrap"><table class="directory-table action-table"><thead><tr><th>Request</th><th>Origin</th><th>Routing / handler</th><th>Status</th><th>Updated</th><th>Action</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><button class="directory-name" type="button" data-action-center="detail" data-id="'+esc(r.id)+'" data-kind="request">'+esc(r.title)+'</button><small>'+esc(requestKind(r))+'</small>'+(r.urgency==="time_sensitive"?'<span class="action-priority">Time-sensitive</span>':"")+'</td><td>'+esc(r.originName)+'</td><td>'+esc(routeName(r.route))+'<small>'+esc(r.assignment?r.assignment.name:"Unassigned")+'</small></td><td>'+badge(r.status)+noticeDot(r)+'</td><td>'+esc(dateTime(r.updatedAt))+'</td><td>'+btn("Open","detail","secondary",r.id,"request")+'</td></tr>').join("")+'</tbody></table></div>';
  }else{
   h+='<div class="action-feed">'+rows.map(r=>'<article class="action-feed-row '+(r.unread?"unread":"")+'"><div><div class="action-announcement-meta">'+badge(r.status)+noticeDot(r)+'</div><button type="button" class="directory-name" data-action-center="detail" data-id="'+esc(r.id)+'" data-kind="announcement">'+esc(r.title)+'</button><p>'+esc(r.originName)+' · '+esc(r.audienceName)+'</p><small>'+esc(dateTime(r.updatedAt))+'</small></div><div class="action-feed-buttons">'+btn("Open","detail","secondary",r.id,"announcement")+'</div></article>').join("")+'</div>';
  }
  if(s.cursor)h+='<div class="directory-load">'+(s.loading?"Loading…":btn("Load more","more"))+'</div>';
  if(isNotice)h+='<p class="people-privacy-note">Notifications are in-app updates, not email, text messages or push alerts. Opening an update marks the version you viewed as read.</p>';
  else h+=privacy;
  container.innerHTML=h;
 }
 async function load(append=false){
  if(!state||state.loading)return;const s=state,t=run;s.loading=true;s.error="";
  if(!append){s.rows=[];s.cursor=null;s.canCreate=false;}render();
  try{
   const action=s.page==="actions"?"requests":s.page==="announcements"?"announcements":"notifications";
   const payload=s.page==="notifications"?{kind:s.kind}:{};
   if(append&&s.cursor)payload.cursor=s.cursor;
   const data=await query(action,payload);
   if(!current(t))return;
   s.rows=append?[...s.rows,...data.items]:data.items;
   s.cursor=data.nextCursor||null;s.canCreate=!!data.canCreate;s.committee=data.committee||null;
   // Sort the loaded results by last update; pagination remains server-based.
   s.rows.sort((a,b)=>String(b.updatedAt||"").localeCompare(String(a.updatedAt||"")));
  }catch(e){if(current(t))s.error=errText(e);}
  finally{if(current(t)){s.loading=false;render();}}
 }
 function show(page,appointment,context={}){
  cancel();if(!appointment||page==="actions"&&!canViewRequests(appointment))return;
  state={page,appointment,kind:canViewRequests(appointment)?"request":"announcement",rows:[],cursor:null,canCreate:false,committee:null,loading:false,error:"",notice:"",search:context?.search||"",status:"all",route:"all",unreadOnly:true};
  load();
 }
 function requestForm(r=null){
  const s=state;
  let committee=r?r.committee:s.committee;
  const locked=!!r||!!s.committee||s.appointment.scopeType==="district";
  const committeeField=locked?'<input type="hidden" name="committee" value="'+esc(committee||"")+'"><p class="people-privacy-note">Committee: '+esc(committee?COMMITTEES[committee]:"General workspace")+'</p>':select("Committee (optional)","committee",[["","General chapter"],...Object.entries(COMMITTEES)],committee||"");
  const fields=input("Request title","title",r?.title||"")+select("Category","type",Object.entries(TYPES),r?.type||"service")+committeeField+select("Priority","urgency",[["standard","Standard"],["time_sensitive","Time-sensitive"]],r?.urgency||"standard")+input("Target date (optional)","targetDate",r?.targetDate||"","date",10,false)+area("Request description","description",r?.description||"")+input("Supporting document link (optional)","link",r?.link||"","url",2000,false,"https://docs.google.com/…")+privacy;
  form(r?"Edit request draft":"Create request",fields,r?"editRequest":"createRequest",v=>({...(r?{requestId:r.id,expectedVersion:r.version}:{}),fields:{title:v.title,type:v.type,committee:v.committee||null,description:v.description,urgency:v.urgency,targetDate:v.targetDate,link:v.link}}),r?"Save changes":"Save draft");
 }
 function announcementForm(a=null){
  const s=state,scope=s.appointment.scopeType,types=scope==="network"?[["network","Entire Network"],["district","A district"],["chapter","A chapter"]]:scope==="district"?[["district","My district"],["chapter","A chapter in my district"]]:[["chapter","My chapter"]];
  const fixed=a?'<div class="directory-note">Audience: '+esc(a.audienceName)+'</div>':select("Audience","audienceType",types,scope)+'<div id="action-audience-target"></div>';
  form(a?"Edit announcement":"Publish announcement",fixed+input("Announcement title","title",a?.title||"")+area("Message","message",a?.message||"")+input("Supporting document link (optional)","link",a?.link||"","url",2000,false,"https://docs.google.com/…")+confirmBox("This announcement and its link are appropriate for the selected audience. No private student information is included.")+privacy,
   a?"editAnnouncement":"publishAnnouncement",v=>({...(a?{announcementId:a.id,expectedVersion:a.version}:{audienceType:v.audienceType,audienceId:v.audienceId}),fields:{title:v.title,message:v.message,link:v.link},confirmShare:v.confirm==="on"}),a?"Save announcement":"Publish announcement",{audienceType:scope,choices:[],choiceCursor:null,choiceRun:0,choiceLoading:false});
  if(!a)chooseAudience(scope);
 }
 async function chooseAudience(type,append=false){
  const ctx=modal,t=run,mt=modalRun,s=state;
  if(!ctx||ctx.action!=="publishAnnouncement")return;
  const target=dialog.querySelector("#action-audience-target"),submit=dialog.querySelector('button[type="submit"]');
  if(!target||!submit)return;
  const oldValue=target.querySelector("select")?.value||"";
  if(!append){ctx.audienceType=type;ctx.choices=[];ctx.choiceCursor=null;ctx.choiceLoading=false;}
  if(ctx.choiceLoading)return;
  const fixed=type==="network"?"network":type===s.appointment.scopeType?s.appointment.scopeId:null;
  if(fixed){ctx.choiceRun++;target.innerHTML='<input type="hidden" name="audienceId" value="'+esc(fixed)+'">';submit.disabled=false;return;}
  const choiceToken=++ctx.choiceRun;ctx.choiceLoading=true;submit.disabled=true;
  target.innerHTML=empty("Loading authorized "+(type==="district"?"districts":"chapters")+"…");
  try{
   const data=(await directoryCall({appointmentId:s.appointment.id,kind:type==="district"?"districts":"chapters",...(append&&ctx.choiceCursor?{cursor:ctx.choiceCursor}:{})})).data;
   if(!current(t)||modalRun!==mt||ctx.choiceRun!==choiceToken)return;
   ctx.choices=append?[...ctx.choices,...data.items]:data.items;ctx.choiceCursor=data.nextCursor||null;
   const choices=ctx.choices.filter(x=>x.status!=="archived");
   target.innerHTML='<label class="directory-field"><span>Select '+esc(type)+' *</span><select name="audienceId" required>'+opt([["","Choose an audience"],...choices.map(x=>[x.id,x.name])],oldValue)+'</select></label>'+(ctx.choiceCursor?btn("Load more choices","more-audiences"):"");
   submit.disabled=false;
  }catch(e){if(current(t)&&modalRun===mt&&ctx.choiceRun===choiceToken)target.innerHTML='<p class="directory-error">'+esc(errText(e))+'</p>'+btn("Retry","retry-audience");}
  finally{if(current(t)&&modalRun===mt&&ctx.choiceRun===choiceToken)ctx.choiceLoading=false;}
 }
 async function markRead(kind,id,v,quiet=false){
  if(!state)return;const t=run;
  try{
   await mutate("markRead",{kind,id,seenVersion:v});
   if(current(t)){state.rows=state.rows.map(r=>r.id===id&&r.version<=v?{...r,unread:false}:r);render();}
  }catch(e){if(!quiet&&current(t)){state.error=errText(e);render();}}
 }
 async function openDetail(kind,id){
  const t=run;detail=null;open(kind==="request"?"Request":"Announcement",empty("Loading authorized record…"),btn("Close","close"));
  const mt=modalRun;
  try{
   const data=await query(kind,kind==="request"?{requestId:id}:{announcementId:id});
   if(!current(t)||modalRun!==mt)return;
   detail={kind,...data};renderDetail();
   const row=kind==="request"?data.request:data.announcement;
   if(row.notifiable)markRead(kind,id,row.version,true);
  }catch(e){if(current(t)&&modalRun===mt)open("Record unavailable",'<p class="directory-error">'+esc(errText(e))+'</p>',btn("Close","close"));}
 }
 function renderDetail(){
  if(!detail)return;
  if(detail.kind==="announcement"){
   const a=detail.announcement,actions=a.actions||{};
   open(a.title,'<div class="directory-detail-status">'+badge(a.status)+'<span>'+esc(a.originName)+' · '+esc(a.audienceName)+'</span></div><div class="action-detail-body"><p class="document-note-text">'+esc(a.message)+'</p>'+safeLink(a.link)+'</div><p class="people-privacy-note">Published '+esc(dateTime(a.createdAt))+' · Updated '+esc(dateTime(a.updatedAt))+'</p>'+(actions.edit||actions.retract?'<div class="directory-detail-actions">'+(actions.edit?btn("Edit announcement","edit-announcement"):"")+(actions.retract?btn("Retract announcement","retract-announcement"):"")+'</div>':""),btn("Close","close"));
   return;
  }
  const r=detail.request,a=r.actions||{};
  const buttons=(a.edit?btn("Edit draft","edit-request"):"")+(a.submit?btn("Submit request","submit-request","primary"):"")+(a.claim?btn(r.assignment?"Assign to me":"Claim request","claim"):"")+(a.release?btn("Release assignment","release"):"")+(a.status?btn("Update status","status","primary"):"")+(a.escalate?btn("Escalate to Network","escalate"):"")+(a.returnDistrict?btn("Return to district","returnDistrict"):"")+(a.reopen?btn("Reopen request","reopen"):"")+(a.withdraw?btn("Withdraw","withdraw"):"");
  let h='<div class="directory-detail-status">'+badge(r.status)+'<span>'+esc(requestKind(r))+'</span></div><div class="action-detail-summary"><div><small>Origin</small><strong>'+esc(r.originName)+'</strong></div><div><small>Routing</small><strong>'+esc(routeName(r.route))+'</strong></div><div><small>Last assigned handler</small><strong>'+esc(r.assignment?.name||"Unassigned")+'</strong><small>'+esc(r.assignment?roleTitle({role:r.assignment.role}):"")+'</small></div><div><small>Priority / target date</small><strong>'+esc(r.urgency==="time_sensitive"?"Time-sensitive":"Standard")+'</strong><small>'+esc(r.targetDate||"No target date")+'</small></div></div><div class="action-detail-body"><h3>Request details</h3><p class="document-note-text">'+esc(r.description)+'</p>'+safeLink(r.link)+'</div>';
  if(buttons)h+='<div class="directory-detail-actions">'+buttons+'</div>';
  if(r.notifiable){
   h+='<div class="directory-section"><div class="action-thread-head"><h3>Request conversation</h3>'+(a.reply?btn("Reply","reply","primary"):"")+'</div>';
   const rows=detail.thread||[];
   h+=rows.length?'<div class="action-thread">'+rows.map(m=>'<article class="action-thread-item"><div class="action-thread-meta"><strong>'+esc(m.actorLabel||roleTitle({role:m.actorRole}))+'</strong><small>'+esc(dateTime(m.createdAt))+'</small></div><span class="action-event">'+esc(EVENTS[m.event]||m.event)+'</span>'+(m.message?'<p class="document-note-text">'+esc(m.message)+'</p>':"")+safeLink(m.link)+'</article>').join("")+'</div>':empty("No conversation entries loaded.");
   if(detail.nextCursor)h+=btn("Load more conversation","more-thread");
   h+='</div>';
  }else h+='<div class="directory-note">This draft is visible only to authorized personnel in the originating workspace. It is not sent until submitted.</div>';
  open(r.title,h,btn("Close","close"));
 }
 async function moreThread(){
  if(detail?.kind!=="request"||!detail.nextCursor||modal?.loading)return;
  const old=detail,t=run,mt=modalRun;modal={loading:true};
  try{
   const data=await query("request",{requestId:old.request.id,cursor:old.nextCursor});
   if(!current(t)||modalRun!==mt)return;
   detail={kind:"request",...data,thread:[...old.thread,...data.thread]};renderDetail();
  }catch(e){
   if(current(t)&&modalRun===mt){renderDetail();const p=document.createElement("p");p.className="directory-error";p.textContent=errText(e);dialog.querySelector(".directory-dialog-body").prepend(p);}
  }
 }
 function detailForm(action){
  if(!detail)return;
  if(detail.kind==="announcement"){
   const a=detail.announcement;
   if(action==="edit-announcement"&&a.actions.edit){announcementForm(a);return;}
   if(action==="retract-announcement"&&a.actions.retract){form("Retract announcement","<p>Remove this announcement from the recipient feed? An internal record will remain available to authorized management.</p>","retractAnnouncement",()=>({announcementId:a.id,expectedVersion:a.version}),"Retract announcement");return;}
   return;
  }
  const r=detail.request,base={requestId:r.id,expectedVersion:r.version},a=r.actions;
  if(action==="edit-request"&&a.edit){requestForm(r);return;}
  if(action==="submit-request"&&a.submit){
   form("Submit request",'<p>Submit <strong>'+esc(r.title)+'</strong> to '+esc(r.originType==="district"?"Network leadership":"your District Representative (or Network leadership if there is no assigned DR)")+'?</p>'+confirmBox("This request and its link contain appropriate operational information for district and Network personnel.")+privacy,"submitRequest",v=>({...base,confirmShare:v.confirm==="on"}),"Submit request");return;
  }
  if(action==="reply"&&a.reply){form("Reply to request",area("Message","message")+input("Supporting document link (optional)","link","","url",2000,false)+privacy,"reply",v=>({...base,message:v.message,link:v.link}),"Send reply");return;}
  if(action==="status"&&a.status){
   form("Update request status",select("Status","status",[["in_progress","In progress"],["waiting","Awaiting origin response"],["resolved","Resolved"]].filter(([k])=>k!==r.status))+area("Status note (required for waiting or resolved)","note","",false,1500),"setStatus",v=>({...base,status:v.status,note:v.note}),"Update status");return;
  }
  if(["claim","release"].includes(action)&&a[action]){
   form(action==="claim"?"Assign request to me":"Release assignment",'<p>'+esc(action==="claim"?"Record yourself as the current handler. Other authorized handlers retain access.":"Remove the current handler assignment without changing request status.")+'</p>',action,()=>base,action==="claim"?"Assign to me":"Release assignment");return;
  }
  if(["escalate","returnDistrict","reopen","withdraw"].includes(action)&&a[action]){
   const labels={escalate:["Escalate to Network","Explain what central leadership needs to address.","Escalate"],returnDistrict:["Return to district","Explain what the District Representative should address.","Return to district"],reopen:["Reopen request","Explain why the request needs further attention.","Reopen"],withdraw:["Withdraw request","Withdraw this request from active handling. The history remains.","Withdraw"]};
   const [title,desc,submit]=labels[action];
   form(title,"<p>"+esc(desc)+"</p>"+area(action==="withdraw"?"Withdrawal note (optional)":"Note","note","",action!=="withdraw",1500),action,v=>({...base,note:v.note}),submit);
  }
 }
 async function save(f){
  const ctx=modal,t=run,mt=modalRun;
  if(!ctx?.build||ctx.loading||ctx.choiceLoading||ctx.appointmentId!==activeAppointment()?.id)return;
  const error=f.querySelector(".directory-form-error"),submit=dialog.querySelector('button[type="submit"]');
  let payload;
  try{payload=ctx.build(formData(f));}catch(e){error.textContent=e.message;error.hidden=false;return;}
  ctx.loading=true;submit.disabled=true;submit.textContent="Saving…";error.hidden=true;
  try{
   const result=await mutate(ctx.action,payload,ctx.appointmentId);
   if(!current(t)||modalRun!==mt)return;
   const kind=["publishAnnouncement","editAnnouncement","retractAnnouncement"].includes(ctx.action)?"announcement":"request";
   const notices={createRequest:"Request draft saved.",editRequest:"Draft updated.",submitRequest:"Request submitted.",reply:"Reply sent.",setStatus:"Request status updated.",claim:"Request assigned.",release:"Assignment released.",escalate:"Request escalated to Network leadership.",returnDistrict:"Request returned to the district.",reopen:"Request reopened.",withdraw:"Request withdrawn.",publishAnnouncement:"Announcement published.",editAnnouncement:"Announcement updated.",retractAnnouncement:"Announcement retracted."};
   close();state.notice=notices[ctx.action]||"Saved.";await load();
   if(current(t)&&result.id&&ctx.action!=="retractAnnouncement")openDetail(kind,result.id);
  }catch(e){if(current(t)&&modalRun===mt){error.textContent=errText(e);error.hidden=false;}}
  finally{if(current(t)&&modalRun===mt){ctx.loading=false;submit.disabled=false;submit.textContent=ctx.submit;}}
 }
 async function handle(action,id,kind){
  if(action==="close"){close();return;}
  if(!state)return;const s=state;
  if(action==="refresh"){s.notice="";await load();return;}
  if(action==="more"){await load(true);return;}
  if(action==="feed"&&["request","announcement","document"].includes(id)&&id!==s.kind&&(id==="announcement"||canViewRequests(s.appointment))){
   run++;close();s.kind=id;s.rows=[];s.cursor=null;s.loading=false;s.search="";s.notice="";await load();return;
  }
  if(action==="create"&&s.canCreate&&!s.loading){s.page==="actions"?requestForm():announcementForm();return;}
  if(action==="detail"&&s.rows.some(r=>r.id===id)&&["request","announcement","document"].includes(kind)){
   if(kind==="document"){const row=s.rows.find(r=>r.id===id),t=run;await markRead(kind,id,row.version,true);if(current(t))navigate("documents",{chapterId:row.chapterId,documentId:id});}
   else openDetail(kind,id);return;
  }
  if(action==="read"){const row=s.rows.find(r=>r.id===id);if(row&&row.unread)markRead(kind,id,row.version);return;}
  if(action==="more-thread"){moreThread();return;}
  if(action==="more-audiences"||action==="retry-audience"){if(modal?.audienceType)chooseAudience(modal.audienceType,action==="more-audiences");return;}
  detailForm(action);
 }
 const clicked=e=>{const b=e.target.closest("[data-action-center]");if(b)handle(b.dataset.actionCenter,b.dataset.id,b.dataset.kind);};
 container.addEventListener("click",clicked);dialog.addEventListener("click",clicked);
 container.addEventListener("change",e=>{
  if(!state)return;const id=e.target.id;
  if(id==="action-status"){state.status=e.target.value;render();}
  else if(id==="action-route"){state.route=e.target.value;render();}
  else if(id==="action-unread"){state.unreadOnly=e.target.checked;render();}
 });
 container.addEventListener("input",e=>{if(e.target.id!=="action-search"||!state)return;const pos=e.target.selectionStart;state.search=e.target.value;render();const el=container.querySelector("#action-search");if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch{}}});
 dialog.addEventListener("change",e=>{if(e.target.name==="audienceType"&&modal?.action==="publishAnnouncement")chooseAudience(e.target.value);});
 dialog.addEventListener("submit",e=>{if(e.target.id==="action-form"){e.preventDefault();save(e.target);}});
 dialog.addEventListener("cancel",()=>{modalRun++;modal=null;detail=null;});
 return {show,cancel};
}

import { app } from "./firebase.mjs";
import { getFunctions,httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
const functions=getFunctions(app,"us-central1");
const readCall=httpsCallable(functions,"networkDocuments"),writeCall=httpsCallable(functions,"networkManageDocuments"),dirCall=httpsCallable(functions,"networkDirectory"),noticeCall=httpsCallable(functions,"networkManageActions");
const CATEGORIES={bylaws:"Chapter bylaws",establishment:"Chapter establishment",meeting_minutes:"Meeting minutes",membership_records:"Membership documentation",committee_records:"Committee records",other:"Other chapter documents"};
const COMMITTEES={community_outreach:"Community Outreach",international_affairs:"International Affairs",finance_development:"Finance & Development",membership_engagement:"Membership & Engagement"};
const statuses={draft:"Draft",submitted:"Awaiting review",reviewed:"Reviewed",changes_requested:"Corrections requested",withdrawn:"Withdrawn",archived:"Archived"};
const esc=x=>String(x??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const canViewDocuments=a=>!!a&&a.role!=="member";
const reviewer=a=>a.scopeType!=="chapter";
const statusLabel=s=>statuses[s]||"Unknown";
const badge=s=>'<span class="directory-badge '+(s==="reviewed"?"active":s==="submitted"||s==="changes_requested"?"planning":s==="archived"?"archived":"")+'">'+esc(statusLabel(s))+'</span>';
const btn=(name,action,cls="secondary",id="")=>'<button type="button" class="'+cls+'" data-document-action="'+esc(action)+'" '+(id?'data-id="'+esc(id)+'"':"")+'>'+esc(name)+'</button>';
const empty=t=>'<div class="directory-empty">'+esc(t)+'</div>';
const dateTime=x=>{try{return x?new Date(x).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}):"—";}catch{return "—";}};
const input=(label,name,value="",type="text",max=150,required=true,placeholder="")=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><input name="'+esc(name)+'" type="'+type+'" value="'+esc(value)+'" '+(type==="date"?'min="1900-01-01"':'maxlength="'+max+'"')+' '+(required?"required":"")+' placeholder="'+esc(placeholder)+'"></label>';
const textarea=(label,name,value="",required=false)=>'<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><textarea rows="4" name="'+esc(name)+'" maxlength="1500" '+(required?"required":"")+'>'+esc(value)+'</textarea></label>';
const options=(list,value="")=>list.map(([id,label])=>'<option value="'+esc(id)+'" '+(id===value?"selected":"")+'>'+esc(label)+'</option>').join("");
const select=(label,name,list,value="")=>'<label class="directory-field"><span>'+esc(label)+'</span><select name="'+esc(name)+'">'+options(list,value)+'</select></label>';
function link(url,label="Open online document"){
 try{
  const u=new URL(url);
  if(u.protocol!=="https:"||u.username||u.password)return '<span class="muted">Link unavailable</span>';
  return '<a class="document-external" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">'+esc(label)+' <span aria-hidden="true">↗</span></a>';
 }catch{return '<span class="muted">Link unavailable</span>';}
}
const error=e=>["functions/permission-denied","functions/invalid-argument","functions/failed-precondition","functions/not-found","functions/aborted","functions/unauthenticated","functions/resource-exhausted"].includes(e?.code)&&typeof e.message==="string"&&e.message.length<400?e.message:"The Document Center could not complete this request. The Firebase backend may not be deployed yet.";
const recordsFields=(r={})=>input("Document title","title",r.title||"")+input("Online document link","url",r.url||"","url",2000,true,"https://docs.google.com/…")+input("Document or meeting date (optional)","documentDate",r.documentDate||"","date",10,false)+textarea("Notes (optional)","note",r.note||"");
const shareLabel=v=>v==="reviewable"?"Eligible for review":"Chapter only";
const typeLabel=x=>[CATEGORIES[x.category]||x.category,x.committee?COMMITTEES[x.committee]:null].filter(Boolean).join(" · ");

export function createDocumentsController({container,dialog,activeAppointment}){
 let state=null,run=0,modalRun=0,modal=null,detail=null;
 function current(t){return state&&t===run&&activeAppointment()?.id===state.appointment.id;}
 function close(){modalRun++;modal=null;detail=null;if(dialog.open)dialog.close();}
 function cancel(){run++;state=null;close();}
 function open(title,body,footer="",ctx=null){
  modalRun++;modal=ctx;
  dialog.innerHTML='<div class="directory-dialog-head"><div><div class="directory-eyebrow">DOCUMENT CENTER</div><h2>'+esc(title)+'</h2></div><button type="button" class="directory-close" data-document-action="close" aria-label="Close dialog">×</button></div><div class="directory-dialog-body">'+body+'</div>'+(footer?'<div class="directory-dialog-footer">'+footer+'</div>':"");
  if(!dialog.open)dialog.showModal();
 }
 function form(title,body,action,build,submit){
  open(title,'<form id="document-form" class="directory-form">'+body+'<p class="directory-form-error" role="alert" hidden></p></form>',btn("Cancel","close")+'<button type="submit" class="primary" form="document-form">'+esc(submit)+'</button>',{action,build,submit,appointmentId:state.appointment.id,loading:false});
 }
 async function query(action,payload){return (await readCall({appointmentId:state.appointment.id,action,payload})).data;}
 function render(){
  if(!state)return;
  const s=state,canReview=reviewer(s.appointment);
  const create=s.tab==="records"&&s.createOptions.length&&!s.loading?btn("Add document","create","primary"):"";
  let h='<div class="crumb">Network / Document Center</div><div class="directory-page-head"><div><h1 class="page-title">Document Center</h1><p class="directory-subtitle">'+(canReview?"Review submitted chapter documents and browse the records shared with your workspace.":"Keep chapter records, link online documents, and submit appropriate records for review.")+'</p></div><div class="directory-toolbar-actions">'+create+btn("Refresh","refresh")+'</div></div>';
  if(canReview)h+='<div class="directory-tabs"><button class="'+(s.tab==="queue"?"selected":"")+'" data-document-action="tab" data-id="queue" type="button">Review queue</button><button class="'+(s.tab==="records"?"selected":"")+'" data-document-action="tab" data-id="records" type="button">Chapter records</button></div>';
  if(s.notice)h+='<p class="directory-notice" role="status">'+esc(s.notice)+'</p>';
  if(s.error)h+='<p class="directory-error" role="alert">'+esc(s.error)+'</p>';
  if(s.tab==="records"){
   if(canReview){
    h+='<div class="people-chapter-picker"><label for="document-chapter">Chapter</label><select id="document-chapter" '+(s.loading?"disabled":"")+'>'+options([["","Choose a chapter"],...s.choices.map(r=>[r.id,r.name])],s.chapterId||"")+'</select>'+(s.chapterCursor?btn("Load more chapters","more-chapters"):"")+'</div>';
   }
   if(s.chapter)h+='<div class="document-scope"><div><h2>'+esc(s.chapter.name)+'</h2><p>'+ (canReview?"Only submitted revisions are visible in this workspace.":"Private records stay at the chapter; eligible drafts are not shared until submitted.")+'</p></div><span class="directory-badge">'+(s.chapter.status==="archived"?"Archived chapter":"Chapter records")+'</span></div>';
   if(!s.chapterId){container.innerHTML=h+empty(s.loading?"Loading chapters…":"Choose a chapter to view its records.");return;}
  }else{
   h+='<div class="document-scope"><div><h2>Awaiting review</h2><p>Review submissions within your current district or Network authority. A review acknowledges the record; it is not a vote or renewal.</p></div></div>';
  }
  const rows=s.rows.filter(r=>(s.category==="all"||s.category===r.category)&&(s.status==="all"||(s.status==="current"?r.status!=="archived":s.status===r.status))&&(!s.search||[r.title,r.chapterName,typeLabel(r),statusLabel(r.status)].join(" ").toLowerCase().includes(s.search.toLowerCase())));
  h+='<div class="document-filters"><label class="directory-search"><span>Search loaded records</span><input type="search" id="document-search" placeholder="Title, chapter, or category" value="'+esc(s.search)+'"></label><label class="directory-field"><span>Category</span><select id="document-category-filter">'+options([["all","All categories"],...Object.entries(CATEGORIES)],s.category)+'</select></label>'+(s.tab==="records"?'<label class="directory-field"><span>Status</span><select id="document-status-filter">'+options([["current","Current records"],["all","All records"],...Object.entries(statuses)],s.status)+'</select></label>':"")+'</div>';
  if(s.loading&&!s.rows.length)h+=empty("Loading authorized records…");
  else if(!rows.length)h+=empty(s.error?"No records loaded.":s.cursor?"No matching records on this loaded page. Load more to continue.":s.tab==="queue"?"No submissions awaiting review in this workspace.":"No matching documents. Add an online document link when you have a record to keep.");
  else h+='<div class="directory-table-wrap"><table class="directory-table document-table"><thead><tr><th>Document</th>'+(s.tab==="queue"?'<th>Chapter</th>':'<th>Sharing</th>')+'<th>Document date</th><th>Status</th><th>Revision</th><th>Actions</th></tr></thead><tbody>'+rows.map(r=>'<tr><td><button class="directory-name" type="button" data-document-action="detail" data-id="'+esc(r.id)+'">'+esc(r.title)+'</button><small>'+esc(typeLabel(r))+'</small></td><td>'+esc(s.tab==="queue"?r.chapterName:shareLabel(r.visibility))+'</td><td>'+esc(r.documentDate||"—")+'</td><td>'+badge(r.status)+'</td><td>Rev. '+esc(r.revision)+'</td><td>'+btn(s.tab==="queue"?"Review":"Open","detail","secondary",r.id)+'</td></tr>').join("")+'</tbody></table></div>';
  if(s.cursor)h+='<div class="directory-load">'+(s.loading?"Loading…":btn("Load more records","more"))+'</div>';
  h+='<p class="people-privacy-note">Links only. Keep the source document’s sharing permissions restricted to the intended viewers; the Network does not host, inspect, or independently verify the linked content.</p>';
  container.innerHTML=h;
 }
 async function loadChoices(append=false,t=run){
  const s=state;
  const data=(await dirCall({appointmentId:s.appointment.id,kind:"chapters",...(append&&s.chapterCursor?{cursor:s.chapterCursor}:{})})).data;
  if(!current(t))return;
  s.choices=append?[...s.choices,...data.items]:data.items;s.chapterCursor=data.nextCursor||null;
  // A directly opened chapter can be outside the first directory page.
  if(s.chapterId&&!s.choices.some(c=>c.id===s.chapterId)&&s.chapter){
   s.choices=[{id:s.chapterId,name:s.chapter.name},...s.choices];
  }
 }
 async function load(append=false,{choices=false}={}){
  if(!state||state.loading)return;
  const s=state,t=run;s.loading=true;s.error="";
  if(!append){s.rows=[];s.cursor=null;s.createOptions=[];}
  render();
  try{
   if(choices&&reviewer(s.appointment)){await loadChoices(false,t);if(!current(t))return;}
   if(s.tab==="records"&&!s.chapterId)return;
   const payload=s.tab==="queue"?{}:{chapterId:s.chapterId};
   if(append&&s.cursor)payload.cursor=s.cursor;
   const data=await query(s.tab==="queue"?"queue":"list",payload);
   if(!current(t))return;
   s.rows=append?[...s.rows,...data.items]:data.items;s.cursor=data.nextCursor||null;s.chapter=data.chapter||null;s.createOptions=data.createOptions||[];
   if(s.chapter&&reviewer(s.appointment)&&!s.choices.some(c=>c.id===s.chapter.id))s.choices=[{id:s.chapter.id,name:s.chapter.name},...s.choices];
  }catch(e){if(current(t))s.error=error(e);}
  finally{if(current(t)){s.loading=false;render();}}
 }
 function show(appointment,context={}){
  cancel();if(!canViewDocuments(appointment))return;
  const isReviewer=reviewer(appointment);
  state={appointment,tab:isReviewer&&!context.chapterId?"queue":"records",chapterId:isReviewer?(context.chapterId||null):appointment.scopeId,chapter:null,choices:[],chapterCursor:null,rows:[],cursor:null,createOptions:[],search:"",category:"all",status:"current",notice:"",error:"",loading:false};
  const t=run;load(false,{choices:isReviewer&&state.tab==="records"}).then(()=>{if(current(t)&&context.documentId)openDetail(context.documentId);});
 }
 function createForm(){
  const s=state,available=s.createOptions;
  if(!available.length)return;
  let type=available[0];
  form("Add a document",select("Category","category",available.map(c=>[c.id,c.label]),type.id)+
   '<div id="doc-classification"></div>'+recordsFields()+
   '<div class="directory-note">Paste a link to Google Docs, Microsoft 365, or another online document. For membership documentation or other student-identifying records, use chapter-only access and restricted provider permissions. Do not upload files or make the source public.</div>',"create",(v)=>({chapterId:s.chapterId,category:v.category,committee:v.committee||null,visibility:v.visibility,fields:{title:v.title,url:v.url,documentDate:v.documentDate,note:v.note}}),"Save draft");
  classification(type);
 }
 function classification(type){
  const node=dialog.querySelector("#doc-classification");
  if(!node||!type)return;
  node.innerHTML=(type.allowedCommittees.length?select("Committee","committee",type.allowedCommittees.map(c=>[c.id,c.label])):"")+select("Sharing scope","visibility",type.allowedVisibilities.map(v=>[v,v==="local_only"?"Chapter only":"Eligible for district & Network review"]),["bylaws","establishment"].includes(type.id)?"reviewable":"local_only")+'<p class="people-privacy-note">'+(type.id==="membership_records"?"Membership documentation is always restricted to authorized school personnel.":"Review-eligible documents remain private to the chapter until a liaison submits a revision.")+'</p>';
 }
 async function openDetail(id){
  const t=run;detail=null;open("Document details",empty("Loading authorized revision…"),btn("Close","close"));
  const mt=modalRun;
  try{
   const d=await query("detail",{documentId:id});
   if(!current(t)||modalRun!==mt)return;
   detail=d;renderDetail();
   if(d.document.notificationVersion)noticeCall({appointmentId:state.appointment.id,action:"markRead",payload:{kind:"document",id,seenVersion:d.document.notificationVersion}}).catch(()=>{});
  }catch(e){if(current(t)&&modalRun===mt)open("Document unavailable",'<p class="directory-error">'+esc(error(e))+'</p>',btn("Close","close"));}
 }
 function renderDetail(){
  if(!detail)return;
  const d=detail.document,actions=d.actions||{};
  let body='<div class="directory-detail-status">'+badge(d.status)+'<span>'+esc(typeLabel(d))+'</span></div>'+
   '<div class="document-detail-link">'+link(d.url)+'<p>'+esc(d.chapterName)+' · Revision '+esc(d.revision)+' · '+esc(shareLabel(d.visibility))+'</p></div>'+
   '<div class="profile-grid directory-detail-grid"><div class="profile-field"><small>Document or meeting date</small><strong>'+esc(d.documentDate||"Not recorded")+'</strong></div><div class="profile-field"><small>Revision created</small><strong>'+esc(dateTime(d.revisionCreatedAt))+'</strong></div>'+(d.submittedAt?'<div class="profile-field"><small>Submitted</small><strong>'+esc(dateTime(d.submittedAt))+'</strong></div>':"")+(d.reviewedAt?'<div class="profile-field"><small>Reviewed</small><strong>'+esc(dateTime(d.reviewedAt))+'</strong></div>':"")+'</div>';
  if(d.note)body+='<div class="directory-section"><h3>Document notes</h3><p class="document-note-text">'+esc(d.note)+'</p></div>';
  if(d.reviewNote)body+='<div class="directory-section"><h3>Review feedback</h3><p class="document-note-text">'+esc(d.reviewNote)+'</p></div>';
  if(d.lastSubmittedRevision&&d.lastSubmittedRevision!==d.revision)body+='<div class="directory-note">Last submitted revision: '+esc(d.lastSubmittedRevision)+' · '+esc(statusLabel(d.lastReviewStatus))+(d.lastReviewNote?'<p class="document-note-text">'+esc(d.lastReviewNote)+'</p>':"")+'</div>';
  const controls=(actions.changeVisibility?btn("Change sharing","changeVisibility"):"")+(actions.revise?btn("New revision","revise"):"")+(actions.submit?btn("Submit for review","submit","primary"):"")+(actions.review?btn("Mark reviewed","reviewed","primary")+btn("Request corrections","corrections"):"")+(actions.withdraw?btn("Withdraw submission","withdraw"):"")+(actions.archive?btn("Archive record","archive"):"")+(actions.restore?btn("Restore record","restore"):"");
  if(controls)body+='<div class="directory-detail-actions">'+controls+'</div>';
  body+='<div class="directory-section"><h3>Revision history</h3><div class="document-history">'+[...detail.revisions].reverse().map(r=>'<article class="document-history-row"><div><strong>Revision '+esc(r.number)+'</strong><small>'+esc(r.title)+'</small><small>'+esc(dateTime(r.createdAt))+'</small></div><div class="document-history-actions">'+badge(r.submitted?(r.reviewStatus||"submitted"):"draft")+link(r.url,"Open revision")+'</div>'+(r.note?'<p class="document-note-text">'+esc(r.note)+'</p>':"")+(r.reviewNote?'<p class="document-note-text"><strong>Review: </strong>'+esc(r.reviewNote)+'</p>':"")+'</article>').join("")+'</div>'+(detail.nextCursor?btn("Load more history","more-history"):"")+'</div>';
  body+='<p class="people-privacy-note">Each revision preserves its submitted link and metadata; a live Google Doc may still change at its provider. Use versioned copies or links when an immutable external record is needed.</p>';
  open(d.title,body,btn("Close","close"));
 }
 async function moreHistory(){
  if(!detail?.nextCursor||modal?.loading)return;
  const d=detail,t=run,mt=modalRun;
  modal={loading:true};
  try{
   const result=await query("detail",{documentId:d.document.id,cursor:d.nextCursor});
   if(!current(t)||modalRun!==mt)return;
   detail={...result,revisions:[...d.revisions,...result.revisions]};renderDetail();
  }catch(e){if(current(t)&&modalRun===mt){renderDetail();const p=document.createElement("p");p.className="directory-error";p.textContent=error(e);dialog.querySelector(".directory-dialog-body").prepend(p);}}
 }
 function actionForm(action){
  if(!detail)return;
  const r=detail.document,base={documentId:r.id,expectedVersion:r.version};
  if(action==="changeVisibility"&&r.actions.changeVisibility){
   form("Change sharing scope",'<p>This draft has never been submitted. Changing its sharing scope does not share the link until you explicitly submit it for review.</p>'+select("Sharing scope","visibility",[["local_only","Chapter only"],["reviewable","Eligible for district & Network review"]],r.visibility),"changeVisibility",v=>({...base,visibility:v.visibility}),"Save sharing scope");
  }else if(action==="revise"&&r.actions.revise){
   form("Create a new revision",'<div class="directory-note">A new draft preserves the previous revision. It is not automatically shared with reviewers.</div>'+recordsFields(r),"revise",v=>({...base,fields:{title:v.title,url:v.url,documentDate:v.documentDate,note:v.note}}),"Save revision");
  }else if(action==="submit"&&r.actions.submit){
   form("Submit for review",'<p>Share revision '+esc(r.revision)+' of <strong>'+esc(r.title)+'</strong> with the chapter’s District Representative and authorized Network leadership.</p><label class="document-confirm"><input type="checkbox" name="confirm" required> This document and its notes are appropriate for review, contain no private student records or unnecessary identifying information, and its provider permissions are restricted to authorized reviewers.</label><p class="people-privacy-note">No voting, renewal, or recurring report is triggered. A reviewer can acknowledge the document or request corrections.</p>',"submit",v=>({...base,confirmShare:v.confirm==="on"}),"Submit revision");
  }else if(["reviewed","corrections"].includes(action)&&r.actions.review){
   const decision=action==="reviewed"?"reviewed":"changes_requested";
   form(action==="reviewed"?"Mark as reviewed":"Request corrections",'<p>Review revision '+esc(r.revision)+' of <strong>'+esc(r.title)+'</strong>. '+(action==="reviewed"?"This records an acknowledgment, not formal approval.":"Tell the chapter what to correct before submitting a new revision.")+'</p>'+textarea("Review feedback","note","",decision==="changes_requested"),"review",v=>({...base,revision:r.revision,decision,note:v.note}),action==="reviewed"?"Mark reviewed":"Send correction request");
  }else if(["withdraw","archive","restore"].includes(action)&&r.actions[action]){
   const labels={withdraw:["Withdraw submission","Remove this revision from the review queue? The shared revision remains in the submission history.","Withdraw"],archive:["Archive document","Retain this record and its revision history, but remove it from the current-records view.","Archive"],restore:["Restore document","Return this archived record to its previous status.","Restore"]};
   const [title,desc,submit]=labels[action];
   form(title,"<p>"+esc(desc)+"</p>",action,()=>base,submit);
  }
 }
 async function save(f){
  const ctx=modal,t=run,mt=modalRun;
  if(!ctx||ctx.loading||ctx.appointmentId!==activeAppointment()?.id||!ctx.build)return;
  const err=f.querySelector(".directory-form-error"),button=dialog.querySelector('button[type="submit"]');
  let payload;try{payload=ctx.build(Object.fromEntries(new FormData(f)));}catch(e){err.textContent=e.message;err.hidden=false;return;}
  ctx.loading=true;button.disabled=true;button.textContent="Saving…";err.hidden=true;
  try{
   const result=(await writeCall({appointmentId:ctx.appointmentId,action:ctx.action,payload})).data;
   if(!current(t)||modalRun!==mt)return;
   close();state.notice={create:"Document draft saved.",revise:"New draft revision saved.",submit:"Revision submitted for review.",review:payload.decision==="reviewed"?"Review recorded.":"Correction request recorded.",withdraw:"Submission withdrawn.",archive:"Document archived.",restore:"Document restored.",changeVisibility:"Sharing scope updated."}[ctx.action]||"Saved.";
   await load(false);
   if(current(t)&&state.notice&&result.id&&state.tab==="records"&&ctx.action!=="archive")openDetail(result.id);
  }catch(e){if(current(t)&&modalRun===mt){err.textContent=error(e);err.hidden=false;}}
  finally{if(current(t)&&modalRun===mt){ctx.loading=false;button.disabled=false;button.textContent=ctx.submit;}}
 }
 async function handle(action,id){
  if(action==="close"){close();return;}
  if(!state)return;
  const s=state;
  if(action==="refresh"){if(s.loading)return;s.notice="";await load(false,{choices:reviewer(s.appointment)&&s.tab==="records"});return;}
  if(action==="more"){await load(true);return;}
  if(action==="more-chapters"&&s.chapterCursor&&!s.loading){
   const t=run;s.loading=true;render();try{await loadChoices(true,t);}catch(e){if(current(t))s.error=error(e);}finally{if(current(t)){s.loading=false;render();}}return;
  }
  if(action==="tab"&&reviewer(s.appointment)&&["queue","records"].includes(id)&&s.tab!==id){
   run++;close();s.tab=id;s.rows=[];s.chapter=null;s.cursor=null;s.loading=false;s.search="";s.category="all";s.status="current";s.notice="";await load(false,{choices:id==="records"});return;
  }
  if(action==="create"&&!s.loading){createForm();return;}
  if(action==="detail"&&s.rows.some(r=>r.id===id)){openDetail(id);return;}
  if(action==="more-history"){moreHistory();return;}
  actionForm(action);
 }
 const clicked=e=>{const b=e.target.closest("[data-document-action]");if(b)handle(b.dataset.documentAction,b.dataset.id);};
 container.addEventListener("click",clicked);dialog.addEventListener("click",clicked);
 container.addEventListener("change",async e=>{
  if(!state)return;
  const s=state,id=e.target.id;
  if(id==="document-chapter"){
   run++;close();s.chapterId=e.target.value||null;s.chapter=null;s.loading=false;s.search="";s.notice="";s.category="all";s.status="current";await load();
  }else if(id==="document-category-filter"){s.category=e.target.value;render();}
  else if(id==="document-status-filter"){s.status=e.target.value;render();}
 });
 container.addEventListener("input",e=>{if(e.target.id!=="document-search"||!state)return;const pos=e.target.selectionStart;state.search=e.target.value;render();const el=container.querySelector("#document-search");if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch{}}});
 dialog.addEventListener("change",e=>{
  if(e.target.name==="category"&&modal?.action==="create")classification(state.createOptions.find(c=>c.id===e.target.value));
 });
 dialog.addEventListener("submit",e=>{if(e.target.id==="document-form"){e.preventDefault();save(e.target);}});
 dialog.addEventListener("cancel",()=>{modalRun++;modal=null;detail=null;});
 return {show,cancel};
}

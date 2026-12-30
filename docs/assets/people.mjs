import { app,auth } from "./firebase.mjs";
import { getFunctions,httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import { sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { roleTitle } from "./appointments.mjs";

const functions=getFunctions(app,"us-central1");
const queryPeople=httpsCallable(functions,"networkPeople");
const managePeople=httpsCallable(functions,"networkManagePeople");
const queryDirectory=httpsCallable(functions,"networkDirectory");
const COM={community_outreach:"Community Outreach",international_affairs:"International Affairs",finance_development:"Finance & Development",membership_engagement:"Membership & Engagement"};
const INVITERS=["executive_admin","chapter_operations_director","district_representative","faculty_representative","student_representative","deputy_student_representative","membership_engagement_officer"];
export const canViewInvitations=a=>!!a&&INVITERS.includes(a.role);
const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const labelRole=r=>roleTitle({role:r});
const button=(label,action,cls="secondary",id="")=>'<button type="button" class="'+cls+'" data-people-action="'+esc(action)+'"'+(id?' data-id="'+esc(id)+'"':"")+'>'+esc(label)+'</button>';
const fields=(...items)=>'<div class="directory-form-grid">'+items.join("")+'</div>';
function input(label,name,value="",type="text",max=140,required=true){
 return '<label class="directory-field"><span>'+esc(label)+(required?" *":"")+'</span><input name="'+esc(name)+'" value="'+esc(value)+'" type="'+type+'" maxlength="'+max+'" '+(required?"required":"")+'></label>';
}
function select(label,name,options,value=""){
 return '<label class="directory-field"><span>'+esc(label)+'</span><select name="'+esc(name)+'">'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(value===v?"selected":"")+'>'+esc(l)+'</option>').join("")+'</select></label>';
}
const grade=v=>select("Grade (optional)","grade",[["","Not recorded"],["9","9"],["10","10"],["11","11"],["12","12"]],v||"");
const committeeChecks=values=>'<fieldset class="people-checks"><legend>Committee memberships</legend>'+Object.entries(COM).map(([key,name])=>'<label><input type="checkbox" name="committee" value="'+key+'" '+((values||[]).includes(key)?"checked":"")+'> '+esc(name)+'</label>').join("")+'</fieldset>';
const statusText=s=>({active:"Active",departed:"Departed",graduated:"Graduated",not_requested:"Setup email not requested",prepared:"Setup email prepared",reset_requested:"Reset email requested",reset_failed:"Email request failed",existing_account:"Existing account"}[s]||s);
const status=s=>'<span class="directory-badge '+(s==="active"||s==="reset_requested"?"active":s==="departed"||s==="graduated"?"inactive":"planning")+'">'+esc(statusText(s))+'</span>';
function errorMessage(e){const code=String(e?.code||"");if(["functions/permission-denied","functions/invalid-argument","functions/failed-precondition","functions/not-found","functions/aborted","functions/resource-exhausted","functions/unauthenticated"].includes(code)&&e.message?.length<400)return e.message;if(code.startsWith("auth/"))return "Firebase could not request a setup email. Try again later.";return "The Network people service is unavailable or not deployed yet.";}
function table(headers,rows){return '<div class="directory-table-wrap"><table class="directory-table"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join("")+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';}
const empty=t=>'<div class="directory-empty">'+esc(t)+'</div>';
const search=(placeholder,value)=>'<label class="directory-search"><span>Search loaded records</span><input type="search" id="people-search" placeholder="'+esc(placeholder)+'" value="'+esc(value)+'"></label>';
const formValues=f=>Object.fromEntries(new FormData(f).entries());
const inviteLabels={chapter_operations_director:"Director of Chapter Operations",district_representative:"District Representative",member:"Chapter Member"};
export function createPeopleController({container,dialog,activeAppointment,navigate}){
 let state=null,run=0,modalVersion=0,modalContext=null;
 const current=t=>!!state&&run===t&&activeAppointment()?.id===state.appointment.id;
 function close(){modalVersion++;modalContext=null;if(dialog.open)dialog.close();}
 function cancel(){run++;state=null;close();}
 function showModal(title,content,footer="",context=null){
  modalVersion++;modalContext=context;
  dialog.innerHTML='<div class="directory-dialog-head"><div><div class="directory-eyebrow">LUMEN NETWORK</div><h2>'+esc(title)+'</h2></div><button type="button" class="directory-close" data-people-action="close" aria-label="Close">×</button></div><div class="directory-dialog-body">'+content+'</div>'+(footer?'<div class="directory-dialog-footer">'+footer+'</div>':"");
  if(!dialog.open)dialog.showModal();
 }
 function form(title,content,action,build,submit="Save changes"){
  showModal(title,'<form id="people-form" class="directory-form">'+content+'<p class="directory-form-error" role="alert" hidden></p></form>',button("Cancel","close")+'<button type="submit" form="people-form" class="primary">'+esc(submit)+'</button>',{action,build,appointmentId:state.appointment.id,loading:false});
 }
 function header(title,desc,actions=""){return '<div class="crumb">Network / '+esc(title)+'</div><div class="directory-page-head"><div><h1 class="page-title">'+esc(title)+'</h1><p class="directory-subtitle">'+esc(desc)+'</p></div><div class="directory-toolbar-actions">'+actions+'</div></div>';}
 function render(){
  if(!state)return;
  const s=state;
  let html=header(s.page==="invitations"?"Invitations":"People & leadership",s.page==="invitations"?"Provision accounts, assign scoped appointments, and request password-setup emails.":"Leadership positions, standing committees, and the chapter membership register.",button("Refresh","refresh"));
  if(s.notice)html+='<p class="directory-notice" role="status">'+esc(s.notice)+'</p>';
  if(s.error)html+='<p class="directory-error" role="alert">'+esc(s.error)+'</p>';
  if(s.loading&&!s.chapter&&!s.invData){container.innerHTML=html+empty("Loading authorized data…");return;}
  if(s.page==="invitations"){
   if(s.invData?.directorPosition){
    const d=s.invData.directorPosition;
    html+='<section class="panel people-director"><h3>Director of Chapter Operations</h3><div class="appointment-row"><div><strong>'+esc(d.displayName||"Vacant")+'</strong><small>Network-wide appointment</small></div><div class="people-actions">'+button(d.assigned?"Replace director":"Invite director","invite-director","primary")+(d.assigned?button("Release","release-director"):"")+'</div></div></section>';
   }
   html+='<div class="directory-note">Invite District Representatives from their district profile. Invite school representatives, officers, or optional member accounts from the chapter People & leadership workspace. No public signup grants Network permissions.</div>';
   const list=(s.invData?.items||[]).filter(x=>!s.search||[x.email,x.displayName,x.scopeLabel,labelRole(x.role)].join(" ").toLowerCase().includes(s.search.toLowerCase()));
   html+='<div class="directory-listbar">'+search("Name, email or assignment",s.search)+'</div>';
   html+=list.length?table(["Invitee","Appointment","Setup status","Actions"],list.map(x=>['<strong>'+esc(x.displayName)+'</strong><small>'+esc(x.email)+'</small>',esc(labelRole(x.role))+'<small>'+esc(x.scopeLabel)+'</small>',status(x.dispatchStatus),x.setupRequired?button("Request setup email","dispatch","secondary",x.id):"—"])):empty("No matching invitations.");
   if(s.invData?.nextCursor)html+='<div class="directory-load">'+button("Load more","more-invites")+'</div>';
   container.innerHTML=html;return;
  }
  if(s.choices?.length){
   html+='<div class="people-chapter-picker"><label for="people-chapter">Chapter workspace</label><select id="people-chapter" '+(s.loading?'disabled':'')+'>'+s.choices.map(c=>'<option value="'+esc(c.id)+'" '+(c.id===s.chapterId?"selected":"")+'>'+esc(c.name)+'</option>').join("")+'</select></div>';
  }else if(!s.choices?.length){container.innerHTML=html+empty("No chapters are assigned to this workspace.");return;}
  if(!s.chapter){container.innerHTML=html+empty("Loading chapter details…");return;}
  const c=s.chapter;
  html+='<div class="people-summary"><div><span class="eyebrow">CHAPTER WORKSPACE</span><h2>'+esc(c.chapter.name)+'</h2></div><div><strong>'+c.activeCount+'</strong><small>Active members</small></div></div>';
  html+='<div class="directory-tabs">'+["Leadership","Committees","Membership"].map(t=>'<button type="button" class="'+(s.tab===t.toLowerCase()?"selected":"")+'" data-people-action="tab" data-id="'+t.toLowerCase()+'">'+t+'</button>').join("")+'</div>';
  if(s.tab==="leadership"){
   html+=table(["Position","Appointed person","Actions"],c.positions.map(p=>[esc(p.label),p.assigned?'<strong>'+esc(p.displayName||"Assigned")+'</strong>':status("vacant"),'<div class="people-actions">'+(p.canAssign?button(p.assigned?"Replace":"Invite","invite-position","secondary",p.role):"")+(p.canRelease&&p.assigned?button("Release","release-position","secondary",p.role):"")+'</div>']));
  }else if(s.tab==="committees"){
   html+='<div class="people-committee-grid">'+c.committees.map(m=>'<div class="module-card"><h3>'+esc(m.label)+'</h3><p>'+esc(c.positions.find(p=>p.role===m.key+"_officer")?.displayName||"Officer unassigned")+'</p><strong class="people-committee-count">'+m.count+'</strong><small class="muted">Active committee members</small></div>').join("")+'</div>';
  }else{
   if(c.rosterMode==="aggregate"){html+=empty("Aggregate membership is visible. Individual student registers are restricted to authorized local chapter personnel.");}
   else{
    const list=s.members.filter(m=>!s.search||[m.name,m.grade,...m.committees.map(k=>COM[k])].join(" ").toLowerCase().includes(s.search.toLowerCase()));
    html+='<div class="directory-listbar">'+search("Name, grade, committee",s.search)+'<div class="people-actions">'+(c.canManageMembers?button("Register member","new-member","primary")+button("Bulk register","bulk-members"):"")+'</div></div>';
    html+=list.length?table(["Member","Grade","Committees","Status","Actions"],list.map(m=>['<strong>'+esc(m.name)+'</strong>'+(m.hasAccount?'<small>Account linked</small>':""),esc(m.grade||"—"),esc(m.committees.map(k=>COM[k]).join(", ")||"Unassigned"),status(m.status),'<div class="people-actions">'+(c.canManageMembers?button("Edit","edit-member","secondary",m.id):"")+(c.canInviteMember&&m.status==="active"&&!m.hasAccount?button("Invite account","invite-member","secondary",m.id):"")+(c.canManageMembers&&m.hasAccount?button("Release account","release-member","secondary",m.id):"")+'</div>'])):empty("No membership records match this view.");
    if(s.memberCursor)html+='<div class="directory-load">'+button("Load more","more-members")+'</div>';
    html+='<p class="people-privacy-note">Accounts are optional. Membership is not conditional on financial contributions, elections, or service-hour quotas.</p>';
   }
  }
  container.innerHTML=html;
 }
 async function read(action,payload){return (await queryPeople({appointmentId:state.appointment.id,action,payload})).data;}
 async function loadChoices(token){
  const a=state.appointment,rows=[];let cursor=null,pages=0;
  do{
   if(!current(token))return;
   const result=(await queryDirectory({appointmentId:a.id,kind:"chapters",...(cursor?{cursor}:{})})).data;
   rows.push(...result.items);cursor=result.nextCursor||null;pages++;
   if(pages>=20&&cursor)throw new Error("Directory selection limit exceeded");
  }while(cursor);
  if(!current(token))return;
  state.choices=rows;
  if(!rows.some(c=>c.id===state.chapterId))state.chapterId=rows[0]?.id||null;
 }
 async function loadChapter(token){
  if(!state.chapterId)return;
  const chapterId=state.chapterId;
  const c=await read("chapter",{chapterId});
  if(!current(token)||state.chapterId!==chapterId)return;
  state.chapter=c;state.members=[];state.memberCursor=null;
  if(state.tab==="membership"&&c.rosterMode!=="aggregate")await loadMembers(false,token);
 }
 async function loadMembers(append=false,token=run){
  const chapterId=state.chapterId,cursor=append?state.memberCursor:null;
  const result=await read("members",{chapterId,...(cursor?{cursor}:{})});
  if(!current(token)||state.chapterId!==chapterId)return;
  state.members=append?[...state.members,...result.items]:result.items;state.memberCursor=result.nextCursor;
 }
 async function loadInvites(append=false,token=run){
  const cursor=append?state.invData?.nextCursor:null;
  const result=await read("invitations",cursor?{cursor}:{});
  if(!current(token))return;
  if(append&&state.invData)result.items=[...state.invData.items,...result.items];
  state.invData=result;
 }
 async function load(){
  if(!state||state.loading)return;
  const token=run;state.loading=true;state.error="";render();
  try{
   if(state.page==="invitations"){await loadInvites(false,token);}
   else{await loadChoices(token);if(current(token))await loadChapter(token);}
  }catch(e){if(current(token))state.error=errorMessage(e);}
  finally{if(current(token)){state.loading=false;render();}}
 }
 async function show(page,appointment,context={}){
  cancel();if(!appointment)return;
  state={page,appointment,choices:[],chapterId:context?.chapterId||null,chapter:null,tab:context?.tab||"leadership",members:[],memberCursor:null,invData:null,search:"",notice:context?.notice||"",loading:false,error:""};
  const token=run;await load();
  if(current(token)&&page==="invitations"&&context?.target&&canViewInvitations(appointment))inviteForm(context.target);
 }
 function inviteForm(target){
  const title=inviteLabels[target.role]||labelRole(target.role);
  form("Invite & appoint",'<div class="directory-note"><strong>'+esc(title)+'</strong> · '+esc(target.label)+'<br>Assign an existing account or provision a new account. Replacing a filled position revokes only its previous appointment.</div>'+input("Name","displayName",target.name||"")+input("Email address","email","","email",254)+'<p class="people-privacy-note">The recipient will use either their existing password or a password setup email. Email verification remains required. No password is shown to the inviter.</p>',"invite",v=>({role:target.role,scopeId:target.scopeId,expectedVersion:target.version,displayName:v.displayName,email:v.email,...(target.memberId?{memberId:target.memberId}:{})}),"Create invitation");
 }
 function releaseForm(target){
  form("Release appointment",'<p>Release the <strong>'+esc(inviteLabels[target.role]||labelRole(target.role))+'</strong> appointment for '+esc(target.label)+'? Other roles and the person’s account will remain intact.</p>',"releasePosition",()=>({role:target.role,scopeId:target.scopeId,expectedVersion:target.version,...(target.memberId?{memberId:target.memberId}:{})}),"Release");
 }
 function memberForm(m=null){
  form(m?"Edit membership":"Register member",input("Member name","name",m?.name||"")+grade(m?.grade)+committeeChecks(m?.committees)+(m?select("Membership status","status",[["active","Active"],["departed","Departed"],["graduated","Graduated"]],m.status):'<div class="directory-note">This adds a register record only; no account or payment is required.</div>'),m?"editMember":"createMembers",(v,f)=>{const fields={name:v.name,grade:v.grade,committees:new FormData(f).getAll("committee"),status:m?v.status:"active"};return m?{chapterId:state.chapterId,memberId:m.id,expectedVersion:m.version,fields}:{chapterId:state.chapterId,members:[fields]}} ,m?"Save membership":"Register member");
 }
 function bulkForm(){
  form("Bulk register members",'<div class="directory-note">Paste up to 50 lines, one member per line. Each line can contain a name, optionally followed by a tab and grade (9–12). No email is required.</div><label class="directory-field"><span>Member names and optional grades *</span><textarea name="rows" rows="8" required placeholder="Avery Example&#9;10"></textarea></label>'+committeeChecks([]),"createMembers",(v,f)=>{
   const rows=v.rows.split(/\r?\n/).filter(x=>x.trim()).map(x=>{const [name,grade="",...extra]=x.split("\t");if(extra.length)throw new Error("Each line must contain a name and optional grade separated by one tab.");return {name:name.trim(),grade:grade.trim(),committees:new FormData(f).getAll("committee"),status:"active"};});
   if(!rows.length||rows.length>50)throw new Error("Enter between 1 and 50 member rows.");
   return {chapterId:state.chapterId,members:rows};
  },"Register members");
 }
 async function save(f){
  const ctx=modalContext;if(!ctx||ctx.loading||ctx.appointmentId!==activeAppointment()?.id)return;
  const token=run,submit=dialog.querySelector('button[type="submit"]'),err=f.querySelector(".directory-form-error");
  let payload;try{payload=ctx.build(formValues(f),f);}catch(e){err.textContent=e.message;err.hidden=false;return;}
  ctx.loading=true;submit.disabled=true;submit.textContent="Saving…";err.hidden=true;
  try{
   const result=(await managePeople({appointmentId:ctx.appointmentId,action:ctx.action,payload})).data;
   if(!current(token)||modalContext!==ctx)return;
   close();
   if(ctx.action==="invite"){
    navigate("invitations",{notice:result.setupRequired?"Invitation created. Use Request setup email to deliver the password setup request.":"Appointment assigned to an existing account. No setup email is required."});return;
   }
   state.notice=ctx.action==="createMembers"?result.count+" member record(s) registered.":"Changes saved.";
   if(state.page==="invitations")await loadInvites();else await loadChapter(run);
   if(current(token))render();
  }catch(e){if(current(token)&&modalContext===ctx){err.textContent=errorMessage(e);err.hidden=false;}}
  finally{if(current(token)&&modalContext===ctx){ctx.loading=false;submit.disabled=false;submit.textContent="Save changes";}}
 }
 async function dispatch(id){
  const token=run,aid=state.appointment.id;
  const row=state.invData?.items.find(x=>x.id===id);
  if(!row?.setupRequired||state.loading)return;
  state.loading=true;state.notice="Requesting setup email…";render();
  try{
   const prep=(await managePeople({appointmentId:aid,action:"prepareEmail",payload:{invitationId:id}})).data;
   if(!current(token))return;
   let result="requested",failure=null;
   try{await sendPasswordResetEmail(auth,prep.email);}catch(e){result="failed";failure=e;}
   await managePeople({appointmentId:aid,action:"reportEmail",payload:{invitationId:id,attemptId:prep.attemptId,result}});
   if(!current(token))return;
   state.notice=failure?"The setup email request failed; you can retry after one minute.":"Password setup email requested through Firebase. Delivery is not independently verified.";
   await loadInvites(false,token);
  }catch(e){if(current(token)){state.error=errorMessage(e);state.notice="";}}
  finally{if(current(token)){state.loading=false;render();}}
 }
 async function handle(action,id){
  if(action==="close"){close();return;}
  if(!state)return;
  if(action==="refresh"){state.notice="";await load();return;}
  if(action==="more-invites"||action==="more-members"){if(state.loading)return;const token=run;state.loading=true;try{action==="more-invites"?await loadInvites(true,token):await loadMembers(true,token);}catch(e){if(current(token))state.error=errorMessage(e);}finally{if(current(token)){state.loading=false;render();}}return;}
  if(action==="dispatch"){await dispatch(id);return;}
  if(action==="invite-director"&&state.invData?.directorPosition){const d=state.invData.directorPosition;inviteForm({role:"chapter_operations_director",scopeId:"network",version:d.version,label:"Lumen Network"});return;}
  if(action==="release-director"&&state.invData?.directorPosition){const d=state.invData.directorPosition;releaseForm({role:"chapter_operations_director",scopeId:"network",version:d.version,label:"Lumen Network"});return;}
  const c=state.chapter;
  if(!c)return;
  if(action==="tab"){
   if(!["leadership","committees","membership"].includes(id))return;
   state.tab=id;state.search="";state.error="";
   if(id==="membership"&&c.rosterMode!=="aggregate"){const token=run;try{await loadMembers(false,token);}catch(e){if(current(token))state.error=errorMessage(e);}}
   if(state)render();return;
  }
  if(action==="invite-position"||action==="release-position"){
   const p=c.positions.find(x=>x.role===id);if(!p)return;
   const target={role:p.role,scopeId:state.chapterId,version:p.version,label:c.chapter.name};
   if(action==="invite-position"&&p.canAssign)inviteForm(target);
   if(action==="release-position"&&p.canRelease)releaseForm(target);
   return;
  }
  if(action==="new-member"&&c.canManageMembers){memberForm();return;}
  if(action==="bulk-members"&&c.canManageMembers){bulkForm();return;}
  const m=state.members.find(x=>x.id===id);
  if(!m)return;
  if(action==="edit-member"&&c.canManageMembers)memberForm(m);
  if(action==="invite-member"&&c.canInviteMember&&!m.hasAccount)inviteForm({role:"member",scopeId:state.chapterId,memberId:m.id,version:m.version,label:c.chapter.name,name:m.name});
  if(action==="release-member"&&c.canManageMembers&&m.hasAccount)releaseForm({role:"member",scopeId:state.chapterId,memberId:m.id,version:m.version,label:c.chapter.name});
 }
 container.addEventListener("click",e=>{const b=e.target.closest("[data-people-action]");if(b)handle(b.dataset.peopleAction,b.dataset.id);});
 container.addEventListener("change",async e=>{if(e.target.id!=="people-chapter"||!state)return;const token=++run;state.chapterId=e.target.value;state.loading=false;state.chapter=null;state.members=[];state.search="";state.error="";state.notice="";render();try{await loadChapter(token);}catch(err){if(current(token))state.error=errorMessage(err);}finally{if(current(token))render();}});
 container.addEventListener("input",e=>{if(e.target.id!=="people-search"||!state)return;const pos=e.target.selectionStart;state.search=e.target.value;render();const next=container.querySelector("#people-search");if(next){next.focus();try{next.setSelectionRange(pos,pos);}catch{}}});
 dialog.addEventListener("click",e=>{const b=e.target.closest("[data-people-action]");if(b)handle(b.dataset.peopleAction,b.dataset.id);});
 dialog.addEventListener("submit",e=>{if(e.target.id==="people-form"){e.preventDefault();save(e.target);}});
 dialog.addEventListener("cancel",()=>{modalVersion++;modalContext=null;});
 return {show,cancel};
}

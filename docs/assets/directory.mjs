import { app } from "./firebase.mjs";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js";
import { canConfigureDistricts } from "./appointments.mjs";

const functions=getFunctions(app,"us-central1");
const callList=httpsCallable(functions,"networkDirectory");
const callManage=httpsCallable(functions,"networkManageDirectory");
const escape=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const D_TYPES={geographical:"Geographical",school_system:"School system",virtual:"Virtual",special_assignment:"Special assignment"};
const D_STATUS={planning:"Planning",active:"Active",inactive:"Inactive",archived:"Archived"};
const C_STATUS={establishing:"Establishing",active:"Active",inactive:"Inactive",archived:"Archived"};
const textStatus=(item,map)=>map[item.status]||"Unknown";
const btn=(label,action,style="secondary",extra="")=>'<button type="button" class="'+style+'" data-directory-action="'+escape(action)+'" '+extra+'>'+escape(label)+'</button>';
const field=(title,value)=>'<div class="profile-field"><small>'+escape(title)+'</small><strong>'+escape(value||"—")+'</strong></div>';
const stateBadge=(item,kind)=>'<span class="directory-badge '+escape(item.status)+'">'+escape(textStatus(item,kind==="districts"?D_STATUS:C_STATUS))+'</span>';
const location=x=>[x.city,x.region,x.country].filter(Boolean).join(", ");
function errorMessage(error){
 const code=String(error?.code||"");
 if(["functions/not-found","functions/failed-precondition","functions/invalid-argument","functions/aborted","functions/permission-denied","functions/unauthenticated"].includes(code) && typeof error.message==="string"&&error.message.length<350)return error.message;
 if(code==="functions/unavailable"||code==="functions/internal"||code==="functions/deadline-exceeded")return "The Network backend is not available yet. This release requires the final Firebase Functions deployment.";
 return "Unable to complete this operation. Please try again.";
}
function input(label,name,value="",required=true,max=140,type="text",placeholder=""){
 return '<label class="directory-field" for="directory-'+name+'"><span>'+escape(label)+(required?" *":"")+'</span><input id="directory-'+name+'" name="'+name+'" type="'+type+'" value="'+escape(value)+'" maxlength="'+max+'" '+(required?"required":"")+' placeholder="'+escape(placeholder)+'"></label>';
}
function select(label,name,items,value="",required=true){
 return '<label class="directory-field" for="directory-'+name+'"><span>'+escape(label)+(required?" *":"")+'</span><select id="directory-'+name+'" name="'+name+'" '+(required?"required":"")+'>'+items.map(([v,n])=>'<option value="'+escape(v)+'" '+(v===value?"selected":"")+'>'+escape(n)+'</option>').join("")+'</select></label>';
}
function textarea(label,name,value="",limit=500){
 return '<label class="directory-field" for="directory-'+name+'"><span>'+escape(label)+' *</span><textarea id="directory-'+name+'" name="'+name+'" required maxlength="'+limit+'" rows="3">'+escape(value)+'</textarea></label>';
}
const fieldsGrid=(...x)=>'<div class="directory-form-grid">'+x.join("")+'</div>';
function formData(form){return Object.fromEntries(new FormData(form).entries());}

export function createDirectoryController({container,dialog,activeAppointment,navigate}){
 let run=0,modalSerial=0,state=null,dialogContext=null;
 function current(token){return state&&token===run&&activeAppointment()?.id===state.appointment.id}
 function closeDialog(){modalSerial++;dialogContext=null;if(dialog.open)dialog.close();}
 function cancel(){run++;state=null;closeDialog();}
 function openDialog(title,body,footer="",context=null){
  modalSerial++;dialogContext=context;
  dialog.innerHTML='<div class="directory-dialog-head"><div><div class="directory-eyebrow">LUMEN NETWORK</div><h2>'+escape(title)+'</h2></div><button class="directory-close" type="button" aria-label="Close dialog" data-directory-action="close">×</button></div><div class="directory-dialog-body">'+body+'</div>'+(footer?'<div class="directory-dialog-footer">'+footer+'</div>':"");
  if(!dialog.open)dialog.showModal();
 }
 function showForm(title,body,action,payloadBuilder){
  openDialog(title,'<form id="directory-form" class="directory-form">'+body+'<p class="directory-form-error" role="alert" hidden></p></form>',
   btn("Cancel","close")+'<button type="submit" class="primary" form="directory-form">Save changes</button>',{action,payloadBuilder,appointmentId:state.appointment.id,loading:false});
 }
 function header(){
  const s=state,isDistrict=s.kind==="districts",own=s.appointment.scopeType==="chapter";
  const title=isDistrict?"District management":own?"My chapter":"Chapter management";
  const subtitle=isDistrict?(s.manager?"Create and organize configurable districts and assign representatives.":"View your assigned district."):(own?"Your school chapter and district assignment.":"Manage school profiles and district assignments.");
  const action=s.manager?(isDistrict?btn("Create district","create-district","primary"):btn("Add chapter","create-chapter","primary")):"";
  return '<div class="crumb">Network / '+escape(isDistrict?"Districts":"Chapters")+'</div><div class="directory-page-head"><div><h1 class="page-title">'+escape(title)+'</h1><p class="directory-subtitle">'+escape(subtitle)+'</p></div><div class="directory-toolbar-actions">'+action+btn("Refresh","refresh")+'</div></div>';
 }
 function render(){
  if(!state)return;
  const s=state;
  let html=header();
  if(s.notice)html+='<div class="directory-notice" role="status">'+escape(s.notice)+'</div>';
  if(s.filterId)html+='<div class="directory-filter"><span>District: '+escape(s.filterLabel||s.filterId)+'</span>'+btn("Clear filter","clear-filter")+'</div>';
  const rows=s.rows.filter(item=>!s.search||[item.name,item.code,item.country,item.region,item.city,item.coverage,item.districtName,item.representativeName].filter(Boolean).join(" ").toLowerCase().includes(s.search.toLowerCase()));
  html+='<div class="directory-listbar"><label class="directory-search"><span>Search loaded records</span><input type="search" id="directory-search" value="'+escape(s.search)+'" placeholder="Search by name or location"></label><span class="directory-count">'+s.rows.length+' loaded'+(s.nextCursor?" · more available":"")+'</span></div>';
  if(s.error)html+='<p class="directory-error" role="alert">'+escape(s.error)+'</p>';
  if(s.loading&&!s.rows.length){
   html+='<div class="directory-empty"><div class="spinner" aria-hidden="true"></div>Loading authorized records…</div>';
  }else if(!rows.length){
   html+='<div class="directory-empty">'+escape(s.error?"No records loaded.":s.search?"No matching loaded records.":s.kind==="districts"?"No districts in this workspace yet.":"No chapters in this workspace yet.")+'</div>';
  }else{
   const isDistrict=s.kind==="districts";
   html+='<div class="directory-table-wrap"><table class="directory-table"><thead><tr><th>'+ (isDistrict?"District":"School chapter")+'</th><th>'+(isDistrict?"Region":"District")+'</th><th>'+(isDistrict?"Representative":"Location")+'</th><th>Status</th><th><span class="sr-only">Details</span></th></tr></thead><tbody>'+rows.map(x=>'<tr><td><button type="button" class="directory-name" data-directory-action="detail" data-id="'+escape(x.id)+'">'+escape(x.name)+'</button><small>'+escape(x.code)+'</small></td><td>'+escape(isDistrict?location(x):x.districtName)+'</td><td>'+escape(isDistrict?x.representativeName||"Unassigned":location(x))+'</td><td>'+stateBadge(x,s.kind)+'</td><td>'+btn("Open","detail","secondary",'data-id="'+escape(x.id)+'"')+'</td></tr>').join("")+'</tbody></table></div>';
  }
  if(s.nextCursor)html+='<div class="directory-load">'+(s.loading?'Loading…':btn("Load more","more"))+'</div>';
  container.innerHTML=html;
 }
 async function load(append=false){
  if(!state||state.loading)return;
  const token=run,s=state;
  s.loading=true;s.error="";
  render();
  try{
   const payload={appointmentId:s.appointment.id,kind:s.kind};
   if(append&&s.nextCursor)payload.cursor=s.nextCursor;
   if(s.kind==="chapters"&&s.filterId)payload.districtId=s.filterId;
   const result=(await callList(payload)).data;
   if(!current(token))return;
   if(!Array.isArray(result?.items))throw new Error("Invalid directory response");
   s.rows=append?[...s.rows,...result.items]:result.items;s.nextCursor=result.nextCursor||null;
  }catch(error){if(current(token))s.error=errorMessage(error);}
  finally{if(current(token)){s.loading=false;render();}}
 }
 function show(kind,appointment,filter={}){
  cancel();
  if(!appointment)return;
  state={kind,appointment,manager:canConfigureDistricts(appointment),rows:[],nextCursor:null,loading:false,error:"",notice:"",search:"",filterId:filter?.id||null,filterLabel:filter?.name||null};
  load();
 }
 const record=id=>state?.rows.find(x=>x.id===id);
 function districtDetails(x){
  const actions=state.manager?btn("Invite & assign DR","invite-dr","primary",'data-id="'+escape(x.id)+'"')+btn("Edit district","edit-district","secondary",'data-id="'+escape(x.id)+'"')+btn(x.representativeAssigned?"Change representative":"Assign representative","assign-rep","secondary",'data-id="'+escape(x.id)+'"')+(x.representativeAssigned?btn("Release representative","release-rep","secondary",'data-id="'+escape(x.id)+'"'):""):"";
  const canAdd=state.manager&&["active","planning"].includes(x.status);
  openDialog(x.name,'<div class="directory-detail-status">'+stateBadge(x,"districts")+'<span>'+escape(x.code)+'</span></div><div class="profile-grid directory-detail-grid">'+field("Country",x.country)+field("State / province",x.region)+field("Type",D_TYPES[x.type])+field("District Representative",x.representativeName||"Unassigned")+'</div><div class="directory-section"><h3>Coverage</h3><p>'+escape(x.coverage)+'</p></div><div class="directory-detail-actions">'+actions+'</div>',btn("View chapters","view-chapters","secondary",'data-id="'+escape(x.id)+'"')+(canAdd?btn("Add chapter here","new-chapter-in","primary",'data-id="'+escape(x.id)+'"'):""));
 }
 function chapterDetails(x){
  openDialog(x.name,'<div class="directory-detail-status">'+stateBadge(x,"chapters")+'<span>'+escape(x.code)+'</span></div><div class="profile-grid directory-detail-grid">'+field("Assigned district",x.districtName)+field("City",x.city)+field("State / province",x.region)+field("Country",x.country)+field("District Representative",x.representativeName||"Unassigned")+'</div><div class="directory-section"><h3>Chapter workspace</h3><p>Open the people and leadership workspace or browse authorized chapter document records.</p></div>',btn("People & leadership","chapter-people","secondary",'data-id="'+escape(x.id)+'"')+btn("Impact portfolio","chapter-impact","secondary",'data-id="'+escape(x.id)+'"')+(state.appointment.role!=="member"?btn("Documents","chapter-documents","secondary",'data-id="'+escape(x.id)+'"')+btn("Requests","chapter-actions","secondary",'data-id="'+escape(x.id)+'"'):"")+(state.manager?btn("Transfer chapter","transfer","secondary",'data-id="'+escape(x.id)+'"')+btn("Edit chapter","edit-chapter","primary",'data-id="'+escape(x.id)+'"'):btn("Close","close")));
 }
 function districtForm(x=null){
  const allowed=x?D_STATUS:{planning:"Planning",active:"Active"};
  showForm(x?"Edit district":"Create district",input("District name","name",x?.name||"")+fieldsGrid(input("Country","country",x?.country||"United States",true,100),input("State / province","region",x?.region||"",false,100))+textarea("Geographical coverage","coverage",x?.coverage||"")+fieldsGrid(select("District type","type",Object.entries(D_TYPES),x?.type||"geographical"),select("Status","status",Object.entries(allowed),x?.status||"planning"))+'<div class="directory-note">District identifiers are permanent. An archived district must first release its representative and transfer assigned chapters.</div>',
   x?"editDistrict":"createDistrict",v=>x?{districtId:x.id,expectedVersion:x.version,fields:v}:v);
 }
 async function eligibleDistricts(exclude=null){
  const items=[];let cursor=null,pages=0;const appointmentId=state.appointment.id,token=run,modal=modalSerial;
  do{
   if(!current(token)||modal!==modalSerial)throw new Error("Selection cancelled");
   const result=(await callList({appointmentId,kind:"districts",...(cursor?{cursor}:{})})).data;
   if(!Array.isArray(result?.items))throw new Error("Invalid directory response");
   items.push(...result.items);
   cursor=result.nextCursor||null;pages++;
   if(pages>=20&&cursor)throw new Error("Directory exceeds selection limit");
  }while(cursor);
  return items.filter(d=>d.id!==exclude&&["planning","active"].includes(d.status));
 }
 function chapterFields(x=null){
  return input("School name","name",x?.name||"",true,170)+fieldsGrid(input("City","city",x?.city||"",true,100),input("State / province","region",x?.region||"",false,100))+fieldsGrid(input("Country","country",x?.country||"United States",true,100),select("Status","status",Object.entries(x?C_STATUS:{establishing:"Establishing",active:"Active"}),x?.status||"establishing"));
 }
 async function createChapter(district=null){
  if(district){
   showForm("Establish chapter",'<div class="directory-note">Assigned district: <strong>'+escape(district.name)+'</strong></div>'+chapterFields(),"createChapter",v=>({districtId:district.id,fields:v}));
   return;
  }
  const token=run;
  openDialog("Establish chapter",'<div class="directory-empty">Loading eligible districts…</div>',btn("Cancel","close"));
  const mt=modalSerial;
  try {
   const ds=await eligibleDistricts();
   if(!current(token)||modalSerial!==mt)return;
   if(!ds.length){openDialog("Establish chapter",'<p>No planning or active districts are available. Create a district first.</p>',btn("Close","close"));return;}
   showForm("Establish chapter",select("Assigned district","districtId",ds.map(d=>[d.id,d.name]),ds[0].id)+chapterFields(),"createChapter",v=>{const {districtId,...fields}=v;return {districtId,fields};});
  }catch(error){if(current(token)&&modalSerial===mt)openDialog("Establish chapter",'<p class="directory-error">'+escape(errorMessage(error))+'</p><p>Alternatively, open a district and add a chapter directly.</p>',btn("Close","close"));}
 }
 async function transfer(x){
  const token=run;
  openDialog("Transfer "+x.name,'<div class="directory-empty">Loading eligible districts…</div>',btn("Cancel","close"));
  const mt=modalSerial;
  try{
   const ds=await eligibleDistricts(x.districtId);
   if(!current(token)||modalSerial!==mt)return;
   if(!ds.length){openDialog("Transfer chapter","<p>No other active or planning districts are available.</p>",btn("Close","close"));return;}
   showForm("Transfer chapter",'<div class="directory-note">The permanent chapter ID, records, and history will remain unchanged.</div>'+field("Current district",x.districtName)+select("Destination district","districtId",ds.map(d=>[d.id,d.name]),ds[0].id),"transferChapter",v=>({chapterId:x.id,expectedVersion:x.version,districtId:v.districtId}));
  }catch(error){if(current(token)&&modalSerial===mt)openDialog("Transfer chapter",'<p class="directory-error">'+escape(errorMessage(error))+'</p>',btn("Close","close"));}
 }
 function assign(x){
  showForm("Assign District Representative",'<div class="directory-note">This assigns the district to an existing, active Lumen Network account. The previous representative, if any, loses this district appointment.</div>'+input("Representative account email","email","",true,254,"email","name@example.com"),"assignRepresentative",v=>({districtId:x.id,expectedVersion:x.version,email:v.email}));
 }
 function release(x){
  showForm("Release District Representative",'<p>This removes the representative’s appointment for <strong>'+escape(x.name)+'</strong> without changing their other appointments or deleting the account.</p>',"assignRepresentative",()=>({districtId:x.id,expectedVersion:x.version,email:""}));
 }
 async function save(form){
  const ctx=dialogContext;
  if(!ctx||ctx.loading||!state?.manager||ctx.appointmentId!==activeAppointment()?.id)return;
  const payload=ctx.payloadBuilder(formData(form)), token=run;
  const submit=dialog.querySelector('button[type="submit"]'),err=form.querySelector(".directory-form-error");
  ctx.loading=true;submit.disabled=true;submit.textContent="Saving…";err.hidden=true;
  try{
   await callManage({appointmentId:ctx.appointmentId,action:ctx.action,payload});
   if(!current(token)||dialogContext!==ctx)return;
   closeDialog();
   if(ctx.action==="createChapter"&&state.kind==="districts"){const d=state.rows.find(x=>x.id===payload.districtId);navigate("chapters",{id:payload.districtId,name:d?.name});return;}
   state.notice="Changes saved.";state.rows=[];state.nextCursor=null;
   await load();
  }catch(error){
   if(current(token)&&dialogContext===ctx){err.textContent=errorMessage(error);err.hidden=false;}
  }finally{
   if(current(token)&&dialogContext===ctx){ctx.loading=false;submit.disabled=false;submit.textContent="Save changes";}
  }
 }
 function handle(action,id){
  const x=record(id);
  if(action==="close"){closeDialog();return;}
  if(!state)return;
  if(action==="refresh"){state.notice="";state.rows=[];state.nextCursor=null;load();return;}
  if(action==="more"){load(true);return;}
  if(action==="clear-filter"){navigate("chapters");return;}
  if(action==="detail"&&x){state.kind==="districts"?districtDetails(x):chapterDetails(x);return;}
  if(action==="view-chapters"&&x){closeDialog();navigate("chapters",{id:x.id,name:x.name});return;}
  if(action==="chapter-people"&&x){closeDialog();navigate("people",{chapterId:x.id});return;}
  if(action==="chapter-impact"&&x){closeDialog();navigate("portfolio",{chapterId:x.id});return;}
  if(action==="chapter-actions"&&x&&state.appointment.role!=="member"){closeDialog();navigate("actions",{search:x.name});return;}
  if(action==="chapter-documents"&&x&&state.appointment.role!=="member"){closeDialog();navigate("documents",{chapterId:x.id});return;}
  if(action==="invite-dr"&&x&&state.manager){closeDialog();navigate("invitations",{target:{role:"district_representative",scopeId:x.id,version:x.version,label:x.name}});return;}
  if(!state.manager)return;
  if(action==="create-district"){districtForm();return;}
  if(action==="edit-district"&&x){districtForm(x);return;}
  if(action==="assign-rep"&&x){assign(x);return;}
  if(action==="release-rep"&&x){release(x);return;}
  if(action==="create-chapter"){createChapter();return;}
  if(action==="new-chapter-in"&&x){createChapter(x);return;}
  if(action==="edit-chapter"&&x){showForm("Edit chapter",chapterFields(x),"editChapter",v=>({chapterId:x.id,expectedVersion:x.version,fields:v}));return;}
  if(action==="transfer"&&x){transfer(x);return;}
 }
 container.addEventListener("click",e=>{const b=e.target.closest("[data-directory-action]");if(b)handle(b.dataset.directoryAction,b.dataset.id);});
 container.addEventListener("input",e=>{if(e.target.id!=="directory-search"||!state)return;const selection=e.target.selectionStart;state.search=e.target.value;render();const next=container.querySelector("#directory-search");if(next){next.focus();try{next.setSelectionRange(selection,selection);}catch{}}});
 dialog.addEventListener("click",e=>{const b=e.target.closest("[data-directory-action]");if(b)handle(b.dataset.directoryAction,b.dataset.id);});
 dialog.addEventListener("submit",e=>{if(e.target.id==="directory-form"){e.preventDefault();save(e.target);}});
 dialog.addEventListener("cancel",()=>{modalSerial++;dialogContext=null;});
 return {show,cancel,closeDialog};
}

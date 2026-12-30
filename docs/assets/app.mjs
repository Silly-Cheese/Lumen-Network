import { auth, db } from "./firebase.mjs";
import { signInWithEmailAndPassword, setPersistence, browserSessionPersistence, sendPasswordResetEmail, sendEmailVerification, onAuthStateChanged, signOut, reload, getIdToken } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { doc, collection, getDocFromServer, getDocsFromServer } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { activeAppointments, roleTitle } from "./appointments.mjs";
import { createDirectoryController } from "./directory.mjs";
import { createPeopleController, canViewInvitations } from "./people.mjs";
import { createDocumentsController, canViewDocuments } from "./documents.mjs";
import { createActionController, canViewRequests } from "./actions.mjs";
import { createProgramsController, canViewFinances } from "./programs.mjs";
import {createExpansionController,canViewEstablishment,canViewProfiles} from "./expansion.mjs";

const $ = (id) => document.getElementById(id);
const screens = ["initial-state","login-screen","verification-screen","access-screen"];
let requestSequence = 0;
let appointments = [], selectedId = null, account = null, currentPage = "overview", directoryFilter = null;
const directoryController = createDirectoryController({container: $("portal-content"), dialog: $("directory-dialog"), activeAppointment: () => active(), navigate: (page, filter) => navigate(page, filter)});
const peopleController=createPeopleController({container:$("portal-content"),dialog:$("people-dialog"),activeAppointment:()=>active(),navigate:(page,context)=>navigate(page,context)});
const documentsController=createDocumentsController({container:$("portal-content"),dialog:$("document-dialog"),activeAppointment:()=>active()});
const actionController=createActionController({container:$("portal-content"),dialog:$("action-dialog"),activeAppointment:()=>active(),navigate:(page,context)=>navigate(page,context)});
const programsController=createProgramsController({container:$("portal-content"),dialog:$("program-dialog"),activeAppointment:()=>active(),navigate:(page,context)=>navigate(page,context)});
const expansionController=createExpansionController({container:$("portal-content"),dialog:$("expansion-dialog"),activeAppointment:()=>active(),navigate:(page,filter)=>navigate(page,filter)});
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function screen(id) {
  $("auth-shell").hidden = false;
  $("portal").hidden = true;
  for (const other of screens) $(other).hidden = id !== other;
}
function message(id, text, error = false) {
  const el = $(id);
  el.textContent = text;
  el.hidden = !text;
  el.classList.toggle("error", error);
}
// Do not retain previous-role records in hidden DOM on a shared school device.
function clearWorkspaceSurface(){
  directoryController.cancel();peopleController.cancel();documentsController.cancel();actionController.cancel();programsController.cancel();expansionController.cancel();
  $("portal-content").replaceChildren();$("workspace-picker").replaceChildren();
  $("sidebar-name").textContent="";$("sidebar-role").textContent="";
  for(const id of ["directory-dialog","people-dialog","document-dialog","action-dialog","program-dialog","expansion-dialog"]){
    const dialog=$(id);if(dialog.open)dialog.close();dialog.replaceChildren();
  }
}
function loading(text = "Checking your Network access…") {
  clearWorkspaceSurface();
  screen("initial-state");
  $("initial-state").querySelector("p").textContent = text;
}
function errorText(code) {
  switch(code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found": return "The email or password could not be verified.";
    case "auth/too-many-requests": return "Too many attempts. Please try again later.";
    case "auth/user-disabled": return "This account is unavailable. Contact Network administration.";
    case "auth/operation-not-allowed": return "Email/password sign-in has not been enabled in Firebase.";
    case "auth/network-request-failed": return "Unable to connect. Check your internet connection.";
    case "auth/invalid-api-key": return "The Firebase configuration could not be verified.";
    default: return "Unable to complete the request. Try again or contact Network administration.";
  }
}
function accessMessage(user, title, description) {
  appointments = []; selectedId = null; account = null; directoryFilter = null; clearWorkspaceSurface();
  screen("access-screen");
  $("access-title").textContent = title;
  $("access-description").textContent = description;
  $("access-email").textContent = user.email || "Authenticated account";
}
function signedOut() {
  appointments = []; selectedId = null; account = null; currentPage = "overview"; directoryFilter = null; clearWorkspaceSurface();
  $("portal-content").replaceChildren();
  $("workspace-picker").replaceChildren();
  $("login-password").value = "";
  $("login-password").type = "password";
  $("toggle-password").textContent = "Show";
  $("toggle-password").setAttribute("aria-pressed","false");
  screen("login-screen");
}
async function loadAccess(user) {
  const sequence = ++requestSequence;
  if (!user) { signedOut(); return; }
  if (!user.emailVerified) {
    appointments = []; selectedId = null; account = null; directoryFilter = null; clearWorkspaceSurface();
    screen("verification-screen");
    $("verification-email").textContent = user.email || "Authenticated account";
    message("verification-message","");
    return;
  }
  loading();
  const stillCurrent = () => sequence === requestSequence && auth.currentUser?.uid === user.uid;
  try {
    // Force server reads. Do not authorize a workspace using cached data.
    const userDoc = await getDocFromServer(doc(db,"networkAccounts",user.uid));
    if (!stillCurrent()) return;
    if (!userDoc.exists()) {
      accessMessage(user,"Awaiting an appointment.","Your identity is verified, but no Network account has been provisioned. Contact an authorized administrator.");
      return;
    }
    const data = userDoc.data();
    if (data.status !== "active") {
      accessMessage(user,"Network access unavailable.","This account is not active. Contact Network administration to resolve your access.");
      return;
    }
    const apptSnapshot = await getDocsFromServer(collection(db,"networkAccounts",user.uid,"appointments"));
    if (!stillCurrent()) return;
    const allowed = activeAppointments(apptSnapshot.docs.map(d=>({...d.data(),id:d.id})));
    if (!allowed.length) {
      accessMessage(user,"Awaiting an appointment.","Your account is active, but you do not have an active, valid Network appointment.");
      return;
    }
    account = { displayName: typeof data.displayName === "string" ? data.displayName : user.displayName || user.email || "Network user" };
    appointments = allowed;
    if (!appointments.some(a=>a.id===selectedId)) selectedId=appointments[0].id;
    renderPortal();
  } catch(err) {
    if (!stillCurrent()) return;
    const denied = err.code === "permission-denied";
    accessMessage(user,denied?"Access could not be verified.":"Unable to load your workspace.",
      denied?"Your account or Firestore access configuration needs review. Contact an administrator.":"The Network server could not be reached. Check your connection and try again.");
  }
}
async function refreshAccess() {
  const user = auth.currentUser;
  if (!user) { signedOut(); return; }
  loading("Checking your account and email verification…");
  const sequence = ++requestSequence;
  try {
    await reload(user);
    await getIdToken(user,true);
    if (sequence !== requestSequence || auth.currentUser?.uid !== user.uid) return;
    await loadAccess(user);
  } catch(err) {
    if (sequence !== requestSequence) return;
    accessMessage(user,"Unable to verify your account.","Please sign out and sign in again, or contact Network administration.");
  }
}
function active() { return appointments.find(a=>a.id===selectedId); }
function renderPortal() {
  const a=active();
  if(!a||!account||!auth.currentUser){ signedOut(); return; }
  $("auth-shell").hidden=true;
  $("portal").hidden=false;
  $("workspace-picker").replaceChildren(...appointments.map(x=>{
    const o=document.createElement("option");
    o.value=x.id;o.textContent=roleTitle(x)+" · "+x.scopeLabel;o.selected=x.id===selectedId;return o;
  }));
  $("sidebar-name").textContent=account.displayName;
  $("sidebar-role").textContent=roleTitle(a);
  $("directory-district-nav").hidden = a.scopeType === "chapter";
  $("directory-chapter-label").textContent = a.scopeType === "chapter" ? "My chapter" : "Chapters";
  $("invitation-nav").hidden=!canViewInvitations(a);
  $("document-nav").hidden=!canViewDocuments(a);
  $("action-nav").hidden=!canViewRequests(a);
  $("finance-nav").hidden=!canViewFinances(a);
  $("establishment-nav").hidden=!canViewEstablishment(a);
  $("public-profile-nav").hidden=!canViewProfiles(a);
  if(currentPage==="establishment"&&!canViewEstablishment(a)||currentPage==="public-profiles"&&!canViewProfiles(a))currentPage="overview";
  if(currentPage==="finance"&&!canViewFinances(a))currentPage="overview";
  if(currentPage==="actions"&&!canViewRequests(a))currentPage="overview";
  if(currentPage==="documents"&&!canViewDocuments(a))currentPage="overview";
  if(currentPage==="invitations"&&!canViewInvitations(a))currentPage="overview";
  if(currentPage==="districts"&&a.scopeType==="chapter")currentPage="overview";
  renderPage();
}
function renderPage() {
  const a=active(), user=auth.currentUser;
  if(!a||!account||!user) return;
  document.querySelectorAll(".nav-item").forEach(el=>{
    const current=el.dataset.page===currentPage;el.classList.toggle("active",current);
    if(current)el.setAttribute("aria-current","page");else el.removeAttribute("aria-current");
  });
  if(["districts","chapters"].includes(currentPage)){peopleController.cancel();documentsController.cancel();actionController.cancel();programsController.cancel(); expansionController.cancel();directoryController.show(currentPage,a,directoryFilter);return;}
  if(["people","invitations"].includes(currentPage)){directoryController.cancel();documentsController.cancel();actionController.cancel();programsController.cancel(); expansionController.cancel();peopleController.show(currentPage,a,directoryFilter||{});return;}
  if(currentPage==="documents"){directoryController.cancel();peopleController.cancel();actionController.cancel();programsController.cancel(); expansionController.cancel();documentsController.show(a,directoryFilter||{});return;}
  if(["actions","announcements","notifications"].includes(currentPage)){directoryController.cancel();peopleController.cancel();documentsController.cancel();programsController.cancel(); expansionController.cancel();actionController.show(currentPage,a,directoryFilter||{});return;}
  if(["establishment","public-profiles"].includes(currentPage)){directoryController.cancel();peopleController.cancel();documentsController.cancel();actionController.cancel();programsController.cancel();expansionController.show(currentPage,a);return;}
  if(["initiatives","portfolio","finance"].includes(currentPage)){directoryController.cancel();peopleController.cancel();documentsController.cancel();actionController.cancel();expansionController.cancel();programsController.show(currentPage,a,directoryFilter||{});return;}
  directoryController.cancel(); peopleController.cancel(); documentsController.cancel(); actionController.cancel(); programsController.cancel(); expansionController.cancel();
  const crumb=(page)=>'<div class="crumb">Network / '+esc(page)+'</div>';
  const title=(name,desc)=>'<h1 class="page-title">'+esc(name)+'</h1><p class="page-subtitle">'+esc(desc)+'</p>';
  let body="";
  if(currentPage==="overview"){
    body=crumb("Overview")+title("Network workspace","Access your assigned role and Network workspaces.")+
      '<section class="overview-banner"><div><p class="eyebrow">ACTIVE WORKSPACE</p><h3>'+esc(a.scopeLabel)+'</h3><p>'+esc(roleTitle(a))+'</p></div><span class="scope-tag">'+esc(a.scopeType==="network"?"Network-wide":a.scopeType==="district"?"District scope":"Chapter scope")+'</span></section>'+
      '<h2 class="section-title">Workspaces</h2><div class="directory-shortcuts">'+(a.scopeType!=="chapter"?'<button class="secondary" data-page="districts">Open districts</button>':"")+'<button class="primary" data-page="chapters">'+(a.scopeType==="chapter"?"Open my chapter":"Open chapters")+'</button><button class="secondary" data-page="people">People &amp; leadership</button>'+(canViewInvitations(a)?'<button class="secondary" data-page="invitations">Invitations</button>':'')+(canViewDocuments(a)?'<button class="secondary" data-page="documents">Document Center</button>':'')+(canViewRequests(a)?'<button class="secondary" data-page="actions">Action Center</button>':'')+'<button class="secondary" data-page="announcements">Announcements</button><button class="secondary" data-page="notifications">Notifications</button><button class="secondary" data-page="initiatives">Initiatives</button><button class="secondary" data-page="portfolio">Impact portfolio</button>'+(canViewFinances(a)?'<button class="secondary" data-page="finance">School finances</button>':"")+(canViewEstablishment(a)?'<button class="secondary" data-page="establishment">Establishment applications</button>':"")+(canViewProfiles(a)?'<button class="secondary" data-page="public-profiles">Public chapter profiles</button>':"")+'</div>'+
      '<section class="panel"><h3>Your access</h3><div class="appointment-row"><div><strong>'+esc(roleTitle(a))+'</strong><small>'+esc(a.scopeLabel)+'</small></div><span class="badge">Active</span></div></section>';
  } else if(currentPage==="appointments"){
    body=crumb("Appointments")+title("My appointments","Switch between the roles assigned to your account.")+
      '<section class="panel"><div class="appointment-list">'+appointments.map(x=>'<div class="appointment-row"><div><strong>'+esc(roleTitle(x))+'</strong><small>'+esc(x.scopeLabel)+' · '+esc(x.scopeType)+'</small></div>'+(x.id===selectedId?'<span class="badge">Current workspace</span>':'<button class="secondary switch-appointment" type="button" data-appointment="'+esc(x.id)+'">Open workspace</button>')+'</div>').join("")+'</div></section>';
  } else {
    body=crumb("My account")+title("My account","Manage your sign-in and confirm your current access.")+
      '<section class="panel"><h3>Account details</h3><div class="profile-grid"><div class="profile-field"><small>Name</small><strong>'+esc(account.displayName)+'</strong></div><div class="profile-field"><small>Email address</small><strong>'+esc(user.email||"Not available")+'</strong></div><div class="profile-field"><small>Email verification</small><strong>Verified</strong></div><div class="profile-field"><small>Account status</small><strong>Active</strong></div></div><div class="account-actions"><button class="secondary" id="account-reset" type="button">Send password reset email</button><button class="secondary" id="account-refresh" type="button">Refresh Network access</button></div></section><p class="message" id="account-message" role="status" hidden></p>';
  }
  $("portal-content").innerHTML=body;
}
function navigate(page, filter=null){
  if(!["overview","appointments","account","districts","chapters","people","invitations","documents","actions","announcements","notifications","initiatives","portfolio","finance","establishment","public-profiles"].includes(page))return;
  if(page==="invitations"&&!canViewInvitations(active()))return;
  if(page==="documents"&&!canViewDocuments(active()))return;
  if(page==="actions"&&!canViewRequests(active()))return;
  if(page==="establishment"&&!canViewEstablishment(active())||page==="public-profiles"&&!canViewProfiles(active()))return;
  if(page==="finance"&&!canViewFinances(active()))return;
  if(page==="districts"&&active()?.scopeType==="chapter")return;
  directoryFilter=filter;currentPage=page;renderPage();
  $("portal-content").focus();
}
$("sign-in-form").addEventListener("submit",async event=>{
  event.preventDefault();
  const email=$("login-email").value.trim(),password=$("login-password").value;
  const btn=$("sign-in-button"); btn.disabled=true; message("auth-message","");
  try { await setPersistence(auth,browserSessionPersistence); await signInWithEmailAndPassword(auth,email,password); $("login-password").value=""; }
  catch(err) { message("auth-message",errorText(err.code),true); }
  finally { btn.disabled=false; }
});
$("toggle-password").addEventListener("click",()=>{
  const show=$("login-password").type==="password";
  $("login-password").type=show?"text":"password";
  $("toggle-password").textContent=show?"Hide":"Show";
  $("toggle-password").setAttribute("aria-pressed",String(show));
});
$("forgot-password").addEventListener("click",async()=>{
  const email=$("login-email").value.trim();
  if(!$("login-email").checkValidity()||!email){message("auth-message","Enter your email address first.",true);$("login-email").focus();return;}
  $("forgot-password").disabled=true;
  try{
    await sendPasswordResetEmail(auth,email);
    message("auth-message","If an account exists, a password reset email will be sent.");
  }catch(err){
    if(err.code==="auth/user-not-found")message("auth-message","If an account exists, a password reset email will be sent.");
    else message("auth-message",errorText(err.code),true);
  }finally{$("forgot-password").disabled=false;}
});
$("send-verification").addEventListener("click",async()=>{
  const user=auth.currentUser;if(!user)return;
  $("send-verification").disabled=true;
  try{await sendEmailVerification(user);message("verification-message","Verification email sent. Check your inbox and spam folder.");}
  catch(err){message("verification-message",errorText(err.code),true);}
  finally{$("send-verification").disabled=false;}
});
$("check-verification").addEventListener("click",refreshAccess);
$("refresh-access").addEventListener("click",refreshAccess);
$("refresh-workspace").addEventListener("click",refreshAccess);
$("workspace-picker").addEventListener("change",event=>{
  const id=event.target.value;
  if(!appointments.some(a=>a.id===id))return;
  clearWorkspaceSurface();selectedId=id;currentPage="overview";directoryFilter=null;renderPortal();
});
document.addEventListener("click",async event=>{
  const page=event.target.closest("[data-page]");
  if(page && !$("portal").hidden){event.preventDefault();navigate(page.dataset.page);return;}
  const switchButton=event.target.closest("[data-appointment]");
  if(switchButton&&appointments.some(a=>a.id===switchButton.dataset.appointment)){const next=switchButton.dataset.appointment;clearWorkspaceSurface();selectedId=next;currentPage="overview";directoryFilter=null;renderPortal();return;}
  if(event.target.closest(".signout")){
    ++requestSequence;
    try{await signOut(auth);}catch{ if(auth.currentUser) await loadAccess(auth.currentUser); }
    return;
  }
  if(event.target.closest("#account-refresh")){refreshAccess();return;}
  if(event.target.closest("#account-reset")){
    const user=auth.currentUser;if(!user?.email)return;
    const button=event.target.closest("#account-reset");button.disabled=true;
    try{await sendPasswordResetEmail(auth,user.email);message("account-message","Password reset email sent.");}
    catch(err){message("account-message",errorText(err.code),true);}
    finally{button.disabled=false;}
  }
});
onAuthStateChanged(auth,user=>loadAccess(user),()=>{
  signedOut();message("auth-message","The authentication service is unavailable. Try again later.",true);
});

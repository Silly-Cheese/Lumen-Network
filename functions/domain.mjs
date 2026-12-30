// Shared server-side validation. Client-selected appointments are only identifiers;
// the backend independently reads each appointment from Firestore.
export class DomainError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const fail = (code, message) => { throw new DomainError(code, message); };
export const DISTRICT_TYPES = ["geographical", "school_system", "virtual", "special_assignment"];
export const DISTRICT_STATUS = ["planning", "active", "inactive", "archived"];
export const CHAPTER_STATUS = ["establishing", "active", "inactive", "archived"];
const NETWORK_ROLES = ["executive_admin", "chapter_operations_director"];
const CHAPTER_ROLES = ["faculty_representative", "student_representative", "deputy_student_representative", "community_outreach_officer", "international_affairs_officer", "finance_development_officer", "membership_engagement_officer", "member"];
const SAFE_ID = /^[A-Za-z0-9_-]{1,150}$/;
export function safeId(value, label = "Identifier") {
  if (typeof value !== "string" || !SAFE_ID.test(value)) fail("invalid-argument", label + " is invalid.");
  return value;
}
export function checkedRecord(input, required, optional = []) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail("invalid-argument", "Invalid request format.");
  const keys = Object.keys(input);
  if (required.some(k=>!Object.hasOwn(input,k)) || keys.some(k=>!required.includes(k)&&!optional.includes(k))) fail("invalid-argument", "Unexpected or missing request fields.");
  return input;
}
export function boundedText(value, label, max, min = 1) {
  if (typeof value !== "string") fail("invalid-argument", label + " must be text.");
  const result = value.trim();
  if (result.length < min || result.length > max || /[\u0000-\u001f\u007f]/.test(result)) fail("invalid-argument", label + " is invalid.");
  return result;
}
export function version(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail("invalid-argument", "Invalid record version.");
  return value;
}
export function assertVersion(current, expected) {
  if (current !== version(expected)) fail("aborted", "This record changed. Refresh and try again.");
}
function enumValue(value, valid, label) {
  if (!valid.includes(value)) fail("invalid-argument", label + " is not recognized.");
  return value;
}
export function districtInput(input, creating = false) {
  checkedRecord(input, ["name", "country", "region", "coverage", "type", "status"]);
  return {
    name: boundedText(input.name, "District name", 140),
    country: boundedText(input.country, "Country", 100),
    region: boundedText(input.region, "State or province", 100, 0),
    coverage: boundedText(input.coverage, "Coverage description", 500),
    type: enumValue(input.type, DISTRICT_TYPES, "District type"),
    status: enumValue(input.status, creating ? ["planning","active"] : DISTRICT_STATUS, "District status")
  };
}
export function chapterInput(input, creating = false) {
  checkedRecord(input, ["name", "city", "region", "country", "status"]);
  return {
    name: boundedText(input.name, "School name", 170),
    city: boundedText(input.city, "City", 100),
    region: boundedText(input.region, "State or province", 100, 0),
    country: boundedText(input.country, "Country", 100),
    status: enumValue(input.status, creating ? ["establishing","active"] : CHAPTER_STATUS, "Chapter status")
  };
}
export function repEmail(value) {
  if (value === "") return "";
  const result = boundedText(value, "Representative email", 254);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) fail("invalid-argument", "Enter a valid email address.");
  return result;
}
export function verifiedUid(auth) {
  if (!auth || auth.token?.email_verified !== true) fail("unauthenticated", "Sign in and verify your email.");
  return safeId(auth.uid, "Account identity");
}
export function assertAppointment(account, appointment, appointmentId) {
  if (!account || account.status !== "active" || !appointment || appointment.status !== "active") fail("permission-denied", "An active Network appointment is required.");
  safeId(appointmentId, "Appointment");
  safeId(appointment.scopeId, "Appointment scope");
  const network = NETWORK_ROLES.includes(appointment.role) && appointment.scopeType === "network" && appointment.scopeId === "network";
  const district = appointment.role === "district_representative" && appointment.scopeType === "district";
  const chapter = CHAPTER_ROLES.includes(appointment.role) && appointment.scopeType === "chapter";
  if (!network && !district && !chapter) fail("permission-denied", "This appointment is not valid.");
  return {role: appointment.role, scope: network?"network":district?"district":"chapter", scopeId: appointment.scopeId};
}
export function assertManager(principal) {
  if (!principal || principal.scope !== "network" || !NETWORK_ROLES.includes(principal.role)) fail("permission-denied", "Only authorized leadership above District Representatives may manage districts or chapters.");
}
export function assertAssignedDistrict(principal, district, uid) {
  if(principal.scope === "district" && (!district || district.representativeUid !== uid)) fail("permission-denied", "This district is not assigned to your account.");
}
export function assertDestination(district) {
  if (!district) fail("not-found", "The selected district does not exist.");
  if (!["planning","active"].includes(district.status)) fail("failed-precondition", "Choose a planning or active district.");
}
export function assertArchiveAllowed(previous, nextStatus, hasChapters) {
  if (nextStatus === "archived" && previous.status !== "archived" && (hasChapters || previous.representativeUid)) fail("failed-precondition", "Transfer assigned chapters and release the District Representative before archiving.");
}
export function drAppointmentId(districtId) {
  return "district-" + safeId(districtId, "District identifier");
}
export function isMatchingDRAppointment(appointment, districtId) {
  return appointment?.role === "district_representative" && appointment.scopeType === "district" && appointment.scopeId === districtId;
}
export function directoryRequest(data){
  checkedRecord(data, ["appointmentId","kind"], ["cursor","districtId"]);
  const kind=enumValue(data.kind,["districts","chapters"],"Directory type");
  const appointmentId=safeId(data.appointmentId,"Appointment");
  const cursor=data.cursor==null?null:safeId(data.cursor,"Pagination cursor");
  const districtId=data.districtId==null?null:safeId(data.districtId,"District");
  if(kind==="districts"&&districtId!==null)fail("invalid-argument","District filtering applies only to chapters.");
  return {appointmentId,kind,cursor,districtId};
}

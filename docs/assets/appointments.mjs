// Presentation scope only. Do not use these helpers as backend authorization.
export const ROLES = Object.freeze({
  executive_admin: { title: "Executive Administrator", scope: "network" },
  chapter_operations_director: { title: "Director of Chapter Operations", scope: "network" },
  district_representative: { title: "District Representative", scope: "district" },
  faculty_representative: { title: "Faculty Representative", scope: "chapter" },
  student_representative: { title: "Student Representative", scope: "chapter" },
  deputy_student_representative: { title: "Deputy Student Representative", scope: "chapter" },
  community_outreach_officer: { title: "Community Outreach Officer", scope: "chapter" },
  international_affairs_officer: { title: "International Affairs Officer", scope: "chapter" },
  finance_development_officer: { title: "Finance & Development Officer", scope: "chapter" },
  membership_engagement_officer: { title: "Membership & Engagement Officer", scope: "chapter" },
  member: { title: "Chapter Member", scope: "chapter" }
});
function boundedText(value, max) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max;
}
export function validAppointment(a) {
  if (!a || typeof a !== "object" || !Object.hasOwn(ROLES, a.role)) return false;
  const role = ROLES[a.role];
  return boundedText(a.id, 150) && a.status === "active" &&
    a.scopeType === role.scope && boundedText(a.scopeId, 150) &&
    (role.scope !== "network" || a.scopeId === "network") &&
    boundedText(a.scopeLabel, 140);
}
export function activeAppointments(records) {
  return records.filter(validAppointment);
}
export function roleTitle(a) {
  return Object.hasOwn(ROLES, a?.role) ? ROLES[a.role].title : "Unrecognized appointment";
}
export function canConfigureDistricts(a) {
  return validAppointment(a) && ["executive_admin", "chapter_operations_director"].includes(a.role);
}
export function modulePlan(a) {
  if (!validAppointment(a)) return [];
  const all = [
    {name:"Districts", description:"Configure regions, assign representatives and transfer chapters."},
    {name:"Chapter workspaces", description:"School profiles, leadership and committee organization."},
    {name:"Action Center", description:"Chapter submissions, service requests and escalation."},
    {name:"Document Center", description:"Online document links, bylaws, minutes and revisions."},
    {name:"Initiatives", description:"Student-led service and collaboration."},
    {name:"Membership & finances", description:"Restricted registers and school-held financial records."}
  ];
  if (canConfigureDistricts(a)) return all;
  if (a.role === "district_representative") return all.filter(x=>x.name !== "Districts" && x.name !== "Membership & finances");
  if (a.role === "member") return all.filter(x=>x.name === "Initiatives");
  if (["faculty_representative","student_representative","deputy_student_representative"].includes(a.role)) return all.filter(x=>x.name !== "Districts");
  if (a.role === "finance_development_officer" || a.role === "membership_engagement_officer") return all.filter(x=>["Chapter workspaces","Document Center","Initiatives","Membership & finances"].includes(x.name));
  return all.filter(x=>["Chapter workspaces","Document Center","Initiatives"].includes(x.name));
}

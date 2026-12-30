# Lumen Network

Generation 5 — standalone Network portal with invitation-only access, Firebase Authentication, Firestore, and Cloud Functions, intended for GitHub Pages. This Firebase project is **separate from Lumen Connect**.

## What is implemented

- Responsive sign-in page, password visibility toggle, password reset, sign-out.
- Email verification gate.
- Live server checks for provisioned account status and active appointments.
- Multi-appointment workspace selector, role-aware overview, account and appointment screens.
- No public signup interface, no user-editable roles, no mock credentials or fake records. A Firebase Auth account alone grants no data access; only a provisioned, verified account with an active appointment can open a workspace.
- Read-only, default-deny prototype Firestore rules for the two account paths.

Generation 2 adds server-backed directory management (not deployed yet):
- Create and edit configurable districts, using permanent identifiers.
- Assign or release a District Representative by the email of an existing active Network account. Assignment creates a scoped appointment; replacement revokes the old representative's matching district appointment.
- Create and edit school chapters, view their assigned district, and transfer them without changing permanent chapter IDs.
- Read-only scoped directory views for DR and chapter appointments.
- Paginated directory lists, optimistic record versions, validation, archive safeguards, and audit entries.

Generation 3 adds appointment-based leadership, invitation-only account provisioning, four standing committees, and optional-account membership registers. Generation 4 adds the linked Document Center, scoped submissions and review, meeting-minute records, and revision tracking. Generation 5 adds the Action Center, request threads and routing, announcements, and in-app notifications. Initiatives, school-held finances and impact tracking remain future generations. **All Firebase setups, rule deployments, Functions deployments and GitHub Pages activation are deferred until Generation 8.**

## Activation steps — Generation 8 only (do not deploy yet)

### 1. Firebase project

Open [Firebase Console](https://console.firebase.google.com/project/lumen-network-cb42e/overview).

1. Authentication → Get started → Sign-in method → enable **Email/Password**. Do not enable anonymous sign-in.
2. Authentication → Settings → Authorized domains → add `silly-cheese.github.io` (without protocol or path).
3. Firestore Database → Create database, with production/restricted rules if this project does not already have a database. Choose the region deliberately; the repository does not create or configure the database.
4. Deploy the repository's Firestore rules **before collecting or entering student records**. They restrict direct client access to read-only, owner-specific account and appointment data. Directory operations go through authenticated Cloud Functions.

From the repository root on Windows PowerShell:

```powershell
npx.cmd -y firebase-tools@latest login
npm.cmd --prefix functions install
npx.cmd -y firebase-tools@latest deploy --only firestore:rules,functions --project lumen-network-cb42e
```

Review Firebase's public client API key restrictions; the web configuration is not an administrator credential. Never commit service-account keys.

### 2. Bootstrap the first administrator — no self-registration

1. In Firebase Authentication → Users, add your administrator email with a strong temporary password. Copy the user's **UID**.
2. In Cloud Firestore, create collection `networkAccounts`. Create a document with the exact UID as its ID.
3. Add fields (all strings):

| Field | Value |
| --- | --- |
| `displayName` | Your name |
| `status` | `active` |

4. Inside this UID document, create subcollection `appointments`. Create a document with ID `executive-admin` and add five string fields:

| Field | Value |
| --- | --- |
| `role` | `executive_admin` |
| `scopeType` | `network` |
| `scopeId` | `network` |
| `scopeLabel` | `Lumen Network` |
| `status` | `active` |

5. From the portal's sign-in screen, use Forgot password to choose a password, sign in, and verify your email before opening the workspace.

Only bootstrap the executive administrator manually. After activation, use Invitations to appoint the Director of Chapter Operations, and the directory to invite/assign DRs. Invite chapter leaders through People & leadership. The protected server creates a Firebase Auth account when necessary and assigns a scoped appointment; direct client writes remain denied. Do not store passwords in Firestore. For a new account, request a setup email in Invitations; its recipient sets a password, signs in, and verifies their email. Existing verified accounts use their existing credentials.

### 3. GitHub Pages

In the GitHub repository's Settings → Pages, choose **Deploy from a branch**, branch **main**, folder **/docs**, then Save. The expected project URL is `https://silly-cheese.github.io/Lumen-Network/`; verify its live status in GitHub Pages after setup. This release needs no frontend build and no Firebase Hosting or Storage deployment.

## Appointment schema and roles

The account document ID is the Firebase Auth UID. An account must have `status: active` and a verified email. An appointment must have an active status and a valid role and matching scope. Multiple appointments are independent, and selection is a UI operation only.

| Role key | Scope |
| --- | --- |
| executive_admin | network |
| chapter_operations_director | network |
| district_representative | district |
| faculty_representative | chapter |
| student_representative | chapter |
| deputy_student_representative | chapter |
| community_outreach_officer | chapter |
| international_affairs_officer | chapter |
| finance_development_officer | chapter |
| membership_engagement_officer | chapter |
| member | chapter |

For network appointments, `scopeId` must be `network`. District/chapter appointments use the corresponding permanent district/chapter ID once those records exist. Any account may have several appointments. Never treat client-side module selection as a security boundary.

## Verify locally

Use a current Node.js version (22 recommended):

```powershell
npm.cmd --prefix functions test
```

For frontend preview, serve the `docs` directory over HTTP (for example, `python -m http.server 8000 --directory docs`); opening index.html directly with file:// will not load modules correctly. Ensure localhost is authorized in Firebase if you intend to use it for testing.

## Security boundary and rollout

The only Firestore reads are the signed-in verified user's account document and their own appointments subcollection, provided the parent account is active. No client writes are allowed, including privilege changes and all planned collections. Admin console/server operations bypass security rules and must be controlled through trusted administrators. The current portal refreshes account access on sign-in and explicitly on demand; all directory, People and Document Center operations verify live appointment scopes server-side.

Do not share the portal broadly or collect students' records until the deployed rules are tested in Firebase's emulator or an isolated test project with verified, unverified, revoked, and unrelated accounts. Document submissions store HTTPS document links, not files; private records must be shared only with authorized reviewers. Optional $2 membership contributions remain with the participating school and will not be processed in the portal.

### Rules verification checklist

Before going live, use the emulator to verify: unauthenticated and unverified reads are denied; verified owners can read only their own account; active owners can list their own appointments; suspended owners cannot read appointments; unrelated users cannot read either path; every client create, update and delete is denied; and no future collection grants access. For this generation, there are no client writes, counters, editable permission fields or ownership transfers, so write-based schema/ownership/timestamp/privilege-escalation bypass attempts all fall under the deny rules. This is a starting ruleset, not a completed production security audit.

## Generation 2 directory schema

All directory data is accessed via the US Central callable Functions `networkDirectory` and `networkManageDirectory`. They use the Admin SDK, which bypasses Firestore rules. Therefore **every callable independently verifies the caller's verified identity, live Network account, and selected active appointment; manager operations require a network-level executive or director appointment.** A DR's active appointment must also match the district's current representative UID.

| Collection | Purpose |
| --- | --- |
| `networkDistricts/{id}` | Permanent code, name, country, region, coverage, type, status, representative UID/name, version and timestamps |
| `networkChapters/{id}` | Permanent code, school name, location, assigned district ID, status, version and timestamps |
| `networkAuditLogs/{id}` | Server-written mutation log, actor and appointment IDs, affected entity and relevant changes |

Districts can be geographical, school system, virtual or special assignment. District archiving requires transferring all associated chapters and releasing the representative first; archived/inactive districts cannot receive new chapters. No renewals, elections, or recurring reports are imposed. Transfer retains the chapter ID and all related records. Draft/planning or active districts may receive chapters. Only the executive administrator and Director of Chapter Operations are currently configured above DR, and the permission boundary is enforced on the server.

The existing Firestore rules intentionally continue to deny direct client access to all three operational collections. Server writes are schema-validated, scoped and transactionally audited. No rules have been deployed. App Check, production quotas, dependency locking, emulator tests across actual role scopes and live integration testing must be completed at final rollout. The repository includes pure domain checks and integration-style tests using an in-memory Firestore stand-in; these are not Firebase Emulator tests.

## Development roadmap

1. Account and authentication foundation — complete in code.
2. District and chapter management — complete in code.
3. Leadership appointments, invitation management, committees and membership registers — complete in code.
4. Linked Document Center, bylaws, meeting minutes and revision tracking — complete in code.
5. Service Request Center, Action Center, escalation and communications — complete in code.
6. Initiatives, optional school-held contributions and impact records.
7. Public Network presence, establishment applications and chapter discovery.
8. Final integration, Academy/impact portfolio work as feasible, end-to-end validation, Firebase setup and deployment, and GitHub Pages activation.

Cloud Functions deployment requires a compatible Firebase billing configuration; review pricing, budgets, and production runtime configuration at final rollout. No billing or cloud resources are created in this generation.


## Generation 3: People & leadership

### Scoped appointments
- The executive administrator appoints or releases the Director of Chapter Operations.
- The executive administrator and director appoint or release District Representatives. DRs can appoint or release chapter leaders only in their assigned district.
- Faculty Representatives appoint or release the student representative, deputy and committee officers. Student Representatives appoint or release deputies and committee officers. Neither can appoint themselves to another local position.
- Chapter leadership has one slot per position: Faculty Representative, Student Representative, Deputy Student Representative, and four standing committee officers (Community Outreach, International Affairs, Finance & Development, Membership & Engagement). Committees do not require elections or renewals.
- Releases and replacements revoke only the matching appointment, not the person's account or unrelated appointments. The authoritative slot is checked on every operational call; only an executive bootstrap is provisioned manually.

### Account invitations and registers
Inviting a person assigns a scope-specific appointment, not a public signup or an election. New Auth users receive a randomly generated password that is never exposed or stored in Firestore. The inviter can explicitly request a Firebase password-reset email for password setup. The UI records whether Firebase's request succeeded; it cannot confirm inbox delivery. Requests are limited to 30 invitations per actor per UTC day and one email request per invitation per minute on the server (Firebase also applies its own Auth quotas). If an Auth user is created but the subsequent Firestore transaction fails, the user has no Network appointment from that attempt; the administrator may retry. If an account already has verified credentials, send a separate personal notification to let the recipient know they have a new appointment.

Membership is a separate local register. Names, optional grades 9–12, committee membership and active/departed/graduated status are entered individually or in batches of up to 50. Optional member accounts can be linked or released; graduating or departing revokes the linked member appointment but retains the register record. No school dues are collected, no member account is mandatory, and no service-hour quotas or renewals are imposed. Leadership and roster records are independent: appointing an officer does not automatically add a student to the membership register.

Faculty/student representatives, deputies and membership officers can manage their own chapter's register. Other committee officers see only active students in their committee; member accounts can view only their own record. Network and district personnel see chapter aggregate counts and leadership, not named student registers. Local invitations are scoped to the creator's current appointment and authorized chapter/district. Only share invitation access with authorized personnel, and verify addresses before sending emails.

### Server-only operational collections

| Collection | Purpose |
| --- | --- |
| networkSettings/chapterOperationsDirector | Director singleton position |
| networkChapters/{chapterId}/leadership/{role} | Current leadership appointment and optimistic version |
| networkChapters/{chapterId}/members/{memberId} | Private chapter register, optional account link, status and version |
| networkChapterMetrics/{chapterId} | Transactional aggregate membership and committee counts |
| networkInvitations/{id} | Invitation metadata and reset-request status; no raw passwords or reset tokens |
| networkInvitationLimits/{uid} | Server-side invitation rate tracking |

The new callables are `networkPeople` and `networkManagePeople`. Firestore rules remain unchanged and deny direct access to these collections. The existing district assignment action still supports attaching an existing active account. New invitation setup is a separate, explicit step.

Tests use a stand-in for Firestore and Auth, not the Firebase emulator. Before real student records or invitations are entered, Generation 8 must validate actual Firebase authorization, indexes, email delivery, quotas, student-record privacy, and browser workflows. No resources, rules, Auth accounts, email requests, or hosting have been deployed in this generation.


## Generation 4: Document Center

All records are **online document links only**, not uploaded files. Chapters can register bylaws, establishment documents, meeting minutes, membership documentation, committee records, and other chapter records. Each revision contains a title, HTTPS link, optional document/meeting date, and optional notes. No document schedule, renewal, election, formal voting, or mandatory reporting cycle is imposed.

### Local records versus submitted documents

- Faculty, student and deputy representatives can manage chapter documentation. Committee officers manage only their own committee's documentation; the Membership & Engagement Officer may also manage private membership documentation. General member accounts do not have access to the Document Center.
- Chapter-only records remain local. Membership documentation **must** be chapter-only. Named membership registers remain in People & leadership; do not submit student-identifying records to district or central leadership.
- Review-eligible documents begin as private drafts. A faculty, student or deputy representative must explicitly submit the current revision before the DR or Network leadership can see it. Before the first submission a liaison can change a non-membership draft's sharing scope.
- District Representatives review documents from chapters currently assigned to their district. Authorized Network leadership can review submissions across chapters. Reviewers can mark a submission reviewed or request corrections, not formally approve bylaws or conduct a vote.
- A corrected or updated document is a new draft revision. Reviewers continue to see the last submitted revision (and earlier submitted revisions), never an unsubmitted revision. A pending submission can be withdrawn by a liaison; it remains in the submission history. Archived documents retain their records and can be restored. Once submitted, a document cannot be retroactively changed to chapter-only.
- Titles, links, dates and notes are snapshotted per revision. The external document provider may allow edits at an unchanged URL; Lumen does not snapshot the external file, inspect contents, validate access, confirm that the link opens, or manage provider permissions. Use separate versioned copies/URLs when the actual document must be frozen. Restrict sharing at the provider to intended recipients, and remove access there when appropriate. Do not use public sharing for confidential documents, or include private student information in review submissions.

### Data model and server access

All new paths remain denied to direct Firestore clients by the existing rules. The callable Functions `networkDocuments` and `networkManageDocuments` independently check the verified account, active appointment and canonical assignment on every request.

| Collection | Purpose |
| --- | --- |
| networkDocuments/{documentId} | Permanent chapter ID, category, document access scope, current draft, latest shared snapshot, review status, optimistic version, archive state |
| networkDocuments/{documentId}/revisions/{revisionId} | Append-only revision fields; server-controlled submission and review metadata |
| networkAuditLogs/{id} | Actor, appointment, affected document ID, revision number and operation, without copying document URLs or notes |

Server-generated local-access keys select documents belonging to a chapter/role; review chapter keys exist only after first submission; pending chapter keys exist only while awaiting review. All query results and each detail/action receive independent authorization checks. District queue pagination follows current district chapter assignments, so transfers do not expose former-district records. Network queue pagination selects pending review records. Optimistic versions prevent stale mutation, and revision/state/audit updates are transactional. Document and revision metadata are immutable through client reads; only authorized callables can mutate the record state.

### Test and release notes

Run `node --test tests/*.test.mjs` from the repository root or the existing npm test command. The 29 domain and service tests include mocked Firestore and Auth roles, URL validation, private records, committee boundaries, submission and correction cycles, stale updates, revision history, archive/restore, transfer-aware review queues, and pagination. The optional `tests/documents-browser-smoke.mjs` uses Playwright with a local static server and the actual document service backed by an in-memory Firestore mock; its Firebase imports are intercepted. Run it with Playwright and Chromium installed (set CHROMIUM_PATH if using a non-default binary). It could not be executed in the current environment because the browser binary is missing. It is separate from the Node test glob. No actual cloud connection was tested.

Generation 8 must confirm the intended Firestore instance/edition and actual index availability with the selected project, validate the unchanged default-deny rules in the emulator, test the real browser and Firebase integration, and confirm student-record handling and provider permissions before production use. This generation assumes the existing native Firestore Admin SDK architecture and does not provision a database or deploy functions, rules, indexes, or hosting.

 
## Generation 5: Action Center, announcements, and notifications

### Requests and correspondence

- Chapter liaisons (faculty, student and deputy representatives) may create operational requests and submit them to the current District Representative. Committee officers can draft and reply to requests belonging to their own committee, but the liaison submits them. A chapter without a currently assigned DR routes its submission directly to Network leadership. DRs can also create and submit district-origin requests to Network leadership.
- Request categories are service project support, resources/materials, assistance/guidance, chapter collaboration, operational questions, general correspondence, and other requests. Each has a title, description, priority, optional target date, and optional HTTPS supporting document link. No mandatory due dates, recurring reports, formal approvals, or votes.
- Drafts remain in the authorized originating workspace. Shared requests are visible to their origin, the currently assigned DR (for chapter requests), and Network leadership. When a chapter transfers, the former district loses access and stale DR handler assignments are not presented as current.
- The handler can claim or release responsibility, change status (submitted/in progress/awaiting origin response/resolved), and record notes. The DR can escalate a chapter request; Network leadership can route eligible requests back to the current DR or take over a district-routed request. Network leadership and DRs retain oversight of shared conversation threads; only the current routing authority can manage status or claim the request. Assignments are informational, not access grants, and other authorized handlers can take responsibility. Network-level assignment names are last-claimed snapshots; they do not confer privileges if an appointment is later revoked.
- Origins and authorized oversight personnel can reply to an open request. A reply from the origin while awaiting a response returns the request to in progress. A resolved request can be reopened by an authorized liaison or handler. Drafts and open requests can be withdrawn with history retained. Request threads are shared, not private messaging; do not enter individual student records or confidential information. This portal is not an emergency reporting service.

### Announcements

Network leadership can publish to the whole Network, a district, or a chapter. DRs can publish to their assigned district or an assigned chapter. Chapter liaisons can publish to their own chapter, including optional member accounts. Local chapter notices are not automatically shared upward. Network leadership may retract non-local announcements; the originating scope can edit/retract its own announcement, with a fixed audience. A former district's chapter-targeted notice is no longer displayed to that chapter after transfer. General members may read only announcements addressed to their current workspace, not operating requests or document records. Announcements are not public postings or emails.

### In-app notifications

The Notifications page has separate feeds for request updates, submitted document updates, and announcements; members have only announcements. It shows the latest visible update version per item, not a separate push notification for every event. Unread/read status is stored per account and selected appointment. Opening an item acknowledges the version actually viewed; later activity remains unread. Users can also mark a loaded update read explicitly. The actor's own changes are marked read in that appointment. Draft requests and private/unsubmitted document revisions do not notify district or Network reviewers. Document notifications preserve the shared event version instead of exposing the version of a newer private draft. Click a document notification to open its Document Center record.

Notifications are **in-app only**. No email, SMS, or push delivery is implemented or sent. Search, status filters, and the unread filter apply to loaded pages. Pages are scoped and server-paginated; the UI sorts loaded updates by last update, not a global newest-first index. There are no fabricated unread totals.

### Server-only data model

| Collection | Purpose |
| --- | --- |
| networkRequests/{requestId} | Origin, routing, request fields, status, handler, version, live scope projection keys |
| networkRequests/{requestId}/thread/{eventId} | Append-only replies and status/routing/assignment events |
| networkAnnouncements/{announcementId} | Origin, audience, notice fields, publish/retract status, version |
| networkAccounts/{uid}/actionReceipts/{appointmentId}/items/{kind-id} | Last seen version for request, announcement, or shared document update |
| networkDocuments/{documentId} | Additional shared event version and local-review projection keys, set only at shared events |
| networkAuditLogs/{id} | Actor appointment, operation and affected record, without logging conversation bodies, announcement text or supporting links |

The callable Functions `networkActions` and `networkManageActions` revalidate the authenticated, verified account and canonical active role on every request. District feed pagination uses live chapter assignment, not a cached district on an old request. Server-derived query keys select records for a role; independent scope checks also apply to list results, details, replies, mutations and mark-read calls. Changes to records, threads, audit logs and actor read receipts are transactional, with optimistic versions to reject stale changes. Existing direct Firestore client rules are unchanged, so these collections remain denied at the client boundary.

### Verification

The Node suite now has 36 passing automated domain/service tests using the in-memory Firestore/role stand-ins. New tests exercise committee separation, liaison submission, central and district routing, transfer/revocation, stale mutations, handler assignments, thread history, announcement audience/retraction, per-appointment notification receipts, document-draft privacy, pagination and invalid inputs. Optional local mock browser smoke tests are in `tests/actions-browser-smoke.mjs` and `tests/documents-browser-smoke.mjs`; Chromium is unavailable in the current workspace, so they are not reported as passed. Generation 8 must test the actual Firebase instance, query/index availability, security rules, access, notification and browser behavior before collecting real records. No Firebase resources, email, rules, functions, indexes or hosting have been deployed.

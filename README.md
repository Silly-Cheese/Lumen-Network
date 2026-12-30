# Lumen Network

Generation 8 — release candidate for the standalone Network portal with invitation-only access, Firebase Authentication, Firestore, and Cloud Functions, intended for GitHub Pages. This Firebase project is **separate from Lumen Connect**.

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

Generation 3 adds appointment-based leadership, invitation-only account provisioning, four standing committees, and optional-account membership registers. Generation 4 adds the linked Document Center, scoped submissions and review, meeting-minute records, and revision tracking. Generation 5 adds the Action Center, request threads and routing, announcements, and in-app notifications. Generation 6 adds voluntary initiatives, aggregate impact portfolios, local financial ledgers and resource records. Generation 7 adds the public landing page, discovery directory, school-approved recognition and impact listings, and establishment applications. Generation 8 hardens the release, adds rules/index configuration and isolated validation workflows, and provides the production activation guide. **The Firebase project and Pages must still be configured and deployed by an authorized operator after validation.** See [LAUNCH.md](LAUNCH.md).

## Activation overview — Generation 8

Use [LAUNCH.md](LAUNCH.md) as the authoritative step-by-step checklist. Do not deploy or collect real records until the required checks and project prerequisites pass; the commands below are an overview.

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
npx.cmd -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project lumen-network-cb42e
npx.cmd -y firebase-tools@latest deploy --only functions --project lumen-network-cb42e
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

For frontend preview, serve the `docs` directory over HTTP (for example, `python -m http.server 8000 --directory docs`); opening index.html directly with file:// will not load modules correctly. The public pages open at the project root; the sign-in/operating portal is now at `portal.html`. Ensure localhost is authorized in Firebase if you intend to use it for testing.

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
6. Initiatives, optional school-held contributions and impact records — complete in code.
7. Public Network presence, establishment applications and chapter discovery — complete in code.
8. Final code/security review, release preflight, rules and index configuration, emulator/browser test workflow, and launch documentation — release candidate. Live validation and activation require authorized project access.

Cloud Functions deployment requires a compatible Firebase billing configuration; review pricing, budgets, and production runtime configuration at final rollout. No billing or cloud resources are created in this generation.


## Generation 3: People & leadership

### Scoped appointments
- The executive administrator appoints or releases the Director of Chapter Operations.
- The executive administrator and director appoint or release District Representatives. DRs can appoint or release chapter leaders only in their assigned district.
- Faculty Representatives appoint or release the student representative, deputy and committee officers. Student Representatives appoint or release deputies and committee officers. Neither can appoint themselves to another local position.
- Chapter leadership has one slot per position: Faculty Representative, Student Representative, Deputy Student Representative, and four standing committee officers (Community Outreach, International Affairs, Finance & Development, Membership & Engagement). Committees do not require elections or renewals.
- Releases and replacements revoke only the matching appointment, not the person's account or unrelated appointments. The authoritative slot is checked on every operational call; only an executive bootstrap is provisioned manually.

### Account invitations and registers
Inviting a person assigns a scope-specific appointment, not a public signup or an election. New Auth users receive a randomly generated password that is never exposed or stored in Firestore. The inviter can explicitly request a Firebase password-reset email for password setup. The UI records whether Firebase's request succeeded; it cannot confirm inbox delivery. Requests are limited to 30 attempted invitations per actor per UTC day (the attempt is reserved before Auth operations, even if a later transaction fails) and one email request per invitation per minute on the server (Firebase also applies its own Auth quotas). If an Auth user is created but the subsequent Firestore transaction fails, the user has no Network appointment from that attempt; the administrator may retry. If an account already has verified credentials, send a separate personal notification to let the recipient know they have a new appointment.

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

 
## Generation 6: Initiatives, school finances and impact portfolios

### Initiative lifecycle

- Central leadership can draft and publish Network-wide initiatives, and District Representatives can publish district-wide initiatives. Chapter liaisons can publish chapter-only projects or district collaborations. Committee officers draft their own committee projects; authorized liaisons handle publication and published project edits.
- Initiative records include a title/category, optional committee, summary, optional dates and an optional online-document link. Drafts remain private to permitted origin personnel. Published program summaries and aggregate outcomes are visible to authorized operational oversight. Only appropriate non-confidential links should be included.
- School liaisons opt their own chapters in. Publishing a chapter-origin initiative enrolls its originating chapter automatically (no individual member enrollment or dues requirement). General members may discover appropriate published opportunities and see aggregate results, but cannot enroll a chapter or modify records. Initiatives can be completed or cancelled; completed initiatives allow participating chapters to record their completed activities. Chapters can withdraw from an open initiative without deleting history, or rejoin if still eligible.
- Network initiatives are available to all current chapters. District initiatives are available to chapters currently assigned to the sponsor district. A chapter's district collaboration is anchored to its district at publication; if the originating chapter transfers, new cross-district enrollments pause while existing chapters retain their own participation/history. A participating chapter that transfers retains its own participation and history. Former DRs lose chapter-specific portfolio access upon transfers.
- Participation and impact are voluntary. No required service hours, imposed quotas, recurring reports, votes, elections, or membership renewals.

### Impact and accomplishment portfolios

A participating chapter can record activities with a title/date and optional aggregate volunteer participations, total volunteer minutes, estimated people served, local notes, and a restricted supporting link. Liaisons and the assigned committee officer can create, correct or void their chapter's activity records. Voiding removes the recorded outcome from totals but preserves history. Impact totals are transactionally maintained per chapter participation, initiative, and chapter portfolio. The optional metric counters distinguish **not recorded** from a recorded zero. Volunteer participations and estimated people served are event counts/estimates, not distinct individuals. Service time is aggregate volunteer minutes, not a requirement or individual time sheet.

School personnel see their own detailed activity records; other authorized chapter accounts see aggregate participation. Network leadership may see chapter aggregate portfolios and initiative participation summaries; DRs may see chapter-level portfolios and participant summaries for chapters in their **current district**. Detailed activity notes and private supporting links never appear in district/Network portfolio or participant summaries. Initiative-wide totals are labeled combined results, not a district-only total.

The portfolio overview shows chapter aggregate totals and links to each authorized chapter portfolio. Overview totals cover loaded chapters, with a clear partial-results label when more pages remain; chapter-specific portfolio totals include all its recorded activities, even if not all project rows are loaded. Project enrollments in the overview are chapter-project pair counts, not unique initiative counts. Portfolio records are internal, not publicly published.

### School finances and resource records

The School finances workspace is available only to the chapter's faculty representative, student representative, deputy representative and Finance & Development Officer. Neither a DR nor central leadership can read the school financial ledger, its totals, resource records or finance links through Network roles.

- All monetary ledger entries use **USD integer cents**. The optional membership contribution is exactly **$2.00** per voluntary contribution. The school retains the full amount. A dues ledger entry records an aggregate contribution count and derives the amount server-side as count × 200 cents; no individual payer names or member payment status is collected. There is no billing, payment processing, enforcement, centralized fee or transfer to Lumen. Schools that do not collect contributions need not enter anything.
- Record other school-held inflows (fundraising proceeds, allocations, opening balances and other inflows) and outflows (project supplies, event costs and other expenses). Each record has category, description, date, amount, optional local notes and a restricted supporting document link. Recorded net movement is inflows minus outflows, **not a verified bank balance or official accounting statement**. Corrections void an erroneous original entry and optionally record a replacement, rather than erasing historical entries. No personal payment credentials, bank details, or student information should be entered.
- The resource log tracks quantities by item, unit, received/used direction, date, purpose and optional link/note. Noncash entries do not alter monetary totals. It records movements, not a verified inventory balance or monetary valuation.
- Finance records never control a chapter member's access, eligibility, status or participation. No financial data is sent to external payment providers.

### Server-only data model and authorization

| Collection | Purpose |
| --- | --- |
| networkInitiatives/{initiativeId} | Origin, audience, draft/published state, project fields, version |
| networkInitiativeMetrics/{initiativeId} | Aggregate activity and participation counts |
| networkInitiativeParticipations/{participationId} | Unique chapter-project pair, enrollment status, per-participation totals |
| networkInitiativeParticipations/{participationId}/impact/{activityId} | Chapter-private activity records and void history |
| networkChapterImpact/{chapterId} | Aggregate chapter portfolio counts and amounts of service activity |
| networkChapterFinances/{chapterId} | Local recorded money totals, voluntary contribution counts and resource record counts |
| networkChapterFinances/{chapterId}/entries/{recordId} | School-only financial ledger, immutable original plus void state |
| networkChapterFinances/{chapterId}/resources/{recordId} | School-only resource movement ledger |
| networkAuditLogs/{id} | Actor, appointment, mutation and affected IDs; no financial amounts, student records, links or activity notes |

New callable Functions `networkInitiatives`, `networkManageInitiatives`, `networkFinances` and `networkManageFinances` independently revalidate the verified account, canonical active appointment and relevant live scope. Server-derived scope fields select paginated lists; independent authorization is checked on every operation. The immutable chapter-project key, recorded/versioned activity changes, transactionally maintained metrics, and original-entry void workflow prevent double enrollment or double-counting from stale edits. Existing client Firestore rules still deny direct access to all new paths.

### Verification

The Node suite now has 45 passing automated domain/service tests with in-memory Firestore/role stand-ins; Generation 6 tests cover chapter/district/Network initiatives, draft and committee privacy, opt-in/withdrawal/rejoin, district transfers, optional metrics, correction/void reconciliation, school financial isolation and exact $2 contribution calculations, resource tracking, and scoped pagination. The optional `tests/programs-browser-smoke.mjs` is prepared for browser validation alongside the earlier smoke scripts. Chromium remains unavailable in this environment, so these browser scripts are not claimed as passed. Generation 8 must validate the real Firebase project, security rules, query/index behavior, role scopes, browser interaction, and authentic operational integration before any actual records are collected. No rules, Functions, indexes, hosting, payments, or other cloud resources were deployed in this generation.

## Generation 7: Public presence, school establishment and chapter discovery

### Public site and private portal

- The project root (`docs/index.html`) is now an informational public website with chapter discovery, establishment information and the application form. Existing invitation-only sign-in and all previous workspace modules are preserved at `docs/portal.html`, linked from the public header/footer and back to the public site.
- Only an **active chapter in an active district** may request a public listing. The current Faculty Representative confirms school permission, selects optional recognition themes and an official school website, and optionally requests a dated aggregate impact snapshot. Central leadership reviews and publishes, requests corrections, or hides the listing. The assigned DR can read profile status but cannot publish. Any re-submission hides the previous publication pending review. School or district identity changes and inactive status suppress listings while the identity/status no longer matches the approved submission; when the approved identity/status is restored the existing published record may reappear. The Faculty Representative or central leadership can explicitly withdraw it.
- The only public fields are school name, city, state/province, country, district name, approved school website, selected recognition themes (not competitive awards or rankings), and an optional snapshot of recorded activity count and rounded-down whole aggregate volunteer hours. Hours are suppressed when fewer than three recorded activities have time data. No membership counts, student names, staff names, contact details, raw documents, activity narratives, financial information or estimated recipient counts are returned. The public directory is a server allowlisted projection; private Firestore documents are never directly readable.
- Public totals apply only to loaded listings with school-approved snapshots. They are neither live nor Network-wide totals. Snapshot corrections require faculty re-submission and central review; withdrawn profiles disappear on the next query. Public information may have been copied by visitors, so withdrawal cannot erase copies outside the Network.
- Browsing is server-paginated; search is explicitly over loaded chapters. A page that has no currently visible listings may still have additional pages. Public-origin frontend configuration is separate from Authentication/Firestore initialization; visiting the public site does not require an account.

### Establishment workflow

- An authorized adult faculty/staff representative submits school name/location, institutional contact name/role/email, purpose and an optional HTTPS draft bylaws link. No student information, files, public registration or password creation. Institutional email and adult/school authorization are self-attested; reviewers must confirm the contact and school consent before establishment. Links remain private to authorized reviewers; do not make confidential files public.
- Intake is closed by default. The executable endpoint requires Firebase App Check, has a max-instance limit and transactional daily limits of 30 submissions total and three per normalized school identity, measured in UTC. Retry of the same form with the same random receipt ID is idempotent. There is no public application lookup, and confirmation returns only a reference. App Check reduces abuse but is not proof of adult identity or a guarantee against abuse; monitor traffic and billing.
- Central leadership (executive administrator or Director of Chapter Operations) can open/close intake, route an application to a district, record a follow-up need, decline or establish it. A DR sees only applications explicitly routed to their current district, including adult contact needed for follow-up. DR recommendations are advisory, not a formal vote or an approval requirement. Reassigning a district clears the previous recommendation and grants no ongoing access to the former DR.
- Establishment creates a permanent chapter record with `establishing` status in the selected planning/active district, atomically closing the application; it does not activate the chapter or create leadership accounts. Use existing Chapters and Invitations/People screens next. Normalized application school identity prevents duplicate application-created chapters; exact-name matching existing directory entries is also checked. Reviewers must manually check name variants, relocated schools and independently created chapters. Closed applications cannot be reopened. Contact details, free text, link and review notes can be redacted by central leadership; disposition and school identity remain. This redaction applies to the application record, not copies, external documents or any separately retained backups.
- No automatic email is sent and there is no applicant portal. Staff use the adult institutional contact for follow-up outside this application. Only public intake availability and directory/recognition listings can be read anonymously.

### Server-only collections

| Collection | Purpose |
| --- | --- |
| networkSettings/publicIntake | Boolean intake switch (absent = closed) |
| networkEstablishmentApplications/{randomReceipt} | Private submitted school/contact information, routing, review and decision, optimistic version and redaction state |
| networkPublicIntakeLimits/{day-or-school-hash} | Daily transactional submission count; no raw IP or email in counter records |
| networkEstablishedSchools/{schoolHash} | Transactional normalized identity claim to prevent duplicate application-created schools |
| networkPublicProfiles/{chapterId} | School-approved publication request, identity snapshot, selected public fields, optional impact snapshot, state and optimistic version |
| networkAuditLogs/{id} | Authenticated administrative mutations and IDs, without applicant contacts, notes, document links or public-profile content |

New Functions: `networkPublic` (only public directory and intake status), `networkSubmitEstablishment` (App Check enforced), `networkExpansion` and `networkManageExpansion` (live verified account and canonical appointments). All new collections are still denied to direct Firestore clients. Directory/list queries page by document ID with equality filters; actual index compatibility must be tested on the intended Firestore edition during Generation 8.

### Generation 8 public-intake activation — not performed yet

1. Keep intake closed during Firebase setup. Register the web app with Firebase App Check using the reCAPTCHA v3 web provider (or explicitly migrate code/config to a supported Enterprise provider). Configure the production GitHub Pages host and any approved domain, and register the matching secret in Firebase Console; **never commit the secret or a debug token**.
2. Fill in only the public site key in `docs/assets/public-config.mjs`. It is intentionally blank in this generation, so the public intake form fails closed even if the intake switch is enabled.
3. Deploy the unchanged-deny rules and tested callable code only at final integration. Test real App Check success/failure, throttling, role isolation, privacy, server transactions, indexes, billing limits, and public/portal workflows. Follow Firebase's [web App Check setup](https://firebase.google.com/docs/app-check/web/recaptcha-provider) and [callable enforcement](https://firebase.google.com/docs/app-check/cloud-functions) documentation; keep actual student data out of testing.
4. Confirm the school's permission/contact and retention procedures, review or add an appropriate public privacy notice, confirm no private records are visible, configure operational abuse monitoring/budgets and only then open intake in the authorized Network workspace.

### Verification

Run `node --test tests/*.test.mjs` with the existing functions test script. Generation 7 adds eight passing service/domain tests covering fail-closed intake, App Check presence, validation, idempotency/daily limits, canonical district routing, review permissions, duplication guards, transactional establishment, redaction, faculty consent/central publishing, public allowlisted projection, transfer and inactivity suppression, revisions, withdrawal, and pagination. All 53 tests pass against the in-memory stand-in; this does not establish real Firebase security or deployment readiness. Optional `tests/public-browser-smoke.mjs` exercises the public and portal flows with intercepted Firebase SDK imports and in-memory services. All previous browser smoke scripts now target `/portal.html`. The available Chromium launcher cannot find its browser executable in this environment, so browser smoke tests are not reported as passing. Firebase configuration, rules, indexes, Functions deployment, Pages activation and live browser integration remain for Generation 8; no production resources, accounts, applications, emails or deployments were created.


## Generation 8: Release candidate and final verification

**Start with [LAUNCH.md](LAUNCH.md).** This generation is a source-code release candidate, not a claim of production readiness. The verified dependency-free test run has 55 passing service/domain tests, and the release preflight checks the Firebase project ID, 16 callable names, JavaScript syntax, local frontend assets, CSP, indexes and default-deny rules. The repository also contains true Firestore Rules and Auth/Functions/Firestore emulator integration tests plus four intercepted-SDK browser smoke scripts. These require dependencies, Java 25 and Chromium respectively; use the validation workflow or the launch guide. The actual Firestore edition, index deployment and rule compiler must be verified with the intended Firebase project by an authorized operator. A passing emulator test is not proof of production behavior.

### Hardened controls

- General member invitations no longer appear in Network-level invitation history. Authorized local roster managers retain their own invitation records; leadership assignments are visible according to appointing authority.
- Invitation attempt rate is reserved transactionally **before** any Firebase Auth lookup/create, preventing concurrent stale-slot requests from skipping the attempt quota. Failed attempts after reservation count. Existing Auth accounts do not receive access without a valid Network grant.
- New sign-in sessions use tab/session persistence instead of indefinite local persistence. Access refresh, sign-out and workspace switches clear previous portal and dialog DOM; browser session cleanup does not erase separate screenshots, DevTools captures or external copies.
- Public and portal pages use a restrictive meta Content Security Policy, external module bootstraps and no-referrer metadata. GitHub Pages does not provide application-controlled response headers; the meta policy is defense in depth, not frame-embedding protection or a substitute for escaping. Verify the live Firebase SDK and reCAPTCHA after setup; update permitted hosts deliberately for a new custom domain.
- Callable capacity is limited during the pilot (3 instances for protected operations, 2 for each public callable, concurrency 10). This is not a spending cap. Cloud logging, monitoring, actual quotas and billing alerts must be configured before release.
- The Firestore rules preserve verified owner-only account and account-active appointment reads; all direct client writes and operational paths remain denied. The index configuration uses default single-field indexes for filter + document-ID queries and exempts selected unqueried private/free-text fields. Never blindly remove existing project indexes; check actual edition and current index inventory.
- Public intake remains off by default and needs the reCAPTCHA site key plus enforced App Check. There is no public account registration, no payment processing, and no formal voting, membership renewal, mandatory service hours or student-facing monetary enforcement.

### Validation commands

Run `npm test` and `npm run check` with Node 22 or newer (no npm installation is required for these two scripts). With the root and Functions dependencies installed, Java 25 and the Firebase CLI downloaded, `npm run test:emulator` targets only the disposable `demo-lumen-network` project via loopback. With Playwright Chromium installed, `npm run test:browser` runs the four local mocked browser workflows. These operations are not deployments. No production authentication credentials, live student records, or reCAPTCHA secrets belong in the repository or the tests.

See [SECURITY_AUDIT.json](SECURITY_AUDIT.json) for the source review and remaining risks. No Academy integration is added in this generation: Network remains separate from Lumen Connect and its Academy to avoid unapproved cross-project identity or data sharing.

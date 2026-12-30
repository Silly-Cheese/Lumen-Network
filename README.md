# Lumen Network

Generation 3 — standalone Network portal with invitation-only access, Firebase Authentication, Firestore, and Cloud Functions, intended for GitHub Pages. This Firebase project is **separate from Lumen Connect**.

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

Generation 3 adds appointment-based leadership, invitation-only account provisioning, four standing committees, and optional-account membership registers. Document review, meeting records, service, finance, and initiative workflows remain future generations. **All Firebase setups, rule deployments, Functions deployments and GitHub Pages activation are deferred until Generation 8.**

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

The only Firestore reads are the signed-in verified user's account document and their own appointments subcollection, provided the parent account is active. No client writes are allowed, including privilege changes and all planned collections. Admin console/server operations bypass security rules and must be controlled through trusted administrators. The current portal refreshes account access on sign-in and explicitly on demand; future operational reads and writes must verify live appointment scopes server-side.

Do not share the portal broadly or collect students' records until the deployed rules are tested in Firebase's emulator or an isolated test project with verified, unverified, revoked, and unrelated accounts. Future document submissions will store HTTPS document links, not files; private records must be shared only with authorized reviewers. Optional $2 membership contributions remain with the participating school and will not be processed in the portal.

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
4. Linked Document Center, bylaws, meeting minutes and revision tracking.
5. Service Request Center, Action Center, escalation and communications.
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

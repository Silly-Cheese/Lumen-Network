# Lumen Network

Generation 2 — standalone Network portal with invitation-only access, Firebase Authentication, Firestore, and Cloud Functions, intended for GitHub Pages. This Firebase project is **separate from Lumen Connect**.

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

Document review, membership, committee, meeting, service, finance, and initiative workflows remain future generations. **All Firebase setups, rule deployments, Functions deployments and GitHub Pages activation are deferred until Generation 8.**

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

The console is the initial trusted account provisioning mechanism. Normal clients cannot create Network accounts or directly change role/status documents. Generation 2 permits the executive administrator or director to assign/release DR appointments through the protected directory function; the target must have an existing active Network account. Do not store passwords in Firestore. Broader account invitations will be implemented in a later release.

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
node --test tests/appointments.test.mjs tests/directory.test.mjs tests/directory-service.test.mjs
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
3. Leadership appointments, invitation management, committees and membership registers.
4. Linked Document Center, bylaws, meeting minutes and revision tracking.
5. Service Request Center, Action Center, escalation and communications.
6. Initiatives, optional school-held contributions and impact records.
7. Public Network presence, establishment applications and chapter discovery.
8. Final integration, Academy/impact portfolio work as feasible, end-to-end validation, Firebase setup and deployment, and GitHub Pages activation.

Cloud Functions deployment requires a compatible Firebase billing configuration; review pricing, budgets, and production runtime configuration at final rollout. No billing or cloud resources are created in this generation.

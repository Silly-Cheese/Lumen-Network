# Lumen Network

Generation 1 — standalone, invitation-only Network portal using Firebase Authentication and Firestore, hosted from GitHub Pages. This Firebase project is **separate from Lumen Connect**.

## What is implemented

- Responsive sign-in page, password visibility toggle, password reset, sign-out.
- Email verification gate.
- Live server checks for provisioned account status and active appointments.
- Multi-appointment workspace selector, role-aware overview, account and appointment screens.
- No public signup interface, no user-editable roles, no mock credentials or fake records. A Firebase Auth account alone grants no data access; only a provisioned, verified account with an active appointment can open a workspace.
- Read-only, default-deny prototype Firestore rules for the two account paths.

Districts, chapters, document review, initiative, membership, financial and request workflows are future generations, not live modules in this release.

## Activation steps

### 1. Firebase project

Open [Firebase Console](https://console.firebase.google.com/project/lumen-network-cb42e/overview).

1. Authentication → Get started → Sign-in method → enable **Email/Password**. Do not enable anonymous sign-in.
2. Authentication → Settings → Authorized domains → add `silly-cheese.github.io` (without protocol or path).
3. Firestore Database → Create database, with production/restricted rules if this project does not already have a database. Choose the region deliberately; the repository does not create or configure the database.
4. Deploy the repository's Firestore rules **before collecting or entering student records**. They restrict the first generation to read-only, owner-specific account and appointment data.

From the repository root on Windows PowerShell:

```powershell
npx.cmd -y firebase-tools@latest login
npx.cmd -y firebase-tools@latest deploy --only firestore:rules --project lumen-network-cb42e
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

The console is the trusted provisioning mechanism in Generation 1. Normal clients cannot create accounts, change status, or create appointments. Do not store passwords in Firestore. Account provisioning and invitations will be implemented as privileged backend operations in a later release.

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

Use a current Node.js version:

```powershell
node --test tests/appointments.test.mjs
```

For frontend preview, serve the `docs` directory over HTTP (for example, `python -m http.server 8000 --directory docs`); opening index.html directly with file:// will not load modules correctly. Ensure localhost is authorized in Firebase if you intend to use it for testing.

## Security boundary and rollout

The only Firestore reads are the signed-in verified user's account document and their own appointments subcollection, provided the parent account is active. No client writes are allowed, including privilege changes and all planned collections. Admin console/server operations bypass security rules and must be controlled through trusted administrators. The current portal refreshes account access on sign-in and explicitly on demand; future operational reads and writes must verify live appointment scopes server-side.

Do not share the portal broadly or collect students' records until the deployed rules are tested in Firebase's emulator or an isolated test project with verified, unverified, revoked, and unrelated accounts. Future document submissions will store HTTPS document links, not files; private records must be shared only with authorized reviewers. Optional $2 membership contributions remain with the participating school and will not be processed in the portal.

### Rules verification checklist

Before going live, use the emulator to verify: unauthenticated and unverified reads are denied; verified owners can read only their own account; active owners can list their own appointments; suspended owners cannot read appointments; unrelated users cannot read either path; every client create, update and delete is denied; and no future collection grants access. For this generation, there are no client writes, counters, editable permission fields or ownership transfers, so write-based schema/ownership/timestamp/privilege-escalation bypass attempts all fall under the deny rules. This is a starting ruleset, not a completed production security audit.

# Lumen Network | Generation 8 launch guide

**Release candidate. Do not collect student records or open public intake until validation passes.** This guide targets the existing project `lumen-network-cb42e` and GitHub repository `Silly-Cheese/Lumen-Network`. It does not create a different Firebase project, install Firebase Storage, or deploy Firebase Hosting. GitHub Pages serves the static app from `docs/`.

## 1. Verify the release locally or in GitHub Actions

Open [the repository's Actions tab](https://github.com/Silly-Cheese/Lumen-Network/actions). The validation workflow runs separate repository, emulator and browser jobs. It uses **no production credentials, no real school/student records, and no deployment**.

Recommended tools: Git, Node.js 22, npm, and Java JDK 25 (for the current Firestore emulator). Install Java and ensure `java -version` shows the required version. If the GitHub Actions checks have not run or fail, run the commands below in **Windows PowerShell** and resolve failures before proceeding. Run this block only once to clone if you do not already have a copy:

```powershell
git clone https://github.com/Silly-Cheese/Lumen-Network.git
cd Lumen-Network
```

If you already have the repository, open PowerShell in its folder and use `git pull --ff-only origin main` instead of cloning again.

```powershell
node --version
java -version
npm.cmd run check
if ($LASTEXITCODE -ne 0) { throw "Release preflight failed." }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw "Unit tests failed." }
npm.cmd install
if ($LASTEXITCODE -ne 0) { throw "Test dependency installation failed." }
npm.cmd --prefix functions install
if ($LASTEXITCODE -ne 0) { throw "Functions dependency installation failed." }
npm.cmd run test:emulator
if ($LASTEXITCODE -ne 0) { throw "Emulator validation failed." }
npx.cmd playwright install chromium
if ($LASTEXITCODE -ne 0) { throw "Chromium installation failed." }
npm.cmd run test:browser
if ($LASTEXITCODE -ne 0) { throw "Browser validation failed." }
```

The emulator command uses `demo-lumen-network` and loopback ports (Auth 9099, Firestore 8080, Functions 5001). It runs actual rule and callable tests rather than connecting to the live project. The browser scripts intercept Firebase imports and use in-memory fixtures. Neither validates production indexes or live backend configuration; perform the pilot described below. If port conflicts occur, stop the existing local emulator or adjust both config and tests consistently. The test dependencies are pinned where verified; install produces local lockfiles. Review/commit generated locks after a successful install if reproducible dependency locking is desired.

## 2. Inspect the **existing** Firebase project (do not use firebase init)

Open [Firebase Console for lumen-network-cb42e](https://console.firebase.google.com/project/lumen-network-cb42e/overview). Sign in yourself using an account authorized to manage this project. Never paste credentials, refresh tokens, service-account keys, or other secrets into chat or GitHub.

Verify the web app config matches `docs/assets/firebase-app.mjs`. The code expects the default Firestore native database and Cloud Functions in `us-central1`.

```powershell
npx.cmd -y firebase-tools@latest --version
npx.cmd -y firebase-tools@latest login
npx.cmd -y firebase-tools@latest projects:list
npx.cmd -y firebase-tools@latest firestore:databases:list --project lumen-network-cb42e
npx.cmd -y firebase-tools@latest firestore:databases:get "(default)" --project lumen-network-cb42e
```

Confirm the listed project and database ID, edition and location. If the default database does not exist, create it from Firebase Console → Firestore Database → Create database. For the existing native Firestore queries and automatic indexes this release targets **Standard edition** in native mode. Choose the location consciously (consider proximity to the Functions region and your school partners; location is a project decision). Use restrictive production rules, not test mode. If the installed database is Enterprise/native or another edition, do not assume the Standard indexing config applies; verify its edition and query/index behavior before proceeding.

### Billing and cost controls

Cloud Functions deployment requires a project with the appropriate **Blaze** billing plan. Do not enable a billable plan unless the authorized project/billing owner approves it. Configure budget alerts and monitoring, review the Cloud Functions, Firestore quotas/pricing, and keep intake closed during testing. Free allowances are not spending guarantees, and alerts and max-instance settings are not hard spending caps.

### Authentication setup

In Firebase Console:

1. Authentication → Get started (if necessary) → Sign-in method → **Email/Password** → Enable.
2. Authentication → Settings → Authorized domains → add `silly-cheese.github.io`. Use the hostname without protocol or path. If you use a custom domain later, authorize that hostname too.
3. Do not enable anonymous authentication. There is no public signup form; Firebase Auth credentials do not confer a Network role. If your Auth configuration supports disabling end-user account self-creation while retaining Admin SDK invitations, test that setting before enabling it. Do not use open Firestore rules to work around authentication failures.
4. Configure the password reset and verification email templates with the Lumen Foundation identity, accurate sender details, and tested action links.

## 3. Deploy security before data

Only continue after the previous validation checks and environment review pass. **Review the live project's existing rules and indexes first**, including preserving any unrelated needed configuration. This repository assumes a dedicated project. The rules allow verified owner-only account/appointment reads, not direct client writes or operational collections. The index file uses the default single-field index modes because each scoped query uses either a single equality, `in`, or array-contains filter with document-ID ordering. Selected unqueried large/private fields are exempted to reduce indexing overhead; they remain protected by rules and server authorization. Check existing index inventory before deploying to avoid removing indexes used by other applications. Do not use `--force` or approve unintended index deletion.

```powershell
npm.cmd run check
if ($LASTEXITCODE -ne 0) { throw "Release preflight failed." }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw "Unit tests failed." }
npx.cmd -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project lumen-network-cb42e
if ($LASTEXITCODE -ne 0) { throw "Rules or indexes deployment failed." }
npx.cmd -y firebase-tools@latest deploy --only functions --project lumen-network-cb42e
if ($LASTEXITCODE -ne 0) { throw "Functions deployment failed." }
npx.cmd -y firebase-tools@latest functions:list --project lumen-network-cb42e
```

Check that the 16 exported callable Functions appear in the intended project/region. Check Firestore → Rules and Indexes for the deployed rules and index status. If a query reports a missing index in the actual project, inspect the exact query/index requirement; update the checked-in index configuration and deploy it after review. The Firestore emulator is not a production index validator.

## 4. Bootstrap the first Executive Administrator from PowerShell

This is the sole initial account grant. The local-only script creates both the account and its executive appointment in a single transaction, plus a one-time marker. It cannot be run from a website, does not relax any Firestore rules, and refuses to overwrite a prior or partially provisioned Network. It needs Google Cloud IAM access independently of Firebase Auth.

1. In [Firebase Authentication → Users](https://console.firebase.google.com/project/lumen-network-cb42e/authentication/users), add **your actual administrative email address** with a strong temporary password. Copy the exact UID from that enabled account. Do not record its password in GitHub or Firestore.
2. Install the [Google Cloud CLI for Windows](https://cloud.google.com/sdk/docs/install-sdk) if `gcloud` is not already available. Use the **authorized project administrator's** Google account. Firebase CLI login and Google Cloud Application Default Credentials are separate.
3. From the repository root in PowerShell, after deploying restrictive rules and verifying the default Firestore database:

```powershell
npm.cmd --prefix functions install
if ($LASTEXITCODE -ne 0) { throw "Functions dependencies failed." }
gcloud auth application-default login --project=lumen-network-cb42e
if ($LASTEXITCODE -ne 0) { throw "Google Cloud authentication failed." }
node scripts/bootstrap-admin.mjs
if ($LASTEXITCODE -ne 0) { throw "Administrator bootstrap stopped." }
```

The script asks for the UID and display name, then requires you to compare and re-enter the UID and type `BOOTSTRAP`. The script **does not look up the UID in Authentication** (standard Google Cloud user ADC supports Firestore but the Firebase Auth Admin SDK has an additional OAuth-client requirement). The console confirmation is therefore essential. It leaves the Auth account and its verification status unchanged. It creates these server-side Firestore records:

- `networkAccounts/{UID}`: displayName, status = active, createdAt.
- `networkAccounts/{UID}/appointments/executive-admin`: role = executive_admin, scopeType = network, scopeId = network, scopeLabel = Lumen Network, status = active, createdAt.
- `networkSettings/initialExecutiveBootstrap`: the UID and timestamp, a server-only one-time marker.

If the existing account already has the exact active executive appointment, the script reports that and makes no changes. If another account or incomplete provisioning exists, it stops. It is not a recovery, account-deletion or administrator-reassignment tool. Do not delete the marker to bypass this guard.

When finished, revoke the local ADC session if you no longer need it:

```powershell
gcloud auth application-default revoke
```

Once Pages is live, use the portal's Forgot password option if needed, sign in, request the verification email and verify it. Select "I've verified my email." No other person should use your administrator account; provision subsequent leaders through Invitations.

To immediately revoke operational access for a user, set the specific `networkAccounts/{uid}.status` to `suspended` (not the entire database rules), release their canonical appointments using authorized portal roles, and disable/revoke the Auth account as appropriate. A suspended account can read only its own status to show an access message; server operations and appointment reads are denied. Do not suspend the only administrator without a recovery plan. There is no self-service role escalation.

## 5. Activate GitHub Pages

After Functions and rules are deployed:

1. Open [GitHub Pages settings](https://github.com/Silly-Cheese/Lumen-Network/settings/pages).
2. Build and deployment → Source → **Deploy from a branch**.
3. Choose `main` and **/docs** → Save.
4. Wait for the Pages build and confirm the URL, HTTPS and deployment commit.

Expected URLs (verify after activation):

- Public site: `https://silly-cheese.github.io/Lumen-Network/`
- Private portal: `https://silly-cheese.github.io/Lumen-Network/portal.html`

The public site is not a login form. Use its Network portal button to sign in. GitHub Pages is static; no npm frontend build, Firebase Hosting or file-upload Storage is required. The site uses responsive existing branding, not a proprietary copied interface.

## 6. Activate public establishment applications without reCAPTCHA

The account-free public application form does not use reCAPTCHA or App Check. It does not create an authentication account, publish submissions, or establish a chapter automatically. Leadership must independently verify the adult school contact and school authorization before approval.

The change deliberately treats any older open-intake setting as closed until a Network administrator opens intake again. Deploy the updated source and the single public submit callable before reopening. On an existing setup, from a clean/safely synchronized repository root:

```powershell
git pull --ff-only origin main
if ($LASTEXITCODE -ne 0) { throw "Repository update failed." }
npm.cmd run check
if ($LASTEXITCODE -ne 0) { throw "Release check failed." }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw "Tests failed." }
npm.cmd run test:emulator
if ($LASTEXITCODE -ne 0) { throw "Emulator validation failed." }
npm.cmd run test:browser
if ($LASTEXITCODE -ne 0) { throw "Browser validation failed." }
npx.cmd -y firebase-tools@latest deploy --only "functions:networkSubmitEstablishment,functions:networkPublic,functions:networkExpansion,functions:networkManageExpansion" --project lumen-network-cb42e
```

The four callables share public intake mode and setting logic; redeploy all four together. Existing Firestore rules, indexes and administrator accounts are unchanged. Confirm the GitHub Pages deployment has rebuilt; sign in as authorized central leadership → **Establishment applications**. Open intake for a controlled pilot. Test an account-free application with synthetic data, receipt, review, routing and closing intake; confirm a fresh submission is blocked after closing. Finally open intake when school consent, privacy and monitoring are ready.

The submit endpoint has strict fields and lengths, a hidden spam trap, idempotent receipt retries, two-instance capacity, and transactional caps of 30 accepted applications globally, three for each normalized school, and three per normalized contact-email hash per UTC day. No raw IP or email is stored in throttle records. The trap and caps are not bot verification, and do not prevent all traffic, spoofed contacts, exhausted quotas or charges. Monitor traffic and billing; close intake immediately if abuse occurs. Do not globally enable App Check enforcement without separately configuring/testing compatible clients.

## 7. Production pilot checklist (synthetic data only)

Complete the checklist using controlled test identities and non-personal test documents. Remove/retire test data after verifying it; avoid deleting active real records.

- [ ] Verified administrator can enter the portal; unverified, unprovisioned and suspended accounts cannot enter an operational workspace.
- [ ] Direct anonymous/cross-user Firestore queries and all client writes are denied; active verified accounts see only their own metadata.
- [ ] Executive appoints a Director, both can create two districts, DR roles cannot create districts, DRs see only assigned schools.
- [ ] Create a chapter in an active district, invite faculty/student leadership, confirm email setup and role boundaries. No ordinary member email is exposed in central invitation history.
- [ ] Register a synthetic school-only member, confirm committee filtering, link/release an optional account, suspend an appointment and confirm stale tokens fail.
- [ ] Submit and review linked bylaws, record meeting minutes, verify unsubmitted/private membership links remain local.
- [ ] Submit a service request, route/escalate and reply; confirm announcements and notifications stay scoped when a chapter transfers.
- [ ] Create a voluntary initiative, record/correct impact, and confirm only appropriate aggregate data reaches oversight.
- [ ] Record a voluntary school contribution: three × $2 = $6, no central funds, no named payer or membership condition. Confirm central and DR ledger access is denied.
- [ ] Request a school-approved public profile; verify central publication, no private fields in raw callable responses, and withdrawal/transfer suppression.
- [ ] Confirm legacy/closed intake rejects new submissions; open explicitly, test a synthetic account-free receipt, trap rejection, contact/school/global caps, route/recommend/establish, duplicate guard and contact redaction; close intake after the test until ready.
- [ ] Test public and private pages on desktop and phone: sign-in, sign-out, session cleanup, forms, dialogs, messages, external links, navigation, no CSP errors or horizontal overflow.
- [ ] Review logs for errors without student detail, billing and quota monitoring, backup/retention processes, school document sharing permissions, public privacy notice and designated school contacts.
- [ ] Review/approve launch with the responsible Network and school administrators before storing real student information.

### If something fails

Do not loosen Firestore rules, publish private data, commit a secret, or bypass staff approval or server validation to get a failing test to pass. Keep intake closed. Check the intended Firebase project, applied rules/indexes, verified Auth UID, live appointment/role, browser CSP, and callable error codes. If needed, redeploy the last verified safe Firebase rules/functions and restore the appropriate Pages deployment after reviewing compatibility. Use the project's Firestore/Functions console and GitHub Actions results, not hardcoded mock credentials.

**Deployment status at source handoff:** code and dependency-free tests are prepared. Actual CLI installation/authentication, Firestore instance/edition, rules compilation, remote deployment, Pages activation, public intake, live browser tests and operation with real records must be verified by an authorized operator. No live billing, hosting, emails, accounts or school data were created by the release build.

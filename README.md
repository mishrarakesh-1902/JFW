
# Jobs for Women

For AWS deployment use [HANDOFF.md](HANDOFF.md). The Compose stack includes authenticated MongoDB and Amazon SES SMTP configuration. Gmail instructions below are for local development.

Jobs for Women supports candidate onboarding, organization verification, job discovery, hiring, and administrative moderation. This repository contains the React and TypeScript frontend, the Express API, and the MongoDB persistence layer.

## Run the frontend and backend separately

Use Node.js 22.12 or later and a running MongoDB instance.

```powershell
npm.cmd ci
if (!(Test-Path backend/.env)) { Copy-Item backend/.env.example backend/.env }
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

On a fresh checkout, save the generated value as `AUTH_SECRET` in `backend/.env`. Choose a unique value for each environment. Set `MONGODB_URI` to your development database. To create an administrator, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` temporarily and run `npm.cmd run seed` from `backend`.

Open two PowerShell terminals in the project root. Run the backend in the first terminal.

```powershell
cd backend
npm.cmd run dev
```

Run the frontend in the second terminal.

```powershell
cd frontend
npm.cmd run dev
```

Open http://localhost:5173 for the portal or http://localhost:5173/admin/login for administrator sign-in. The API listens on port 4000. The frontend proxies API requests to that port during development. Remove the administrator password from the environment after seeding. Configure Gmail SMTP in `backend/.env` for interactive signup and password recovery. The automated suites use isolated test delivery. The development file provider keeps uploads under `backend/.private`.

The repository uses npm workspaces and one lockfile. Install dependencies once from the project root. The root `npm.cmd run dev` command also remains available to start both apps together.

## Configuration

| Variable | Purpose |
| --- | --- |
| `NODE_ENV`, `PORT` | Runtime mode and API port |
| `APP_ORIGIN` | Exact browser origin for CORS, cookie-backed write requests, and email links |
| `MONGODB_URI` | MongoDB connection string |
| `AUTH_SECRET` | Random signing and token hashing secret, at least 32 characters |
| `OTP_HMAC_SECRET` | Separate random secret of at least 32 characters, required in production |
| `OTP_MINUTES`, `OTP_COOLDOWN_SECONDS`, `OTP_MAX_ATTEMPTS`, `OTP_DAILY_LIMIT` | Expiry, cooldown, attempt limit up to five, and daily sends per account and address |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_NAME`, `EMAIL_REPLY_TO` | SMTP host and port, Gmail address, Google App Password, sender display name, and optional reply-to address |
| `TRUST_PROXY` | Use 1 when exactly one trusted reverse proxy sits in front of Express |
| `LOCAL_UPLOAD_DIR` | Private resume directory. Production requires a separate Linux mount |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Administrator seed credentials |
| `TEST_MONGODB_URI` | Optional MongoDB server for integration tests |
| `VITE_API_BASE` | Optional frontend API base URL in `frontend/.env`. Defaults to /api/v1 |
| `VITE_SUPPORT_EMAIL` | Contact displayed on verification status pages |

## Private resume storage on the AWS host

The API accepts unencrypted PDF resumes up to 5 MiB. MongoDB holds metadata and access records. Profile replacements remove the old profile file. Submitted applications retain independent copies.

On the Linux host, confirm persistent disk space and prepare the directory once before Compose starts. The node user in the runtime image normally uses UID and GID 1000. Adjust ownership for any host user mapping.

```sh
sudo install -d -m 0700 -o 1000 -g 1000 /srv/jobsforwomen/resumes
```

Compose mounts that directory at /app/backend/.private. The API checks the mount and write access at startup. Never serve the directory through Traefik or a static file server. Keep it on encrypted persistent storage and back it up together with MongoDB. Monitor free space. Restore both on a replacement host. Existing files are not automatically migrated. Preserve their generated keys when copying any authorized local data.

Before release, upload a test resume, submit an application, replace the profile resume, recreate the app container and verify both downloads as authorized users. Check that unrelated users cannot download them.

## API and data model

The [OpenAPI specification](openapi.json) lists the versioned routes at `/api/v1`. JSON responses use `success`, `message`, and `data`, with `errors` on field validation failures. Downloads return private attachments. Sign-in and refresh set HTTP-only cookies.

- **Auth** supports candidate and recruiter registration, role-specific sign-in, email OTP, password recovery, refresh, logout, and settings.
- **Candidate** supports profile section drafts, onboarding progress, resume and image uploads, submission, and a dashboard.
- **Recruiter** supports profile section drafts, separate organization data, submission, and a dashboard.
- **Admin** supports metrics, role and verification queues, account lookup, private document review, decisions, suspension, reactivation, and audit history.

The data model includes User, JobSeekerProfile, RecruiterProfile, Organization, EmailVerificationChallenge, PasswordResetToken, RefreshSession, UploadedAsset, VerificationDocument, ProfileReview, Notification, and AuditLog. Recruiter profiles reference organizations. Each public registration creates its own organization record, which avoids assigning company membership from an email domain or display name.

## Gmail SMTP

1. Turn on [Google 2-Step Verification](https://support.google.com/accounts/answer/185839).
2. Open [Google App Passwords](https://myaccount.google.com/apppasswords), name the password **Jobs for Women**, and create it.
3. Edit `backend/.env`. Set `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER` to the full Gmail address, `SMTP_PASS` to the App Password, and `EMAIL_FROM_NAME="Jobs for Women"`. Port 587 also works and requires STARTTLS.
4. From `backend`, run `npm.cmd run test:email`. It sends one message to the configured Gmail inbox. Restart the backend and register with an inbox you control. Verify the OTP, and try Forgot Password or approve a test profile as an administrator to exercise the other messages.

SMTP supports delivery retries through the existing notification outbox. A stable Message-ID helps correlate retries. Gmail acceptance does not guarantee inbox placement or duplicate suppression.

## Checks

See [the Phase 2 implementation and testing guide](PHASE2.md) for marketplace workflows, data and index changes, environment settings, and verification coverage.

```powershell
npm.cmd run lint
npm.cmd test
npm.cmd run test:browser
npm.cmd run build
```

The integration and browser suites create and drop uniquely named test databases. Use a local or dedicated test MongoDB server. The browser test starts isolated API and Vite servers on ports 4100 and 4173. Override them with `JFW_TEST_API_PORT` and `JFW_TEST_WEB_PORT` if a port is already occupied. It uses Microsoft Edge by default. Set `PLAYWRIGHT_CHANNEL` to use another installed Playwright browser channel.

## Administrator enrollment

Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the provisioning environment. Run `npm.cmd run seed` from the project root, then clear the provisioning variables. Existing accounts are unchanged. Sign in at `/admin/login` using the administrator email and password.

## Legacy trust migration

Run the read-only preflight against a restored copy first. Use a database identity with read-only privileges for preflight. Supply the connection string securely as `MIGRATION_MONGODB_URI` and run:

```powershell
npm.cmd run migrate:trust-v1 -w @jfw/backend
```

Review the aggregate counts and duplicate groups. Approvals with a matching administrator review and audit entry can be carried forward. Legacy approvals without evidence go back to the profile owner for resubmission. Non-admin accounts that previously verified without a recorded modern challenge must verify again. Job and application records are retained. Listings from ineligible recruiters are unavailable in discovery and blocked at application submission.

For an approved run, take and verify a backup, pause application writes, set `MIGRATION_CONFIRM_DATABASE` to the exact intended database name, and rerun with `-- --apply`. The script uses compare-and-set updates and can be rerun. Keep the backup and dry-run output. If recovery is needed, restore the snapshot to a separate database and reconcile reviewed profile records before resuming writes. Production eligibility checks apply regardless of when the migration runs.

## Production deployment

Set the production environment, build from the project root with `npm run build`, then run `npm start`. Express serves the API and the built assets from `frontend/dist`. Terminate HTTPS at the load balancer, set the exact public origin, and configure MongoDB with authentication and backups. Mount the private resume directory and configure SMTP. Configure access logging and alerts for mail failures without recording credentials, private documents, reset links, or OTPs.

Before a multi-replica rollout, use a shared rate-limit store. Define retention and deletion procedures for profiles, verification documents, audit records, and backups. Review the public policy copy against the actual operating jurisdiction and privacy practices.

Business identifiers receive format checks and administrators review the submitted information. Government-record verification requires a separate authorized integration.

## Implementation report

The starting code already had role-based onboarding, cookie sessions, private uploads, an admin review queue, job publishing and discovery, saved jobs, applications, interviews, reports, testimonials, and scheduled marketplace maintenance. Those workflows continue to use the existing Express API, Mongoose models, React Query cache, and React workspace.

| Area | Changes |
| --- | --- |
| Authentication | Removed the fixed development OTP and development email logging. Signup and resend create a random six-digit challenge, store a purpose-, account-, and address-bound HMAC, and send the verification message through Nodemailer. Verification enforces expiry, replacement, attempt caps, and one-time consumption. Signup retains an unverified account if delivery fails. Password-confirmed email correction invalidates the old challenge. Account checks and session versioning protect access after suspension, credential changes, and logout from all devices. |
| Profile review | Removed self-approval. Review status and email verification remain independent of account status. Profile owners get a live status view, and administrators check the submitted revision before approving, rejecting, or requesting corrections. Review history, candidate-facing reasons, internal review notes, notifications, and audit records are stored separately. |
| Administration | Added company search and review links, filtered CSV exports of account IDs and status, date-filtered analytics, administrator notifications, and mandatory administrator approval for submitted jobs. Administrator review uses the existing session and role checks. |
| Marketplace | Discovery and saved job availability require a matching recruiter and organization pair. Recruiters can record offer terms and attach a private PDF. Candidates can accept or decline an open offer once. Selection requires acceptance. The application tracker and timeline reflect the recorded actions. |
| Migration and operation | Production access requires evidence of email verification and administrator approval. A versioned migration reports duplicate candidates for unique indexes and legacy trust counts, preserves documented approvals, and routes other approvals back for review. Added database readiness and deployment configuration checks. |

### Data and file changes

- The analytics module is `backend/server/analytics.ts`. The migration entry point is `backend/server/migrate-trust-v1.ts`.
- The existing User, RefreshSession, Profile, ProfileReview, AuditLog, JobApplication, and EmailDelivery schemas gained lifecycle and security fields. `OtpSendBudget` is a new collection. OTP budget buckets have a TTL index. Job publications, application submissions, and hiring event date aggregates have supporting indexes. Existing uniqueness constraints remain in place.
- Backend changes are in `auth.ts`, `core.ts`, `profile.ts`, `admin.ts`, `jobs.ts`, `applications.ts`, `community.ts`, `market-service.ts`, `models.ts`, `market-models.ts`, `assets.ts`, `app.ts`, `index.ts`, and `seed.ts` under `backend/server`.
- UI changes are in `auth.tsx`, `admin.tsx`, `onboarding.tsx`, `applications.tsx`, `workspace.tsx`, `main.tsx`, `lib.ts`, `market-overview.tsx`, `recruiter-market.tsx`, and `styles.css` under `frontend/src`. Shared application validation is in `shared/marketplace.ts`.
- The OpenAPI file documents email correction, organization filters, platform analytics and settings, offer creation and response, legacy offer downloads, notification counts, and readiness. Configuration examples, test runners, and both integration suites were updated.

### Acceptance and launch checks

1. Run the frontend and API against a dedicated test database. Configure Gmail SMTP and a test inbox you control. Register both roles, verify each inbox, complete onboarding, upload the required files, and submit both profiles. Confirm pending profiles cannot enter the marketplace.
2. Enroll a test administrator and approve the latest submissions. Check administrator notifications and the profile review history. Publish a test job, save and apply as the candidate, shortlist and schedule an interview as the recruiter, then send and accept an offer. Select the candidate after acceptance. Verify the application timeline and analytics.
3. Suspend and reactivate the test recruiter. Confirm their old session is invalid, the listing becomes unavailable while suspended, and existing applications are retained. Review audit entries.
4. Repeat against the deployed test environment with a real verified email sender, mounted resume storage, TLS, and a replica set. Verify background delivery and restore procedures. Set up shared IP throttling before a multi-replica rollout. Approve the legacy trust plan and verify a backup before applying it to any live database.

Local integration and browser coverage uses isolated databases and test email delivery. Public signup still exposes duplicate-account conflicts, and the IP limiter remains process-local. Daily and weekly alert email is delayed per listing. Managed taxonomy editing and a dedicated signed-out suspension status page remain open. Production acceptance also depends on live Gmail SMTP delivery, mounted resume storage validation, and review of the actual legacy data.


### Verification completed

- Ten API integration scenarios passed on a disposable MongoDB replica set with transactions enabled. Coverage includes OTP delivery failure and challenge replacement, stale review rejection, suspension, concurrent application submission, private document access, and offer response concurrency.
- Both Edge browser scenarios passed. They cover mobile registration and onboarding, and the job publishing, discovery, and application handoff. The Windows sandbox required a temporary test-process compatibility shim for Node's user lookup and manual shutdown of the test web servers.
- TypeScript, ESLint, and the frontend and backend production builds passed. Rollup emitted annotation warnings from the installed Zod dependency.
- A production-mode smoke test verified database readiness, secure cookies, protected administrator endpoints, and restricted access for legacy verification and approval flags. Migration dry-run, apply, and repeated apply passed on disposable fixture data.

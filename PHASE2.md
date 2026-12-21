
# Phase 2 marketplace

## Implementation

The marketplace extends the existing Express API, MongoDB connection, account sessions, role checks, profile approvals, organization records, secure uploads, mail provider, audit log, navigation, design system, and React Query cache. Existing accounts can continue using the same credentials and profiles.

- **Candidates** can search and filter open jobs, view company and role information, save jobs, see recently viewed jobs, get rules-based recommendations, create alerts, report listings, and submit testimonials. The application wizard supports automatic drafts, a separate private resume, screening answers, a cover letter, and consent. The tracker supports filtering, application timelines, private notes, withdrawal, and archiving.
- **Recruiters** can draft, preview, edit, publish, pause, close, and archive jobs. They can review submitted applications and resume versions for jobs they own, record internal notes, update recruitment status, and schedule or reschedule interviews.
- **Administrators** can moderate jobs and testimonials, review reports, inspect application timelines without access to private candidate details, and view marketplace metrics. Testimonials appear publicly only when published with active consent.

## Source map

| Files | Responsibility |
| --- | --- |
| `shared/marketplace.ts` | Validation, filter criteria, screening answers, and common enums |
| `backend/server/market-models.ts` | Marketplace collections and indexes |
| `backend/server/jobs.ts` | Job discovery, bookmarks, history, recruiter publishing, and job moderation |
| `backend/server/applications.ts` | Drafts, applications, notes, interview details, resume access, and timelines |
| `backend/server/community.ts` | Alerts, notifications, reports, and testimonial moderation |
| `backend/server/market-service.ts`, `market-worker.ts` | Eligibility, matching, transactions, maintenance, and email delivery |
| `frontend/src/discover.tsx`, `market-ui.tsx`, `market-overview.tsx` | Job cards, details, filters, and dashboards |
| `frontend/src/applications.tsx`, `recruiter-market.tsx`, `community.tsx` | Wizard, tracker, hiring and moderation screens |
| `workspace.tsx`, `public.tsx`, `styles.css` | Navigation, landing testimonials, and responsive layouts |
| `tests/marketplace.test.ts`, `browser-tests/portal.spec.ts` | API and browser regression coverage |

## Data and API

The new collections are Job, JobApplication, ApplicationEvent, SavedJob, RecentlyViewedJob, HiddenRecommendation, JobAlert, Testimonial, JobReport, and EmailDelivery. Notification gains optional links and a sparse unique deduplication key. Job has a weighted MongoDB text index, publication and deadline indexes, and a unique slug. Candidate-job uniqueness applies to saves, viewing history, hidden recommendations, and applications. Candidate-job-report uniqueness prevents duplicate reports. Draft and viewing-history documents have TTL indexes.

Previous records require no data rewrite. Start the API with permission to create indexes, or create them during deployment before accepting requests. The API initializes registered models at startup. In production, use a MongoDB replica set or Atlas for transactional job and application writes. The local standalone MongoDB configuration serializes writes for each job within one API process.

The [OpenAPI specification](openapi.json) lists operations under `/jobs`, `/saved-jobs`, `/recently-viewed-jobs`, `/applications`, `/application-resumes`, `/recruiter`, `/job-alerts`, `/notifications`, `/testimonials`, and `/admin`. Requests use the existing cookie sessions and origin validation.

## Business rules and privacy

Discovery and submission check publication status, deadline, recruiter eligibility, and organization approval. The application’s compound unique index enforces one application per candidate per job. The API rechecks requirements and consent when submitting, saves snapshots of candidate and job information, and copies the selected resume into a private submission version. Recruiter access requires ownership of the job and an approved organization. Notes and recipient-specific fields are filtered by role. The application timeline records actual events. Archiving is separate from recruitment status.

Job descriptions are plain text and are escaped by React. Discoverable salaries are compared only within the same currency. The annualization convention is 12 months or 2,080 hours per year. Employer verification indicates platform approval. Applicant documents are served through authenticated HTTPS endpoints. Reports create a moderation queue and do not automatically remove a listing. Published testimonials can be withdrawn at any time.

## Configuration

| Variable | Behavior |
| --- | --- |
| `REQUIRE_JOB_MODERATION` | Defaults to false. Set to true to require admin review of new listings and edits to approved listings. Admin-unpublished jobs require approval before republication. |
| `MARKET_TRANSACTIONS` | Set to true with a MongoDB replica set. Required for production mode. |
| `MARKET_WORKER_INTERVAL_MS` | Defaults to 60,000 milliseconds. Controls alert matching, expiry, reminders, resume cleanup, and email delivery. |
| `APP_ORIGIN`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM_NAME` | Browser origin and Gmail SMTP settings. Test suites isolate mail delivery. |
| `LOCAL_UPLOAD_DIR` | Existing production private storage. Local development uses private local files. |

Drafts expire after 30 days without a save. Recently viewed entries expire after 90 days and are capped at 100. Unreferenced application uploads older than 35 days are eligible for cleanup. Submitted resume versions remain linked to their applications.

## Manual test

1. Start MongoDB and run `npm run dev` from both `backend` and `frontend`. Use separate browser sessions for the recruiter and candidate. Approve both profiles through the admin dashboard.
2. In the recruiter dashboard, open **Post a job**, fill out the required fields with a future deadline, save the draft, then publish. If moderation is enabled, approve it from **Job approvals** as an administrator.
3. In the candidate dashboard, open **Find jobs**, search for the title, open the listing, and save it. Check **Saved jobs**.
4. Apply with a profile resume or a new PDF. Save and exit to check draft persistence. Resume the draft, give consent, and submit. Confirm the tracker has the application and the bookmark was removed.
5. In **Applicants**, open the submission, view the resume, shortlist the candidate, and schedule an interview. In the candidate tracker, verify the timeline and interview details. Check the notification center.
6. Submit a testimonial, publish it through admin moderation, then verify the public landing page. Revoke consent and confirm the testimonial disappears.

## Verification and boundaries

Run `npm test`, `npm run test:browser`, `npm run lint`, and `npm run build` from the repository root. The implementation passed six Node test scenarios, two Edge browser scenarios, TypeScript, ESLint, and both production builds. Tests use isolated local MongoDB databases and development file storage. The API suite covers moderation, expiry, concurrent submission and closure, resume snapshots, interview changes, retries after a simulated email outage, and testimonial consent. Production Gmail SMTP, resume storage, replica-set failover, and multi-instance load require a configured deployment to verify.

Recommendation ranking uses a bounded pool of 600 matching listings. Daily and weekly email use delayed per-job delivery, with deduplication by alert and listing, rather than a consolidated digest. Recruiters send recorded offer terms. Candidates accept or decline from the tracker. Selection requires an accepted offer. Cover letters are text. Future work should add digest batching, advanced recruiter collaboration, and production load and recovery tests.

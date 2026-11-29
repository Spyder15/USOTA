# First Flight Fare

First Flight Fare is a TypeScript BPO operations platform, starting with travel-service enquiries. It includes a public travel-services site, secure client and operations portals, PostgreSQL-backed service requests, client-visible communication history, internal case notes, and audited staff actions.

**Travel requests are enquiries, not bookings.** No live airline inventory, fare search, GDS/API, reservation, PNR, ticketing, payment, email or SMS notification provider is connected. The site does not fabricate fares, booking confirmations, clients, testimonials or performance statistics.

## What is implemented

| Area | Current behavior | Not connected / unavailable |
| --- | --- | --- |
| Public website | First Flight Fare branding, responsive travel-services and BPO information, FAQ, contact/support placeholders, privacy and service-limit pages | Final legal terms, verified company details, customer references, accreditation or partnerships |
| Flight enquiry | Accessible one-way, return and multi-city request form, route/date/passenger/cabin validation, private request reference | Live inventory, fare comparison, booking, ticket, PNR, payments |
| Client portal | Account/profile, private service request list/detail, client-visible updates, additional-information messages, early request cancellation | Attachments, external email/SMS notifications, online booking management |
| Operations portal | Request queue, client account search/history, status changes, assignments, client-facing updates/outcomes, internal notes, audit history, basic status counts | Automated SLA, workforce scheduling, outbound notifications, exports |
| Access control | Better Auth sessions, privileged authenticator MFA with one-time recovery codes, client ownership and server-side role checks | Approved lost-factor recovery, email verification and password recovery delivery |
| Data protection | Encrypted contact number, append-only request events, audited administrative changes, nonce-based CSP and database-backed action limits | Approved privacy/retention/deletion rules, durable backup destination and production support contact |
| Module system | Travel active; Medical Billing and Legal/Audit Process Outsourcing disabled; Logistics marked coming soon | Future modules do not accept requests or process data |

Existing authentication, audit, financial-history, ledger and deposit-simulation infrastructure is retained in the repository and database. The old `/dashboard/*` and `/admin/*` product routes now redirect to the client and operations portals; financial records are not imported, rewritten or shown in the new travel product.

## Architecture

This is a Next.js modular monolith, not a set of microservices:

```text
app/
  (public pages, auth, client portal, operations portal, server actions)
src/
  db/          Drizzle schema and additive PostgreSQL migrations
  lib/         auth, access policies, request validation and state machine
  modules/     module registry and provider interfaces (travel starts here)
  server/      server-only, ownership-filtered client and operations queries
```

Shared authentication, role authorization, client records, service requests, event history, audit logging, and operational counts live outside the vertical-specific module registry. `src/modules/index.ts` is the module catalog. Only `travel` is active. The future module entries are descriptive; they have no workflow or data collection.

The flight provider boundary is `src/modules/travel/provider.ts`. Its current provider returns `UNCONFIGURED`. An approved API/GDS adapter must be implemented behind `FlightProvider`; no provider is contacted by the current UI.

## Local development

Requirements: Node.js 24 recommended, npm, and Docker Compose or a separately managed PostgreSQL instance.

```sh
npm ci
cp .env.example .env.local
```

Set unique local values for `AUTH_SECRET` and `PII_ENCRYPTION_KEY` (each base64-encoded random 32 bytes). Keep `.env.local` private. Configure `DATABASE_URL` for your local PostgreSQL. Existing local Compose defaults retain the prior database name to avoid destroying local data.

```sh
docker compose up -d --wait postgres
npm run db:migrate
```

For browser tests, create/bootstrap local synthetic identities with the repository’s guarded scripts:

```sh
USOTA_DEV_SEED_ENABLED=true npm run db:seed
USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED=true npm run db:bootstrap-admin
```

These are local-only setup scripts. They create synthetic accounts and legacy baseline rows; they do not create travel enquiries or customer records. Use unique local passwords from `SEED_MEMBER_PASSWORD` and `DEV_ADMIN_PASSWORD`. Never point these scripts at production.

```sh
npm run dev
```

Open `http://localhost:3000`. To use another port, set `BETTER_AUTH_URL` to that exact origin and pass the same port to `npm run dev -- --port 3001`.

### Environment configuration

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL runtime and migration connection |
| `AUTH_SECRET` | Better Auth secret (at least 32 characters) |
| `BETTER_AUTH_URL` | Canonical app URL; must match browser origin and use HTTPS in production |
| `PII_ENCRYPTION_KEY` | Separate base64-encoded 32-byte key used to encrypt contact numbers |
| `SUPPORT_EMAIL` | Optional company-provided customer-support email; omitted until supplied |
| `SUPPORT_PHONE` | Optional company-provided customer-support phone; omitted until supplied |
| `DEV_ADMIN_PASSWORD`, `SEED_MEMBER_PASSWORD` | Local synthetic account credentials only |
| `USOTA_DEV_SEED_ENABLED`, `USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED` | Explicit opt-ins for legacy local setup scripts; production is refused |
| `KYC_DOCUMENTS_ENABLED`, related KYC approval flags and key | Existing legacy encrypted KYC API is disabled by default; not part of travel intake |

Do not configure secrets as `NEXT_PUBLIC_*`. Payment, ledger-write, deposit simulator and investment-rule environment flags are legacy, not used to activate the travel-service workflow.

## Client and operations workflows

1. A visitor enters a one-way, return or multi-city itinerary. Browser and server validation checks required fields, different origin/destination, valid dates, and return-date order.
2. The visitor creates or signs into an account. Flight details are carried into the authenticated client request form.
3. The server validates the request again, creates a unique `FFF-YYYYMM-XXXXXXXX` request reference, stores the request and initial history event in one database transaction.
4. The client can view only their own request and `CLIENT`-visibility events. They may add a message or cancel a request while its status allows cancellation.
5. Active operations staff or administrators can review the queue, update allowed statuses, assign active operations staff, send a client-visible update, and add private internal notes. Admin-only role changes and sensitive case changes are audited.
6. Completing a request requires an outcome summary. It records the service outcome only; it is not an airline booking or ticket.

Statuses are `SUBMITTED`, `UNDER_REVIEW`, `AWAITING_CLIENT_INFORMATION`, `IN_PROGRESS`, `COMPLETED`, and `CANCELLED`. The transition map is enforced in server logic and by a database trigger. Event history is append-only. Clients cannot read internal notes or other clients’ records.

Documents are not accepted by travel requests. Do not collect passport, payment-card or other sensitive information in free-text fields. No external notification is sent; clients see updates after signing in.

## Operations and roles

- `user`: client access; sees and changes only their own profile and requests.
- `operations`: request queue, client records necessary to case handling, status updates, self-assignment of unassigned requests, and internal notes.
- `admin`: operations access plus administrator-only assignment and audited operations-role management.

Registration cannot choose a role. `requireUser`, `requireOperationsUser`, and `requireAdmin` enforce permissions on the server. Hiding a link is not treated as authorization.
Both staff roles must enroll an authenticator and verify each privileged session; save the
one-time recovery codes during enrollment. Enrollment initially uses the account password,
so existing staff must be independently verified through an owner-approved controlled
rollout. Lost-code recovery is not available until an identity-verification procedure is
approved. Role changes revoke the affected account's sessions.

## Migrations and recovery

Migration `0008_perpetual_invaders.sql` is additive to the existing database: it adds service-request status/visibility enums, request and immutable event-history tables, operations role authorization, and state/history guards. It does not delete or rewrite historical financial data.

**Deployment status (2026-11-29):** migration `0008` has been applied to local PostgreSQL and production Neon PostgreSQL. Before the production migration, a PostgreSQL 18 custom-format backup was created and verified with `pg_restore --list`; it is retained outside the repository in operator session storage. The production database and deployment are on migration `0008`.

The new additive MFA migration `0009_high_mandrill.sql` has only been applied to isolated
local test databases, not production. A synthetic PostgreSQL backup was restored and
verified locally; an approved durable production backup destination and a production
restore drill are still outstanding.

Before deploying a schema migration, take a database backup and verify the target environment. For managed production PostgreSQL, use the provider’s supported backup/snapshot and an approved maintenance window. For local PostgreSQL, a standard backup can be created with:

```sh
pg_dump --format=custom --file=first-flight-fare-before-0008.dump "$DATABASE_URL"
```

Apply checked-in migrations with `npm run db:migrate`. There is intentionally no destructive down migration: if an application release must be rolled back, roll back the application while retaining the additive tables and recorded case history. Correct records with new audited events/status transitions; do not delete request history or rewrite a completed record. See `docs/service-request-recovery.md`.

## Commands and checks

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm test` | Vitest unit and PGlite migration/integration tests |
| `npm run test:e2e` | Playwright browser journeys against a local PostgreSQL setup |
| `npm run build` | Optimized production build |
| `npm run db:generate` | Generate a Drizzle migration |
| `npm run db:migrate` | Apply checked-in migrations |

Browser tests need Playwright Chromium installed and a local migrated PostgreSQL database. They create synthetic test accounts and requests; do not run against production.
The Playwright configuration rejects non-loopback database URLs and production `NODE_ENV`; it must still be run against a disposable local database, not a tunnel forwarding to production. Authentication throttling is relaxed only for the development browser-test server.

## Deployment and unresolved integrations

The production site is **https://usota.vercel.app**, hosted on Vercel with Neon PostgreSQL. Commit `2902390` (`Transform app into First Flight Fare travel platform`) was deployed to production on 2026-11-29 after the database migration. The deployment was performed explicitly with the Vercel CLI; Git-based automatic deployment is not connected. The Vercel project still uses the internal name `usota`.

The production homepage and login return HTTP 200; unauthenticated client and operations portal requests redirect to login. Payment processing, financial-ledger writes, business-rule approvals, simulated deposits, and KYC document collection were verified disabled in production. Keep these legacy capabilities disabled and out of the travel workflow.

For a future release, obtain explicit push and deployment approval first. Confirm the release commit and clean worktree, ensure Vercel is authenticated and linked, and run:

```sh
git status --short --branch
git push origin main
npx vercel whoami
npx vercel deploy --prod --yes
```

Do not run these commands or a production migration without separate explicit approval.
The pending MFA changes require migration `0009` and controlled staff enrollment. Follow
`docs/service-request-recovery.md` for staging, backup/restore verification, production
migration review, smoke tests and rollback. Verify the production URL, protected routes,
deployment status, sanitized logs and approved feature gates after deployment.

Outstanding launch-readiness work includes controlled MFA rollout and lost-factor recovery,
email verification/recovery delivery, trusted proxy configuration, an approved
privacy/retention and account-deletion design, monitoring, and an approved durable
encrypted production backup with a tested restore. Itinerary details currently pass
through URL query strings and should not include sensitive identity data. See
`docs/security-checklist.md` and `docs/data-inventory.md`.

No live flight provider, GDS, reservation system, notification service, file storage, or payment processor is configured. A provider integration requires provider selection and contract/access credentials, endpoint and environment configuration, passenger-data scope, price/availability freshness rules, quote expiry, booking authorization, payment architecture, failure/retry handling, and end-to-end reconciliation. Until those decisions and tests exist, the application must continue to label the flow as an enquiry.

Medical billing, logistics, legal-process and audit-process services remain inactive. Before enabling any, define its workflows, staff/client access model, information sensitivity, applicable compliance obligations, retention/deletion requirements and audit controls. Medical, legal and audit modules must remain disabled until those decisions are approved.

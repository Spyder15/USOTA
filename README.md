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

Set unique local values for `AUTH_SECRET` and `PII_ENCRYPTION_KEY` (each base64-encoded random 32 bytes). Keep `.env.local` private. Configure `DATABASE_URL` with credentials for your local PostgreSQL. Set `POSTGRES_DEV_PASSWORD` in the same private file when creating a fresh Compose volume. Existing volumes retain their existing PostgreSQL credentials; changing this variable does not rotate them.

```sh
docker compose --env-file .env.local up -d --wait postgres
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

The additive MFA migration `0009_high_mandrill.sql` was applied to disposable local
test databases and, in an earlier rollout, an approved staging database. On 2026-11-30,
the persistent local Compose `usota_dev` database was backed up, restore-tested and
migrated from `0008` to `0009`. On 2026-11-30, read-only checks found the configured
Vercel Preview database on `0009` and the production database on `0008`; all recorded
hashes matched the checked-in migrations. Recheck both before any rollout.
Prior isolated restore drills included both synthetic and production archives; session
storage and same-host key custody are not an approved durable backup. A destination,
independent key custody and recurring production-compatible drills remain outstanding.

Before deploying a schema migration, take a database backup and verify the target
environment. Use protected PostgreSQL service/password files instead of passing a
credential-bearing URL as a command argument. For approved backup and isolated restore
steps, see `docs/service-request-recovery.md`.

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

The four tests in `src/db/founding-concurrency.test.ts` are skipped by the default
suite because they require a **fresh disposable PostgreSQL** database, not PGlite:
they exercise the 100-member allocation limit, duplicate reversal protection, and
duplicate re-top-up requests, and duplicate monthly ROI input/finalization under
concurrent transactions. Run migrations against
a dedicated loopback database named `usota_founding_test`, then set
`USOTA_ISOLATED_FOUNDING_TEST_URL` to that database for the Vitest run. Never use a
shared, staging, or production database; the tests insert synthetic data and do not
clean it up.
The financial-portal admin browser test also requires the same isolated URL in
both `DATABASE_URL` and `USOTA_ISOLATED_FOUNDING_TEST_URL`; otherwise it skips
because it promotes a synthetic test account to admin inside that database.

Browser tests need Playwright Chromium installed and a local migrated PostgreSQL database. They create synthetic test accounts and requests; do not run against production.
MySQL compatibility scripts that also connect to PostgreSQL require local credentials
provided privately through `PGPASSWORD` or a protected PostgreSQL password file.
The Playwright configuration rejects non-loopback database URLs and production `NODE_ENV`; it must still be run against a disposable local database, not a tunnel forwarding to production. Authentication throttling is relaxed only for the development browser-test server.

## Deployment and unresolved integrations

The production site is **https://usota.vercel.app**, hosted on Vercel with Neon PostgreSQL. The travel release was deployed after the database migration and subsequently updated to commit `8abf807` (`Harden travel enquiry and operations workflows`). The deployments were performed explicitly with the Vercel CLI; Git-based automatic deployment is not connected. The Vercel project still uses the internal name `usota`.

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

## Experimental local hybrid database

PostgreSQL remains the default. An opt-in **local-only experimental** backend stores
travel requests, request events and travel-case audit records in MySQL; authentication,
users, staff roles, rate limits, profile and legacy ledger remain in PostgreSQL.
The application rejects MySQL mode in production or when either database host is not
loopback. Loopback alone does not prove a database is local: never use a tunnel to a
remote or production database. Do not use this experiment for real customer data.

For an isolated schema test, create a private Compose env file outside the repository with
unique values for `MYSQL_DEV_PASSWORD` and `MYSQL_ROOT_PASSWORD`, then run:

```sh
docker compose --env-file /path/to/private.env --profile mysql-travel up -d --wait mysql-travel
MYSQL_COMPOSE_ENV_FILE=/path/to/private.env bash scripts/test-mysql-travel.sh
```

The script creates a uniquely named local test database, installs
`src/db/mysql-travel/0000_travel.sql` using the local schema-owner account, exercises
constraints and transactions, then drops only that test database. It does not migrate
the app or existing data. MySQL DDL is not transactionally applied: if schema setup
fails, inspect the target and resolve its partial state before retrying. The Compose
service binds only to localhost; its named volume persists until deliberately removed.

For local application testing, initialize **only a new empty local database** with the
SQL file using the schema-owner account (creating triggers requires elevated MySQL
privileges), and configure `.env.local` with `TRAVEL_DB_DRIVER=mysql`,
`MYSQL_TRAVEL_URL` pointing to that database, and
`MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE` pointing to the MySQL server's trusted RSA public
key. Obtain that public key directly from the local MySQL container, not from an
untrusted network. The key authenticates the local password exchange; this experimental
connection does not encrypt query traffic. Runtime credentials should be limited to
the required database operations. Start the app normally; requests, events and their
audit entries are committed together in MySQL. Staff-role and authentication changes
continue to use PostgreSQL. `npm run db:check-hybrid-identities` checks for MySQL
references to missing PostgreSQL identities and returns a nonzero exit code if found.

On the machine where the local setup has been provisioned, the ignored private files
`.env.mysql.local` and `.env.mysql-public.pem` contain its Compose credentials,
application connection and trusted public key. Keep them private and back up the
credentials separately. To start that database and launch the app in experimental mode:

```sh
docker compose --env-file .env.mysql.local --profile mysql-travel up -d --wait postgres mysql-travel
node -e 'process.loadEnvFile(".env.mysql.local"); require("node:child_process").spawn("npm", ["run", "dev"], {stdio:"inherit", env:process.env})'
```

The usual `npm run dev` still uses the PostgreSQL default. The MySQL database is
initially empty; switching modes does not import requests. Its Docker volume persists
across container restarts but is not a tested or durable backup.

Switching the flag does **not** copy existing PostgreSQL requests. Reconciliation
detects missing references but cannot prevent cross-database races or replace foreign
keys. User deletion, concurrent role changes, existing-record migration, consistency,
backup/restore across both databases, and rollback need a reviewed design and tests.
There is no cross-database transaction. Keep PostgreSQL as the only live backend until
these gaps, a production MySQL provider, production data transfer, and backup procedures
are explicitly approved. No production migration is included.

An isolated experimental MySQL authentication schema and adapter test also exist. They
exercise synthetic signup, password and contact protection, MFA, one-time recovery
codes, database-backed authentication rate-limit storage, and a separate atomic
MySQL action-rate limiter under concurrent requests. They also copy multiple
synthetic PostgreSQL identities, referrals, password hashes, MFA and rate limits to
MySQL and verify exact copied values, rollback on mismatches, refusal of nonempty
targets, rejection of old sessions, and a fresh MFA login. The test also covers
legacy source schemas from before MFA was added; migrated privileged accounts from
those schemas require fresh MFA enrollment.

```sh
MYSQL_COMPOSE_ENV_FILE=/path/to/private.env \
MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE=/path/to/trusted-local-public-key.pem \
bash scripts/test-mysql-auth.sh
```

An additional **disposable local browser-test mode** connects MySQL authentication,
MFA, action limits, travel requests, profile and operations staff changes to one MySQL
database, including identity foreign keys. Run it with the same private variables:

```sh
MYSQL_COMPOSE_ENV_FILE=/path/to/private.env \
MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE=/path/to/trusted-local-public-key.pem \
bash scripts/test-mysql-app.sh
```

The script creates and removes an isolated database and synthetic users. It requires
`EXPERIMENTAL_MYSQL_IDENTITY=true`, a database named `fff_app_test_<32 hex>`, and a
loopback host; loopback may be a tunnel, so verify the server independently. It is
for tests only and refuses production. PostgreSQL application paths are blocked in
this mode, including legacy financial/KYC routes. No real identity, session or MFA
data has been migrated. The identity transfer helper is tested only locally; it
intentionally omits sessions and verification tokens, requires stopped writers and
has no production cutover procedure. Ledger safeguards, all remaining application
paths, and production data-transfer/recovery still need a full MySQL port and review.

An isolated ledger experiment copies synthetic PostgreSQL `numeric(78,0)` amounts to
two MySQL `decimal(39,0)` parts and tests exact reconstruction and aggregation. It
copies and compares a synthetic manual-adjustment transaction, its accounts and
postings, including microsecond timestamps, and checks rollback on a write failure.
A synthetic-only, two-posting manual-adjustment procedure tests balanced writes,
idempotency, restricted privileges, immutable history and rollback. Run it with
`MYSQL_COMPOSE_ENV_FILE` and `MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE` set as above:
`bash scripts/test-mysql-ledger.sh`. This is not a ledger migration: it is not connected
to the application, the procedure commits independently, and the snapshot has not
implemented all existing identity, deposit, investment, provenance or deferred-constraint
guarantees. It is not a general-purpose or production data-transfer tool.

An importer exists **only for synthetic data** in matching, disposable local PostgreSQL
and MySQL databases named `fff_hybrid_` followed by 32 lowercase hexadecimal characters.
With the MySQL schema already installed and the target empty, set `DATABASE_URL`,
`MYSQL_TRAVEL_URL`, `MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE`, and
`TRAVEL_IMPORT_SYNTHETIC=true`, then run `npm run db:import-synthetic-travel`.
Stop all other target writers before importing. The import checks identities, preserves
case history and timestamps, and rolls back MySQL on a write failure. It is not a
production migration tool; local hostnames cannot detect tunnels to remote databases.
To exercise it using new disposable local databases, run:

```sh
MYSQL_COMPOSE_ENV_FILE=/path/to/private.env \
MYSQL_TRAVEL_RSA_PUBLIC_KEY_FILE=/path/to/trusted-local-public-key.pem \
bash scripts/test-hybrid-import.sh
```

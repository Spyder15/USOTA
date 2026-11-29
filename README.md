# USOTA — Developer Handbook

This README is the codebase handoff: it explains what is here, how requests move through it, what each major directory owns, how to run it, and which outside services are and are not connected.

## 1. Product and current status

USOTA is a community-funding platform concept. This repository contains a Next.js public information site, PostgreSQL schema and migrations, email/password accounts, member and admin portals, KYC request/review metadata, a gated encrypted-document path, and a database-backed register of business-rule statuses.

**This is not a live investment or payment platform.** It does not verify blockchain transactions, accept real deposits, or calculate actual returns, referral earnings, binary volume, caps, withdrawals, or payouts. It has a gated, append-only double-entry ledger foundation, database-backed investment-account records, reconciliation checks, versioned rule proposals, a development-only synthetic deposit workflow, and a non-production admin simulator using fixed synthetic rule examples. Simulations are never real deposits, earnings, balances, or blockchain confirmations. Real networks, token contracts, transfers, and calculations using member data remain disabled. Direct signup attribution is recorded, but binary placement and commission rules are not active.

| Area | What currently works | What is not enabled/implemented |
| --- | --- | --- |
| Public site | Responsive homepage, account links, project statements, database-backed rule statuses and explicit unavailable/empty states | Additional public content pages, final legal terms, verified company or regulatory claims |
| Accounts | Registration, login, logout, hashed passwords, database sessions, persistent auth rate limits, user/admin roles | Email verification, password recovery email, external identity provider, admin MFA, session-management UI |
| Member portal | Server-protected profile, KYC status, database-backed activity and verified investment-account view, direct signup attribution with verified-deposit activity counts, simulation-only deposit requests and history | Investment enrollment, binary placement/volume, actual return or referral-earnings calculations, withdrawable-balance calculation, real deposits |
| Admin portal | Server-protected user search/status changes, KYC review states, deposit/withdrawal record review, ledger reconciliation and audit history, gated ledger posting/adjustment tools, versioned rule proposals/decisions, referral tree review, fixed synthetic rule scenarios, signed synthetic deposit simulation and exception review | KYC approval, real deposit confirmation, withdrawal approval/payment, chain verification, member-data financial calculations, exports/reporting |
| KYC | Status request/review; encrypted upload/download implementation behind explicit feature and approval gates | Passport-number collection, selected KYC vendor, production document storage/retention, default-enabled uploads |
| USDT | Database fields for token identity and chain evidence | Wallet connection, address/payment-request generation, chain/RPC verification, custody/signing, transfers |

Read [the architecture notes](docs/architecture.md), [API/workflow notes](docs/api.md), [requirements and decisions register](docs/requirements-and-decisions.md), [financial-ledger recovery runbook](docs/financial-ledger-recovery.md), and [security checklist](docs/security-checklist.md) for supporting detail.

## 2. Technology and third-party integrations

This is a **single Next.js modular monolith**, not a collection of services. Server pages, server actions, API route handlers, domain logic, and the PostgreSQL client live in one application.

| Technology/package | Where it is used | What it does here |
| --- | --- | --- |
| Next.js 16 / React 19 | `app/`, `next.config.ts` | Public pages, server-rendered protected pages, server actions, route handlers, client forms and routing |
| TypeScript | All app and `src/` code | Static typing; `npm run typecheck` runs `tsc --noEmit` |
| PostgreSQL | `compose.yaml`, `src/db/` | Persistent account, KYC, financial-record, rule, and audit data |
| `pg` (node-postgres) | `src/db/index.ts` | PostgreSQL connection pool used at runtime |
| Drizzle ORM / Drizzle Kit | `src/db/schema.ts`, `src/db/migrations/`, `drizzle.config.ts` | Typed SQL queries/schema and generation/application of SQL migrations |
| Better Auth + its Drizzle adapter | `src/lib/auth.ts`, `app/api/auth/[...all]/route.ts` | In-process email/password authentication, password hashing, sessions, rate limits, and auth endpoints; credentials are stored in this app's PostgreSQL database |
| Zod | `src/lib/auth.ts`, `app/admin/actions.ts` | Boundary validation for contact numbers and submitted admin action data |
| Node.js `crypto` | `src/lib/pii.ts`, `src/lib/kyc-document-crypto.ts` | AES-256-GCM encryption/decryption for contact numbers and gated document bytes |
| PGlite | `src/db/integration.test.ts` | In-process PostgreSQL-compatible database used to apply migrations and exercise DB/auth behavior in tests; it is **not** the production database |
| Docker Compose / `postgres:17-alpine` | `compose.yaml` | Optional local PostgreSQL service only |
| ESLint / Vitest | `eslint.config.mjs`, `vitest.config.mts` | Lint and unit/integration test runners |

### External-service inventory

There is **no currently integrated hosted identity, email, KYC, object-storage, blockchain/RPC, analytics, or payment provider**. Better Auth is a library running inside this application, not a hosted auth service. The browser does not call a chain. A local development-only simulator signs synthetic events with HMAC and can only be enabled when `NODE_ENV=development`, `USOTA_SIMULATED_DEPOSITS_ENABLED=true`, and a separate 32-byte `USOTA_SIMULATION_HMAC_KEY` is configured; it is unconditionally unavailable in production. It uses fixed `SIMULATION_ONLY` / `SYNTHETIC_USDT_NO_VALUE` identifiers and does not create a real deposit record or investment account. The admin rule simulator is different: outside production it evaluates fixed synthetic fixtures only, never queries member data, and has no ledger/payment integration; in production, it does not run calculations. The app is deployed at `https://usota.vercel.app` on Vercel with Neon PostgreSQL; GitHub auto-deploy is not connected, and no production admin account has been provisioned. `PAYMENTS_ENABLED`, `USDT_NETWORK`, `USDT_TOKEN_CONTRACT`, `BLOCKCHAIN_RPC_URL`, and `PAYMENT_CONFIRMATIONS_REQUIRED` remain placeholders and do not activate a payment adapter. `APP_URL` is also currently unused.

`FINANCIAL_LEDGER_WRITES_ENABLED=false` gates verified-event posting and manual ledger adjustments. `BUSINESS_RULE_APPROVALS_ENABLED=false` gates approval of a proposed rule version; proposals and rejections may still be recorded. Changing either flag does not verify blockchain evidence or constitute legal, financial, or owner approval.

The local Compose file downloads/runs a PostgreSQL container. Production provider choices and deployment target are not selected.

## 3. Run locally

### Prerequisites

- Node.js 24 recommended (the current workspace was verified with Node 24).
- npm.
- Docker with the Compose plugin for the included local PostgreSQL service, or a separately managed PostgreSQL database.

### Install, configure, migrate, seed, run

From the repository root:

```sh
npm ci
cp .env.example .env.local
```

Set the `AUTH_SECRET` and `PII_ENCRYPTION_KEY` values to **different** random keys. Run the command separately for each key and paste each result into `.env.local`:

```sh
openssl rand -base64 32
```

Copy one generated value to `AUTH_SECRET`, generate another value for `PII_ENCRYPTION_KEY`, and put both in `.env.local`. `AUTH_SECRET` must be at least 32 characters. `PII_ENCRYPTION_KEY` must decode from base64 to exactly 32 bytes. Never reuse either key for passwords, database credentials, or document encryption. Keep `.env.local` private and out of version control.

Set unique local-only values for these entries in `.env.local`:

```dotenv
SEED_MEMBER_PASSWORD=replace-with-a-unique-local-password-at-least-12-characters
DEV_ADMIN_PASSWORD=replace-with-a-different-unique-local-password
USOTA_DEV_SEED_ENABLED=false
USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED=false
```

Both passwords must be 12–128 characters. Do not use production credentials. The two opt-in flags intentionally remain `false` in the environment file; enable each only for its one local command below.

Start the local database and apply checked-in migrations:

```sh
docker compose up -d --wait postgres
npm run db:migrate
```

Seed one synthetic standard member and the business-rule register, then bootstrap a separate synthetic admin:

```sh
USOTA_DEV_SEED_ENABLED=true npm run db:seed
USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED=true npm run db:bootstrap-admin
```

Both commands refuse to run when `NODE_ENV=production`, require their explicit opt-in flag, and require a local PostgreSQL host. `db:seed` never creates or promotes an administrator. `db:bootstrap-admin` creates `admin@usota.test` through the server-side Better Auth API and promotes it inside a database transaction with an audit event; it is not a public admin-registration endpoint. It never prints passwords or session tokens. The bootstrap is idempotent if the reserved synthetic admin already has the admin role; it refuses to promote that address if it already belongs to a standard user. Re-running it does not reset an existing admin password.

Start the application:

```sh
npm run dev
```

Open `http://localhost:3000`.

Better Auth validates the request origin against `BETTER_AUTH_URL`. If port 3000 is already occupied, do **not** rely on Next.js silently switching ports while leaving this value unchanged. Set the alternate origin in `.env.local` and start Next on that same port, for example:

```dotenv
BETTER_AUTH_URL=http://localhost:3001
```

```sh
npm run dev -- --port 3001
```

Then use `http://localhost:3001` consistently in the browser. The hostname and port must match exactly.

| Synthetic local account | Role | Password |
| --- | --- | --- |
| `admin@usota.test` | `admin` | Value of `DEV_ADMIN_PASSWORD` |
| `member@usota.test` | `user` | Value of `SEED_MEMBER_PASSWORD` |

These are synthetic development identities. Seeding creates no deposits, withdrawals, ledger entries, or customer data. **Do not point either script at staging or production.** The Compose database password is also local-only.

### Local database defaults

The example `.env.local` URL and Compose service match:

```text
postgresql://usota_dev:usota_dev_only@localhost:5432/usota_dev
```

Compose exposes port `5432`, persists data in the `usota-postgres` named volume, and includes a `pg_isready` health check. These credentials and settings are deliberately for local development; they are not production credentials.

### Native PostgreSQL on macOS (without Docker)

If Docker Desktop/Compose is unavailable, install PostgreSQL 17 with Homebrew and start its service:

```sh
brew install postgresql@17
brew services start postgresql@17
createdb usota_dev
psql -d usota_dev -c 'SELECT version();'
```

`createdb` creates the database owned by your macOS account. In `.env.local`, replace the Compose `DATABASE_URL` with:

```dotenv
DATABASE_URL=postgresql://YOUR_MACOS_USERNAME@localhost:5432/usota_dev
```

Replace `YOUR_MACOS_USERNAME` with the account name returned by `whoami`; keep your local PostgreSQL authentication/password policy intact. Then run the same `npm run db:migrate`, opt-in seed/bootstrap commands, and `npm run dev` shown above. If you use Postgres.app instead, initialize its server, ensure its command-line tools are on `PATH`, create `usota_dev`, and point `DATABASE_URL` at that local instance.

### Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Create optimized production build |
| `npm run start` | Serve a previously created production build |
| `npm run typecheck` | TypeScript check without emitting files |
| `npm run lint` | Run ESLint |
| `npm run test` | Run all Vitest unit and PGlite integration tests |
| `npm run test:unit` | Run unit tests in `src/lib/` and `src/server/` |
| `npm run test:integration` | Apply migrations to isolated PGlite and run database/auth integration tests |
| `npm run test:e2e` | Run Chromium browser tests against the configured PostgreSQL-backed app |
| `npm run db:generate` | Generate a migration from Drizzle schema changes |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_URL` |
| `USOTA_DEV_SEED_ENABLED=true npm run db:seed` | Create the synthetic standard member and upsert rule records on local PostgreSQL |
| `USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED=true npm run db:bootstrap-admin` | Create/promote only the synthetic local admin, with an audit event |

The scripts and dependency versions are declared in `package.json`; use `npm ci` to install the committed lockfile.

For browser tests, first start PostgreSQL, run migrations, and seed/bootstrap the synthetic accounts using the commands above. Install Playwright's browser once:

```sh
npx playwright install chromium
USOTA_SIMULATED_DEPOSITS_ENABLED=true \
USOTA_SIMULATION_HMAC_KEY="$(openssl rand -base64 32)" \
npm run test:e2e
```

The generated HMAC key is temporary for that shell command; it is not saved in `.env.local`. The Playwright config starts an isolated Next development server on `127.0.0.1:3100` using `.next-e2e`, so it can run alongside the normal local server. E2E tests use synthetic accounts, direct referral attribution, KYC review metadata, a pending real-deposit record for authorization checks, and a signed simulation-only deposit request through admin verification. The simulation request, event, balanced ledger rows, and immutable history persist as synthetic test data; they must not be deleted or presented as real financial activity. No test creates or confirms a real transaction.

## 4. Environment variables

Copy `.env.example` to `.env.local`. No secret should be committed or exposed as a `NEXT_PUBLIC_*` variable.

| Variable | Required for | Current behavior |
| --- | --- | --- |
| `DATABASE_URL` | Database access and migrations | PostgreSQL connection string. In production, the application configures TLS with certificate verification; use a valid certificate and managed DB. |
| `AUTH_SECRET` | Authentication | Secret used by Better Auth; generate a unique value with at least 32 characters. |
| `BETTER_AUTH_URL` | Authentication and upload origin check | Canonical app URL, e.g. local `http://localhost:3000`; production must use HTTPS. |
| `APP_URL` | Reserved | Present in the example but not currently read by application code. |
| `PII_ENCRYPTION_KEY` | Registration/profile contact field | Base64-encoded 32-byte AES key; required to encrypt/decrypt phone numbers. |
| `DEV_ADMIN_PASSWORD` | Local bootstrap only | Password for synthetic admin; 12–128 characters. |
| `SEED_MEMBER_PASSWORD` | Local seed only | Password for synthetic member; at least 12 characters. |
| `USOTA_DEV_SEED_ENABLED` | Local seed guard | Must be explicitly set to `true` for that command; otherwise false/blocked. |
| `USOTA_DEV_ADMIN_BOOTSTRAP_ENABLED` | Local admin bootstrap guard | Must be explicitly set to `true` for that command; otherwise false/blocked. |
| `KYC_DOCUMENTS_ENABLED` | KYC upload feature flag | Must be `true` before upload UI/API can be enabled; false by default. |
| `KYC_PRIVACY_APPROVED` | KYC upload gate | Must be `true` to assert required privacy approval; false by default. |
| `KYC_COMPLIANCE_APPROVED` | KYC upload gate | Must be `true` to assert required compliance approval; false by default. |
| `KYC_ENCRYPTION_KEY` | Encrypted document storage | Separate base64-encoded 32-byte key; required for document encryption. Do not configure until approved. |
| `KYC_PASSPORT_COLLECTION_ENABLED` | Passport document category | Independent passport-document gate; false by default. It does not add a passport-number field. |
| `PAYMENTS_ENABLED` | Reserved for future payment work | Not read by current application code. Does not enable payments. |
| `USDT_NETWORK` | Reserved for future payment work | No network adapter reads it; do not infer a supported chain. |
| `USDT_TOKEN_CONTRACT` | Reserved for future payment work | No token contract is configured or verified. |
| `BLOCKCHAIN_RPC_URL` | Reserved for future payment work | No RPC client/listener is implemented. |
| `PAYMENT_CONFIRMATIONS_REQUIRED` | Reserved for future payment work | No confirmation threshold is applied. |
| `FINANCIAL_LEDGER_WRITES_ENABLED` | Admin ledger write controls | Defaults to `false`; when enabled, only already-confirmed deposit records with complete chain-evidence fields can be posted, and reasoned manual ledger adjustments are available. Does not verify chain data or transfer funds. |
| `BUSINESS_RULE_APPROVALS_ENABLED` | Admin rule decisions | Defaults to `false`; gates approval of a new immutable rule version. It is not a substitute for owner/legal/financial approvals. |
| `USOTA_SIMULATED_DEPOSITS_ENABLED` | Development simulation provider | Must be `true` in `NODE_ENV=development`; production rejects the provider regardless of this flag. |
| `USOTA_SIMULATION_HMAC_KEY` | Development simulation provider | Separate base64-encoded 32-byte signing key; use only in local development, never reuse application secrets. |

For a document key, generate a third independent key with `openssl rand -base64 32` **only after privacy, compliance, provider, storage, and retention decisions are approved**. Enabling the flags is not a substitute for those approvals or a production storage design.

## 5. Application request flow

```text
Browser
  ├── Public pages and client forms
  ├── POST /api/auth/* ───────────────> Better Auth
  ├── POST /api/kyc/documents ────────> gated upload handler
  └── Protected page/server action ──> session + role check
                                         │
                                         ├── domain/server services
                                         └── Drizzle -> PostgreSQL
```

### Route map

| Route | Access | Responsibility |
| --- | --- | --- |
| `/` | Public | Project overview and PostgreSQL-backed rule register |
| `/login`, `/register` | Public | Email/password forms |
| `/dashboard`, `/dashboard/investments`, `/dashboard/deposits`, `/dashboard/activity`, `/dashboard/referrals`, `/dashboard/kyc` | Signed-in active user | Account/activity views, verified-ledger-backed investment accounts, simulation-only deposit requests/history, direct-referral overview with verified activity counts, and KYC status request |
| `/admin`, `/admin/users`, `/admin/kyc`, `/admin/records`, `/admin/deposits`, `/admin/ledger`, `/admin/referrals`, `/admin/rules`, `/admin/rules/simulator` | Signed-in active admin | User/KYC/record review, signed simulation event handling and exceptional review, ledger reconciliation and gated posting, referral-tree review, versioned rule workflow, and synthetic-only scenarios |
| `/forbidden`, `/account-suspended` | Public status pages | Explain denied role or suspended account |
| `/api/auth/*` | Better Auth policy | Authentication endpoints handled by the Better Auth catch-all |
| `POST /api/kyc/documents` | Signed-in active user + all KYC gates | Upload an encrypted document for the user's open KYC submission |
| `GET /api/admin/kyc/documents/{id}` | Signed-in active admin | Audited private document download |

Common Better Auth endpoints used by the UI are `POST /api/auth/sign-up/email`, `POST /api/auth/sign-in/email`, `POST /api/auth/sign-out`, and `GET /api/auth/get-session`. Admin and KYC forms use Next.js server actions rather than a separate public REST API; their logic is in `app/admin/actions.ts`.

### Registration, login, and logout

1. `app/ui/auth-form.tsx` submits same-origin JSON to Better Auth's email endpoints. Registration collects full name, email, password, and international-format contact number.
2. `app/api/auth/[...all]/route.ts` forwards GET/POST requests to Better Auth. The application config in `src/lib/auth.ts` uses the Drizzle PostgreSQL adapter and explicit auth tables.
3. Better Auth hashes passwords and stores auth account/session/rate-limit data in PostgreSQL. The integration test checks the stored password is not plaintext. Session lifetime is seven days, with a twelve-hour update age.
4. The role and account/KYC statuses are server-owned fields; user sign-up cannot submit them. New accounts default to the standard `user` role.
5. Registration hooks validate the contact number, encrypt it with AES-256-GCM, and store the ciphertext. Auth responses do not return the phone value.
6. Member/admin pages call the server-only functions in `src/lib/access.ts`; logout posts to `/api/auth/sign-out` and Better Auth revokes the session.

There is no social login, email verification, password-reset delivery, or hosted identity provider configured. Do not tell users their email is verified.

### Member dashboard

`/dashboard` uses `requireUser()` before loading the signed-in member's records through `src/server/dashboard.ts`. The database query filters by the session user ID. It displays the profile/contact information, account and KYC status, deposit history, withdrawal requests if any, and ledger events if any. `/dashboard/investments` reads only investment accounts joined to a `POSTED` `VERIFIED_DEPOSIT` transaction and displays their principal, token identity, status, and immutable account events.

Amounts are stored as integer token base-unit strings (`numeric(78,0)`) and formatted with `BigInt` in `src/lib/money.ts`; JavaScript floating-point arithmetic is not used. `summarizeLedger()` groups by asset, decimals, network, and token contract, and only counts ledger entries according to their status/type. Pending returns remain separate from verified records. Withdrawable balance and remaining cap are not calculated.

`/dashboard/deposits` creates a simulation-only request when the explicit development simulator is available. The member sees request status, simulated verification events, and ledger-recorded status separately. An admin can run a signed synthetic event from `/admin/deposits`; accepted events and the balanced synthetic ledger post are committed atomically. Amount, token/network identity, signature, idempotency, and state are checked server-side. Rejected/conflicting cases enter an auditable review state. These synthetic ledger records are clearly identified and do not create an investment account or count as a real balance. Outside this opt-in development provider, the page presents the disabled state; no real deposit request, address, chain verification, or transfer is available.

### KYC request, gated upload, and admin access

1. A member can submit a KYC review **request record** from `/dashboard/kyc`. The server action writes a `kyc_submissions` row, updates the user's KYC status, and writes an audit event in one transaction. This request does not collect identity documents.
2. Upload UI is hidden/disabled unless the document, privacy, and compliance flags are all enabled. The API (`app/api/kyc/documents/route.ts`) independently checks the exact request origin, active session, flags, configured encryption key, submission ownership/open status, file size, declared MIME type, and file signature.
3. Only PDF/JPEG/PNG files up to 5 MiB are accepted. The original filename is not stored. The file is AES-256-GCM encrypted and written under a random UUID in `.kyc-private/`; the database stores metadata and a storage key, not a public URL. Upload and admin access create audit records.
4. An active admin can download a document only through `GET /api/admin/kyc/documents/{id}`. The handler checks role/account status, decrypts server-side, returns no-store/nosniff headers, and records the access.
5. Admin KYC actions can mark a request `UNDER_REVIEW` or `REJECTED`. There is deliberately no admin approval action until an approved provider and verified-document process exist.

The local filesystem is **not production document storage**. Keep uploads disabled until the KYC provider, lawful basis, accepted document classes, malware scanning, durable encrypted storage, retention/deletion process, privacy notice, access process, and incident handling are approved. Passport number is not a database field and the passport document option has its own independent gate.

### Admin actions

All `/admin` pages are wrapped by `app/admin/layout.tsx` and `requireAdmin()`. The role check is on the server; hiding a link or button is not the security boundary. Server actions are in `app/admin/actions.ts` and validate submitted values with Zod before touching the database.

| Admin view/action | Allowed operation | Disallowed operation |
| --- | --- | --- |
| `/admin` | View account/KYC/deposit/withdrawal record counts | No financial allocation or payout |
| `/admin/users` | Search by email; suspend/restore a standard user | Cannot change admin roles or suspend own account |
| `/admin/kyc` | Mark request under review or reject it; view/download gated documents | Cannot approve KYC |
| `/admin/records` deposits | Move pending to under review; mark pending/under-review record failed | Cannot mark deposit confirmed or create blockchain evidence |
| `/admin/records` withdrawals | Move requested to under review; reject a request | Cannot approve/pay a withdrawal |
| `/admin/deposits` | Run an authenticated development-only synthetic event; review exceptional requests with a reason | Cannot confirm a blockchain deposit, configure a live network/token, or initiate payment |
| `/admin/ledger` | Inspect legacy and canonical ledger entries, reconciliation, chain-evidence-backed confirmed-deposit queue, audit history; when explicitly enabled, post a verified record or balanced reasoned manual adjustment | Cannot confirm deposits, fabricate evidence, edit/delete history, calculate earnings, or transfer funds |
| `/admin/rules` | Record immutable rule proposals and decisions, including proposer/approver/reason history | Cannot approve while the approval gate is disabled; proposer cannot approve own version; unresolved rules do not drive financial calculations |

Each permitted change is performed in a database transaction with an audit insert. Admin UI actions are not a payout or custody mechanism.

## 6. Database and migration model

### Tables

`src/db/schema.ts` is the Drizzle source schema. The generated SQL and snapshots are checked in under `src/db/migrations/`.

| Tables | Purpose |
| --- | --- |
| `user`, `account`, `session`, `verification`, `rateLimit` | Better Auth user profiles, credential accounts, sessions, verification-token storage, and persistent rate-limit counters |
| `kyc_submissions`, `kyc_documents` | KYC request/review state and encrypted-document metadata/storage key |
| `deposit_records`, `withdrawal_records` | Record shapes for future/externally verified activity and current admin review display; no app endpoint creates them |
| `deposit_requests`, `simulated_deposit_events`, `deposit_request_events` | Simulation-only request state, signed synthetic provider-event results, and immutable state/audit history; simulation rows are not real deposits |
| `financial_ledger_entries` | Integer-base-unit financial event ledger with unique idempotency key and token identity fields |
| `ledger_accounts`, `ledger_transactions`, `ledger_postings` | Canonical double-entry journal with idempotency, token identity, transactional balance enforcement, and immutable postings |
| `investment_accounts`, `investment_account_events` | Verified-ledger-sourced principal records and append-only account history; active participation remains `PENDING_RULES` |
| `binary_placements`, `binary_tree_settings` | Left/right placement model; database and application keep placement/volume flags disabled |
| `business_rules`, `business_rule_versions`, `business_rule_decisions` | Current rule register, immutable proposals, distinct-admin decisions, and approver/reason history |
| `audit_logs` | Actor/action/target/metadata/time for sensitive actions and document access |

Foreign keys, unique constraints, indexes, positive-amount checks, token-identity checks, and status enums are declared in the schema/migrations. A partial unique index allows at most one open KYC submission per user. Transaction hashes and ledger idempotency keys are unique. Database triggers enforce at least two balanced postings per canonical event, one token identity per event, source-deposit amount/token/member matching, simulation-only event source matching, investment-principal provenance, immutable financial history, and disabled binary placement. A posted deposit source cannot be changed or deleted. Confirmed/paid states require chain-evidence fields; these constraints do **not** independently verify evidence on a blockchain.

Amounts are `numeric(78,0)` database integers representing token base units, not decimal USDT strings. Token decimals, network, and token-contract identity are retained separately. The app does not combine totals across different token identities.

### Editing schema safely

1. Edit `src/db/schema.ts`; do not rewrite an already-applied migration.
2. Generate and inspect the new SQL:

   ```sh
   npm run db:generate
   ```

3. Review the migration for data loss, lock impact, indexes/constraints, and any trigger changes. Add/update an integration test in `src/db/integration.test.ts`.
4. Apply to a disposable/local database first:

   ```sh
   npm run db:migrate
   npm run test
   ```

5. Use a migration-owner database credential for deployment migrations and a separate least-privilege runtime credential in production.

`src/db/migrations/0003_steep_fixer.sql` is an intentional no-op (`SELECT 1`) migration included to keep Drizzle's migration journal/snapshot sequence aligned. Do not remove or renumber already-applied migration files.

The app's lazy PostgreSQL pool is in `src/db/index.ts`. It requires `DATABASE_URL`, keeps one pool/Drizzle instance per Node process, uses a maximum pool size of 10, and enables TLS with certificate verification in production. The same URL is read by Drizzle Kit via `drizzle.config.ts`; configure migration and runtime credentials appropriately for each environment.

## 7. Business-rule register and financial boundary

`src/lib/business-rules.ts` defines the synthetic seed set and the three allowed statuses:

- `CONFIRMED`: a stated project value, not automatically a legally approved calculation.
- `PENDING_CLARIFICATION`: project terms are unresolved.
- `DISABLED_PENDING_APPROVAL`: module remains switched off pending specification/approval.

`scripts/seed.ts` upserts these rows into PostgreSQL and creates immutable synthetic baseline versions when a rule has no history. The public homepage gets current rule rows through `getPublicBusinessRules()` in `src/server/dashboard.ts`; database errors and an empty register have separate UI messages. `/admin/rules` records immutable proposals and approval/rejection decisions with the proposer, distinct approver, reason, status, and timestamps. Approvals are gated by `BUSINESS_RULE_APPROVALS_ENABLED=false`; proposal/decision history is not itself legal approval. Re-running the seed overwrites seeded current values/statuses, so use it only in local development.

The funding statements, unresolved definitions, and required owner decisions are recorded in [docs/requirements-and-decisions.md](docs/requirements-and-decisions.md). In particular, do not implement or advertise as guaranteed:

- Revenue share or the six-month withdrawal/refund condition.
- The meaning or payment schedule of the stated crowdfunding 2× target.
- Referral eligibility/timing/refunds, binary placement/volume/carry-forward, or payout caps.
- Rewards or Active Builder Fund allocation.
- A chain/network/token/custody model or transfer confirmation process.

No real deposit-creation, chain-verification, return-allocation, referral-payout, withdrawal-request, balance-reservation, or transfer-signing workflow exists. The separate simulation workflow can post only a matching, authenticated synthetic event in development; it cannot confirm a chain transaction. The canonical real-deposit ledger service still requires a separately confirmed deposit record with complete chain evidence. Posting and manual-adjustment actions are disabled unless `FINANCIAL_LEDGER_WRITES_ENABLED=true`. A database row is not proof of an on-chain transfer. Corrections must be new compensating ledger transactions, never edits to financial history.

## 8. Code map

```text
app/
  page.tsx                         Public homepage; reads the database rule register
  login/ and register/             Public authentication pages
  ui/auth-form.tsx                 Client-side sign-in/sign-up form
  ui/portal-header.tsx             Member/admin navigation
  ui/sign-out-button.tsx           Current-session logout control
  dashboard/                       Protected member pages, loading/error states, KYC request/upload UI
  dashboard/investments/           Verified-deposit-backed, read-only investment account view
  dashboard/deposits/              Member simulation-only request, status, and event history
  admin/                           Protected admin pages, loading/error states, server actions
  admin/actions.ts                 Validated account/KYC/deposit/withdrawal review transactions
  admin/deposits/                  Development-only event simulation and exceptional review
  admin/ledger-actions.ts          Gated ledger posting, reasoned adjustments, rule proposals/decisions
  api/auth/[...all]/route.ts       Better Auth HTTP handlers
  api/kyc/documents/route.ts       Gated document upload API
  api/admin/kyc/documents/[id]/    Active-admin document download API
  globals.css                      Responsive site and portal styling
src/
  db/index.ts                      PostgreSQL pool and Drizzle instance
  db/schema.ts                     Table/enums/constraints source definitions
  db/migrations/                   Ordered SQL migrations and Drizzle snapshots
  db/integration.test.ts           PGlite migration, auth, and database tests
  lib/auth.ts                      Better Auth configuration and profile phone hook
  lib/access.ts                    Server-side session and role guards
  lib/authorization.ts             Role and allowed state-transition policies
  lib/business-rules.ts            Rule status types and local seed definitions
  lib/money.ts                     Exact integer-base-unit display formatter
  lib/ledger.ts                    Balanced posting validation and pure ledger reconciliation
  lib/deposit-simulation.ts        Synthetic event signing/verification, amount parsing, and state machine
  lib/pii.ts                       Contact-number AES-GCM helpers/key validation
  lib/kyc-document-crypto.ts       Document AES-GCM envelope helpers
  server/dashboard.ts              Member data access, ledger summary, public rules
  server/admin.ts                  Admin data-access queries
  server/ledger.ts                 Ledger postings, investment records, rule workflow, reconciliation
  server/deposit-workflow.ts       Atomic request verification, synthetic ledger posting, review, and audit
  server/simulated-deposit-provider.ts
                                  Development-only HMAC event provider; rejected in production
  server/kyc-storage.ts            Private encrypted local filesystem adapter
  testing/server-only.ts           Test-only shim for Next's server-only import marker
scripts/seed.ts                    Synthetic local accounts and rule seeding
docs/                              Architecture, API, decision, and security notes
docs/financial-ledger-recovery.md  Forward-only migrations, backup/restore, and correction runbook
```

Additional root config: `package.json`/lockfile, `drizzle.config.ts`, `compose.yaml`, `vitest.config.mts` (Node environment and path aliases), `eslint.config.mjs`, `next.config.ts`, `tsconfig.json`, and `.env.example`.

## 9. Security and privacy notes for maintainers

- Treat every browser field—including amounts, user IDs, statuses, and transaction hashes—as untrusted. Authorization and important validation belong on the server.
- Keep database reads/writes on server-only modules; `src/server/*` and `src/lib/access.ts` use the `server-only` guard where applicable.
- User roles cannot be assigned by sign-up. Admin permissions are checked in the server layout/action, not only in the UI.
- Never return phone ciphertext/plaintext from Better Auth user responses. Contact numbers are encrypted with an application-level key; name and email are regular PostgreSQL columns and require managed database encryption at rest, access controls, retention, and backups in production.
- Do not log passwords, auth/session secrets, encryption keys, phone values, identity documents, or raw upload bodies.
- Keep `.kyc-private/` out of public serving and backups unless encrypted backup access/retention is explicitly designed. Local filesystem encryption does not replace production KMS/key rotation or document governance.
- A key rotation needs an explicit decrypt/re-encrypt migration plan; replacing a key without it makes existing values/documents unreadable.
- Production auth URL must be HTTPS; secure auth cookies are enabled in production. Common browser headers are configured in `next.config.ts`; HSTS is sent only in production.
- Use a managed secrets manager, TLS DB endpoint, separate migration/runtime roles, least privilege, backups, restore tests, and monitoring before production.
- No production credentials, real users, passport numbers, wallet keys, seed phrases, or real transaction data belong in the repository.

See [docs/security-checklist.md](docs/security-checklist.md). Security review, legal/privacy review, penetration testing, production backups/restore, monitoring, and incident-response setup are still required before launch.

## 10. Tests and verification

Run the expected checks:

```sh
npm run test:unit
npm run test:integration
USOTA_SIMULATED_DEPOSITS_ENABLED=true \
USOTA_SIMULATION_HMAC_KEY="$(openssl rand -base64 32)" \
npm run test:e2e
npm run typecheck
npm run lint
NEXT_DIST_DIR=.next-build npm run build
npm audit
```

The E2E command enables only the development simulator for that command and generates a temporary HMAC key; it does not write the key to `.env.local`. The E2E suite requires the local PostgreSQL database and synthetic member/admin accounts to be seeded first. The isolated build directory avoids colliding with a running Next.js development server.

Current tests cover:

- Better Auth registration/login/logout, database sessions/rate-limit rows, password non-plaintext storage, phone validation and encryption.
- Foreign keys, duplicate transaction hash/idempotency protection, balanced double-entry constraints, concurrent idempotency, verified-source matching, investment principal provenance, immutable financial/audit history, and disabled binary placement through applied SQL migrations.
- Simulation-only request transitions, authenticated-event handling, duplicate/concurrent replay, mismatch rejection for amount/network/token identity, rejection without ledger posting, transaction rollback on database failure, balanced synthetic postings, and immutable request history.
- Pure reconciliation of balanced entries, source evidence, and investment principal; admin role checks and rule approval gates.
- Role checks and allowed/rejected admin state transitions.
- Exact integer amount formatting and grouping/summarization by token identity.
- Document encryption/decryption and malformed/wrong-key rejection.

`test:integration` applies checked-in migrations to isolated PGlite. The browser suite uses the configured local PostgreSQL server and covers registration/session persistence, member request creation, admin-only synthetic verification, exception review with a required reason and audit record, role-protected pages/actions, and cross-user financial-record denial. PGlite is useful for fast SQL-compatible checks but is not a substitute for validating migrations, TLS, backups, roles, and triggers against a production PostgreSQL service. No production environment is bundled.

### Simulation deposit workflow verification (2026-11-29)

- Migration `0007_steep_charles_xavier.sql` applied successfully to local Docker PostgreSQL; the guarded synthetic member seed and admin bootstrap completed.
- `npm test`: 43 tests passed across 9 files. `npm run typecheck` and `npm run lint` passed.
- Chromium E2E: all 5 journeys passed, including member request creation, admin-only signed simulation, exceptional-case admin review with a required reason/audit event, and the member-visible distinction between request status and a recorded simulation ledger entry. The test HMAC key was generated temporarily and not persisted.
- `NEXT_DIST_DIR=.next-build npm run build` passed. The local build includes `/dashboard/deposits` and `/admin/deposits`.
- Local PostgreSQL verification snapshot: 9 synthetic deposit requests (2 `REQUESTED`, 4 `VERIFIED`, 3 `REJECTED`), 4 accepted and 3 rejected synthetic provider events, 4 `SIMULATED_DEPOSIT` ledger transactions, and 8 balanced postings. Counts may increase when E2E tests are rerun. These records are development-only, not real deposits or balances, and remain stored because financial/audit history is append-only.
- No live network, token contract, chain provider, transfer, withdrawal, payout, ROI, referral reward, binary calculation, or real-money behavior was configured or tested.

### Prior dashboard milestone verification (2026-11-29)

- Docker Compose PostgreSQL 17.12 was healthy. All six checked-in migrations, including direct-referral attribution and immutable audit retention, applied successfully against it.
- The guarded seed/bootstrap commands created only a synthetic member, one synthetic admin, and 14 business-rule rows; no financial seed data is created.
- Vitest: 20 unit and PGlite integration tests passed. Chromium E2E: 3 journeys passed, covering public registration, referral attribution, KYC request/review, mobile navigation, role protection, and cross-user financial-record denial. The pending-deposit fixture is removed; immutable KYC audit events are retained as synthetic test history.
- Local PostgreSQL counts after E2E: 14 business rules, 0 deposit records, 0 withdrawal records, 0 financial-ledger entries, and 20 immutable audit events (including synthetic test workflow history).
- Typecheck, lint, and the optimized production build passed. The build used an isolated output directory because the local development server remained running.

This verifies the local Docker PostgreSQL path only. It does not claim production PostgreSQL, managed TLS, deployment, or real payment/KYC-provider integration has been tested.

### Ledger-foundation milestone verification

- Migration `0006_outgoing_maddog.sql` applied successfully to the configured local PostgreSQL database; the guarded development seed created the synthetic business-rule baseline versions.
- A PostgreSQL transaction containing synthetic confirmed-deposit evidence, balanced postings, an investment account, and its creation event passed the database constraints and was rolled back. No smoke-test financial rows were persisted.
- Local database check at that milestone: 14 rule-version baselines; 0 canonical ledger transactions, 0 postings, 0 investment accounts, and 0 deposit records. Binary placement and volume settings remain disabled.
- Vitest: 30 unit/PGlite migration and database tests passed. Chromium E2E: 3 flows passed, including member investment empty state, admin ledger/rule views, and member denial from admin routes/actions.
- Typecheck, ESLint, and optimized production build passed. The build used `NEXT_DIST_DIR=.next-build` to avoid colliding with other Next.js development output.
- `FINANCIAL_LEDGER_WRITES_ENABLED` and `BUSINESS_RULE_APPROVALS_ENABLED` default to false. No network verification, real deposit confirmation, withdrawal, payout, return/referral calculation, or transfer was tested or enabled.

Vitest aliases `@/` to `src/`, `@app/` to `app/`, and `server-only` to the test shim in `src/testing/server-only.ts`. This lets Node-based unit/integration tests import server modules without bundling Next's runtime-only marker; it does not change production behavior.

## 11. Deployment status and launch blockers

`npm run build` creates the Next.js production build and `npm run start` serves it. The repository currently has **no application Dockerfile, cloud-specific deployment manifest, CI pipeline, production email service, observability/alerting configuration, or production KYC storage adapter**. `compose.yaml` is for the local database only.

The Vercel project `usota` is under the personal Vercel team, configured for Next.js and Node.js 24.x, and linked to this checkout. The production deployment is live at **[https://usota.vercel.app](https://usota.vercel.app)**. It uses a Neon free-plan PostgreSQL database in `iad1`; migrations were applied without seeding users or financial data. Production `DATABASE_URL`, `AUTH_SECRET`, `BETTER_AUTH_URL`, and `PII_ENCRYPTION_KEY` are configured in Vercel, with secret values held there and not committed to this repository. Payment, ledger-write, business-rule approval, KYC upload/privacy/compliance/passport, and simulated-deposit gates are explicitly false. No simulator signing key is configured in production.

At deployment verification, `/`, `/login`, and `/api/auth/get-session` returned HTTP 200; unauthenticated `/dashboard` and `/admin` redirected to `/login`. The production database schema exists and no seed data was added. No production admin account has been provisioned; admin pages require a separately designed secure first-admin process. The Vercel project is not connected to GitHub for automatic deployments, so future production releases must be deployed from the linked checkout with `vercel --prod` unless that integration is configured. The generated local Vercel OIDC credential is stored only in ignored `.env.local`; never commit or share it.

Before any real customer onboarding or funds:

1. Approve the legal entity/jurisdictions, offering terms, disclosures, and lawful handling of identity data.
2. Confirm and document all funding, return, referral, binary, cap, reward, withdrawal, refund, and replacement rules; do not substitute assumptions.
3. Select the KYC/email providers and implement verification/recovery, admin MFA, document malware scanning, retention/deletion, and incident response.
4. Select the exact USDT network/token contract, custody/payment-request model, RPC/indexer, confirmation/reorg/reconciliation process, signing controls, and operational approvals.
5. Provision managed PostgreSQL, separate least-privilege credentials, TLS, encryption at rest, managed secrets/keys and rotation, backups/restore drills, monitoring, and production document storage.
6. Test against the target infrastructure, conduct legal/privacy/security review and load testing, then explicitly authorize any payment enablement.

Until those decisions and implementations are complete, keep real deposits, withdrawals, document collection, and all financial calculations disabled. Never represent a projection as earned, available, or guaranteed.

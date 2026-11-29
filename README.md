# USOTA — Developer Handbook

This README is the codebase handoff: it explains what is here, how requests move through it, what each major directory owns, how to run it, and which outside services are and are not connected.

## 1. Product and current status

USOTA is a community-funding platform concept. This repository contains a Next.js public information site, PostgreSQL schema and migrations, email/password accounts, member and admin portals, KYC request/review metadata, a gated encrypted-document path, and a database-backed register of business-rule statuses.

**This is not a live investment or payment platform.** It does not accept deposits, verify blockchain transactions, calculate returns/referrals/caps, create withdrawal requests, or send payouts. No ROI, reward, referral, refund, or withdrawal rule has been invented. The public page says no deposits are accepted and labels unresolved terms.

| Area | What currently works | What is not enabled/implemented |
| --- | --- | --- |
| Public site | Responsive homepage, account links, project statements, database-backed rule statuses and explicit unavailable/empty states | Additional public content pages, final legal terms, verified company or regulatory claims |
| Accounts | Registration, login, logout, hashed passwords, database sessions, persistent auth rate limits, user/admin roles | Email verification, password recovery email, external identity provider, admin MFA, session-management UI |
| Member portal | Server-protected profile, KYC status, deposit/withdrawal records and ledger-derived display summaries | Deposits, investment enrollment, return calculations, withdrawable-balance calculation, referral/team tools |
| Admin portal | Server-protected user search/status changes, KYC review, existing deposit/withdrawal record review, audit events | KYC approval, deposit confirmation, withdrawal approval/payment, financial-record creation, exports/reporting |
| KYC | Status request/review; encrypted upload/download implementation behind explicit feature and approval gates | Passport-number collection, selected KYC vendor, production document storage/retention, default-enabled uploads |
| USDT | Database fields and disabled configuration placeholders | Wallet connection, address/payment-request generation, chain/RPC verification, custody/signing, transfers |

Read [the architecture notes](docs/architecture.md), [API/workflow notes](docs/api.md), [requirements and decisions register](docs/requirements-and-decisions.md), and [security checklist](docs/security-checklist.md) for supporting detail.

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

There is **no currently integrated hosted identity, email, KYC, object-storage, blockchain/RPC, analytics, or payment provider**. Better Auth is a library running inside this application, not a hosted auth service. The browser does not call a chain. `PAYMENTS_ENABLED`, `USDT_NETWORK`, `USDT_TOKEN_CONTRACT`, `BLOCKCHAIN_RPC_URL`, and `PAYMENT_CONFIRMATIONS_REQUIRED` are placeholders in `.env.example`; application code does not read them or activate a payment adapter. `APP_URL` is also currently unused. Merely filling in these values does not enable deposits or transfers.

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

Generate **different** random keys for `AUTH_SECRET` and `PII_ENCRYPTION_KEY`:

```sh
openssl rand -base64 32
```

Copy one generated value to `AUTH_SECRET`, generate another value for `PII_ENCRYPTION_KEY`, and put both in `.env.local`. `AUTH_SECRET` must be at least 32 characters. `PII_ENCRYPTION_KEY` must decode from base64 to exactly 32 bytes. Never reuse either key for passwords, database credentials, or document encryption. Keep `.env.local` private and out of version control.

Start the local database and apply checked-in migrations:

```sh
docker compose up -d postgres
npm run db:migrate
```

Set unique local-only passwords in `.env.local`:

```dotenv
SEED_ADMIN_PASSWORD=replace-with-a-local-password-at-least-12-characters
SEED_MEMBER_PASSWORD=replace-with-a-different-local-password
```

Then seed the two synthetic accounts and business-rule register, and start Next:

```sh
npm run db:seed
npm run dev
```

Open `http://localhost:3000`.

| Synthetic local account | Role | Password |
| --- | --- | --- |
| `admin@usota.test` | `admin` | Value of `SEED_ADMIN_PASSWORD` |
| `member@usota.test` | `user` | Value of `SEED_MEMBER_PASSWORD` |

These are synthetic development identities. The seed creates no deposits, withdrawals, ledger entries, or customer data. **Do not point the seed script at staging or production.** The Compose database password is also local-only.

### Local database defaults

The example `.env.local` URL and Compose service match:

```text
postgresql://usota_dev:usota_dev_only@localhost:5432/usota_dev
```

Compose exposes port `5432`, persists data in the `usota-postgres` named volume, and includes a `pg_isready` health check. These credentials and settings are deliberately for local development; they are not production credentials.

### Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Create optimized production build |
| `npm run start` | Serve a previously created production build |
| `npm run typecheck` | TypeScript check without emitting files |
| `npm run lint` | Run ESLint |
| `npm run test` | Run Vitest unit and PGlite integration tests |
| `npm run db:generate` | Generate a migration from Drizzle schema changes |
| `npm run db:migrate` | Apply pending migrations to `DATABASE_URL` |
| `npm run db:seed` | Upsert synthetic local users and rule records |

The scripts and dependency versions are declared in `package.json`; use `npm ci` to install the committed lockfile.

## 4. Environment variables

Copy `.env.example` to `.env.local`. No secret should be committed or exposed as a `NEXT_PUBLIC_*` variable.

| Variable | Required for | Current behavior |
| --- | --- | --- |
| `DATABASE_URL` | Database access and migrations | PostgreSQL connection string. In production, the application configures TLS with certificate verification; use a valid certificate and managed DB. |
| `AUTH_SECRET` | Authentication | Secret used by Better Auth; generate a unique value with at least 32 characters. |
| `BETTER_AUTH_URL` | Authentication and upload origin check | Canonical app URL, e.g. local `http://localhost:3000`; production must use HTTPS. |
| `APP_URL` | Reserved | Present in the example but not currently read by application code. |
| `PII_ENCRYPTION_KEY` | Registration/profile contact field | Base64-encoded 32-byte AES key; required to encrypt/decrypt phone numbers. |
| `SEED_ADMIN_PASSWORD` | Local seed only | Password for synthetic admin; at least 12 characters. |
| `SEED_MEMBER_PASSWORD` | Local seed only | Password for synthetic member; at least 12 characters. |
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
| `/dashboard`, `/dashboard/kyc` | Signed-in active user | Account/ledger views and KYC status request |
| `/admin`, `/admin/users`, `/admin/kyc`, `/admin/records` | Signed-in active admin | User, KYC, and existing financial-record administration |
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

`/dashboard` uses `requireUser()` before loading the signed-in member's records through `src/server/dashboard.ts`. The database query filters by the session user ID. It displays the profile/contact information, account and KYC status, deposit history, withdrawal requests if any, and ledger events if any.

Amounts are stored as integer token base-unit strings (`numeric(78,0)`) and formatted with `BigInt` in `src/lib/money.ts`; JavaScript floating-point arithmetic is not used. `summarizeLedger()` groups by asset, decimals, network, and token contract, and only counts ledger entries according to their status/type. Pending returns remain separate from verified records. Withdrawable balance and remaining cap are not calculated.

No current user-facing API creates deposit or ledger records. Therefore the dashboard usually displays explicit empty states; it never substitutes sample financial data.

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

Each permitted change is performed in a database transaction with an audit insert. Admin UI actions are not a payout or custody mechanism.

## 6. Database and migration model

### Tables

`src/db/schema.ts` is the Drizzle source schema. The generated SQL and snapshots are checked in under `src/db/migrations/`.

| Tables | Purpose |
| --- | --- |
| `user`, `account`, `session`, `verification`, `rateLimit` | Better Auth user profiles, credential accounts, sessions, verification-token storage, and persistent rate-limit counters |
| `kyc_submissions`, `kyc_documents` | KYC request/review state and encrypted-document metadata/storage key |
| `deposit_records`, `withdrawal_records` | Record shapes for future/externally verified activity and current admin review display; no app endpoint creates them |
| `financial_ledger_entries` | Integer-base-unit financial event ledger with unique idempotency key and token identity fields |
| `business_rules` | Human-readable rule value/status/notes used by the public page |
| `audit_logs` | Actor/action/target/metadata/time for sensitive actions and document access |

Foreign keys, unique constraints, indexes, positive-amount checks, token-identity checks, and status enums are declared in the schema/migrations. A partial unique index allows at most one open KYC submission per user. Transaction hashes and ledger idempotency keys are unique. Database triggers prevent updates/deletes of audit and ledger history and prevent updates/deletes of confirmed deposits or paid withdrawals. Confirmed/paid states require chain-evidence fields; these constraints do **not** independently verify evidence on a blockchain.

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

`scripts/seed.ts` upserts these rows into PostgreSQL. The public homepage gets current rule rows through `getPublicBusinessRules()` in `src/server/dashboard.ts`; database errors and an empty register have separate UI messages. There is no admin rule editor. Re-running the seed overwrites these seeded rule values/statuses, so the script is only for local development.

The funding statements, unresolved definitions, and required owner decisions are recorded in [docs/requirements-and-decisions.md](docs/requirements-and-decisions.md). In particular, do not implement or advertise as guaranteed:

- Revenue share or the six-month withdrawal/refund condition.
- The meaning or payment schedule of the stated crowdfunding 2× target.
- Referral eligibility/timing/refunds, binary placement/volume/carry-forward, or payout caps.
- Rewards or Active Builder Fund allocation.
- A chain/network/token/custody model or transfer confirmation process.

Database tables can describe financial events, but the code currently has no deposit-creation, chain-verification, return-allocation, referral-payout, withdrawal-request, balance-reservation, or transfer-signing workflow. Admins cannot create or finalize financial records through the app. A database row is not proof of an on-chain transfer.

## 8. Code map

```text
app/
  page.tsx                         Public homepage; reads the database rule register
  login/ and register/             Public authentication pages
  ui/auth-form.tsx                 Client-side sign-in/sign-up form
  ui/portal-header.tsx             Member/admin navigation
  ui/sign-out-button.tsx           Current-session logout control
  dashboard/                       Protected member pages, loading/error states, KYC request/upload UI
  admin/                           Protected admin pages, loading/error states, server actions
  admin/actions.ts                 Validated account/KYC/deposit/withdrawal review transactions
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
  lib/pii.ts                       Contact-number AES-GCM helpers/key validation
  lib/kyc-document-crypto.ts       Document AES-GCM envelope helpers
  server/dashboard.ts              Member data access, ledger summary, public rules
  server/admin.ts                  Admin data-access queries
  server/kyc-storage.ts            Private encrypted local filesystem adapter
  testing/server-only.ts           Test-only shim for Next's server-only import marker
scripts/seed.ts                    Synthetic local accounts and rule seeding
docs/                              Architecture, API, decision, and security notes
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
npm run typecheck
npm run lint
npm run test
npm run build
npm audit
```

Current tests cover:

- Better Auth registration/login/logout, database sessions/rate-limit rows, password non-plaintext storage, phone validation and encryption.
- Foreign keys, duplicate transaction hash/idempotency protection, required chain evidence, immutable ledger/audit behaviors, and business-rule persistence through applied SQL migrations.
- Role checks and allowed/rejected admin state transitions.
- Exact integer amount formatting and grouping/summarization by token identity.
- Document encryption/decryption and malformed/wrong-key rejection.

Integration tests run migrations against isolated PGlite; that is useful for fast SQL-compatible checks but is not a substitute for validating migrations, TLS, backups, roles, and triggers against the actual target PostgreSQL service. No live PostgreSQL server or production environment is bundled.

Vitest aliases `@/` to `src/`, `@app/` to `app/`, and `server-only` to the test shim in `src/testing/server-only.ts`. This lets Node-based unit/integration tests import server modules without bundling Next's runtime-only marker; it does not change production behavior.

## 11. Deployment status and launch blockers

`npm run build` creates the Next.js production build and `npm run start` serves it. The repository currently has **no application Dockerfile, cloud-specific deployment manifest, CI pipeline, production email service, observability/alerting configuration, or production KYC storage adapter**. `compose.yaml` is for the local database only.

Before any real customer onboarding or funds:

1. Approve the legal entity/jurisdictions, offering terms, disclosures, and lawful handling of identity data.
2. Confirm and document all funding, return, referral, binary, cap, reward, withdrawal, refund, and replacement rules; do not substitute assumptions.
3. Select the KYC/email providers and implement verification/recovery, admin MFA, document malware scanning, retention/deletion, and incident response.
4. Select the exact USDT network/token contract, custody/payment-request model, RPC/indexer, confirmation/reorg/reconciliation process, signing controls, and operational approvals.
5. Provision managed PostgreSQL, separate least-privilege credentials, TLS, encryption at rest, managed secrets/keys and rotation, backups/restore drills, monitoring, and production document storage.
6. Test against the target infrastructure, conduct legal/privacy/security review and load testing, then explicitly authorize any payment enablement.

Until those decisions and implementations are complete, keep real deposits, withdrawals, document collection, and all financial calculations disabled. Never represent a projection as earned, available, or guaranteed.

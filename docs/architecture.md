# USOTA architecture

## Technology choice

The original workspace was empty. The project keeps its Next.js 16/React 19/TypeScript application and now uses PostgreSQL with Drizzle ORM plus Better Auth. This is a single deployable modular monolith; no microservices or blockchain SDK are introduced before the network and custody model are selected.

## Proposed production shape

```text
Browser
  └── Next.js application
       ├── Public pages
       ├── Public pages and database-backed business-rule register
       ├── Better Auth route with hashed credentials, database sessions/rate limits
       ├── User area (server-side session and status checks)
       ├── Admin area (server-side role checks and constrained actions)
       ├── Typed API / server actions (validated at boundaries)
       ├── Domain services: identity, ledger summaries, rules, KYC storage
       └── PostgreSQL (Drizzle migrations, FKs, unique/idempotency constraints)
              ├── Auth users, accounts, sessions, and rate limits
              ├── KYC metadata and encrypted private document references
              ├── Deposit/withdrawal records and financial ledger entries
              ├── Canonical double-entry journal and investment-account provenance
              ├── Direct referral attribution (no binary placement or earnings)
              ├── Versioned business-rule proposals and decisions
              ├── Disabled binary-tree placement model
              └── Audit events

External adapters (future, chosen only after approval):
  KYC provider | email provider | selected-chain RPC/indexer
```

## Financial and security boundaries

- The browser is never authoritative for amounts, balances, transaction status, roles, or eligibility.
- Monetary values will use integer token base units and explicit token/network identifiers; no floating-point arithmetic for financial operations.
- Canonical postings use integer token base units, database transactions, idempotency keys, balanced-entry constraints, source-deposit checks, and append-only triggers. Manual corrections are new compensating entries, not edits to confirmed history.
- Deposit processing will use idempotency constraints and independent chain observation; client-supplied hashes and amounts are untrusted.
- Network confirmation thresholds, reorg handling, and reconciliation must be configured per approved network. RPC failure is not a successful verification. No chain integration exists.
- No private keys or seed phrases belong in the application database. Custody and signing design must be approved before real transfers.
- Passport numbers are not collected. Contact numbers are encrypted with an application-level key; document uploads remain disabled unless separate document/privacy/compliance flags and a key are configured. KYC-provider, retention/deletion, and production document-storage choices remain unresolved.
- Business rules have explicit status (`CONFIRMED`, `PENDING_CLARIFICATION`, `DISABLED_PENDING_APPROVAL`), immutable version proposals and decisions, and explicit approval/write gates. No rule currently produces payable balances.
- Sensitive admin actions require server-side authorization and audit events. Database triggers prevent updates/deletes to audit and ledger history and prevent edits to confirmed deposits/paid withdrawals. Admins cannot fabricate chain evidence; current UI cannot set a deposit confirmed or payout paid.

## Current implementation boundary

Implemented: responsive public site, PostgreSQL-backed rule register, Better Auth registration/login/logout, server-side role checks, member/admin pages, direct referral-code attribution, database-backed activity history, KYC request/status workflow, gated AES-GCM document upload/download, auditable admin review actions, canonical double-entry ledger schema and services, confirmed-deposit posting with source checks, ledger reconciliation, investment-account provenance and member read view, versioned rule proposals/decisions, disabled binary-placement schema/guards, migration recovery documentation, synthetic seed, and PGlite tests. Financial ledger writes and rule approvals are off by default. Not implemented: blockchain verification, wallet connection, investment enrollment/payout calculations, referral earnings, withdrawal/payout transfers, approved business calculations, email delivery, password recovery, email verification, admin MFA, provider integrations, or production hosting/observability. The public site does not accept deposits.

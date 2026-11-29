# Security checklist

## Implemented in this milestone

- [x] Password hashing and database-backed session lifecycle delegated to Better Auth.
- [x] Authentication rate-limit counters stored in PostgreSQL.
- [x] User/admin roles are server-owned; new signups cannot assign privileged fields.
- [x] Server-side session checks on member/admin pages and every administrative server action.
- [x] Parameterized Drizzle queries and Zod validation at action boundaries.
- [x] Same-origin check on document upload; Better Auth origin checks on authentication.
- [x] HTTP-only authentication cookies, production secure-cookie setting, and common security headers.
- [x] Contact numbers are encrypted with AES-256-GCM using an environment-provided key; they are not returned from auth endpoints.
- [x] Passport number is not a user/account field. Passport document upload is independently disabled by default and requires privacy/compliance flags.
- [x] KYC documents are AES-256-GCM encrypted outside public storage, use random storage keys, are size/MIME/signature checked, and are served only to admins with `no-store` headers and audit records.
- [x] Database foreign keys, uniqueness/idempotency constraints, positive integer-base-unit amounts, network/token evidence checks, and protected final-state records.
- [x] Audit and ledger entries are append-only under database triggers; admin status actions are transactional with audit insertion.
- [x] No real chain keys, credentials, passport data, or financial seed records are included.

## Required before production

- [ ] Select email-verification and password-recovery delivery provider; implement and test verification/reset flows.
- [ ] Add admin MFA and review the role/permission matrix; establish break-glass and account recovery.
- [ ] Use a managed secrets manager and distinct production `AUTH_SECRET`, `PII_ENCRYPTION_KEY`, and KYC document encryption key; document rotation and recovery.
- [ ] Select a KYC provider, accepted document classes, lawful basis, privacy notice, retention/deletion process, malware scanning, and durable encrypted object storage before enabling collection.
- [ ] Use separate migration-owner and least-privilege runtime PostgreSQL roles; test constraints/triggers and backups on the target PostgreSQL service.
- [ ] Store names and email addresses in a managed PostgreSQL service with encryption at rest, TLS, backups, and access controls; define retention/deletion rules for all personal data.
- [ ] Confirm legal jurisdiction, offering terms, financial rules, withdrawal/refund rules, and approved risk disclosures.
- [ ] Select USDT chain/token/custody model; implement independent verification, confirmation/reorg handling, reconciliation, and operational alerts before enabling payments.
- [ ] Add production monitoring, incident response, backup/restore drills, dependency scanning, penetration testing, and load testing.

Document uploads, passport collection, and all real-money transfers remain disabled by default.

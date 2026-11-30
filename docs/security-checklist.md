# First Flight Fare security checklist

## Implemented protections

- [x] Better Auth handles password hashing and database-backed session lifecycle/rate limits.
- [x] User roles are stored and enforced on the server; registration cannot select a privileged role.
- [x] Client and operations pages/actions verify sessions and role permissions server-side.
- [x] Client service-request reads require ownership; internal notes are excluded from client-visible history.
- [x] Zod and domain validation run at server action/API boundaries; Drizzle uses parameterized queries.
- [x] Service-request events and existing audit/ledger histories are append-only under database protections.
- [x] Service-request status transitions are validated in application logic and by a database trigger.
- [x] Administrative case and role changes are audited; sensitive operations use transactions.
- [x] HTTP-only authentication cookies, production secure-cookie setting and security headers are configured.
- [x] Privileged access requires an enrolled authenticator and a verified session. Recovery codes are one-time; role changes revoke the affected user's sessions. Self-service MFA disabling, secret retrieval and recovery-code regeneration are blocked.
- [x] A nonce-based CSP blocks untrusted scripts; page responses are dynamic and non-cacheable. Inline styles remain allowed, and development alone allows eval/WebSockets.
- [x] Database-backed atomic per-account limits protect client actions, staff actions and authenticated MFA attempts; Better Auth limits login, registration and recovery endpoints.
- [x] Contact numbers use application-layer encryption; they are excluded from authentication responses.
- [x] Legacy KYC document endpoints require explicit flags and encryption keys and are disabled by default.
- [x] No airline integration, payment provider, production support contact or external notification credential is hardcoded.

## Before production use

- [ ] Before rollout, approve a controlled staff MFA enrollment and identity verification process. Existing privileged sessions are not MFA-verified; initial enrollment is protected by the account password, not an independent identity proof. Securely bootstrap existing staff before restoring privileged access. If all recovery codes are lost, no self-service reset is available.
- [ ] Confirm trusted proxy/IP configuration for Better Auth on the actual hosting path. Forwarded IP headers are deliberately ignored until a trusted deployment configuration is reviewed; it uses one shared per-path bucket, which prevents client-supplied IP spoofing but can deny service to all users. Application limits are fixed-window per account, not a substitute for edge/network abuse controls; database failure blocks protected actions.
- [ ] Review itinerary data passed through URL query strings: it can appear in browser history, server/proxy logs and referrers. Avoid sensitive data in the flight-search form; design a privacy-preserving handoff before accepting passenger or identity details.
- [ ] Establish retention and deletion procedures for requests and append-only case events. Migration `0008` restricts deleting request owners and its immutable-event trigger also prevents the event actor foreign key from being set to null on user deletion; do not disable triggers or remove history without an approved forward migration and legal review.
- [ ] Confirm legal company details, jurisdictions, privacy notice, terms, support contacts, data ownership and retention/deletion process.
- [ ] Use unique production authentication and PII encryption secrets, a managed secret store, documented rotation/recovery and TLS.
- [ ] Add email verification, password recovery delivery and an approved authorized account recovery process. Authentication endpoints have limits, but no password-reset email provider is configured.
- [ ] Review client/operations/admin permissions using separate least-privilege accounts and verify cross-client data isolation.
- [ ] Use distinct migration-owner and least-privilege runtime database credentials; take and restore-test backups before migration.
- [ ] Approve and configure encrypted, access-controlled durable backup, independent key custody and recurring restore drills. Historical and recent production archives were restored in isolated local operator drills; session-only artifacts and same-host key custody do not establish durable recovery. See `service-request-recovery.md`.
- [ ] Configure production monitoring, incident response, access logging, backup/restore drills and dependency/security scanning.
- [ ] Validate the additive service-request migration and application against the actual managed PostgreSQL version before rollout.
- [ ] Define support staffing, escalation, notification and operational audit-retention policies.
- [ ] Select and review a flight provider/GDS, booking/payment boundaries and passenger-data handling before claiming live search or accepting bookings.
- [ ] Perform independent security, accessibility, privacy and load reviews appropriate to the confirmed launch scope.
- [ ] Validate certificate and hostname verification for migration tooling independently of the runtime PostgreSQL TLS guard; the migration CLI reads its own `DATABASE_URL`.

Travel requests must remain enquiries until flight, booking, ticketing and payment integrations are explicitly implemented and approved. Do not collect passport/payment-card data or enable legacy financial/KYC features as part of this rebrand.

See `data-inventory.md` for data categories and unresolved retention/deletion decisions. The CSP permits `style-src 'unsafe-inline'` for current framework/UI compatibility; this is a deliberate style-injection risk, not permission to run inline scripts. It uses `strict-dynamic` for nonce-trusted Next.js scripts. `unsafe-eval` and WebSocket connections are allowed only in development. All HTML routes render dynamically to generate fresh nonces, trading static caching for enforcement.

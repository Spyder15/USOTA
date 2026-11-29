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
- [x] Contact numbers use application-layer encryption; they are excluded from authentication responses.
- [x] Legacy KYC document endpoints require explicit flags and encryption keys and are disabled by default.
- [x] No airline integration, payment provider, production support contact or external notification credential is hardcoded.

## Before production use

- [ ] Add and validate a Content Security Policy; the existing headers include HSTS in production, frame denial, MIME sniffing protection, a referrer policy and permissions policy, but no CSP.
- [ ] Add abuse controls for authenticated service-request and operations actions. Better Auth limits authentication requests, but the case actions do not have their own rate limits; verify trusted proxy/IP configuration for production auth rate limiting.
- [ ] Review itinerary data passed through URL query strings: it can appear in browser history, server/proxy logs and referrers. Avoid sensitive data in the flight-search form; design a privacy-preserving handoff before accepting passenger or identity details.
- [ ] Establish retention and deletion procedures for requests and append-only case events. Migration `0008` restricts deleting request owners and its immutable-event trigger also prevents the event actor foreign key from being set to null on user deletion; do not disable triggers or remove history without an approved forward migration and legal review.
- [ ] Confirm legal company details, jurisdictions, privacy notice, terms, support contacts, data ownership and retention/deletion process.
- [ ] Use unique production authentication and PII encryption secrets, a managed secret store, documented rotation/recovery and TLS.
- [ ] Add admin MFA, email verification, password recovery and authorized account recovery.
- [ ] Review client/operations/admin permissions using separate least-privilege accounts and verify cross-client data isolation.
- [ ] Use distinct migration-owner and least-privilege runtime database credentials; take and restore-test backups before migration.
- [ ] Move the existing pre-`0008` operator-session backup into approved encrypted, access-controlled durable storage and verify an actual isolated restore. Listing the archive verifies readability, not restore or durability.
- [ ] Configure production monitoring, incident response, access logging, backup/restore drills and dependency/security scanning.
- [ ] Validate the additive service-request migration and application against the actual managed PostgreSQL version before rollout.
- [ ] Define support staffing, escalation, notification and operational audit-retention policies.
- [ ] Select and review a flight provider/GDS, booking/payment boundaries and passenger-data handling before claiming live search or accepting bookings.
- [ ] Perform independent security, accessibility, privacy and load reviews appropriate to the confirmed launch scope.

Travel requests must remain enquiries until flight, booking, ticketing and payment integrations are explicitly implemented and approved. Do not collect passport/payment-card data or enable legacy financial/KYC features as part of this rebrand.

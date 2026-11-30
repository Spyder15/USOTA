# Data inventory and unresolved privacy decisions

This is an engineering inventory, not an approved privacy notice or retention policy.
No business retention periods or routine deletion procedures have been approved.
The owner and legal advisers must decide purposes, lawful bases, jurisdictions, access,
retention, legal holds, disclosure, deletion and processor contracts before launch.

| Category and location | Purpose and current access | Retention and deletion status |
| --- | --- | --- |
| Name, email, encrypted phone, role and account status in `user` | Authentication, contact and authorization. The account holder can update their profile; operations staff and admins can see client details needed for cases. Phone is encrypted with `PII_ENCRYPTION_KEY`. | No approved retention or complete deletion process. Request ownership and legacy financial relationships can restrict account deletion. |
| Password hashes and provider account tokens in `account` | Authentication; Better Auth/server and database administrators. Passwords are hashed, not stored as plaintext. | Account rows cascade on user deletion, but deleting the user can be blocked by other records. Provider-token scope and retention require review if other providers are enabled. |
| Session token, user ID, IP address, user agent and timestamps in `session` | Session management and security; authentication server and database administrators. Sessions expire after seven days; expiry does not establish a database purge schedule. | No approved session-record retention/purge schedule. Sessions are revoked on operations-role changes; account deletion cascades sessions if deletion succeeds. |
| Verification tokens and rate-limit keys, counts and timestamps in `verification` and `rateLimit` | Authentication challenges and abuse prevention; server and database administrators. Some verification records expire; action limit keys include an account ID. | Expiry or lazy cleanup is not an approved retention policy. Define scheduled cleanup and minimum necessary logging. |
| MFA secret, encrypted recovery codes, lockout state and session assurance in `twoFactor`, `user` and `session` | Staff sign-in and recovery; authentication server and database administrators. MFA secrets and recovery codes are encrypted using `AUTH_SECRET`; unused recovery codes are displayed once during enrollment. | Retention and reset/deletion process are unapproved. Loss of the auth secret prevents use of encrypted MFA material. Do not remove MFA records or reset privileged access without an approved identity-verification process. |
| Travel requirements, itinerary, subject, request status, client messages, operator notes, outcomes and assignments in `service_requests` and `service_request_events` | Fulfil travel enquiries and maintain history. Clients can see only their own request and client-visible events; operations/admin staff can access case records and internal notes. Most request data is not encrypted at the application layer. | No approved period or deletion workflow. Event history is immutable and owner deletion is restricted; see `service-request-recovery.md`. Free text may contain sensitive data despite warnings. |
| Audit records and administrative reasons in `audit_logs` | Accountability; operations/admin audit interface and database administrators. Reasons may contain case text; avoid placing secrets or unnecessary personal data in notes. | Append-only history has no approved retention, redaction or deletion procedure. |
| Legacy KYC metadata and encrypted files (`kyc_submissions`, `kyc_documents` and configured storage) | Legacy identity review, disabled by default; authorized owner upload and administrator document access only when explicit flags and encryption are configured. Travel requests do not accept documents. | Historical data may remain. Retention, deletion, storage location, backups and legal basis require approval. |
| Legacy deposits, withdrawals, referral relationships, rule decisions, simulated events, investments and ledger tables | Retained prior-product history and audit integrity; the travel product does not activate financial processing. Access depends on legacy administrative controls and feature gates. | Financial and append-only foreign-key constraints can prevent deletion. Do not assume retention or remove history without an approved legal and technical plan. |
| Itinerary query strings, application/security logs, IPs, user agents and infrastructure logs | Handoff and troubleshooting; browser user, hosting/database operators and authorized staff. URL details can enter browser history, referrers and proxy logs. Never add passport, payment or other sensitive information. | Provider-specific log access, locations, retention and deletion are undecided; inspect Vercel/Neon settings and implement log minimization. |
| Database backups and encryption keys | Disaster recovery; restricted database/backup operators and key custodians. Backups may contain every category above, including legacy history. | No approved durable destination, retention, access policy, independent key escrow, deletion schedule or restore owner. Past production and synthetic restore drills used session storage, not an approved durable solution. |

## Decisions requiring owner and legal approval

| Decision | Required outcome before launch |
| --- | --- |
| Purposes and lawful bases | Approve purposes for each category, permitted use of legacy data, jurisdictions, processor contracts, privacy notice and prohibited sensitive-data collection. |
| Retention and legal holds | Set periods, triggers, owners and holds separately for accounts, sessions/tokens, MFA, request content/events, audit/security logs, KYC files, financial records and backups. Determine how expiry and restoration interact with holds. |
| Access, corrections and deletion | Approve identity verification, response timelines, export/correction process, escalation and exceptions; decide how to reconcile immutable events, restrictive foreign keys, financial history, anonymization and backup expiry. Design and review a forward migration before implementation. |
| Data minimization and disclosure | Decide which staff roles can see each field, internal notes, logs and historic KYC/financial data; set redaction, query-string handling, disclosure and access-review rules. |
| Backups and keys | Approve location, encryption, key custody, access, offsite immutability, retention/deletion, recovery objectives, drill frequency and handling of existing session artifacts. |
| Incident and recovery | Approve incident notification and evidence retention, compromised account containment, staff identity proofing, MFA lost-factor recovery and secret rotation; assign accountable owners and backups. |

No values, retention periods or deletion guarantees are implied by this register.

Requests to access, correct or delete personal data need an owner-approved intake,
identity-verification, response, legal-hold and escalation process. Migration `0008`
uses an owner `ON DELETE RESTRICT` and an immutable-event trigger that prevents the
event actor's `ON DELETE SET NULL`; resolving this safely needs a reviewed forward
migration and legal decision. Do not disable triggers or quietly delete audit history.
No data subject deletion guarantee is currently implemented.

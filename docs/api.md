# API and workflow notes

This milestone uses Better Auth routes, one gated document API, and server actions for portal workflows. There is no public real-deposit, transfer, withdrawal-request, return-allocation, referral-payout, or financial-adjustment API. The only deposit-request flow is simulation-only and can be activated exclusively in local development.

## Authentication

| Method and path | Behavior |
| --- | --- |
| `POST /api/auth/sign-up/email` | Creates an account with name, email, password, international-format contact number, and an optional existing direct referral code. The server resolves the code and stores a direct relationship; the new member receives a generated code. Password hashing and session creation are handled by Better Auth. User-supplied role/status/referrer IDs are rejected/ignored. |
| `POST /api/auth/sign-in/email` | Authenticates credentials and creates a database-backed session. |
| `POST /api/auth/sign-out` | Revokes the current database session and expires its cookie. |
| `GET /api/auth/get-session` | Returns the current authenticated session, excluding the contact number. |

Auth routes use Better Auth origin checks, database-backed rate limiting, HTTP-only cookies, and server-side session lookup. The cookie is marked secure in production. Email verification and password recovery email delivery are not configured.

## KYC documents

### `POST /api/kyc/documents`

Authenticated same-origin `multipart/form-data` upload:

- `submissionId`: the current user's open KYC submission UUID.
- `category`: `SUPPORTING_DOCUMENT` or `PASSPORT`.
- `file`: PDF, JPEG, or PNG, maximum 5 MiB.

The route validates authentication, origin, submission ownership/status, request/file size, MIME and file signature; it encrypts bytes with AES-256-GCM and stores a random-keyed file outside the public directory. Original filenames are not stored. Uploads are rejected unless `KYC_DOCUMENTS_ENABLED`, `KYC_PRIVACY_APPROVED`, and `KYC_COMPLIANCE_APPROVED` are all `true` and `KYC_ENCRYPTION_KEY` is configured. Passport uploads additionally require `KYC_PASSPORT_COLLECTION_ENABLED=true`. All are false/empty in `.env.example`; do not enable them until the required approvals/provider workflow are complete.

### `GET /api/admin/kyc/documents/{documentId}`

Requires an active admin session. Decrypts and streams the document with no-store/nosniff headers and records an audit event. It does not expose a public file URL.

## Portal operations

- `/dashboard`, `/dashboard/investments`, `/dashboard/deposits`, `/dashboard/activity`, `/dashboard/referrals`, and `/dashboard/kyc` are server-rendered, session-protected member pages. The investment view exposes only accounts joined to a posted `VERIFIED_DEPOSIT` transaction. Referral accounts are listed by stored direct-sponsor attribution with a count of posted, ledger-backed verified-deposit activity; synthetic events, amounts, earnings, binary legs, and payouts are excluded. KYC requests record status metadata only; they do not collect passport numbers.
- `/admin`, `/admin/users`, `/admin/kyc`, `/admin/records`, `/admin/deposits`, `/admin/ledger`, `/admin/referrals`, `/admin/rules`, and `/admin/rules/simulator` are server-rendered, admin-role-protected pages. The referral view shows the stored sponsor tree and existing binary-placement status; rule pages show immutable versions, proposal/decision reasons, approver identity, and audit history.
- Outside production, the rule simulator runs only hard-coded synthetic examples for the proposed 5% direct rate, 1:1 weaker-leg monthly ROI-volume match with direct-sponsor exclusion, and 3× cap arithmetic. It is not connected to member accounts, deposits, actual ROI, or ledger posting; in production, the simulator returns a disabled state without running calculations. The eligible bases, placements, carry-forward, cap interactions, and re-top-up rules remain unresolved, so these examples do not enable production calculations or financial activity.
- A member deposit request stores a simulation-only request and does not issue a wallet address or payment instruction. An admin can invoke `runSimulatedVerificationAction` to create an HMAC-signed synthetic provider event. The provider is available only when `NODE_ENV=development`, `USOTA_SIMULATED_DEPOSITS_ENABLED=true`, and `USOTA_SIMULATION_HMAC_KEY` decodes to 32 bytes; production always rejects it. Event authenticity, request amount, asset/decimals, network/token sentinel, and unique provider/transaction identifiers are checked before the accepted event and balanced `SIMULATED_DEPOSIT` ledger transaction are atomically recorded. The fixed network/token identities are `SIMULATION_ONLY` / `SYNTHETIC_USDT_NO_VALUE`; they are not a supported blockchain or token.
- Invalid or conflicting events are recorded as rejected/conflicting and moved to `UNDER_REVIEW`. Admin review requires an explicit reason and records an immutable state event and audit row. A simulation failure does not create ledger postings. Database constraints independently require accepted synthetic source evidence, matching request amount/token identity, a verified request link, balanced postings, and immutable history.
- Server actions update standard-user account status and review only allowed KYC/deposit/withdrawal states. Each sensitive action inserts an audit record in the same database transaction.
- `postVerifiedDepositAction` posts only a deposit record that was already marked `CONFIRMED` with chain-evidence fields; it cannot confirm a deposit or independently verify its chain data. It atomically creates a balanced double-entry transaction, an investment account with `PENDING_RULES` status, an immutable account event, and an audit event. The action is rejected unless `FINANCIAL_LEDGER_WRITES_ENABLED=true`.
- `recordManualAdjustmentAction` requires two distinct accounts with an identical token/network/contract identity, a positive integer base-unit amount, a reference, a reason, an idempotency key, admin access, and the same ledger-write gate. It writes a new balanced transaction and audit row; it does not edit account balances or authorize user earnings/withdrawals.
- Rule proposal and decision actions create immutable history. Approval requires `BUSINESS_RULE_APPROVALS_ENABLED=true`, a newer version, and a different admin than the proposer. Rejection can be recorded while approvals are disabled. Approval records are not a substitute for owner/legal/financial authorization.
- Admin review cannot mark real deposit records `CONFIRMED`, withdrawal records `APPROVED`/`PAID`, or alter verified ledger entries. The simulator cannot verify blockchain evidence or initiate transfers.

Page data and server-action validation are enforced on the server. Financial fields use integer token base units and require explicit asset/network/token identity before verified ledger summaries are shown.

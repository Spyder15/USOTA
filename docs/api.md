# API and workflow notes

This milestone uses Better Auth routes, one gated document API, and server actions for portal workflows. There is intentionally no public deposit, transfer, withdrawal-request, return-allocation, referral-payout, or financial adjustment API.

## Authentication

| Method and path | Behavior |
| --- | --- |
| `POST /api/auth/sign-up/email` | Creates an account with name, email, password, and international-format contact number. Password hashing and session creation are handled by Better Auth. User-supplied role/status fields are rejected/ignored. |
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

- `/dashboard` and `/dashboard/kyc` are server-rendered, session-protected member pages. The KYC request form records status metadata only; it does not collect passports.
- `/admin`, `/admin/users`, `/admin/kyc`, and `/admin/records` are server-rendered, admin-role-protected pages.
- Server actions update standard-user account status and review only allowed KYC/deposit/withdrawal states. Each sensitive action inserts an audit record in the same database transaction.
- Admin review cannot mark deposits `CONFIRMED`, withdrawal records `APPROVED`/`PAID`, or alter verified ledger entries. No public API can create financial records.

Page data and server-action validation are enforced on the server. Financial fields use integer token base units and require explicit asset/network/token identity before verified ledger summaries are shown.

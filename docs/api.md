# Application routes and request workflows

The application uses Next.js server-rendered pages, server actions and Better Auth route handlers. Travel enquiries are stored in the application database; there is no public airline search API or booking endpoint.

## Public routes

| Route | Purpose |
| --- | --- |
| `/` | Brand homepage and validated travel enquiry search form |
| `/travel` | Travel enquiry services and clear booking limitations |
| `/corporate` | Business-process outsourcing enquiry information |
| `/about` | Company/product positioning without unverified credentials |
| `/contact`, `/support` | Configured contact options or explicit unconfigured placeholder |
| `/privacy`, `/terms` | Privacy information and service/request disclosures |
| `/login`, `/register` | Better Auth client account authentication |

Flight search validates trip type, origin, destination, dates, passenger count and cabin selection. Search values are carried forward to the account/request flow; no upstream inventory provider is contacted and no fare or booking result is returned.

## Client portal

| Route | Purpose |
| --- | --- |
| `/client` | Client overview and own open/recent service requests |
| `/client/services` | Current service directory and inactive module labels |
| `/client/profile` | Client profile |
| `/client/requests` | Own request list and request creation |
| `/client/requests/{id}` | Own request status, client-visible communication and permitted follow-up/cancellation |

A new request is validated on the server, assigned a unique `FFF-YYYYMM-XXXXXXXX` reference, and stored with its initial immutable event in a transaction. The request refers to a service enquiry; it does not reserve a flight.

Clients can read a request only when its owner matches the authenticated user. Request event queries are visibility-filtered: clients can read `CLIENT` events but never internal notes. Server actions verify authentication, request ownership, current status and allowed state transition; browser controls are not trusted.

## Operations portal

| Route | Purpose |
| --- | --- |
| `/operations` | Queue and basic status counts |
| `/operations/requests/{id}` | Authorized case status, assignment, client-visible updates, outcome and internal notes |
| `/operations/clients` | Client records needed for case handling |
| `/operations/clients/{id}` | Client profile and authorized request history |
| `/operations/audit` | Administrative audit-history review |
| `/operations/staff` | Admin-only operations-role management |

Operations and admin access is checked on the server. Operations staff may manage enquiries and add private notes. Admin-only operations (such as staff role changes and privileged assignments) require an admin session and are audited. Status transitions are checked in application logic and by a database trigger. Completion requires an outcome summary. An outcome is not a ticket, PNR, airline confirmation or payment.

## Authentication routes

| Method and path | Behavior |
| --- | --- |
| `POST /api/auth/sign-up/email` | Creates an account through Better Auth; role is not user-selectable |
| `POST /api/auth/sign-in/email` | Authenticates credentials and starts a database-backed session |
| `POST /api/auth/sign-out` | Revokes the current session |
| `GET /api/auth/get-session` | Returns the current authenticated session |

Authentication uses Better Auth origin checks, database-backed rate limiting, HTTP-only cookies, and server-side session lookup. Production cookies require HTTPS. Email verification and password-recovery delivery are not configured.

## Legacy APIs and protected data

Existing KYC-document and financial endpoints are retained for compatibility with the earlier application and historical data. They are not linked from the new First Flight Fare UI; KYC collection and financial write gates remain disabled. Do not treat legacy simulated-deposit events as actual blockchain confirmations, or legacy ledger data as travel-service activity.

The KYC document route requires its explicit document/privacy/compliance configuration and encryption key; passport uploads need a separate flag. These settings are disabled in `.env.example`. The corresponding admin document retrieval requires an active admin and records an audit event. Review the existing security and privacy documentation before changing any legacy access path.

## Request state and visibility

The supported request states are `SUBMITTED`, `UNDER_REVIEW`, `AWAITING_CLIENT_INFORMATION`, `IN_PROGRESS`, `COMPLETED`, and `CANCELLED`. The shared transition helper and database trigger reject illegal transitions. Request event history is append-only; corrections are new events, not edits to history.

No email, SMS, webhook or external provider notification is sent when an event is added. Client-visible updates appear in the signed-in portal. Internal notes and administrative audit records are not exposed as client messages.

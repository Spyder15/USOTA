# First Flight Fare architecture

## Application shape

First Flight Fare is a Next.js modular monolith using React, TypeScript, PostgreSQL, Drizzle ORM and Better Auth. Shared platform capabilities support multiple business verticals without creating separate authentication or case-management systems.

```text
Browser
  └── Next.js
       ├── Public information and travel enquiry form
       ├── Better Auth sign-up/sign-in and database sessions
       ├── Client portal (ownership-filtered requests and communication)
       ├── Operations portal (server-authorized case management)
       ├── Server actions and route handlers (boundary validation)
       └── Server-only application services
              ├── Auth, role policies and audit history
              ├── Client profiles and service requests
              ├── Travel module / unconfigured provider boundary
              └── PostgreSQL via Drizzle
                     ├── Auth users, accounts, sessions and rate limits
                     ├── Service requests and append-only case events
                     ├── Audit events
                     └── Retained legacy financial/KYC schemas and history
```

## Structure and module boundaries

- `app/`: public pages, authentication, client and operations portals, server actions and API routes.
- `src/db/`: Drizzle schema, migrations, runtime connection and seed/bootstrap tooling.
- `src/lib/`: validation, state transitions, session/access helpers, auth, audit and data protection utilities.
- `src/server/`: server-only queries, including per-client request ownership filters.
- `src/modules/`: configurable vertical catalog and vertical-specific provider interfaces.

`src/modules/index.ts` is the current module registry. Travel is active for enquiries. Logistics is labeled coming soon. Medical Billing, Legal Process Outsourcing and Audit Process Outsourcing are disabled. Those catalog entries do not create workflows, collect information, or claim operational capability.

Shared services such as identity, authorization, client records, service requests, notifications, audit history and reporting belong outside individual verticals. A future module should add only its domain-specific forms, workflows, permissions and data after its scope and compliance controls are approved.

The Travel `FlightProvider` interface is in `src/modules/travel/provider.ts`. Its only implementation currently returns `UNCONFIGURED`; it has no network calls. A real flight API/GDS implementation must be selected and authorized separately.

## Request data and workflow

`service_requests` holds the customer-owned request, unique public reference, requested service category, itinerary fields, status, assignment and final outcome. `service_request_events` records client messages, client-visible updates, private notes and state history, with visibility enforced by server queries. PostgreSQL guards restrict legal status transitions and prevent event updates/deletes.

The request is an enquiry, not a reservation. The application does not issue PNRs or tickets, claim airline inventory, process payment, or send messages through an external provider. Adding an integration must not silently change the request into a booking workflow.

All input is validated in the browser for usability and on the server for trust. Client reads require both the request ID and authenticated owner ID. Operations access is server-checked for active operations/admin roles. Assignment, completion, sensitive status changes and role management are audited with actor and reason/context. Internal notes are never part of client-visible history.

## Identity, roles and security

Better Auth manages password hashing and database sessions. Roles are stored server-side and are not accepted from registration input. `user` is a client, `operations` manages cases, and `admin` includes operations access plus controlled role management. Every server action/query must independently authorize; route navigation is not a security boundary.

Contact numbers use application-layer encryption. Existing security headers, origin/session checks, rate limits, audit mechanisms and gated encrypted KYC document endpoints remain in the codebase; the KYC endpoints are legacy and not required for travel enquiries. KYC collection is disabled by default.

Do not collect payment-card data, passport details or other sensitive information in travel free text. Travel request attachments and public document links are not implemented. Define data minimization, access, retention/deletion, incident response and jurisdiction-specific privacy obligations before production operation.

## Database and migration strategy

PostgreSQL is the source of truth. Drizzle schema and checked-in migrations define data structures and database invariants. Migration `0008_perpetual_invaders.sql` is additive and introduces service-request types, request/event tables and role/state protections without deleting or rewriting the existing investment/deposit/ledger history.

Take and verify a database backup before production migrations. The migration has no automatic destructive rollback; app code can be rolled back while retaining the additive request history. See `docs/service-request-recovery.md`.

Legacy financial and KYC tables, API routes and security controls are retained rather than dropped during a product rebrand. They are not part of the public Travel BPO navigation or new operations workflow. Do not remove historical financial records or enable their write paths as part of travel deployment.

## External systems and configuration

The only required infrastructure is the app runtime, PostgreSQL, Better Auth secrets and the contact-number encryption key. `SUPPORT_EMAIL` and `SUPPORT_PHONE` are optional and should be set only to verified company contacts. The UI explains when no contact is configured.

Not configured: airline/GDS, booking/ticketing, card or other payment processor, email/SMS delivery, document storage, CRM, workforce scheduling, or future-vertical systems. Do not add credentials until the integration and data-processing scope are approved. Never expose secrets with a `NEXT_PUBLIC_` prefix.

## Deployment and operations

The existing hosting target is Vercel with Neon PostgreSQL. Deployments remain explicit. Use a staged production migration/deploy, validate backups and environment configuration first, and monitor error rates, access failures, request-state changes and database health. No production service provider or company contact details are implied by this architecture.

## Explicitly out of scope

Live flight availability/pricing, booking, PNR/ticket issuance, payments, customer testimonials/ratings, invented company credentials, automated client notifications, travel document collection, medical billing, legal operations and audit services are not implemented. Existing investment, payout and simulated-deposit capabilities are legacy, not capabilities of the First Flight Fare business workflow.

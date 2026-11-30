# First Flight Fare requirements and decisions

This register separates implemented behavior, planned scope, and unresolved owner decisions. It does not assert company credentials, legal status, service-level commitments, provider relationships or customer outcomes that have not been supplied.

## Confirmed product direction

| Topic | Direction | Current treatment |
| --- | --- | --- |
| Brand | First Flight Fare | Replaced public USOTA identity and financial-product messaging |
| Business | Business Process Outsourcing and Operations Services | Shared client, request, operations, authorization and audit foundation |
| Initial vertical | Travel Services | Active travel-service enquiry workflow |
| Flight search | Request experience until an inventory provider is approved | Validated enquiry form; no live inventory, fare, reservation, PNR or ticket |
| Future verticals | Medical Billing BPO, Logistics BPO, Legal Process Outsourcing, Audit Process Outsourcing | Inactive; Logistics is labelled coming soon; no fake workflows |
| Financial modules | Not part of travel operation | Existing schema/history and protected legacy code are retained, but not exposed through new product navigation |

## Implemented product behavior

- Public travel-services site, responsive navigation and product/legal information pages.
- Client registration/login and server-authorized account portal.
- Database-backed service requests with unique reference, validated details, ownership checks, allowed state transitions and immutable event history.
- Client-visible update/message distinction from private internal notes.
- Operations queue, client/request lookups, request assignment and state updates, completion outcome, audited administrative actions and role checks.
- Additive service-request migration and unit/integration/E2E coverage in the repository.
- An unconfigured `FlightProvider` boundary for a future approved provider.

## Explicitly not claimed or implemented

- Airline availability, price quotes, reservation/booking, PNR, ticketing, payment or refund.
- Company address/phone/email unless configured from verified details, client references, reviews, partnerships, accreditations, certifications, company registration or performance statistics.
- External email/SMS delivery, travel request attachments, customer document intake, workforce scheduling, SLA analytics or a CRM integration.
- Medical billing, logistics, legal-process or audit-process workflows.
- Existing investment, referral, withdrawal or deposit-related data as First Flight Fare balances or earnings.

## Owner decisions required

| Decision | Needed before |
| --- | --- |
| Verified legal company name, jurisdiction, registration details and approved public company description | Publishing definitive legal/company details |
| Verified support email/phone, service hours and support ownership | Replacing contact placeholders or making response-time promises |
| Applicable privacy jurisdictions, data-controller/processor roles, retention/deletion schedule and request to exercise data rights | Production collection of client travel information |
| Terms of service, cancellation/changes scope, liability, fees and complaint/escalation process | Offering paid travel services or publishing definitive service terms |
| Flight API/GDS vendor, credentials, data scope, endpoint/environment, availability/price freshness and quote-expiry policy | Live inventory or fare display |
| Booking authorization, passenger data, payment processor, refunds, ticketing, PNR handling, reconciliation and failure workflows | Any reservation, payment or ticket workflow |
| Operations staffing model, assignment policy, status definitions, service hours, escalation/SLA commitments and audit retention | Operational service commitments or expanded reporting |
| Client notification provider, templates, consent, delivery failures and retry policy | Email/SMS or external notifications |
| Module-specific workflows, permissions, sensitive-data scope, compliance and retention requirements | Enabling Medical Billing, Legal Process Outsourcing, Audit Process Outsourcing or Logistics |
| Accessibility target and independent validation | Claiming formal accessibility conformance |

## Privacy and security constraints

Client request records are private to the client and authorized operations personnel. Sensitive operations are server-authorized and audited. Internal notes are not client-visible. Do not collect passport, payment-card or special-category personal data in free text or add uploads without approved storage, access, retention and deletion controls.

Production deployment must use unique secrets, TLS, least-privilege database credentials, backups and recovery verification, monitoring, incident response, and an approved retention/deletion plan. Privileged MFA is implemented in the security release but requires production migration and controlled enrollment; lost-factor recovery, email verification and password recovery delivery remain unconfigured.

Legacy financial and KYC data are intentionally retained. The rebrand does not authorize deleting data, activating financial writes, displaying old balances in the travel portal, or repurposing collected data for BPO requests.

## Delivery state

Migration `0008_perpetual_invaders.sql` is additive and was applied to local and production databases on 2026-11-29 after an archive-list check of a production backup. That historical archive was subsequently restored locally; neither it nor the later local production-snapshot drill establishes approved durable backup and key custody. Commit `8abf807` was subsequently deployed to `https://usota.vercel.app`; production payment, ledger-write, rule-approval, simulated-deposit and KYC-document gates remain disabled. See `README.md` for setup/deployment details and `docs/service-request-recovery.md` for recovery guidance.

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

## USOTA financial decisions

The optional USOTA financial portal is separate from the travel portal. Its financial posting and founding-allocation gates remain disabled without integrated verification providers, regardless of environment flags. The following decisions are independent and are not approvals to post earnings or make payments:

### Questions for Kamal Bhaiya

These are requests for decisions, not approved defaults. No commission assessment is a payable entitlement. Independent verification, authorized approvals and any required legal review remain necessary even after business rules are clarified.

| Approval question | Feature and current documented requirement | Cannot safely enable until confirmed |
| --- | --- | --- |
| Which verified deposits qualify for the direct sponsor: founding, crowdfunding and re-top-ups; and what member, KYC or sponsor conditions apply? Which sponsor attribution and effective time are authoritative? | Direct commission: 5% on eligible verified deposits. | Eligibility decisions and commission posting. |
| Is 5% calculated on gross deposit, net received amount or another base; how are token decimals and fractional base units rounded? | Direct commission calculation; the existing gross estimate is illustrative only. | An exact payable amount. |
| When is direct commission earned and payable, and does it count toward the sponsor's 3× cap? | Direct commission timing and cap interaction. | Earnings recognition or payable ledger entries. |
| For a refund, partial refund or chain reorganization, which principal and commission entries are reversed, when, and how are founding allocation, cap and already-paid amounts handled? | Contribution and commission reversals; verification evidence is required. | Deposit reversals, adjustments and recovery of overpayments. |
| What is the approved ROI funding source and evidence, member eligibility, allocation method, rounding and posting schedule? What additional independent approvals are required before distribution? | An MFA-authorized admin may enter and finalize a monthly performance input; 2× in 20 months is a target, **not a guaranteed return**. | Allocating or posting member ROI and claiming returns. Input finalization alone is not financial approval. |
| Which approved ROI events count as monthly left/right volume, in which time zone and token identity, and how are corrections attributed? | Binary volume: match eligible monthly ROI on the weaker leg 1:1. | Attributing real ROI volume and closing a period. |
| Who is placed under which parent and leg, who may approve placement or corrections, and precisely whose direct sponsor is excluded from which match? | Binary placement and direct-sponsor exclusion are required; signup sponsorship alone is not placement. | Assigning eligible matching volume or binary earnings. |
| Is matching performed once per month or on another schedule; what happens to unmatched volume and later corrections? | Monthly ROI and weaker-leg 1:1 matching are specified; carry-forward is not. | Period finalization or carry-forward. |
| Which verified personal contributions qualify for the 3× principal basis, including founding contributions, re-top-ups and different token identities? | 3× personal investment cap; rewards are excluded from qualifying principal. Existing crowdfunding basis is grouped by token. | A complete cap across all contribution types or token identities. |
| Which earnings, including rewards, count toward the cap; when do they count; what happens to earnings exceeding the cap and to eligibility at exhaustion? | Cap utilization and exhaustion; rewards are excluded from principal, not necessarily from counted earnings. | Cap usage, headroom and payable eligibility. |
| How do contribution or earnings reversals change cap usage and previously exhausted status, including amounts already paid? | Cap and reversal reconciliation. | Reopening a cap or adjusting payable balances. |
| When may a member re-top-up, what amount and frequency limits apply, and how does an approved, verified contribution affect the existing cap? | Phase 2 eligible contributions are 500–5,000 USDT; requests currently record interest only. | Declaring eligibility, accepting a re-top-up or changing cap status. |
| Which balances are withdrawable, what are the minimum, maximum, timing, frequency and fees, and who approves or rejects requests? | Withdrawals and payout history require approved eligibility and authorization. | Creating approved withdrawals or calculating net payouts. |
| Which payout provider, supported networks and evidence establish payment; how are failed, partial or duplicate payouts reconciled and corrected? | Payout execution, reconciliation and audit trail. | Transfers, marking payouts paid and payment reconciliation. |
| Which payment/intake and deposit-verification providers, networks, token contracts, destination ownership and confirmation thresholds are approved? How are member claims matched to independent evidence, and which operator is authorized to review exceptions? | Live intake is unavailable; founding applications and re-top-up requests record interest only. Existing deposit records can be reviewed or marked failed but cannot be confirmed by an administrator. A provider-neutral interface exists without an adapter or callback endpoint. | Payment instructions, live claim intake, provider verification and verified-deposit posting. |
| How will the approved provider authenticate callbacks, identify unique events and transactions, detect conflicting replays, reconcile amounts/assets/destinations, handle reorgs and refunds, and protect evidence and retention? | Duplicate ledger sources are constrained and synthetic callbacks are tested; a live replay store, authenticated callback and reconciliation workflow do not exist. | Accepting live callbacks, confirming records or enabling financial writes. An adapter alone must not enable these gates. |
| Which KYC provider and verification evidence are approved, who may approve verification, and what are the privacy basis, retention/deletion schedule and access controls? | Full name, email, international contact number and passport number are requested. Encrypted collection is gated by explicit privacy/compliance configuration and a separate key; reviewer access is MFA-protected and audited. Founding allocation additionally requires approved KYC and verified qualifying contributions. | Production identity collection until privacy/compliance configuration is approved; verified status and founding allocation until an actual verification process is integrated and authorized. |
| Which confirmation-email provider, sender, template, consent, delivery-failure and retry rules are approved? | Deposit confirmation email follows actual verification; it is not evidence of payment. | Sending confirmation emails. |
| What are the Rewards eligibility, formula, funding source, approval and cap treatment? | Rewards are excluded from qualifying investment principal. | Reward credits or payout calculations. |
| What are the Active Builder Fund eligibility, formula, funding source, approval and cap treatment? | A fund is requested; no calculation formula is supplied. | Fund allocation or payout calculations. |

### Deposit path: implementation gaps before enablement

- Founding applications and re-top-up requests record interest, not a payment, and are not linked to a live deposit claim. The separate deposit-request workflow is simulation-only. An approved intake provider, payment instructions and a rule for associating an interest/request with a particular payment are missing.
- No live provider adapter, authenticated callback or polling worker, durable provider-event replay store, confirmation evidence store or operational retry/dead-letter process exists. The provider interface is not verification evidence. Decide callback authentication, event and transaction identity, duplicate/conflict handling, retry ownership and recovery before implementation.
- Existing `CONFIRMED` fields and a transaction reference are not proof of independent verification. Before enabling posting, implement approved evidence authentication, amount/token/network/destination and member matching, independent review/authorization, atomic confirmation-to-ledger linkage, and reconciliation of discrepancies. The current posting actor is not a provider attestation.
- The deposit transaction reference is globally unique; whether this can identify a single contribution across supported networks and multiple transfers must be approved. The admin-selected phase, partial payments, re-top-up linkage, refunds and chain reorganizations need explicit treatment before live reconciliation.
- The 100-slot guard and 3,000 USDT qualifying-principal check exist, but real allocation remains disabled without KYC and deposit verification. Crowdfunding posting validates 500–5,000 USDT; re-top-up interest is neither an eligible contribution nor a paid deposit. Confirmation emails are not integrated.

### Approval checklist and risk controls

All defaults below are **proposals, not approved requirements**. The named roles are proposed approvers; Kamal Bhaiya must designate the actual accountable people. Existing approved 100-slot, 3,000 USDT founding and 500–5,000 USDT Phase 2 rules remain unchanged. No checklist answer by itself enables a financial operation.

| Decision requiring approval | Security or operational risk | Options and proposed safe default | Proposed approvers |
| --- | --- | --- | --- |
| Which intake and deposit-verification providers, networks, assets, destination custody and operational authorizations are approved? | Fraudulent payment instructions or unsupported custody cause loss. | Options: selected regulated provider or no provider. **Default: no live intake or posting** until due diligence and authorization. | Business owner; compliance/legal; finance and security leads |
| What uniquely identifies a payment and provider event across networks, token transfers and partial payments, and how is it linked to a member, application, phase and re-top-up? | Collisions, replay or misattribution cause duplicate or wrong-member credits; current globally unique transaction reference may be insufficient. | Options: approved network/transaction/transfer identity or provider-specific identity. **Default: quarantine ambiguity; no credit** until uniqueness and linkage are defined. | Business owner; finance and security leads |
| Which independent evidence, confirmation thresholds, asset/amount/destination checks and exception approvals establish a verified deposit? | A status, transaction reference or admin assertion can fabricate a deposit. | Options: authenticated provider evidence with independent review, or another formally approved process. **Default: reject or hold without independently authenticated, matched evidence**; historical `CONFIRMED` is insufficient. | Business owner; finance, compliance and security leads |
| How are callbacks or polling authenticated, replays and conflicting payloads recorded, and evidence protected and retained? | Forged callbacks, replay, leakage or lost evidence create false or untraceable credits. | Options: provider-supported authenticated callbacks or authenticated polling, with durable event deduplication. **Default: neither accepted until designed and tested; conflicts held for review**. | Security and engineering leads; finance and privacy/compliance |
| Who reconciles provider evidence, custody receipts, claims and ledger entries; how often and who resolves mismatches? | Missing, duplicate or unmatched transactions can remain undetected. | Options: automated reconciliation with independent exception review or approved manual control. **Default: no financial posting without approved reconciliation; hold mismatches**. | Finance/operations owner; security and business owner |
| How are outages, retries, dead letters, chain reorganizations, partial payments, refunds, corrections and already-paid amounts handled? | Lost events, duplicate credits and unrecoverable overpayments. | Options: controlled replay/recovery and audited correction procedures, subject to approved financial treatment. **Default: pause affected operations and escalate; do not automatically credit or reverse**. | Finance/operations owner; engineering and security leads; business owner |
| Which KYC provider, evidence, approval authority, privacy basis, retention and deletion controls are acceptable? | Impersonation, unauthorized identity approval or passport disclosure. | Options: approved independent provider or another legally approved verification process. **Default: no verification or allocation; keep collection gated until privacy/compliance approval**. | Compliance/privacy and legal leads; business owner; security lead |
| Which email provider, sender, content, consent, retry and delivery-failure policy are approved? | False confirmations, spoofing or disclosure of sensitive data. | Options: approved transactional email provider or no email. **Default: no confirmation email until independent verification and approved integration; email is not payment evidence**. | Business owner; operations, privacy/compliance and security leads |
| Which deposits and sponsors qualify for 5%, what is the calculation base, rounding, recognition time, cap treatment and refund/reversal rule? | Incorrect or duplicate financial entitlements and unrecoverable overpayments. | Options: owner-approved eligibility, gross/net base and rounding/timing rules. **Default: assessments only; no payable commission**. | Business owner; finance and legal/compliance leads |
| What is the ROI funding source, evidence, eligibility, allocation, rounding, posting schedule and independent approval? | Unfunded or unauthorized earnings and misleading return claims. | Options: approved performance-based methodology or no distribution. **Default: record input only; no member posting; 2× in 20 months remains a target**. | Business owner; finance and legal/compliance leads |
| Which ROI events, time zone and token count as binary volume, who controls placement, which direct sponsor is excluded, how often is matching run, and is unmatched volume carried forward? | Incorrect attribution or duplicated/unauthorized matching earnings. | Options: approved placement and period-specific matching policy, with or without carry-forward. **Default: no real volume attribution or matching payouts**. | Business owner; finance and legal/compliance leads |
| Which contributions and earnings count toward the 3× cap, how are exhaustion and reversals treated, and when can members re-top-up? | Incorrect eligibility, cap headroom or overpayment; re-top-up interest could be mistaken for payment. | Options: approved qualifying categories, reversal and re-entry policies. **Default: retain interest-only requests and do not determine payout eligibility**; rewards are excluded from principal. | Business owner; finance and legal/compliance leads |
| What are withdrawal eligibility, limits, timing, fees, approvers, payout provider, payment evidence and reconciliation rules? | Unauthorized transfers, duplicates or false paid status. | Options: approved controlled provider and review flow or no payouts. **Default: no payout execution or paid status**. | Business owner; finance, compliance and security leads |
| What are Rewards and Active Builder Fund eligibility, formulas, funding, approval and cap treatment? | Invented liabilities or misallocated funds. | Options: separately approved formulas or no distributions. **Default: both disabled**. | Business owner; finance and legal/compliance leads |
| Who approves privileged access, segregation of duties, audit retention, monitoring, incident response, backup custody and tested recovery? | Insider misuse, missing audit evidence or unrecoverable data. | Options: documented least-privilege controls and independently tested recovery. **Default: keep live writes disabled until controls and owners are approved and verified**. | Business owner; security, operations and compliance leads |

The current reconciliation screen is a **read-only internal ledger consistency check**, not provider-to-custody reconciliation. There is no live deposit callback, provider verification or reconciliation worker to enable. Simulation is separately restricted to an explicitly enabled development runtime and uses synthetic assets; it is not payment evidence. Deposit and KYC provider availability and their evidence-workflow readiness are separate hard-disabled barriers. Replacing either readiness barrier requires implementing per-record evidence validation and the approved controls, not merely returning `true`: legacy `CONFIRMED`, `APPROVED` and ledger rows do not establish independent verification.

## Delivery state

Migration `0008_perpetual_invaders.sql` is additive and was applied to local and production databases on 2026-11-29 after an archive-list check of a production backup. That historical archive was subsequently restored locally; neither it nor the later local production-snapshot drill establishes approved durable backup and key custody. Commit `8abf807` was subsequently deployed to `https://usota.vercel.app`; payment, ledger-write, rule-approval, simulated-deposit and KYC-document gates were reported disabled at that time. See `README.md` for setup/deployment details and `docs/service-request-recovery.md` for recovery guidance.

On 2026-12-01, a public HEAD request to the production homepage returned HTTP 200 from Vercel. This does not identify the deployed commit, current environment flags, migration state, backup readiness or provider configuration. Local HEAD was `7e1f9d2` with uncommitted changes, while remote `main` resolved to `8f9f5c1`; neither proves what is deployed. No production migration or deployment was performed. Before any release, reconcile the remote and worktree without discarding changes, verify the exact artifact and target, and obtain the backup/restore, migration and release approvals in the recovery runbook.

The current local candidate uses stable timestamp/ID cursors for member direct referrals, binary placements (within the existing 50-level limit), investment accounts, deposit simulation requests and admin sponsor relationships. Other financial histories use deterministic timestamp/ID ordering and bounded page controls. Pagination does not limit cap calculations: the crowdfunding cap basis is calculated from all qualifying posted records, not only the visible page. Regression tests cover tied timestamps, member isolation and inserts between cursor pages. Travel/operations request queues and client lists still retain service-level result caps; they are outside the financial pagination work and must not be described as fully paginated.

The local branch has three commits beyond remote `main`, plus uncommitted changes; remote `main` is an ancestor, not a conflicting divergence. No merge, push or deployment has been performed. Synthetic verification fixtures and development-only simulation do not constitute provider evidence or production-readiness validation.

The final local validation run completed 183 automated tests and six Chromium browser journeys successfully, including MFA-protected sponsor pagination and monthly input finalization with no ledger posting. Three browser tests were skipped for explicit prerequisites: hybrid travel/identity reconciliation and experimental MySQL identity require their optional local MySQL modes; the KYC identity-review journey requires approved privacy/compliance collection settings and a separate identity-encryption key, which remain unapproved and were not enabled. Typecheck, lint, migration consistency, production build and `git diff --check` passed. No deployment, push or production access was performed.

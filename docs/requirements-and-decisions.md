# USOTA requirements and decisions register

This register records what the project owner stated, what remains ambiguous, and what must stay disabled until approved. It is not legal, investment, or financial advice. No pending item may be silently converted into an operating rule.

## Confirmed project statements

| Topic | Stated requirement | Current treatment |
| --- | --- | --- |
| Funding asset | USDT | Network and contract are not selected; deposits are disabled. |
| Founding phase | Target 100 members, minimum contribution $3,000 per member | Displayed as a stated plan, not an open offer. |
| Founding participation | Members are intended to participate in 5% of company revenue until exit or replacement | Allocation, term, and replacement mechanism remain pending. |
| Crowdfunding phase | Minimum $500, maximum $5,000 USDT per deposit (scope of maximum unclear) | Displayed as proposed; no payment collection. |
| Crowdfunding target | Stated target of 2× over 20 months; monthly returns depend on revenue/profit | Not guaranteed and not booked as a liability or user balance. |
| Referral | Direct referral rate stated as 5% of referred deposit | Direct signup attribution is stored; calculation and payment are disabled pending rules. |
| Binary income | Based on monthly ROI volume infused into the team; weaker-leg match at 1:1; direct sponsor excluded | Placement, eligible volume, payout, carry-forward, and cap treatment pending. |
| Cap | Stated cap of 3× self-investment; re-top-up after cap; rewards excluded | Definition, eligible categories, and re-top-up mechanics pending. |
| Rewards and Active Builder Fund | Modules requested | Disabled until specifications and approvals exist. |
| Identity checks | Registration includes legal name, email, phone, passport number, and KYC | Name/email/phone registration is implemented; phone is encrypted. Passport-number/document collection remains disabled pending provider, privacy, and compliance approval. |
| Wallet-based payments | Wallet-based USDT transactions requested | Network, custody/payment-request model, and confirmation thresholds pending. No transfers or blockchain verification are active. |

## Decisions required before financial implementation

| Decision | Status | Must be resolved before |
| --- | --- | --- |
| Applicable jurisdictions, legal entity, offering structure, required disclosures, and legal review | PENDING_CLARIFICATION | Public solicitation, onboarding, deposits, or payout rules |
| USDT network, token contract, chain identifier, RPC/indexer, confirmation threshold, and reorg policy | PENDING_CLARIFICATION | Blockchain deposit verification |
| Custody model, address derivation/payment request strategy, and signing/withdrawal controls | PENDING_CLARIFICATION | Any deposit or payout enablement |
| Founding 5% revenue-share formula, definitions, allocation, duration, exit/replacement, and accounting | PENDING_CLARIFICATION | Founding-member ledger allocations |
| Six-month condition: what can be withdrawn, eligibility, notice, timing, fees, and refund source/process | PENDING_CLARIFICATION | Withdrawal eligibility |
| Whether crowdfunding 2× includes principal or means 2× profit; whether target is fixed or conditional | PENDING_CLARIFICATION | Return calculations and disclosures |
| Monthly return recognition, approval, timing, eligible revenue/profit, and allocation formula | PENDING_CLARIFICATION | Return allocation |
| Whether the $5,000 maximum is per transaction, account, or user and any cumulative limit | PENDING_CLARIFICATION | Deposit validation |
| Direct-referral qualifying amount, attribution window, timing, reversals/refunds, and cap treatment | PENDING_CLARIFICATION | Referral credits |
| Binary placement rules, leg volume eligibility, timing, carry-forward, and sponsor exclusion mechanics | PENDING_CLARIFICATION | Binary volume and payout calculations |
| 3× cap definition, included categories, excluded rewards, payout timing, and re-top-up behavior | PENDING_CLARIFICATION | Cap calculation and account status |
| Rewards tiers/eligibility and Active Builder Fund funding/allocation/eligibility | DISABLED_PENDING_APPROVAL | Enabling either module |
| KYC vendor, accepted documents, manual review policy, lawful retention/deletion, and restricted access | PENDING_CLARIFICATION | Identity-data collection |
| Authentication/session policy, email provider, support operations, and admin MFA method | PENDING_CLARIFICATION | Private account/admin access |

## Current milestone assumptions and implementation

- The original empty repository is extended in place as one Next.js/React/TypeScript app using PostgreSQL, Drizzle ORM, and Better Auth.
- Login credentials are hashed by Better Auth; sessions and authentication rate-limit counters are database-backed. Contact numbers are encrypted at application level and hidden from auth responses. The user role is server-owned; new registrations cannot set admin privileges.
- User/admin pages and actions verify sessions/roles server-side. Admin user/KYC/record changes are validated and audited. Canonical double-entry ledger events, investment account events, and rule versions/decisions are append-only. A posted verified-deposit source is immutable; database triggers enforce balanced postings, matching token identity, confirmed deposit evidence fields, and investment-principal provenance.
- KYC request metadata can be recorded, but no passport number is collected. Document upload/download code is present and encrypted with AES-256-GCM, but collection is disabled unless explicit document/privacy/compliance flags and an encryption key are configured. A production KYC provider, document types, storage, and retention policy remain unresolved.
- The rule register is database-backed and loaded by the public page. Seed data includes synthetic user/admin accounts and rules only; it creates no sample deposit or payout records.
- Direct referral codes record a single sponsor relationship at signup. Member referral pages show direct referrals and counts of posted, ledger-backed verified deposit events only; simulated events and deposit amounts are excluded. Admins can inspect the database-backed sponsor tree and the existing, gated left/right placement model.
- Referral views reuse `user.referred_by_id` for sponsor attribution and `binary_placements` for the disabled future left/right structure; this milestone required no schema migration.
- The rule simulator uses fixed synthetic fixtures to illustrate the proposed 5% direct-referral arithmetic, weaker-leg 1:1 ROI-volume matching with direct-sponsor exclusion, and 3× self-investment cap arithmetic. It never reads member data or writes financial ledger entries. These are hypothetical demonstrations, not active rules or production calculations; eligibility, placement, carry-forward, cap interactions, payout timing, and re-top-up remain unresolved.
- The member investment view reads only accounts linked to posted verified-deposit events. Admin ledger tools can post an already-confirmed record or reasoned manual adjustment only when `FINANCIAL_LEDGER_WRITES_ENABLED=true`; the app has no action that confirms a deposit or verifies its chain data.
- Rule versions and decisions are persisted with proposer/approver IDs and reasons. Approval requires a different admin from the proposer and `BUSINESS_RULE_APPROVALS_ENABLED=true`; both financial gates default off.
- Admin referral and rule pages are read-only for relationship/rule review. Existing approval status, versions, approvers, reasons, timestamps, and audit events remain the source of truth; the synthetic simulator cannot change them.
- `PAYMENTS_ENABLED` is false. There is no blockchain verifier, transaction initiation, deposit creation endpoint, withdrawal request creation, payout system, or enabled financial calculation. Manual ledger adjustments do not create earnings or withdrawable balances.
- Integration tests apply the checked-in PostgreSQL migrations to PGlite. Production is deployed at `https://usota.vercel.app` on Vercel with Neon PostgreSQL. Production financial and KYC gates remain disabled, GitHub auto-deploy is not connected, and no production admin account has been provisioned.

## Delivery plan

1. **Foundation and public information (complete):** responsive site, project facts/disclosures, business-rule status register.
2. **Database/auth/portal milestone (implemented with gates):** PostgreSQL schema/migrations, Better Auth, RBAC, member/admin pages, synthetic seed, KYC request/review metadata, encrypted gated document path, and integration tests.
3. **Identity and operational hardening:** select KYC/email providers; add verification/recovery flows, admin MFA, approved document types and retention lifecycle; test against managed PostgreSQL.
4. **Financial operations:** the append-only double-entry and reconciliation foundation is implemented with writes gated off. Add real financial operations only after business/legal approval; keep all calculations disabled until formulas are approved.
5. **Payment adapter:** only after network/custody approval, implement independent chain verification, confirmation/reorg handling, reconciliation, and explicitly authorized transfers.
6. **Launch readiness:** security/privacy/legal review, deployment runbook, monitoring, incident response, and explicit production enablement approval.

## Not implemented or gated in this milestone

Email verification, password recovery/delivery, admin MFA, KYC provider integration, production KYC storage/retention, blockchain verification, wallet connection, investment/return calculations, referral/binary earnings, withdrawals/payouts, and real deposits/transfers remain unimplemented or disabled. The canonical ledger can only post an independently confirmed record supplied by an outside verification process, which is not yet integrated. Passport collection is disabled by default; actual production access and document workflow require approvals. No user balances or return projections are fabricated.

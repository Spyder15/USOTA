# Legacy financial ledger migration and recovery

> This runbook documents retained USOTA-era financial data and code. It is not part of First Flight Fare's travel enquiry workflow. Do not expose balances in the travel portal or enable financial writes as part of the rebrand.

## Scope and safeguards

Migration `0006_outgoing_maddog.sql` adds investment-account provenance, canonical double-entry tables, immutable rule-version/decision records, and binary-placement data structures. It also installs PostgreSQL constraints/triggers for balanced postings, confirmed-deposit evidence, investment-principal matching, append-only financial history, and disabled binary placement.

This migration does **not** configure a network, verify blockchain events, accept deposits, calculate returns, authorize withdrawals, or transfer funds. `FINANCIAL_LEDGER_WRITES_ENABLED` and `BUSINESS_RULE_APPROVALS_ENABLED` must remain `false` unless the corresponding operational, legal, security, and owner approvals have been completed. The development seed writes synthetic users and rule baselines only.

## Apply a migration

1. Stop deployments and any process that can write application data.
2. Take and verify an encrypted PostgreSQL backup. Restrict its storage and access; it contains identity and account data.
3. Review the migration and schema diff, including the trigger functions. Apply it first to an isolated database restored from a recent backup.
4. Run checks against the isolated database:

   ```sh
   npm run test:integration
   npm run typecheck
   npm run lint
   ```

5. Apply the checked-in migration using the migration-owner connection:

   ```sh
   npm run db:migrate
   ```

6. Confirm the application starts with both financial gates disabled. Run the ledger reconciliation screen and investigate any reported discrepancies before normal operation.

Do not delete, edit, rename, or renumber a migration that has been applied. Do not edit Drizzle's migration journal manually to make an unapplied migration appear complete.

## Backup and restore commands

Use placeholders from the organization's secret manager; do not put production credentials in shell history or documentation.

```sh
pg_dump --format=custom --no-owner --file=usota-pre-migration.dump "$DATABASE_URL"
pg_restore --list usota-pre-migration.dump
```

Store the dump encrypted with access restricted to the database recovery operators. Before restoring, provision a separate empty recovery database and review the target connection. To restore the **entire** database to that target:

```sh
pg_restore --clean --if-exists --no-owner --dbname="$RECOVERY_DATABASE_URL" usota-pre-migration.dump
```

Never restore over a live database without explicit incident approval. A restore replaces all database state in the target; it is not a ledger correction.

## Failure and rollback policy

There is no destructive `down` migration for financial history. Before the first ledger event is posted, a failed local migration may be recovered by restoring a pre-migration backup to a disposable development database and reapplying a corrected forward migration. Do not manually drop tables, disable triggers, or delete migration journal rows.

After any financial event has been recorded, do not roll back by restoring only some tables or deleting/replacing ledger rows. Preserve the current database, stop financial writes, take a forensic backup, reconcile the event and its source evidence, and prepare a reviewed **forward-only** migration or compensating ledger transaction. A production recovery/restore that discards events requires explicit incident and accounting approval, a complete record of the recovery point, and reconciliation of all events after that point.

If a migration fails:

1. Stop application writes and retain the exact migration identifier and sanitized database error.
2. Do not retry repeatedly or modify the migration journal. Determine whether PostgreSQL committed any statements and inspect Drizzle's migration state using an authorized operator.
3. For disposable local development with no valuable data, recreate a fresh local database using the documented Compose setup, then rerun the checked-in migrations and tests.
4. For shared or production data, preserve a backup and have the database owner assess the partial state. Correct the schema with a new, reviewed migration; never rewrite applied history.

## Financial-history corrections

- Canonical `ledger_transactions`, `ledger_postings`, `investment_accounts`, `investment_account_events`, and rule-version/decision history are append-only.
- A confirmed deposit that backs a posted event is immutable. A correction does not change its amount, hash, status, token, or owner.
- Record a correction only as a new, balanced, idempotent, reasoned event with supporting external reference and an audit record. Never claim that an internal ledger correction caused an on-chain transfer.
- Keep original and compensating events linked in incident/accounting documentation. Reconcile debit and credit totals, token identity, source deposit evidence, and investment principal after the correction.
- Do not use manual adjustments to create user earnings, returns, referral commissions, rewards, cap progress, or withdrawable balances. Those rules remain unresolved and no payout workflow exists.
- Do not fabricate blockchain evidence or mark a pending deposit confirmed. The current review UI cannot perform that transition; no RPC verifier or wallet integration is present.

## Reconciliation

The admin ledger screen checks canonical postings for balanced debit/credit totals and a single token identity, compares verified-deposit events with their confirmed source records, and checks investment principal against the corresponding member-credit posting. Reconciliation is a detection/reporting facility; it does not repair or mutate records. Investigate every discrepancy before considering any compensating event.

The current reconciliation query loads the current ledger dataset into the application process. For production volumes, design and test a bounded, paginated or database-aggregated reconciliation job before enabling high-volume ledger writes.

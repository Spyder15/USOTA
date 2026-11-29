# Service request migration and recovery

## Scope

Migration `0008_perpetual_invaders.sql` is an additive change. It creates travel-service request and immutable event-history tables, adds the `operations` role, and installs status/history constraints. It does not delete or rewrite user, KYC, deposit, investment, ledger or audit records.

The migration has been generated, checked into source control, and applied to local and production databases on 2026-11-29. Before production application, a PostgreSQL 18 custom-format backup was created and verified with `pg_restore --list`; it is retained outside the repository in operator session storage. For future shared-database migrations, the database owner must review the SQL, confirm the target, take and verify a restorable backup, and approve a maintenance window.

The archive listing confirmed that the backup could be read; it did **not** test restoring it or establish durable encrypted storage. Transfer it using the approved secure procedure and test a restore to an isolated database before relying on it for recovery. Use a `pg_dump` major version at least as new as the PostgreSQL server.

## Local migration

1. Confirm `DATABASE_URL` resolves to the intended local database.
2. Ensure local PostgreSQL is available and the `.env.local` secrets are set.
3. Generate and review a backup before applying schema changes:

   ```sh
   pg_dump --format=custom --file=first-flight-fare-before-0008.dump "$DATABASE_URL"
   pg_restore --list first-flight-fare-before-0008.dump
   ```

4. Apply migrations and run focused integration coverage:

   ```sh
   npm run db:migrate
   npm run test:integration
   ```

`npm run db:migrate` applies the checked-in migration journal. Never edit the journal to skip an unapplied migration. Never run this procedure against production merely to test local behavior.

## Future production rollouts

No production backup destination has been approved. The owner must designate encrypted,
access-controlled durable storage, separate key custody, backup operators, retention,
recovery-point and recovery-time objectives, monitoring and restore-drill frequency.
Select provider-supported automated backups and point-in-time recovery where appropriate;
verify encryption in transit and at rest, restrict backup/restore access, and record
integrity checks and restore results. Backups include personal and legacy financial data.
Do not upload them to an unapproved service or log connection strings and secrets.

The local synthetic drill created a custom-format PostgreSQL 17 dump in owner-only session
storage and restored it into a separately created disposable local database. The restored
user, request, request event, nine migration records and event trigger matched the source.
Both disposable databases were removed. The archive is synthetic, not a production backup,
and session storage is not an approved durable destination. It does not establish that the
pre-`0008` production archive is restorable or protected in durable storage.

For each approved release:

1. Review the release diff, additive migration `0009_high_mandrill.sql`, permissions,
   expected runtime/provider PostgreSQL version and migration journal. Confirm the exact
   target with the database owner; use a migration-only credential. Never use a production
   connection in tests or as an isolated restore target.
2. Before any migration, create an encrypted backup or provider snapshot using the
   approved mechanism. Independently restore it to a new isolated database, check archive
   integrity, migration history, representative application records, constraints and
   triggers, and document the backup identifier, recovery point and test result without
   recording credentials or personal data in logs.
3. Configure an isolated staging deployment with unique secrets, TLS, staging database,
   approved trusted proxy/IP settings and disabled legacy payment, financial and KYC
   features. Obtain staging deployment/migration approval separately. Apply the reviewed
   migration there, then smoke-test client registration, login and private request access,
   staff MFA enrollment and sign-in, recovery-code single use, assignments, updates,
   cross-client denial, rate limiting, CSP and audit records.
4. Approve an MFA onboarding plan for every existing privileged account. Migration `0009`
   marks every existing session unverified; account-password-based initial enrollment is
   not independent identity proof, so require separately verified, controlled enrollment.
   Secure recovery-code storage, incident response and lost-factor recovery must be
   approved before rollout. There is no self-service reset if all recovery codes are lost.
5. After explicit production migration and deployment approval, confirm the verified backup
   and maintenance window, apply `npm run db:migrate` once to the confirmed target, then
   deploy the reviewed release. Run the same smoke tests with approved test accounts and
   inspect sanitized logs, database connectivity, security headers and feature gates.
   Never perform this production step automatically.

Staging configuration must supply unique `AUTH_SECRET` (at least 32 characters),
`PII_ENCRYPTION_KEY` (base64-encoded 32-byte key), `BETTER_AUTH_URL` (the exact HTTPS
origin), and `DATABASE_URL` (the isolated staging database with certificate verification).
Store secrets in the deployment platform's secret manager, never in source control or
`NEXT_PUBLIC_*`. The runtime requires database TLS in production. Review certificate
trust, least-privilege runtime access and connectivity separately from migration credentials.
Protect backups of both keys: changing or losing `AUTH_SECRET` invalidates sessions and
can make existing encrypted MFA secrets and recovery codes unreadable; losing the PII key
prevents decrypting stored phone numbers. A tested secret-rotation and recovery procedure
is still required. Review platform logs for sensitive query strings, errors and auth
tokens, configure access and retention, and avoid logging credentials or recovery codes.
Better Auth currently ignores forwarded IPs and uses a shared endpoint bucket until a
trusted proxy configuration is reviewed; plan for its availability impact.

After deployment, verify client ownership isolation, request creation, valid status transitions, event visibility, operations authorization, audit writes and database health. A service request is an enquiry; a successful migration does not configure a flight provider or make it a booking.

## Recovery

The migration has no destructive down migration. If application code must be rolled back, deploy the prior application version while leaving the additive service-request schema and history in place. Do not remove the `operations` role or drop request tables while records exist.

Rolling back to a release before MFA enforcement also removes the privileged MFA gate:
restrict privileged access at the edge or take the service offline until an approved
secure release is restored. Never describe application rollback as preserving the new
security controls. Restoring a database is a separate incident decision: restore first to
an isolated target, validate it, assess the recovery point and potential lost writes,
then switch traffic only with explicit owner approval. Do not overwrite the live database
as a restore test.

For a failed migration, stop writes and retain the exact migration identifier and sanitized database error. Inspect migration state and determine whether any statements committed; do not retry repeatedly or manually modify migration metadata. For disposable local data, restore a known local backup or recreate a fresh local database only after confirming the target. For shared/production data, preserve a forensic backup and have the database owner assess the partial state; correct it with a reviewed forward migration.

Do not delete or edit case events to repair a request. Correct mistakes with a new authorized, audited event or a permitted state transition. A production database restore that discards requests or events requires explicit incident approval and documentation of the recovery point and lost updates.

The request owner foreign key uses `ON DELETE RESTRICT`. The event actor foreign key uses `ON DELETE SET NULL`, but the immutable-event trigger blocks updates, including that nulling operation. Account deletion and privacy retention therefore need an approved design and forward migration; neither manually disabling the trigger nor deleting history is an acceptable routine workaround.

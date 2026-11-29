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

Use the database provider's approved backup/snapshot and restore process. Verify the backup in an isolated recovery database. Confirm the application release, environment variables, migration-owner credential, runtime database permissions and maintenance plan before applying. Run `npm run db:migrate` only after explicit production approval.

After deployment, verify client ownership isolation, request creation, valid status transitions, event visibility, operations authorization, audit writes and database health. A service request is an enquiry; a successful migration does not configure a flight provider or make it a booking.

## Recovery

The migration has no destructive down migration. If application code must be rolled back, deploy the prior application version while leaving the additive service-request schema and history in place. Do not remove the `operations` role or drop request tables while records exist.

For a failed migration, stop writes and retain the exact migration identifier and sanitized database error. Inspect migration state and determine whether any statements committed; do not retry repeatedly or manually modify migration metadata. For disposable local data, restore a known local backup or recreate a fresh local database only after confirming the target. For shared/production data, preserve a forensic backup and have the database owner assess the partial state; correct it with a reviewed forward migration.

Do not delete or edit case events to repair a request. Correct mistakes with a new authorized, audited event or a permitted state transition. A production database restore that discards requests or events requires explicit incident approval and documentation of the recovery point and lost updates.

The request owner foreign key uses `ON DELETE RESTRICT`. The event actor foreign key uses `ON DELETE SET NULL`, but the immutable-event trigger blocks updates, including that nulling operation. Account deletion and privacy retention therefore need an approved design and forward migration; neither manually disabling the trigger nor deleting history is an acceptable routine workaround.

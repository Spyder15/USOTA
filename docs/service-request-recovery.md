# Service request migration and recovery

## Scope

Migration `0008_perpetual_invaders.sql` is an additive change. It creates travel-service request and immutable event-history tables, adds the `operations` role, and installs status/history constraints. It does not delete or rewrite user, KYC, deposit, investment, ledger or audit records.

Migration `0008` was applied to local and production databases on 2026-11-29. The
additive `0009_high_mandrill.sql` adds the `twoFactor` table and defaults
`user.twoFactorEnabled` and `session.mfa_verified` to false. It was tested locally
and applied to a separate staging database in an earlier approved staging rollout.
On 2026-11-30, the persistent local Compose `usota_dev` database was confirmed on
`0008`, backed up and restored locally, and then migrated to `0009`. The restored
copy was also migrated first to rehearse compatibility with the local data. On
2026-11-30, read-only checks of the currently configured Vercel Preview and Production
database endpoints found ten matching journal entries through `0009` in Preview, and
nine matching entries through `0008` with no MFA table or columns in Production.
The endpoints were different. These are point-in-time observations; recheck the actual
deployment target before any change, including any branch-specific Preview overrides.
No new production migration or deployment is authorized until the backup and other
owner approvals below are complete. The MFA hardening was committed as `3df57f8`
in an earlier session; this is not evidence that it is deployed to production.

The historical pre-`0008` production archive was initially only archive-listed, and was
later restored in an isolated local container. A separate, more recent encrypted
production snapshot was also restored in an isolated local container, where migration
history, representative tables and a ledger balance check were inspected. Both were
point-in-time operator drills, not approved durable backups. The recent archive and its
key are in owner-only session storage on the same host, not independent key custody.
No new production copy, transfer or restore is authorized by this runbook. Do not rely
on session artifacts as the production recovery solution.

## Candidate schema dependency and release gates

The current candidate is **not compatible with an `0008` database**. Migration `0009`
adds the `user.twoFactorEnabled` and `session.mfa_verified` columns, both non-null with
false defaults, plus the `twoFactor` table, its cascading user foreign key and unique
user index. The current Drizzle auth schema queries the new user and session columns
and the MFA plugin uses the new table. In an isolated synthetic `0008` database,
registration and login returned HTTP 500 without creating a user or session. The
regression test applies `0009` to that database and verifies registration, login and
session access afterward. Staff still require MFA enrollment and verification; do not
disable those checks to make the application work on `0008`.

The production deployment metadata identifies `8abf807`, whose repository tree has
neither the nonce CSP proxy nor another CSP in Next configuration. Production homepage
and login responses lack CSP. The candidate contains the proxy and its nonce was verified
locally; this is not evidence that the candidate has reached production. A new isolated
preview has not been verified: the existing Preview environment's database and secret
isolation could not be established, and protected staging has no approved operator or
guaranteed-expiry bypass. Do not bypass SSO or use production data to close this gap.

| Gate | Required evidence before production migration and release |
| --- | --- |
| Backup and recovery | Owner-approved encrypted off-site destination, separate key custody, access and retention policy; recorded fresh backup and isolated restore drill by the designated operator |
| Database | Recheck production identity, all journal hashes and schema; independently verify the migration-only credential, CA and hostname using `sslmode=verify-full` |
| MFA and security | Approved staff enrollment and lost-factor recovery ownership; synthetic staging MFA, CSRF, CSP, ingress and rate-limit checks |
| Operations | Named monitoring and recovery operators, maintenance window, alerting and an authorized rollback/containment plan |
| Approval | Separate owner approvals for backup/restore, migration and the exact application release |

After all gates pass, apply pending `0009` **once** through the existing migration
command, verify its journal and schema, then deploy the exact verified application
artifact and run the approved smoke tests. `0009` is not idempotent SQL: never rerun it
blindly or edit the migration journal. A rollback to the old application removes the
staff MFA gate; retain the additive schema and restrict privileged access or take the
service offline under the approved recovery plan.

## Local migration

The tracked development PostgreSQL password was previously committed and the running
Compose container has been observed listening on all host interfaces. The Compose
configuration now binds PostgreSQL to loopback and reads the initial password from a
private environment variable, but it does not change the already-running container or
rotate an existing database password. Coordinate with other local users to rotate that
credential and recreate the container using the protected configuration. Treat the
previous value as exposed; do not reuse it. Its presence in existing Git history is not
remedied by changing the working tree, and history must not be rewritten without approval.

### Coordinated local credential rotation

This procedure is a maintenance plan, not authorization to interrupt the shared database.
An owner must identify the local database operator and coordinate a maintenance window
with its users. Confirm the Docker context, Compose project, container and mounted volume
are the intended local development resources; do not use production or staging. Take and
restore-test a protected local backup first. Record the current container configuration
and arrange access to the private application environment and a recovery operator.

1. Generate a unique replacement password in an approved password manager. Update the
   private local application connection and the private Compose environment securely;
   never place the password in a command, terminal history, repository or log. URL-encode
   it where a connection URL requires it. `POSTGRES_DEV_PASSWORD` initializes a new volume
   only; setting it does not change the password stored in an existing volume.
2. During the agreed window, connect locally using the authorized PostgreSQL administrator:

   ```sh
   docker compose --env-file .env.local exec postgres psql -U usota_dev -d usota_dev
   ```

   At the interactive `psql` prompt, use `\password usota_dev` and enter the new password
   when prompted. Do not paste it as SQL or a shell argument. Exit `psql` afterward.
3. After users have received the new private configuration, recreate only the PostgreSQL
   service with the existing volume and the loopback binding:

   ```sh
   docker compose --env-file .env.local up -d --no-deps --force-recreate postgres
   docker compose --env-file .env.local ps postgres
   ```

   Do not use `down -v`, delete the volume, or recreate other services. Verify the actual
   published binding is loopback-only, then validate authenticated application access and
   the migration journal against the local database without displaying connection values.
   If access fails, stop and coordinate recovery using the verified backup and a fresh
   replacement credential; do not restore the exposed password or delete database data.

1. Confirm `DATABASE_URL` resolves to the intended local database.
2. Ensure local PostgreSQL is available and the `.env.local` secrets are set.
3. Generate and review a backup before applying schema changes. Use the procedure below
   with a confirmed local source and separate local restore target; use synthetic data for
   routine tests and never put credentials in command arguments.

4. Apply migrations and run focused integration coverage:

   ```sh
   npm run db:migrate
   npm run test:integration
   ```

`npm run db:migrate` applies the checked-in migration journal. Never edit the journal to skip an unapplied migration. Never run this procedure against production merely to test local behavior.

## Staging migration preparation

### Operator checklist for the next candidate

This is a plan, not authorization or evidence that the present configuration is
isolated. No operator or independent monitor has been designated. Record approvals,
operator identities, timestamps and non-secret results in the approved restricted
release record; never record URLs containing credentials, secret values, cookies,
MFA factors, recovery codes or personal data. Stop on uncertainty or mismatch.
The existing staging project is `spyder15s-projects/usota-secstage-dec61491a47a`.
Its current deployment is an older working-tree snapshot, not the candidate commit.

**Approvals before testing or deployment**

- The owner designates a database/security verifier and an independent access
  monitor, confirms their authority and coverage for the whole test and cleanup
  window, and approves the exact staging project, Preview deployment, synthetic
  test scope, test data cleanup and incident contacts. The monitor must have
  independently verified authority and a practical way to revoke staging access.
- The database owner approves read-only inspection of the effective staging
  configuration, roles and network controls. A separate approval is needed for
  any staging data mutation, test account role assignment, migration rehearsal or
  cleanup. Confirm the identity and access method of the disposable database before
  approving any migration; no production copy is permitted.
- Use an authorized SSO session for the browser checks. No bypass is required by
  this plan. A bypass is not justified merely by test convenience; any exceptional
  bypass requires separate owner approval, an independent monitor, a revocation
  plan and verified cleanup. It does not expire automatically.

**Read-only operator checks before approval to deploy**

1. Confirm the source and project without printing environment variable values:

   ```sh
   git status --short --branch --untracked-files=all
   git rev-parse HEAD
   git ls-remote origin refs/heads/main
   npx --no-install vercel project inspect usota-secstage-dec61491a47a
   npx --no-install vercel inspect https://usota-secstage-dec61491a47a-preview.vercel.app
   curl -sS -o /dev/null -w 'Unauthenticated HTTP %{http_code}\n' \
     https://usota-secstage-dec61491a47a-preview.vercel.app/
   ```

   Compare the full SHA to the approved commit and its successful CI run. A 302
   alone is not proof of SSO: verify the project protection scope and redirect
   destination privately in Vercel. Verify generated deployment URLs as well as
   the intended alias; do not assume custom domains are protected by that scope.
2. Privately inspect the **effective Preview configuration** for the intended
   deployment, including branch overrides, shared variables, integrations and
   inherited settings. Independently confirm the database endpoint and server
   identity, database name and role are the approved synthetic staging resources,
   with `verify-full` certificate and hostname validation. Compare them to the
   production resource inventory without exporting production secrets. Verify
   staging-only credentials and distinct `AUTH_SECRET` and `PII_ENCRYPTION_KEY`
   using the authorized secret manager or a private comparison; record only the
   result, not values or secret fingerprints. Masked variable names are not proof.
   Confirm the actual Preview origin and that payment, simulation, ledger writes,
   business-rule approval, KYC/document collection, external mail, webhooks, jobs,
   storage and any other side-effect integrations are disabled or isolated. Check
   actual configuration and installed integrations, not flag names alone.
3. Verify staging identities cannot obtain production credentials or assume a
   production role; inspect role membership, cross-database grants, secret-manager
   permissions, provider project/branch permissions, network egress and inbound
   restrictions, and connected integrations. A distinct database name alone is
   insufficient. Where explicitly authorized, perform a controlled, read-only
   denial check against the production boundary without querying application data;
   never treat connection failure alone as proof of all paths. Record reviewer,
   controls inspected and results. Stop if any production access path remains
   unverified or reachable with staging authority.
4. With an approved read-only staging service named `fff_staging_readonly` in
   protected `PGSERVICEFILE`/`PGPASSFILE`, use a trusted CA and `sslmode=verify-full`.
   The verifier must independently check the service definition and target first;
   do not put credentials in the command, terminal history or output. Inspect
   metadata only:

   ```sh
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_staging_readonly' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port();'
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_staging_readonly' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT id, created_at, hash FROM drizzle.__drizzle_migrations ORDER BY id;'
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_staging_readonly' -X -v ON_ERROR_STOP=1 \
     -c "SELECT table_name, column_name, is_nullable, column_default FROM information_schema.columns WHERE table_schema='public' AND ((table_name='user' AND column_name='twoFactorEnabled') OR (table_name='session' AND column_name='mfa_verified')) ORDER BY table_name;"
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_staging_readonly' -X -v ON_ERROR_STOP=1 \
     -c "SELECT to_regclass('public.\"twoFactor\"') IS NOT NULL AS mfa_table, to_regclass('public.two_factor_user_id_unique') IS NOT NULL AS user_index; SELECT conname, contype FROM pg_constraint WHERE conname='twoFactor_userId_user_id_fk' AND conrelid=to_regclass('public.\"twoFactor\"');"
   shasum -a 256 src/db/migrations/000*.sql
   ```

   Compare the journal hashes and timestamps with the checked-in migrations and
   `src/db/migrations/meta/_journal.json`. Privately check the `twoFactor` table,
   `user.twoFactorEnabled`, `session.mfa_verified`, defaults, FK and unique index.
   Journal evidence from an earlier run is not proof of the current target.
5. In Vercel, verify SSO is active and only approved users have access. The
   independent monitor confirms alert/observation channels, how to revoke a
   session or any exceptional bypass immediately, and how to escalate if the test
   host fails. Record acceptance and demonstrate the revocation procedure using
   an approved harmless test, not by exposing or disabling the live protection.

**After separate deployment and test authorization**

1. Build a clean isolated checkout or archive of the approved full SHA, verify its
   contents and record its digest and CI result. Confirm the CLI or deployment
   target is the separate staging project and **Preview**, never production; do not
   link production to Git. Deploy only with the explicit staging authorization.
   Record the deployment ID, source evidence, build logs and artifact digest. If CLI
   metadata is self-supplied, it is not independent proof of source: reconcile it
   with the clean checkout, build input and logs. Verify the protected URL resolves
   to that deployment and stop if identity or access controls differ.
2. Under approved SSO, use only newly generated, non-deliverable synthetic identities
   and passwords. First establish each identity is absent; record the returned user ID
   and matching synthetic identity in an access-controlled run manifest, without
   credentials or codes. Assign a staff role only using a separately approved,
   reviewed staging-only procedure scoped to the exact recorded ID. Never reuse or
   alter the 17 earlier accounts. If registration may have committed but its response
   was lost, stop; an operator must investigate the pending manifest entry.
3. Test registration, sign-in/sign-out and session invalidation; verify a client
   cannot access staff routes or another client's data. For the approved synthetic
   staff account, test enrollment, TOTP challenge and one-time recovery-code reuse
   rejection, and verify protected routes deny access before MFA and allow the
   intended role afterward. Use synthetic data only. Do not capture factors, cookies
   or codes in screenshots, traces, logs or the evidence record.
4. On `/` and `/login`, use the authenticated browser's Network panel to inspect
   two separate uncached HTML responses per route. Confirm both contain CSP
   `script-src` nonces, the HTML script nonces match their respective response,
   and the nonce changes across responses. Record pass/fail only, not nonce values.
   Confirm the response is the application, not an SSO redirect. Repeat the
   read-only journal/schema check above; do not apply `0009` to an already migrated
   staging database. The repository Playwright configuration is loopback-only;
   never alter or bypass it for staging. Review any separate staging test helper
   and its exact cleanup scope before use.
5. Clean up only the exact manifest IDs using an approved, reviewed staging-only
   procedure: revoke their sessions, invalidate credentials and suspend or otherwise
   dispose of those accounts as approved. Independently verify the result and that
   pre-existing accounts were not modified. Revoke any separately authorized
   temporary access and verify SSO remains effective. If cleanup or revocation is
   uncertain, stop and escalate to the independent monitor; do not claim success.

**Separately approved disposable migration rehearsal**

Create a new, empty, synthetic-only disposable database and least-privilege
migration role under an approved target identity; never use production, shared
staging or a production backup. In a separate clean checkout of historical commit
`8abf807`, verify its migration journal ends at `0008`, then apply its reviewed
migrations to the disposable target only. The candidate's migration command applies
all pending migrations and must not be used to establish the `0008` baseline.
Verify the baseline journal and absence of the `0009` objects. Privately inject
the disposable migration `DATABASE_URL` with `sslmode=verify-full` and trusted CA;
independently confirm host, database and role before each migration command. From
the approved candidate checkout, run `npm run db:migrate` against that same
disposable target. Verify exactly one matching `0009` journal entry, the table,
columns, defaults, FK and index, then exercise synthetic registration, login and
MFA. The SQL is not idempotent: do not rerun it blindly or edit the journal.
Record the target identity, before/after journal comparison and results without
credentials. Dispose of only the explicitly identified database and credentials
under the approved cleanup procedure.

On 2026-11-30, the owner approved a separate staging project and the committed
`3df57f8` security release. An isolated Vercel Preview project,
`usota-secstage-dec61491a47a`, was deployed at
`https://usota-secstage-dec61491a47a-preview.vercel.app`. Its newly created
synthetic-only PostgreSQL database and dedicated role use the separate Preview Neon
endpoint, not production. The new database applied migrations through `0009`;
its migration journal and client-side verified TLS were checked. Unique Preview secrets
and disabled financial/KYC flags were configured for this new project. Vercel SSO
protection remains enabled; the temporary automation bypass was revoked and its test
cookie no longer worked. Synthetic test accounts were suspended and their sessions
revoked after testing.

Staging smoke checks passed for nonce CSP and inline-script blocking, staff MFA setup
and verification, blocked MFA reset endpoints, rejection of recovery-code reuse,
cross-origin authentication rejection, and authentication rate limiting with changing
forwarded IP headers. A later synthetic staging check sent a forged-origin operations
Server Action: it returned HTTP 500, left the request and event count unchanged, and
the equivalent same-origin action succeeded. Separate changing multi-hop, IPv6 and
repeated forwarded-header requests were throttled after the limit. Two preliminary
probes using raw HTTP without a `Host` header returned 400 and the initial combined
test failed; the corrected requests included `Host` and the combined test passed.
Synthetic accounts were suspended, sessions revoked, and the temporary Vercel bypass
and cookie were revoked after the checks.

These observations do not establish which forwarded headers Vercel delivered to the
application, authenticate the immediate network peer, or verify direct-origin access,
every proxy hop, production rate limits or production infrastructure. Those ingress
checks remain required before trusting any forwarded client-IP header. The staged
commit does not contain the current uncommitted runtime PostgreSQL TLS guard or later
security regressions; the intended production artifact still needs separate review and
staging validation.

The subsequent Preview candidate
`usota-secstage-dec61491a47a-a6g9xlk1x-spyder15s-projects.vercel.app`
was built from an uncommitted working-tree snapshot, not commit `3df57f8`.
It includes the current runtime PostgreSQL TLS guard and experimental MySQL files;
the latter remain local-only and are not approved for production use. The staging
alias points to this candidate. Its synthetic checks passed for MFA enrollment and
verification, one-time recovery-code reuse rejection, CSP, cross-origin auth,
spoofed-IP throttling, and client TLS verification. A forged-origin Server Action
returned HTTP 500 without changing data, while the same-origin control succeeded.
Changing multi-hop, IPv6 and repeated forwarded headers did not evade throttling.
Synthetic accounts were suspended and sessions revoked; the temporary staging bypass
was revoked and its cookie returned HTTP 302. These tests do not establish trusted
proxy boundaries, production TLS or production security. Review and approve the exact
release artifact and complete all production prerequisites before proceeding.

A later read-only staging check found SSO enabled, no automation bypass, and no
sessions for the 17 suspended synthetic accounts in the reserved `example.invalid`
domain. All 17 retained password credential records. Suspension redirects protected
application access but does not prevent password authentication: a separate local
synthetic test of the same authentication code returned HTTP 200 and created a new
session after suspension. No staging account was used to verify this. The 17 staging
accounts have password-provider records, no other provider records, and 13 have MFA
enabled. Keep staging SSO protected; these credentials are not confirmed inactive.
The current local candidate rejects new sessions for suspended users, rejects their
existing sessions on auth endpoints while allowing sign-out, and revokes sessions when
the legacy admin status action suspends a user. This change has not been deployed to
staging or production; staging credentials and sessions must still be handled under
the separately approved procedure below. The legacy admin pages currently redirect
to operations and do not provide an active suspension interface.

For a future staged smoke run, prepare a project-scoped bypass only for the dedicated
staging project, record its identity without logging the secret, and revoke that exact
bypass in a `finally` cleanup path. Verify that SSO remains enabled, the bypass no
longer appears in project metadata, and the old cookie is rejected. Vercel's
automation bypass is persistent until revoked; local cleanup cannot guarantee
revocation after host failure or an uncatchable process kill. Require an independent
operator to monitor and revoke it if cleanup does not complete. Do not claim automatic
expiry. No bypass has been created for the current preparation.

The prepared session-only smoke helpers use new random synthetic identities, verify
they do not already exist, record IDs returned by successful signups, and limit
promotion and cleanup to those IDs and matching emails. Cleanup suspends those new
accounts, rotates their password hashes and expires their sessions in a transaction;
it does not touch the previous 17 accounts or delete rows. Local mock and isolated
database tests verified scope and rollback, but the revised helper has not been run
on staging. Before each signup it writes the synthetic identity to an owner-only run
manifest. If a signup commits but its response is lost, its ID cannot be safely
confirmed automatically; stop and have an operator investigate the pending manifest
entry. No manifest contains passwords, codes or tokens. Account
cleanup, like bypass revocation, cannot be guaranteed after an uncatchable failure.

Proposed targeted staging-only revocation, **not authorized or executed**:

1. An owner confirms the exact synthetic account IDs and staging project/database with
   an independent reviewer; do not identify targets only by email domain. Confirm all
   accounts are suspended and have only the expected password provider. Stop on any
   mismatch. Take an appropriate staging recovery point before changing credentials.
2. In a transaction limited to those verified IDs, replace each password hash with a
   fresh, independently generated unretained random password hash using Better Auth's
   `hashPassword`, and expire (rather than delete) those users' sessions. Check the
   affected counts before commit. Never print passwords, hashes, tokens or MFA material.
3. Verify with a dedicated synthetic rehearsal and approved negative authentication
   check, then verify no unexpired target sessions remain. Preserve accounts, requests,
   event history and audit data. Existing MFA secrets and recovery codes remain stored;
   this procedure does not reset or revoke them.

The original passwords cease working and their old hashes are overwritten, so they
cannot be recovered from the updated credential rows. Reusing an account later requires
an approved password recovery or reset; do not promise factor recovery. No account or
data rows are deleted. This is not a fix for the general suspended-account sign-in
behavior or for already issued sessions elsewhere. Owner authorization is required
before changing any staging accounts.

The following is not authorization to connect to staging or migrate it. Obtain explicit
owner approval for staging access, backup and restore, and a separate migration approval
before the relevant steps. Confirm the target is isolated staging, not production;
use synthetic accounts and unique secrets, a migration-only identity, a reviewed change
window and a separate isolated restore target. Confirm the trusted CA, hostname and
`sslmode=verify-full` for both the PostgreSQL client and Drizzle's Node connection.

1. After access approval, create a protected `fff_staging` PostgreSQL service definition
   and password file using the approved credential-management process. Set `DATABASE_URL`
   to the same staging migration connection via approved secret injection, not shell
   history or a command-line argument. Confirm both connections independently against
   the owner's staging inventory; stop if their database, user, server address or port
   differ or the environment cannot be established. Compare the configured hostnames
   and branch/database identity too: a provider proxy may make `inet_server_addr()`
   unavailable or different between connections. In a restricted terminal, run:

   ```sh
   psql 'service=fff_staging' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port();'
   psql 'service=fff_staging' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT id, created_at, hash FROM drizzle.__drizzle_migrations ORDER BY id;'
   node <<'NODE'
   const { Client } = require('pg');
   (async () => {
     const url = new URL(process.env.DATABASE_URL);
     if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
         url.searchParams.getAll('sslmode').length !== 1 ||
         url.searchParams.get('sslmode') !== 'verify-full' ||
         url.searchParams.has('ssl') ||
         process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') {
       throw new Error('Review the staging TLS configuration before proceeding.');
     }
     const db = new Client({ connectionString: url.toString() });
     await db.connect();
     try {
       const tls = db.connection.stream;
       if (!tls.encrypted || !tls.authorized) throw new Error('TLS verification failed.');
       const result = await db.query(`SELECT current_database(), current_user,
         inet_server_addr(), inet_server_port()`);
       console.log(result.rows[0], 'Client TLS verified');
     } finally { await db.end(); }
   })().catch(() => { console.error('Staging connection verification failed.'); process.exitCode = 1; });
   NODE
   ```

   Client-side certificate and hostname verification matters even when `pg_stat_ssl`
   is unavailable behind the provider's proxy; do not treat a null server-side value as
   proof that the client connection is unencrypted.
   Compare each recorded journal timestamp and SHA-256 hash with
   `src/db/migrations/meta/_journal.json` and the corresponding SQL files. An absent,
   changed, reordered or unexpected entry requires investigation; do not edit the journal.
   If `0009` is already present and matches, do not apply it again. If `0008` is the latest
   matching entry and `0009` is pending, continue only after the remaining prerequisites.
2. Verify the actual Preview deployment uses the inspected database and unique,
   valid Preview-only `AUTH_SECRET` and `PII_ENCRYPTION_KEY`, and the correct HTTPS
   `BETTER_AUTH_URL`. Confirm financial, payment, simulation and KYC flags are disabled.
   Preview's currently pulled secrets were not independently verifiable, and those flags
   were not listed for Preview during the 2026-11-30 inspection; do not infer deployed
   values from that result. Use an approved secure configuration check, not secret logs.
   Browser automation in this repository explicitly requires a loopback database and
   must not be pointed at remote staging. Plan separately approved staging smoke tests
   with isolated synthetic accounts and no production side effects.
3. Obtain an approved encrypted backup of that staging database and verify a restore to
   the separate isolated target using the backup and restore procedure below. Compare
   migration history, schema and representative records against the same capture snapshot.
   Stop if backup or restore verification fails. Agree on rollback and preserve the backup.
4. If a reviewed migration is pending and after separate explicit migration approval,
   re-confirm `DATABASE_URL`, the journal,
   verified backup and maintenance window in the same restricted shell. Then run:

   ```sh
   npm run db:migrate
   psql 'service=fff_staging' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT id, created_at, hash FROM drizzle.__drizzle_migrations ORDER BY id;'
   psql 'service=fff_staging' -X -v ON_ERROR_STOP=1 -c \
     "SELECT to_regclass('public.\"twoFactor\"') IS NOT NULL AS mfa_table,
       EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname='public' AND indexname='two_factor_user_id_unique') AS unique_index,
       EXISTS (SELECT 1 FROM pg_constraint WHERE conname='twoFactor_userId_user_id_fk' AND contype='f' AND confdeltype='c') AS cascade_fk;"
   ```

   Verify all ten journal hashes, MFA defaults and not-null constraints as well as
   existing request-history triggers. After separately approved deployment, smoke-test
   synthetic client access, staff MFA and recovery, authorization, CSRF, rate limits and
   audit logs. If code must be rolled back, leave the additive schema in place and restrict
   privileged access or take the service offline: the previous app lacks the MFA gate.

## Available backup approaches

The linked Vercel project uses Neon PostgreSQL. Neon documents
[point-in-time restore and snapshots](https://neon.com/docs/guides/backup-restore)
and [PostgreSQL exports with `pg_dump` and `pg_restore`](https://neon.com/docs/postgres/backup-restore/backups).
PITR history, snapshot limits, cost, retention and availability depend on the actual plan,
branch and configuration and have not been independently verified here. Provider-local
PITR or snapshots can supplement recovery but do not meet the required independently
access-controlled off-site backup by themselves.

Recommended, pending owner approval: export from the verified direct PostgreSQL endpoint,
encrypt the archive using an approved authenticated-encryption tool, and transfer only
ciphertext over verified TLS to separately administered off-site object storage. Restrict
backup writers, restore readers and administrators independently; store the encryption
key in a separately controlled key-management system with audited access, not next to
the archive. Approve retention and immutable/versioning controls, RPO/RTO, a separate
isolated restore target and recurring restore drills. PostgreSQL dumps do not include
external KYC files or cluster-wide roles; include those separately if they exist and
are in scope. No destination, encryption method, key custodian or restore target is
approved or configured by this recommendation.

### Owner proposal awaiting approval

The owner proposed AES-256-GCM with a managed key, separate key custody, daily
backups retained 30 days, monthly backups retained 12 months, immutable storage,
24-hour RPO, four-hour RTO, and quarterly drills plus drills after major changes.
These are proposals, not approved policy or demonstrated capabilities. Legal and
privacy review must resolve any conflict between immutable backups and deletion.

The owner also proposed an existing owner-approved AWS account and a dedicated private
S3 bucket in an approved region, using SSE-KMS with key administration separate from
backup operations. The account ID, bucket, region, KMS key and custodian have not been
identified or verified. The owner must approve the actual resources, writer and restore
roles, key policy, rotation, audit logs and recovery process before any use. SSE-KMS
encrypts at S3; it does not by itself encrypt a local dump before upload. Decide whether
an additional authenticated client-side encrypted archive is required and approve the
tool and key custody. All transfers require verified TLS and any plaintext working copy
requires an approved encrypted working volume.

If client-side envelope encryption is approved, a reviewed tool generates a unique
data key and nonce for each archive, encrypts and authenticates the dump with
AES-256-GCM, and stores only
the KMS-wrapped data key and required metadata with the ciphertext. The approved
key custodian should control key policy and deletion; deny backup writers archive
deletion and unnecessary decryption, and give the isolated restore operator only
the specific read/decrypt permissions needed. SSE-KMS multipart uploads can require
KMS decrypt permission, so scope any necessary grant to the approved bucket, key and
workflow rather than assuming writers need no decrypt permission. Enable audited
access, alerts, key rotation and a tested recovery process preserving the ability to decrypt older
archives. Protect recovery of the KMS account and application secrets separately.
No managed key, policy, custodian, rotation or recovery procedure has been verified.

For comparison only, AWS offers [KMS key rotation](https://docs.aws.amazon.com/kms/latest/developerguide/rotate-keys.html),
[CloudTrail KMS audit events](https://docs.aws.amazon.com/kms/latest/developerguide/logging-using-cloudtrail.html)
and [S3 Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html).
Google Cloud offers [KMS](https://cloud.google.com/kms/pricing) and
[Bucket Lock](https://docs.cloud.google.com/storage/docs/bucket-lock); locking a
bucket retention policy is irreversible. No specific account or resources have been
verified or approved. As published examples, AWS lists a customer-managed KMS key at
$1/month plus usage; Google lists software AES-256 key versions at approximately
$0.06 per version-month plus usage. Storage, requests, network transfer, logging,
restore infrastructure, region and retention add costs; obtain an estimate for the
actual volume and provider before approval.

The restore target must be a separate empty PostgreSQL database or isolated instance,
with dedicated least-privilege credentials, restricted network access, no production
application traffic and controlled handling of restored production data. The owner
has not selected the target or authorized an operator or production-data copy.
Neon snapshots and PITR remain supplementary, not an independent off-site backup.
The owner's backup/restore and production release authorizations are both false;
neither this proposal nor a successful local drill changes them.

After the owner identifies an existing AWS account, bucket, key and region and
authorizes read-only inspection, use an approved read-only AWS identity in a
restricted terminal. Set `AWS_REGION`, `BACKUP_BUCKET` and `BACKUP_KMS_KEY` to
the owner's verified identifiers; they are not credentials. The following inspect
configuration only and must not be used to select resources arbitrarily:

```sh
aws sts get-caller-identity
aws s3api get-bucket-location --bucket "$BACKUP_BUCKET"
aws s3api get-public-access-block --bucket "$BACKUP_BUCKET"
aws s3api get-bucket-versioning --bucket "$BACKUP_BUCKET"
aws s3api get-object-lock-configuration --bucket "$BACKUP_BUCKET"
aws s3api get-bucket-encryption --bucket "$BACKUP_BUCKET"
aws kms describe-key --key-id "$BACKUP_KMS_KEY" --region "$AWS_REGION"
aws kms get-key-rotation-status --key-id "$BACKUP_KMS_KEY" --region "$AWS_REGION"
aws kms get-key-policy --key-id "$BACKUP_KMS_KEY" --policy-name default --region "$AWS_REGION"
aws cloudtrail describe-trails --region "$AWS_REGION"
```

Treat missing configuration or denied reads as unverified, not as evidence of a safe
default. Review bucket and key policies, access points, role grants, audit trail status
and data-event coverage separately; the commands alone do not prove effective access
or recoverability. Verify object-lock retention and the ability to decrypt older
backups before considering changes to rotation or deletion settings. No AWS resources
are created or changed by this inspection.

## Approved backup configuration and restore drill

These are instructions for an **approved** future implementation, not authorization to
copy data, contact a provider or modify production. No destination is approved yet.
Backups contain identity, MFA, travel, legacy financial and possibly KYC data.

1. Owner and legal/security reviewers approve the destination, region and processor terms,
   encryption and key-management method, operators and separate key custodians, retention
   and legal holds, deletion, recovery point/time objectives (RPO/RTO), schedule,
   monitoring, drill frequency and incident contacts. Approve an isolated restore
   environment and the data use separately. Record the decision and authorization.
2. Provision the approved offsite destination with encryption at rest and authenticated
   TLS in transit, least-privilege service identities, MFA for administrators, access
   auditing and no public access. Configure approved versioning/immutable retention and
   independent deletion controls, plus alerting for failed, missing and stale backups.
   If using provider snapshots/PITR, verify their retention, isolation, export and restore
   permissions against the approved objectives; a snapshot alone is not an offsite copy.
3. Configure independently controlled key custody and recovery: encrypt exported dumps
   using an approved authenticated-encryption mechanism, with the key stored separately
   from the archive and backup account. Back up `AUTH_SECRET` and `PII_ENCRYPTION_KEY`
   separately under restricted secret-manager access and test their recovery with approved
   synthetic values. Never store a decryption key alongside its only backup. Keep the
   database runtime, backup reader, migration owner and restore operator credentials
   separate; give each only the privileges it needs.
4. On an approved restricted host, prepare an encrypted working volume, `umask 077`,
   protected temporary directory, and secure secret injection. Use owner-only PostgreSQL
   service and password files (`PGSERVICEFILE` and `PGPASSFILE`), or an approved secret
   manager integration; neither service definition nor command arguments should contain
   passwords. Require `sslmode=verify-full`, a trusted root CA and the actual server
   hostname for remote PostgreSQL. Do not place credentials or keys in shell history,
   URLs on command lines, logs, tickets or environment dumps. Confirm the source's
   environment, server identity, database and privileges with the owner. Use a `pg_dump`
   major version at least as new as the source and compatible `pg_restore`/target versions.
5. Once explicitly authorized, capture a consistent custom-format dump to the encrypted
   volume, inspect its table of contents and encrypt/authenticate it with the approved
   tool before transfer. Capture the comparison manifest from the same database snapshot,
   either during an approved write pause or using a coordinated exported snapshot with
   `pg_dump --snapshot`; otherwise do not claim exact source/restore count equality.
   Upload only ciphertext over authenticated TLS to the approved
   destination; verify the uploaded ciphertext's integrity and successful decryption
   under separate key custody. Confirm the stored recovery point, retention lock, access
   policy and alerting. Provider-native snapshots must receive equivalent verification.
   If any step fails, alert the owner, do not mark the backup successful and do not migrate.
6. With separate restore approval, create a **new empty**, network-isolated database with
   no production endpoints, jobs or outbound integrations. Restrict its access and
   disable application delivery/side effects. Independently confirm its host, database
   name and credentials against the source with a second operator; stop if they match or
   identity is uncertain. Download and authenticate/decrypt the approved backup only
   inside the encrypted working area. Never use a live database as a restore test target.

   For an approved custom dump, use two preconfigured service names with protected
   credentials; replace the service definitions and working path **before** running:

   ```sh
   umask 077
   # BACKUP_WORK is an existing, access-controlled encrypted working directory.
   pg_dump --dbname=service=fff_backup_source --format=custom --file="$BACKUP_WORK/backup.dump"
   pg_restore --list "$BACKUP_WORK/backup.dump" > "$BACKUP_WORK/archive-list.txt"
   psql --dbname=service=fff_restore_target -X -v ON_ERROR_STOP=1 \
     -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port();'
   pg_restore --exit-on-error --no-owner --no-acl \
     --dbname=service=fff_restore_target "$BACKUP_WORK/backup.dump"
   ```

   The commands do not configure encryption or independently verify target identity;
   those are mandatory prerequisites. For a drill of a stored backup, use its
   authenticated decrypted dump, not a new dump. `--no-owner --no-acl` deliberately
   omits source ownership/grants: separately validate and provision least-privilege roles
   for a real recovery. Include required extensions, roles and separately stored files
   in the recovery design; `pg_dump` does not capture cluster roles or external files.
7. Compare the archive's recovery point and migration journal against its capture
   manifest, then compare approved aggregate counts and representative records without
   logging personal data. Verify schema, foreign keys, unique constraints, indexes,
   immutable/state triggers, authentication/MFA schema where present, and ledger
   transactions/posting balance and reconciliation; test application access only in the
   isolated environment. Compare counts against the backup-time snapshot, not an
   actively changing production database. Verify relevant keys and separately stored
   KYC files without revealing them. Record backup ID, recovery point, operator, tool
   versions, checks, elapsed time, RPO/RTO result and failures in a restricted evidence
   record; no secrets or raw personal data.
8. Report failure and remediate before declaring the drill successful. After approval and
   evidence capture, destroy only the explicitly identified disposable target and working
   plaintext according to the approved retention/incident policy; verify cleanup and
   revoke temporary access. Retain the protected backup and evidence per policy. Do not
   delete earlier session artifacts until their owner authorizes disposition.

A separate synthetic PostgreSQL 17 archive was also restored locally, including nine
migration records and the request-event trigger. It verifies a local procedure only;
none of these past drills establish automated backup, independent key custody, durable
storage, recurring recoverability or compliance with an approved RPO/RTO.

## Future production rollouts

Release gates, all required before production migration or deployment:

- The owner approves the exact release artifact, its complete diff and staged security
  results. Repeat staging for any newer TLS or security changes not in `3df57f8`.
- The owner and relevant security/legal reviewers approve the off-site backup destination,
  encryption, separate key custody, access, retention, RPO/RTO and restore operator.
  Complete and verify an encrypted production backup and isolated restore drill under
  those approvals; the current local artifacts are not a substitute.
- Approve controlled staff identity proofing, MFA enrollment, recovery-code handling
  and lost-factor incident procedures. Verify ingress/rate-limit availability and
  migration-client TLS, and decide the outstanding privacy/retention issues.
- Confirm production migration and deployment approvals, the maintenance window,
  migration and runtime credentials, incident contacts and rollback authority.

The Vercel project `usota` is linked locally, uses Next.js/Node 24 and has no Git
integration; the prior deployment was made with the CLI. On 2026-11-30 the production
alias served HTTP 200 on `/` and `/login` without a CSP header. The checked-in `proxy.ts`
sets a nonce CSP on HTML routes, but that is not proof it is deployed. Production's
deployment metadata identifies commit `8abf807`, which has no `proxy.ts` and no CSP
in `next.config.ts`; commit `3df57f8` introduced the proxy. The reviewed staging
snapshot includes this proxy and returned nonce CSP while blocking injected inline
script. The release must include that proxy and matching Next.js runtime configuration;
no separate production header change is currently established as necessary. Confirm
the actual artifact and response headers after any approved deployment. The current
production direct-connection URL did not explicitly specify `sslmode=verify-full`;
a separate read-only diagnostic connection with verified client-side TLS succeeded.
Verify the actual migration CLI connection independently before use. Vercel lists
production and Preview auth/PII secret names, but pulled values did not allow validating
their format or whether they differ; do not infer deployed secret values from that
result. Verify them through the approved secure configuration process.

### Git connection (future authorized change)

The local `.vercel` project link is not a Git integration. On 2026-12-01, Vercel
project inspection reported `usota` as **Git Repository: Not connected**; the
production deployment's source was `cli`. The evidence does not establish why the
connection was never made or whether GitHub App access is currently granted.

Connecting Git changes production project configuration and may enable automatic
deployments. Do not connect it during preparation or assume connecting cannot deploy.
First complete the release gates and obtain explicit authorization for the connection
and its deployment behavior. An authorized Vercel/GitHub owner should then:

1. Select the `spyder15s-projects` team and existing `usota` project in Vercel.
   Before connecting or saving any setting, confirm `main` as the intended production
   branch and verify with Vercel's current controls and the release owner whether
   connecting can trigger a deployment and how production promotion is held. If
   that cannot be established, wait until migration and release gates are satisfied.
   Git pushes to the tracked production branch can trigger production deployments;
   GitHub CI passing is not itself a Vercel deployment gate.
2. In **Settings > Git > Connected Git Repository**, connect GitHub repository
   `Spyder15/USOTA`, not a new project or a fork. If it is unavailable, check the
   selected GitHub account, repository ownership and Vercel GitHub App repository
   access. Grant only the approved access through GitHub's installed-app settings.
   In **Settings > Environments > Production > Branch Tracking**, verify `main`
   is the approved production branch.
3. After the separately authorized migration and release, use the existing project's
   **Deployments > Create Deployment** and select the reviewed full commit SHA if
   a new deployment is needed; confirm the target environment and branch context.
   Do not assume connecting Git deploys the current `main` or that a deployment
   from a branch still points to the reviewed SHA.
4. Inspect the resulting Ready deployment's Git repository, branch, full commit SHA
   and production alias. Compare the SHA to the approved GitHub commit and successful
   CI run; verify the live alias, nonce CSP and authorized smoke tests separately.
   Metadata alone does not establish the running artifact's behavior.

For an independently approved rehearsal, prefer a separate protected preview project
with its own synthetic database and secrets. Verify isolation, SSO, the exact commit
and cleanup arrangements before deploying; do not bypass staging protection. Vercel
documents `git.deploymentEnabled: false` to disable Git-triggered deployments, but
its behavior at initial connection must be verified before relying on it; it is not
configured or tested here.

Vercel also documents staged production deployments without automatic domain
assignment and later manual promotion without a rebuild. This requires an authorized
project setting or CLI deployment and may use production environment variables and
the production database even before promotion. It is not an isolated preview or an
authorization to deploy or test against production. A preview-to-production promotion
instead rebuilds with production variables, so preview checks alone do not verify
the resulting production artifact.

See Vercel's [GitHub integration](https://vercel.com/docs/git/vercel-for-github)
and [production branch and targeted deployment](https://vercel.com/docs/git) docs,
as well as [Git deployment controls](https://vercel.com/docs/project-configuration/git-configuration)
and [promotion](https://vercel.com/docs/deployments/promoting-a-deployment).

Preflight, using only approved read access and protected credentials:

1. Review `git status --short --branch --untracked-files=all`, the complete intended
   release diff and lockfile, including untracked MySQL experiments. Identify an exact
   reviewed release artifact; do not deploy an arbitrary dirty worktree. Confirm the
   intended Vercel project, production alias, current deployment and rollback target:

   ```sh
   npx --no-install vercel whoami
   npx --no-install vercel project inspect
   npx --no-install vercel inspect https://usota.vercel.app
   curl -sSI https://usota.vercel.app/ | grep -iE '^(HTTP/|content-security-policy:|strict-transport-security:|x-frame-options:|x-content-type-options:)'
   curl -sSI https://usota.vercel.app/login | grep -iE '^(HTTP/|content-security-policy:|strict-transport-security:|x-frame-options:|x-content-type-options:)'
   ```

   Verify production secret configuration and disabled legacy flags using an approved
   secure channel without printing values. Confirm the approved release's CSP, CSRF,
   session, authorization, MFA, trusted ingress and rate limits on isolated staging.
2. With the verified production endpoint configured as `fff_production_readonly` in
   protected PostgreSQL service/password files, use a read-only credential and:

   ```sh
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_production_readonly' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT current_database(), current_user, inet_server_addr(), inet_server_port();'
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_production_readonly' -X -v ON_ERROR_STOP=1 \
     -c 'SELECT id, created_at, hash FROM drizzle.__drizzle_migrations ORDER BY id;'
   PGOPTIONS='-c default_transaction_read_only=on' psql 'service=fff_production_readonly' -X -v ON_ERROR_STOP=1 \
     -c "SELECT to_regclass('public.\"twoFactor\"') IS NOT NULL AS mfa_table,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='user' AND column_name='twoFactorEnabled') AS mfa_user,
       EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='session' AND column_name='mfa_verified') AS mfa_session;"
   shasum -a 256 src/db/migrations/000*.sql
   ```

   Compare each hash and timestamp to the corresponding SQL and journal entry.
   Stop on mismatch or partial schema; never modify the journal. If `0009` already
   matches, do not apply it again. A distinct migration-only credential must be
   injected as `DATABASE_URL` and independently verified against the same target;
   the runtime TLS guard does not configure Drizzle's migration connection.

For each approved release:

1. Review the release diff, additive migration `0009_high_mandrill.sql`, permissions,
   expected runtime/provider PostgreSQL version and migration journal. Confirm the exact
   target with the database owner; use a migration-only credential. Never use a production
   connection in tests or as an isolated restore target.
2. Before any migration, create the approved encrypted independent off-site backup;
   a provider snapshot alone is insufficient. Independently restore it to a new isolated
   database, check archive
   integrity, migration history, representative application records, constraints and
   triggers, and document the backup identifier, recovery point and test result without
   recording credentials or personal data in logs.
3. Configure an isolated staging deployment with unique secrets, TLS, staging database,
   reviewed trusted proxy/IP settings (or explicitly accepted shared-bucket limitation)
   and disabled legacy payment, financial and KYC
   features. Obtain staging deployment/migration approval separately. Apply the reviewed
   migration there, then smoke-test client registration, login and private request access,
   staff MFA enrollment and sign-in, recovery-code single use, assignments, updates,
   cross-client denial, rate limiting, CSP and audit records.
4. Approve an MFA onboarding plan for every existing privileged account. Migration `0009`
   gives existing sessions `mfa_verified=false`; account-password-based initial enrollment is
   not independent identity proof, so require separately verified, controlled enrollment.
   Secure recovery-code storage, incident response and lost-factor recovery must be
   approved before rollout. There is no self-service reset if all recovery codes are lost.
5. After explicit production migration and deployment approval, confirm the verified backup
   and maintenance window. If the matching journal shows a pending reviewed migration,
   inject the verified migration-only `DATABASE_URL` securely and apply it once with
   `npm run db:migrate`; recheck the journal and MFA schema, foreign key, unique index,
   defaults and existing history triggers before deploying the reviewed release. The
   established manual deployment command is `npx --no-install vercel deploy --prod --yes`;
   use it only from the verified release artifact. Do not retry an uncertain migration.
6. Verify the production alias resolves to the intended deployment and returns the
   expected nonce CSP and other headers; inspect sanitized errors and database health.
   With expressly approved test accounts and a controlled window, check login, MFA
   enrollment and verification, role boundaries, request ownership and audit writes.
   Test recovery-code single-use and CSRF on synthetic staging accounts; do not consume
   real staff recovery codes. Test rate limits on isolated staging: production's shared
   authentication bucket can block other users. Do not create production test records
   without separate approval. Keep financial and KYC features disabled and stop/contain
   the release on a critical failure. Never perform these production steps automatically.

Staging configuration must supply unique `AUTH_SECRET` (at least 32 characters),
`PII_ENCRYPTION_KEY` (base64-encoded 32-byte key), `BETTER_AUTH_URL` (the exact HTTPS
origin), and `DATABASE_URL` (the isolated staging database with certificate verification).
Store secrets in the deployment platform's secret manager, never in source control or
`NEXT_PUBLIC_*`. The runtime requires database TLS in production. Review certificate
trust, least-privilege runtime access and connectivity separately from migration credentials.
The runtime enforces certificate and hostname verification, normalizes `sslmode=require`
to `verify-full`, and rejects insecure URL SSL settings and global TLS-verification
disablement. The migration CLI reads
`DATABASE_URL` independently of the runtime guard. The current local Drizzle
configuration refuses non-loopback migration URLs unless they specify exactly one
`sslmode=verify-full`, omit `ssl`, and leave global TLS verification enabled. Both
the candidate's production runtime and migration guards reject a `host` query parameter: the
PostgreSQL client otherwise lets it override the URL hostname, which could bypass the
loopback-only migration TLS exemption or connect to an unintended target.
This does not prove that the configured CA, actual hostname or migration credentials
are correct: independently verify them against the approved target before migrating.
The production direct URL last inspected specified `sslmode=require` and must be
securely corrected and reverified before use.
Protect backups of both keys: changing or losing `AUTH_SECRET` invalidates sessions and
can make existing encrypted MFA secrets and recovery codes unreadable; losing the PII key
prevents decrypting stored phone numbers. A tested secret-rotation and recovery procedure
is still required. Review platform logs for sensitive query strings, errors and auth
tokens, configure access and retention, and avoid logging credentials or recovery codes.
Better Auth currently ignores forwarded IPs and uses a shared endpoint bucket until a
trusted proxy configuration is reviewed; plan for its availability impact.

After deployment, verify client ownership isolation, request creation, valid status transitions, event visibility, operations authorization, audit writes and database health. A service request is an enquiry; a successful migration does not configure a flight provider or make it a booking.

## Controlled staff MFA

The owner described identity-verified enrollment, protected single-use recovery codes,
independent identity verification for lost-factor recovery, factor revocation, session
and code invalidation, secure re-enrollment and audit logging. This is a proposed
process: the designated security administrator, independent backup operator, access
controls and concrete reset procedure have not been verified or formally approved.
The application does not currently provide the proposed lost-factor reset; do not
perform one until a safe, audited implementation and procedure are approved.

The steps below require an owner-approved enrollment roster, identity-proofing process,
independent verifier and incident/lockout coverage. Do not treat possession of the
account password or a message from that account as independent identity verification.
Confirm the right production release and schema before enrollment; test with synthetic
staging accounts first.

1. Inventory active admin and operations accounts and confirm an authorized human owner
   for each through an independently verified channel. Plan a supervised window, support
   contact, staffing coverage and a fallback for lockouts. Restrict privileged access
   during enrollment; only release it after the person and their new factor are verified.
2. The verified staff member signs in on a trusted device, opens `/mfa/setup`, enters
   their existing password, and enters the displayed setup key into their authenticator
   privately. They store the one-time recovery codes in an approved protected vault,
   separate from the authenticator, with restricted access and approved backup/recovery.
   Never send the key or codes to support, screenshots, chat, logs or tickets. The setup
   key and codes are shown once; there is no supported endpoint to retrieve or regenerate
   them later.
3. Staff enter a current authenticator code to complete setup; the UI signs them out.
   They sign in again and complete the MFA challenge. Verify their intended role and
   permitted operations and confirm unauthorized roles remain denied; record only the
   enrollment outcome, reviewer and timestamp, not factors or codes. A role change
   revokes affected sessions; each new privileged session needs MFA verification.
4. If the authenticator is unavailable, the member may choose **Use a one-time recovery
   code** on the MFA challenge and enter one saved code. It is consumed once; never reuse
   or log it. Test single-use behavior with a dedicated synthetic account, not by
   deliberately consuming production staff codes. Recovery-code use is audited.
5. If a device, password or recovery code may be compromised, follow the incident plan:
   independently verify the report, contain privileged access at the edge or take the
   affected service offline as appropriate, notify the owner and preserve sanitized audit
   evidence. If access must be revoked, use an existing authorized role/session control
   only after verifying its scope and availability; do not assume a locked-out admin can
   operate it. Revoke compromised sessions and rotate affected credentials through an
   approved procedure. If all usable factors/codes are lost, keep privileged access
   blocked and escalate for identity verification and a reviewed recovery design.
   There is currently **no approved lost-factor reset** or recovery-code regeneration;
   do not mutate MFA rows, disable safeguards or restore an old database as a workaround.

## Trusted proxy and client IPs

Better Auth currently has `ipAddressHeaders: []`, so it ignores forwarded client-IP
headers. In production the installed limiter falls back to one shared bucket **per
endpoint path** when no IP is resolved; one client can exhaust it for everyone. In
development/test, the library instead falls back to localhost. Auth limits are therefore
not reliable per-client production isolation; authenticated action limits remain per
account and fail closed on database failure. Edge abuse controls are still required.

Before enabling any IP header, an owner/security reviewer must:

1. Map every ingress hop and actual origin access path; restrict direct origin access to
   authenticated or network-restricted trusted ingress. If the platform cannot enforce
   this boundary, do not trust a forwarded header.
2. Require the first trusted edge to discard or overwrite every client-supplied header
   used for IP attribution. Document the exact canonical header, each proxy's append or
   overwrite behavior, and only its actual approved IP/CIDR ranges. Do not include
   networks that also contain untrusted clients.
3. Review the installed Better Auth behavior and configure `ipAddressHeaders` and,
   for multi-hop chains, precise `trustedProxies` only after that infrastructure is
   enforced. The library strips trusted addresses right-to-left within the supplied
   header; it does **not** authenticate the immediate network sender. Without trusted
   proxy entries it accepts only a single valid IP value. Header precedence, IPv6
   subnet grouping and the deployed library version must be explicitly tested.
4. From an approved isolated staging deployment, test direct-origin access denial,
   forged single-value and multi-hop headers, repeated/invalid headers, trusted proxy
   chains and IPv6, verifying that spoofing cannot change another client's rate-limit
   identity. Confirm real independent clients have distinct buckets and limits work
   across instances, inspect only sanitized evidence, and test failure/rollback.
   Until then leave the header list empty and monitor shared-bucket availability.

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

CREATE TYPE "public"."binary_leg" AS ENUM('LEFT', 'RIGHT');--> statement-breakpoint
CREATE TYPE "public"."business_rule_decision" AS ENUM('APPROVED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."investment_account_status" AS ENUM('PENDING_RULES', 'ACTIVE', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."investment_phase" AS ENUM('FOUNDING', 'CROWDFUNDING');--> statement-breakpoint
CREATE TYPE "public"."ledger_account_type" AS ENUM('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');--> statement-breakpoint
CREATE TYPE "public"."ledger_direction" AS ENUM('DEBIT', 'CREDIT');--> statement-breakpoint
CREATE TYPE "public"."ledger_transaction_status" AS ENUM('POSTED');--> statement-breakpoint
CREATE TYPE "public"."ledger_transaction_type" AS ENUM('VERIFIED_DEPOSIT', 'MANUAL_ADJUSTMENT', 'REVERSAL');--> statement-breakpoint
CREATE TABLE "binary_placements" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"sponsor_user_id" text NOT NULL,
	"parent_user_id" text NOT NULL,
	"leg" "binary_leg" NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "binary_placements_user_id_unique" UNIQUE("user_id"),
	CONSTRAINT "binary_placement_not_self" CHECK ("binary_placements"."user_id" <> "binary_placements"."parent_user_id"),
	CONSTRAINT "binary_sponsor_not_self" CHECK ("binary_placements"."user_id" <> "binary_placements"."sponsor_user_id")
);
--> statement-breakpoint
CREATE TABLE "binary_tree_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"placement_enabled" boolean DEFAULT false NOT NULL,
	"volume_calculations_enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "binary_tree_singleton" CHECK ("binary_tree_settings"."id" = 'default'),
	CONSTRAINT "binary_volume_requires_placement" CHECK (NOT "binary_tree_settings"."volume_calculations_enabled" OR "binary_tree_settings"."placement_enabled")
);
--> statement-breakpoint
CREATE TABLE "business_rule_decisions" (
	"id" text PRIMARY KEY NOT NULL,
	"version_id" text NOT NULL,
	"decision" "business_rule_decision" NOT NULL,
	"approver_user_id" text NOT NULL,
	"reason" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_rule_decisions_version_id_unique" UNIQUE("version_id"),
	CONSTRAINT "business_rule_decision_reason_required" CHECK (length("business_rule_decisions"."reason") >= 10)
);
--> statement-breakpoint
CREATE TABLE "business_rule_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"rule_id" text NOT NULL,
	"version" integer NOT NULL,
	"label" text NOT NULL,
	"value" text NOT NULL,
	"status" "business_rule_status" NOT NULL,
	"note" text,
	"reason" text NOT NULL,
	"proposed_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "business_rule_version_positive" CHECK ("business_rule_versions"."version" > 0),
	CONSTRAINT "business_rule_version_reason_required" CHECK (length("business_rule_versions"."reason") >= 10)
);
--> statement-breakpoint
CREATE TABLE "investment_account_events" (
	"id" text PRIMARY KEY NOT NULL,
	"investment_account_id" text NOT NULL,
	"action" text NOT NULL,
	"status" "investment_account_status" NOT NULL,
	"actor_user_id" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "investment_event_reason_required" CHECK (length("investment_account_events"."reason") >= 10)
);
--> statement-breakpoint
CREATE TABLE "investment_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"phase" "investment_phase" NOT NULL,
	"principal_base_units" numeric(78, 0) NOT NULL,
	"asset_code" text NOT NULL,
	"token_decimals" integer NOT NULL,
	"network" text NOT NULL,
	"token_contract" text NOT NULL,
	"source_transaction_id" text NOT NULL,
	"status" "investment_account_status" DEFAULT 'PENDING_RULES' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "investment_accounts_source_transaction_id_unique" UNIQUE("source_transaction_id"),
	CONSTRAINT "investment_principal_positive" CHECK ("investment_accounts"."principal_base_units" > 0),
	CONSTRAINT "investment_token_decimals_valid" CHECK ("investment_accounts"."token_decimals" between 0 and 36)
);
--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"label" text NOT NULL,
	"account_type" "ledger_account_type" NOT NULL,
	"owner_user_id" text,
	"asset_code" text NOT NULL,
	"token_decimals" integer NOT NULL,
	"network" text NOT NULL,
	"token_contract" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_accounts_code_unique" UNIQUE("code"),
	CONSTRAINT "ledger_account_decimals_valid" CHECK ("ledger_accounts"."token_decimals" between 0 and 36)
);
--> statement-breakpoint
CREATE TABLE "ledger_postings" (
	"id" text PRIMARY KEY NOT NULL,
	"transaction_id" text NOT NULL,
	"account_id" text NOT NULL,
	"direction" "ledger_direction" NOT NULL,
	"amount_base_units" numeric(78, 0) NOT NULL,
	"asset_code" text NOT NULL,
	"token_decimals" integer NOT NULL,
	"network" text NOT NULL,
	"token_contract" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_posting_amount_positive" CHECK ("ledger_postings"."amount_base_units" > 0),
	CONSTRAINT "ledger_posting_decimals_valid" CHECK ("ledger_postings"."token_decimals" between 0 and 36)
);
--> statement-breakpoint
CREATE TABLE "ledger_transactions" (
	"id" text PRIMARY KEY NOT NULL,
	"event_type" "ledger_transaction_type" NOT NULL,
	"status" "ledger_transaction_status" DEFAULT 'POSTED' NOT NULL,
	"idempotency_key" text NOT NULL,
	"source_type" text,
	"source_id" text,
	"reason" text NOT NULL,
	"created_by" text NOT NULL,
	"verified_by" text NOT NULL,
	"verified_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_transactions_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "ledger_transaction_reason_required" CHECK (length("ledger_transactions"."reason") >= 10)
);
--> statement-breakpoint
ALTER TABLE "business_rules" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "binary_placements" ADD CONSTRAINT "binary_placements_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binary_placements" ADD CONSTRAINT "binary_placements_sponsor_user_id_user_id_fk" FOREIGN KEY ("sponsor_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "binary_placements" ADD CONSTRAINT "binary_placements_parent_user_id_user_id_fk" FOREIGN KEY ("parent_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_rule_decisions" ADD CONSTRAINT "business_rule_decisions_version_id_business_rule_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."business_rule_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_rule_versions" ADD CONSTRAINT "business_rule_versions_rule_id_business_rules_id_fk" FOREIGN KEY ("rule_id") REFERENCES "public"."business_rules"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_account_events" ADD CONSTRAINT "investment_account_events_investment_account_id_investment_accounts_id_fk" FOREIGN KEY ("investment_account_id") REFERENCES "public"."investment_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_accounts" ADD CONSTRAINT "investment_accounts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "investment_accounts" ADD CONSTRAINT "investment_accounts_source_transaction_id_ledger_transactions_id_fk" FOREIGN KEY ("source_transaction_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_postings" ADD CONSTRAINT "ledger_postings_transaction_id_ledger_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_postings" ADD CONSTRAINT "ledger_postings_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "binary_placement_parent_leg_unique" ON "binary_placements" USING btree ("parent_user_id","leg");--> statement-breakpoint
CREATE INDEX "binary_placement_sponsor_idx" ON "binary_placements" USING btree ("sponsor_user_id");--> statement-breakpoint
CREATE INDEX "business_rule_decisions_approver_idx" ON "business_rule_decisions" USING btree ("approver_user_id","decided_at");--> statement-breakpoint
CREATE UNIQUE INDEX "business_rule_version_number_unique" ON "business_rule_versions" USING btree ("rule_id","version");--> statement-breakpoint
CREATE INDEX "business_rule_versions_rule_created_idx" ON "business_rule_versions" USING btree ("rule_id","created_at");--> statement-breakpoint
CREATE INDEX "investment_account_events_history_idx" ON "investment_account_events" USING btree ("investment_account_id","created_at");--> statement-breakpoint
CREATE INDEX "investment_accounts_user_created_idx" ON "investment_accounts" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "investment_accounts_status_created_idx" ON "investment_accounts" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "ledger_accounts_owner_idx" ON "ledger_accounts" USING btree ("owner_user_id","created_at");--> statement-breakpoint
CREATE INDEX "ledger_postings_transaction_idx" ON "ledger_postings" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "ledger_postings_account_created_idx" ON "ledger_postings" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ledger_transaction_source_unique" ON "ledger_transactions" USING btree ("source_type","source_id") WHERE "ledger_transactions"."source_type" IS NOT NULL AND "ledger_transactions"."source_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ledger_transaction_created_idx" ON "ledger_transactions" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "ledger_transaction_event_idx" ON "ledger_transactions" USING btree ("event_type","created_at");--> statement-breakpoint
INSERT INTO "business_rule_versions"
  ("id", "rule_id", "version", "label", "value", "status", "note", "reason", "proposed_by")
SELECT
  'baseline-' || "id", "id", 1, "label", "value", "status", "note",
  'Initial migration snapshot; this does not assert owner or legal approval.',
  'system'
FROM "business_rules";--> statement-breakpoint
INSERT INTO "binary_tree_settings" ("id", "placement_enabled", "volume_calculations_enabled")
VALUES ('default', false, false);--> statement-breakpoint
CREATE FUNCTION reject_immutable_financial_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'This financial history record is immutable; use a compensating event.';
END;
$$;--> statement-breakpoint
CREATE TRIGGER ledger_accounts_immutable
  BEFORE UPDATE OR DELETE ON "ledger_accounts"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER ledger_transactions_immutable
  BEFORE UPDATE OR DELETE ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER ledger_postings_immutable
  BEFORE UPDATE OR DELETE ON "ledger_postings"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER investment_accounts_immutable
  BEFORE UPDATE OR DELETE ON "investment_accounts"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER investment_account_events_immutable
  BEFORE UPDATE OR DELETE ON "investment_account_events"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER business_rule_versions_immutable
  BEFORE UPDATE OR DELETE ON "business_rule_versions"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER business_rule_decisions_immutable
  BEFORE UPDATE OR DELETE ON "business_rule_decisions"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER binary_placements_immutable
  BEFORE UPDATE OR DELETE ON "binary_placements"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE FUNCTION check_ledger_transaction_balance() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_transaction_id text;
  posting_count bigint;
  identity_count bigint;
  debit_total numeric;
  credit_total numeric;
  transaction_kind text;
  investment_count bigint;
  source_user_id text;
  source_amount numeric;
  source_asset text;
  source_decimals integer;
  source_network text;
  source_contract text;
  source_status text;
  matching_member_credit numeric;
BEGIN
  IF TG_TABLE_NAME = 'ledger_transactions' THEN
    IF TG_OP = 'DELETE' THEN
      target_transaction_id := OLD.id;
    ELSE
      target_transaction_id := NEW.id;
    END IF;
  ELSE
    IF TG_OP = 'DELETE' THEN
      target_transaction_id := OLD.transaction_id;
    ELSE
      target_transaction_id := NEW.transaction_id;
    END IF;
  END IF;

  SELECT t.event_type::text
  INTO transaction_kind
  FROM "ledger_transactions" t
  WHERE t.id = target_transaction_id;

  SELECT
    count(*),
    count(DISTINCT (p.asset_code, p.token_decimals, p.network, p.token_contract)),
    COALESCE(sum(p.amount_base_units) FILTER (WHERE p.direction = 'DEBIT'), 0),
    COALESCE(sum(p.amount_base_units) FILTER (WHERE p.direction = 'CREDIT'), 0)
  INTO posting_count, identity_count, debit_total, credit_total
  FROM "ledger_postings" p
  WHERE p.transaction_id = target_transaction_id;

  IF posting_count < 2 OR identity_count <> 1 OR debit_total <> credit_total THEN
    RAISE EXCEPTION 'Ledger transaction % must have at least two balanced postings for one token identity.',
      target_transaction_id;
  END IF;

  IF transaction_kind = 'VERIFIED_DEPOSIT' THEN
    SELECT
      d.user_id,
      d.amount_base_units,
      d.asset_code,
      d.token_decimals,
      d.network,
      d.token_contract,
      d.status::text
    INTO
      source_user_id,
      source_amount,
      source_asset,
      source_decimals,
      source_network,
      source_contract,
      source_status
    FROM "ledger_transactions" t
    INNER JOIN "deposit_records" d
      ON d.id = t.source_id
    WHERE t.id = target_transaction_id
      AND t.source_type = 'deposit_record';

    SELECT COALESCE(sum(p.amount_base_units), 0)
    INTO matching_member_credit
    FROM "ledger_postings" p
    INNER JOIN "ledger_accounts" a ON a.id = p.account_id
    WHERE p.transaction_id = target_transaction_id
      AND p.direction = 'CREDIT'
      AND a.owner_user_id = source_user_id
      AND a.account_type = 'LIABILITY'
      AND p.asset_code = source_asset
      AND p.token_decimals = source_decimals
      AND p.network = source_network
      AND p.token_contract = source_contract;

    IF source_status IS DISTINCT FROM 'CONFIRMED'
      OR matching_member_credit IS DISTINCT FROM source_amount
    THEN
      RAISE EXCEPTION 'Verified deposit postings must match the confirmed source amount and token identity.';
    END IF;

    SELECT count(*)
    INTO investment_count
    FROM "investment_accounts" a
    WHERE a.source_transaction_id = target_transaction_id;
    IF investment_count <> 1 THEN
      RAISE EXCEPTION 'A verified deposit must have exactly one linked investment account.';
    END IF;
  END IF;

  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_transaction_balance_guard
  AFTER INSERT OR UPDATE OR DELETE ON "ledger_transactions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_ledger_transaction_balance();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER ledger_posting_balance_guard
  AFTER INSERT OR UPDATE OR DELETE ON "ledger_postings"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_ledger_transaction_balance();--> statement-breakpoint
CREATE FUNCTION validate_ledger_posting_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM "ledger_accounts" a
    WHERE a.id = NEW.account_id
      AND a.asset_code = NEW.asset_code
      AND a.token_decimals = NEW.token_decimals
      AND a.network = NEW.network
      AND a.token_contract = NEW.token_contract
  ) THEN
    RAISE EXCEPTION 'Ledger posting token identity must match its account.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER ledger_posting_account_guard
  BEFORE INSERT ON "ledger_postings"
  FOR EACH ROW EXECUTE FUNCTION validate_ledger_posting_account();--> statement-breakpoint
CREATE FUNCTION validate_verified_deposit_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_status text;
  source_amount numeric;
  source_asset text;
  source_decimals integer;
  source_network text;
  source_contract text;
  source_hash text;
BEGIN
  IF NEW.event_type = 'VERIFIED_DEPOSIT' THEN
    IF NEW.source_type <> 'deposit_record' OR NEW.source_id IS NULL THEN
      RAISE EXCEPTION 'Verified deposit ledger events require a deposit-record source.';
    END IF;
    SELECT
      d.status::text,
      d.amount_base_units,
      d.asset_code,
      d.token_decimals,
      d.network,
      d.token_contract,
      d.transaction_hash
    INTO
      source_status,
      source_amount,
      source_asset,
      source_decimals,
      source_network,
      source_contract,
      source_hash
    FROM "deposit_records" d
    WHERE d.id = NEW.source_id;

    IF source_status <> 'CONFIRMED'
      OR source_hash IS NULL
      OR source_network IS NULL
      OR source_contract IS NULL
      OR source_decimals IS NULL
      OR source_amount IS NULL
    THEN
      RAISE EXCEPTION 'Only confirmed deposits with chain evidence can be posted.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER verified_deposit_source_guard
  BEFORE INSERT ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION validate_verified_deposit_source();--> statement-breakpoint
CREATE FUNCTION validate_investment_account_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_kind text;
  source_status text;
  source_user_id text;
  source_amount numeric;
  source_asset text;
  source_decimals integer;
  source_network text;
  source_contract text;
  member_credit numeric;
BEGIN
  IF NEW.status <> 'PENDING_RULES' THEN
    RAISE EXCEPTION 'Investment participation is unavailable while business rules are pending.';
  END IF;

  SELECT
    t.event_type::text,
    t.status::text,
    d.user_id,
    d.amount_base_units,
    d.asset_code,
    d.token_decimals,
    d.network,
    d.token_contract
  INTO
    source_kind,
    source_status,
    source_user_id,
    source_amount,
    source_asset,
    source_decimals,
    source_network,
    source_contract
  FROM "ledger_transactions" t
  INNER JOIN "deposit_records" d
    ON d.id = t.source_id
  WHERE t.id = NEW.source_transaction_id
    AND t.source_type = 'deposit_record';
  IF source_kind IS DISTINCT FROM 'VERIFIED_DEPOSIT'
    OR source_status IS DISTINCT FROM 'POSTED'
    OR source_user_id IS DISTINCT FROM NEW.user_id
    OR source_amount IS DISTINCT FROM NEW.principal_base_units
    OR source_asset IS DISTINCT FROM NEW.asset_code
    OR source_decimals IS DISTINCT FROM NEW.token_decimals
    OR source_network IS DISTINCT FROM NEW.network
    OR source_contract IS DISTINCT FROM NEW.token_contract
  THEN
    RAISE EXCEPTION 'Investment accounts must be linked to a verified deposit transaction.';
  END IF;

  SELECT COALESCE(sum(p.amount_base_units), 0)
  INTO member_credit
  FROM "ledger_postings" p
  INNER JOIN "ledger_accounts" a ON a.id = p.account_id
  WHERE p.transaction_id = NEW.source_transaction_id
    AND a.owner_user_id = NEW.user_id
    AND a.account_type = 'LIABILITY'
    AND p.direction = 'CREDIT'
    AND p.asset_code = NEW.asset_code
    AND p.token_decimals = NEW.token_decimals
    AND p.network = NEW.network
    AND p.token_contract = NEW.token_contract;

  IF member_credit <> NEW.principal_base_units THEN
    RAISE EXCEPTION 'Investment principal must match the verified member ledger credit.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER investment_account_source_guard
  BEFORE INSERT ON "investment_accounts"
  FOR EACH ROW EXECUTE FUNCTION validate_investment_account_source();--> statement-breakpoint
CREATE FUNCTION prevent_verified_deposit_source_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "ledger_transactions" t
    WHERE t.event_type = 'VERIFIED_DEPOSIT'
      AND t.source_type = 'deposit_record'
      AND t.source_id = OLD.id
  ) THEN
    RAISE EXCEPTION 'A deposit record backing posted financial history is immutable.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER verified_deposit_source_immutable
  BEFORE UPDATE OR DELETE ON "deposit_records"
  FOR EACH ROW EXECUTE FUNCTION prevent_verified_deposit_source_mutation();--> statement-breakpoint
CREATE FUNCTION require_investment_creation_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_account_id text;
BEGIN
  IF TG_TABLE_NAME = 'investment_accounts' THEN
    target_account_id := NEW.id;
  ELSE
    target_account_id := NEW.investment_account_id;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM "investment_account_events" e
    INNER JOIN "investment_accounts" a ON a.id = e.investment_account_id
    WHERE e.investment_account_id = target_account_id
      AND e.action = 'CREATED'
      AND e.status = a.status
  ) THEN
    RAISE EXCEPTION 'Investment account creation requires an immutable audit event.';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER investment_account_audit_guard
  AFTER INSERT ON "investment_accounts"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION require_investment_creation_event();--> statement-breakpoint
CREATE FUNCTION prevent_unapproved_binary_placement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "binary_tree_settings"
    WHERE id = 'default' AND placement_enabled = true
  ) OR NOT EXISTS (
    SELECT 1 FROM "business_rules"
    WHERE id = 'binary-income' AND status = 'CONFIRMED'
  ) THEN
    RAISE EXCEPTION 'Binary placement is disabled pending approved placement rules.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER binary_placement_approval_guard
  BEFORE INSERT ON "binary_placements"
  FOR EACH ROW EXECUTE FUNCTION prevent_unapproved_binary_placement();--> statement-breakpoint
CREATE FUNCTION prevent_unapproved_binary_configuration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.placement_enabled OR NEW.volume_calculations_enabled THEN
    IF NOT EXISTS (
      SELECT 1 FROM "business_rules"
      WHERE id = 'binary-income' AND status = 'CONFIRMED'
    ) THEN
      RAISE EXCEPTION 'Binary placement and volume calculations remain disabled pending approved rules.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER binary_tree_settings_approval_guard
  BEFORE INSERT OR UPDATE ON "binary_tree_settings"
  FOR EACH ROW EXECUTE FUNCTION prevent_unapproved_binary_configuration();
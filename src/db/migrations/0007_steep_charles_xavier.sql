CREATE TYPE "public"."deposit_request_status" AS ENUM('REQUESTED', 'PENDING_VERIFICATION', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."simulated_deposit_event_result" AS ENUM('ACCEPTED', 'REJECTED', 'CONFLICT');--> statement-breakpoint
ALTER TYPE "public"."ledger_transaction_type" ADD VALUE 'SIMULATED_DEPOSIT' BEFORE 'MANUAL_ADJUSTMENT';--> statement-breakpoint
CREATE TABLE "deposit_request_events" (
	"id" text PRIMARY KEY NOT NULL,
	"deposit_request_id" text NOT NULL,
	"event_type" text NOT NULL,
	"from_status" "deposit_request_status",
	"to_status" "deposit_request_status",
	"actor_user_id" text,
	"provider_event_id" text,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_request_event_reason_required" CHECK (length("deposit_request_events"."reason") >= 10)
);
--> statement-breakpoint
CREATE TABLE "deposit_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"amount_base_units" numeric(78, 0) NOT NULL,
	"simulation_decimals" integer DEFAULT 6 NOT NULL,
	"asset_code" text DEFAULT 'USDT' NOT NULL,
	"status" "deposit_request_status" DEFAULT 'REQUESTED' NOT NULL,
	"simulation_only" boolean DEFAULT true NOT NULL,
	"ledger_transaction_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_requests_ledger_transaction_id_unique" UNIQUE("ledger_transaction_id"),
	CONSTRAINT "deposit_request_amount_positive" CHECK ("deposit_requests"."amount_base_units" > 0),
	CONSTRAINT "deposit_request_simulation_decimals" CHECK ("deposit_requests"."simulation_decimals" = 6),
	CONSTRAINT "deposit_request_simulation_only" CHECK ("deposit_requests"."simulation_only" = true),
	CONSTRAINT "deposit_request_ledger_only_when_verified" CHECK ("deposit_requests"."ledger_transaction_id" IS NULL OR "deposit_requests"."status" = 'VERIFIED')
);
--> statement-breakpoint
CREATE TABLE "simulated_deposit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"deposit_request_id" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"transaction_hash" text NOT NULL,
	"amount_base_units" numeric(78, 0) NOT NULL,
	"asset_code" text NOT NULL,
	"token_decimals" integer NOT NULL,
	"network" text NOT NULL,
	"token_contract" text NOT NULL,
	"sender_address" text NOT NULL,
	"receiver_address" text NOT NULL,
	"signature" text NOT NULL,
	"signature_verified" boolean NOT NULL,
	"result" "simulated_deposit_event_result" NOT NULL,
	"result_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "simulated_deposit_events_provider_event_id_unique" UNIQUE("provider_event_id"),
	CONSTRAINT "simulated_deposit_events_transaction_hash_unique" UNIQUE("transaction_hash"),
	CONSTRAINT "simulated_deposit_event_decimals" CHECK ("simulated_deposit_events"."token_decimals" between 0 and 36)
);
--> statement-breakpoint
ALTER TABLE "deposit_request_events" ADD CONSTRAINT "deposit_request_events_deposit_request_id_deposit_requests_id_fk" FOREIGN KEY ("deposit_request_id") REFERENCES "public"."deposit_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_requests" ADD CONSTRAINT "deposit_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_requests" ADD CONSTRAINT "deposit_requests_ledger_transaction_id_ledger_transactions_id_fk" FOREIGN KEY ("ledger_transaction_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "simulated_deposit_events" ADD CONSTRAINT "simulated_deposit_events_deposit_request_id_deposit_requests_id_fk" FOREIGN KEY ("deposit_request_id") REFERENCES "public"."deposit_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deposit_request_events_history_idx" ON "deposit_request_events" USING btree ("deposit_request_id","created_at");--> statement-breakpoint
CREATE INDEX "deposit_requests_user_created_idx" ON "deposit_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "deposit_requests_status_created_idx" ON "deposit_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "simulated_deposit_events_request_idx" ON "simulated_deposit_events" USING btree ("deposit_request_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "simulated_deposit_one_accepted_event" ON "simulated_deposit_events" USING btree ("deposit_request_id") WHERE "simulated_deposit_events"."result" = 'ACCEPTED';--> statement-breakpoint
CREATE TRIGGER simulated_deposit_events_immutable
  BEFORE UPDATE OR DELETE ON "simulated_deposit_events"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE TRIGGER deposit_request_events_immutable
  BEFORE UPDATE OR DELETE ON "deposit_request_events"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE FUNCTION guard_deposit_request_state() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'REQUESTED'
      OR NEW.simulation_only IS DISTINCT FROM true
      OR NEW.simulation_decimals <> 6
      OR NEW.ledger_transaction_id IS NOT NULL
    THEN
      RAISE EXCEPTION 'Deposit requests must begin as simulation-only REQUESTED records.';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.amount_base_units IS DISTINCT FROM OLD.amount_base_units
    OR NEW.asset_code IS DISTINCT FROM OLD.asset_code
    OR NEW.simulation_decimals IS DISTINCT FROM OLD.simulation_decimals
    OR NEW.simulation_only IS DISTINCT FROM OLD.simulation_only
  THEN
    RAISE EXCEPTION 'Deposit request identity and amount are immutable.';
  END IF;

  IF NEW.ledger_transaction_id IS DISTINCT FROM OLD.ledger_transaction_id
    AND (
      OLD.ledger_transaction_id IS NOT NULL
      OR NEW.status <> 'VERIFIED'
      OR OLD.status <> 'PENDING_VERIFICATION'
    )
  THEN
    RAISE EXCEPTION 'A ledger transaction can only be linked during verified processing.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'REQUESTED' AND NEW.status IN ('PENDING_VERIFICATION', 'CANCELLED'))
      OR (OLD.status = 'PENDING_VERIFICATION' AND NEW.status IN ('VERIFIED', 'UNDER_REVIEW', 'CANCELLED'))
      OR (OLD.status = 'UNDER_REVIEW' AND NEW.status IN ('PENDING_VERIFICATION', 'REJECTED'))
    ) THEN
      RAISE EXCEPTION 'Invalid deposit request status transition: % to %.', OLD.status, NEW.status;
    END IF;
  END IF;

  IF NEW.status = 'VERIFIED' AND NEW.ledger_transaction_id IS NULL THEN
    RAISE EXCEPTION 'A verified deposit request must link a ledger transaction.';
  END IF;
  IF NEW.status <> 'VERIFIED' AND NEW.ledger_transaction_id IS NOT NULL THEN
    RAISE EXCEPTION 'Only verified requests can link a ledger transaction.';
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER deposit_request_state_guard
  BEFORE INSERT OR UPDATE ON "deposit_requests"
  FOR EACH ROW EXECUTE FUNCTION guard_deposit_request_state();--> statement-breakpoint
CREATE FUNCTION require_deposit_request_history() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_request_id text;
  expected_from text;
  expected_to text;
  expected_event_type text;
BEGIN
  target_request_id := NEW.id;
  IF TG_OP = 'INSERT' THEN
    expected_from := NULL;
    expected_to := 'REQUESTED';
    expected_event_type := 'REQUEST_CREATED';
  ELSE
    IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
      RETURN NULL;
    END IF;
    expected_from := OLD.status::text;
    expected_to := NEW.status::text;
    expected_event_type := NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM "deposit_request_events" e
    WHERE e.deposit_request_id = target_request_id
      AND e.from_status::text IS NOT DISTINCT FROM expected_from
      AND e.to_status::text = expected_to
      AND (expected_event_type IS NULL OR e.event_type = expected_event_type)
  ) THEN
    RAISE EXCEPTION 'Every deposit request state transition requires an immutable history event.';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER deposit_request_creation_history_guard
  AFTER INSERT ON "deposit_requests"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION require_deposit_request_history();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER deposit_request_transition_history_guard
  AFTER UPDATE ON "deposit_requests"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION require_deposit_request_history();--> statement-breakpoint
CREATE FUNCTION validate_simulated_deposit_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  request_row record;
  event_count bigint;
BEGIN
  IF NEW.event_type = 'SIMULATED_DEPOSIT' THEN
    IF NEW.source_type <> 'simulated_deposit_request' OR NEW.source_id IS NULL THEN
      RAISE EXCEPTION 'Simulated ledger events require a deposit-request source.';
    END IF;
    SELECT *
    INTO request_row
    FROM "deposit_requests" r
    WHERE r.id = NEW.source_id
      AND r.simulation_only = true
      AND r.status = 'PENDING_VERIFICATION';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Only pending simulation requests can source simulated ledger events.';
    END IF;

    SELECT count(*)
    INTO event_count
    FROM "simulated_deposit_events" e
    WHERE e.deposit_request_id = request_row.id
      AND e.result = 'ACCEPTED'
      AND e.signature_verified = true
      AND e.amount_base_units = request_row.amount_base_units
      AND e.asset_code = request_row.asset_code
      AND e.token_decimals = request_row.simulation_decimals
      AND e.network = 'SIMULATION_ONLY'
      AND e.token_contract = 'SYNTHETIC_USDT_NO_VALUE'
      AND e.transaction_hash LIKE 'SIMULATED-%'
      AND e.sender_address = 'SIMULATED_SENDER'
      AND e.receiver_address = 'SIMULATED_RECEIVER';
    IF event_count <> 1 THEN
      RAISE EXCEPTION 'A simulated ledger event requires exactly one authenticated matching simulation event.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER simulated_deposit_source_guard
  BEFORE INSERT ON "ledger_transactions"
  FOR EACH ROW EXECUTE FUNCTION validate_simulated_deposit_source();--> statement-breakpoint
CREATE FUNCTION check_simulated_deposit_ledger_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_transaction_id text;
  transaction_row record;
  request_row record;
  accepted_event record;
  member_credit numeric;
BEGIN
  IF TG_TABLE_NAME = 'ledger_transactions' THEN
    target_transaction_id := NEW.id;
  ELSIF TG_TABLE_NAME = 'deposit_requests' THEN
    target_transaction_id := NEW.ledger_transaction_id;
  ELSE
    target_transaction_id := NEW.transaction_id;
  END IF;
  IF target_transaction_id IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT * INTO transaction_row
  FROM "ledger_transactions" t
  WHERE t.id = target_transaction_id
    AND t.event_type = 'SIMULATED_DEPOSIT';
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT * INTO request_row
  FROM "deposit_requests" r
  WHERE r.id = transaction_row.source_id
    AND r.status = 'VERIFIED'
    AND r.ledger_transaction_id = transaction_row.id
    AND r.simulation_only = true;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Simulated deposit ledger transaction must link a verified simulation request.';
  END IF;

  SELECT * INTO accepted_event
  FROM "simulated_deposit_events" e
  WHERE e.deposit_request_id = request_row.id
    AND e.result = 'ACCEPTED'
    AND e.signature_verified = true;
  IF NOT FOUND
    OR accepted_event.amount_base_units <> request_row.amount_base_units
    OR accepted_event.asset_code <> request_row.asset_code
    OR accepted_event.token_decimals <> request_row.simulation_decimals
    OR accepted_event.network <> 'SIMULATION_ONLY'
    OR accepted_event.token_contract <> 'SYNTHETIC_USDT_NO_VALUE'
  THEN
    RAISE EXCEPTION 'Simulated ledger source does not match an accepted synthetic event.';
  END IF;

  SELECT COALESCE(sum(p.amount_base_units), 0)
  INTO member_credit
  FROM "ledger_postings" p
  INNER JOIN "ledger_accounts" a ON a.id = p.account_id
  WHERE p.transaction_id = transaction_row.id
    AND p.direction = 'CREDIT'
    AND a.owner_user_id = request_row.user_id
    AND a.account_type = 'LIABILITY'
    AND p.amount_base_units = request_row.amount_base_units
    AND p.asset_code = request_row.asset_code
    AND p.token_decimals = request_row.simulation_decimals
    AND p.network = accepted_event.network
    AND p.token_contract = accepted_event.token_contract;
  IF member_credit <> request_row.amount_base_units THEN
    RAISE EXCEPTION 'Simulation ledger member credit must match the accepted event amount.';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER simulated_ledger_transaction_guard
  AFTER INSERT ON "ledger_transactions"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_simulated_deposit_ledger_link();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER simulated_request_ledger_guard
  AFTER UPDATE ON "deposit_requests"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_simulated_deposit_ledger_link();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER simulated_posting_ledger_guard
  AFTER INSERT ON "ledger_postings"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_simulated_deposit_ledger_link();
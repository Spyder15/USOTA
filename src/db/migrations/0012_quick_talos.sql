CREATE TABLE "founding_allocation_contributions" (
	"id" text PRIMARY KEY NOT NULL,
	"application_id" text NOT NULL,
	"investment_account_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "founding_allocation_contributions_investment_account_id_unique" UNIQUE("investment_account_id")
);
--> statement-breakpoint
ALTER TABLE "founding_allocation_contributions" ADD CONSTRAINT "founding_allocation_contributions_application_id_founding_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."founding_applications"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "founding_allocation_contributions" ADD CONSTRAINT "founding_allocation_contributions_investment_account_id_investment_accounts_id_fk" FOREIGN KEY ("investment_account_id") REFERENCES "public"."investment_accounts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "founding_allocation_contributions_application_idx" ON "founding_allocation_contributions" USING btree ("application_id");--> statement-breakpoint
CREATE TRIGGER founding_allocation_contributions_immutable
  BEFORE UPDATE OR DELETE ON "founding_allocation_contributions"
  FOR EACH ROW EXECUTE FUNCTION reject_immutable_financial_history();--> statement-breakpoint
CREATE FUNCTION protect_allocated_founding_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'ALLOCATED' THEN
    RAISE EXCEPTION 'Allocated founding memberships cannot be changed without an approved replacement process.';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER founding_allocated_immutable
  BEFORE UPDATE OR DELETE ON "founding_applications"
  FOR EACH ROW EXECUTE FUNCTION protect_allocated_founding_membership();--> statement-breakpoint
CREATE FUNCTION validate_founding_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  application_key text;
  application_row "founding_applications"%ROWTYPE;
  total numeric;
BEGIN
  IF TG_TABLE_NAME = 'founding_applications' THEN
    application_key := NEW.id;
  ELSE
    application_key := NEW.application_id;
  END IF;
  SELECT * INTO application_row FROM "founding_applications" WHERE id = application_key;
  IF application_row.status <> 'ALLOCATED' THEN
    IF TG_TABLE_NAME = 'founding_allocation_contributions' THEN
      RAISE EXCEPTION 'Founding contributions require an allocated application.';
    END IF;
    RETURN NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "user" u JOIN "kyc_submissions" k ON k.user_id = u.id
    WHERE u.id = application_row.user_id AND u.account_status = 'ACTIVE'
      AND u.kyc_status = 'APPROVED' AND k.status = 'APPROVED'
      AND k.reviewed_at IS NOT NULL AND k.reviewed_by IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Founding allocation requires reviewed approved KYC.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM "founding_allocation_contributions" c
    WHERE c.application_id = application_key
      AND c.investment_account_id = application_row.investment_account_id
  ) OR EXISTS (
    SELECT 1 FROM "founding_allocation_contributions" c
    JOIN "investment_accounts" a ON a.id = c.investment_account_id
    JOIN "ledger_transactions" t ON t.id = a.source_transaction_id
    LEFT JOIN "deposit_records" d ON d.id = t.source_id
    WHERE c.application_id = application_key AND (
      a.user_id <> application_row.user_id OR a.phase <> 'FOUNDING'
      OR a.asset_code <> 'USDT' OR t.event_type <> 'VERIFIED_DEPOSIT'
      OR t.status <> 'POSTED' OR t.source_type IS DISTINCT FROM 'deposit_record'
      OR d.id IS NULL OR d.user_id <> application_row.user_id OR d.status <> 'CONFIRMED'
    )
  ) THEN
    RAISE EXCEPTION 'Founding allocation requires matching confirmed contribution sources.';
  END IF;
  SELECT COALESCE(sum(a.principal_base_units * power(10::numeric, 36 - a.token_decimals)), 0)
    INTO total FROM "founding_allocation_contributions" c
    JOIN "investment_accounts" a ON a.id = c.investment_account_id
    WHERE c.application_id = application_key;
  IF total < 3000 * power(10::numeric, 36) THEN
    RAISE EXCEPTION 'Founding contributions must total at least 3000 USDT.';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER founding_allocation_valid
  AFTER INSERT OR UPDATE ON "founding_applications"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_founding_allocation();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER founding_allocation_contributions_valid
  AFTER INSERT ON "founding_allocation_contributions"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_founding_allocation();
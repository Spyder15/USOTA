ALTER TABLE "deposit_records" DROP CONSTRAINT "deposit_amount_nonnegative";--> statement-breakpoint
ALTER TABLE "financial_ledger_entries" DROP CONSTRAINT "ledger_amount_nonnegative";--> statement-breakpoint
ALTER TABLE "withdrawal_records" DROP CONSTRAINT "withdrawal_amount_nonnegative";--> statement-breakpoint
ALTER TABLE "financial_ledger_entries" ADD COLUMN "network" text;--> statement-breakpoint
ALTER TABLE "financial_ledger_entries" ADD COLUMN "token_contract" text;--> statement-breakpoint
ALTER TABLE "withdrawal_records" ADD COLUMN "token_contract" text;--> statement-breakpoint
ALTER TABLE "deposit_records" ADD CONSTRAINT "deposit_amount_positive" CHECK ("deposit_records"."amount_base_units" > 0);--> statement-breakpoint
ALTER TABLE "deposit_records" ADD CONSTRAINT "deposit_confirmed_has_chain_evidence" CHECK ("deposit_records"."status" <> 'CONFIRMED' OR ("deposit_records"."transaction_hash" IS NOT NULL AND "deposit_records"."network" IS NOT NULL AND "deposit_records"."token_contract" IS NOT NULL AND "deposit_records"."token_decimals" BETWEEN 0 AND 36 AND "deposit_records"."sender_address" IS NOT NULL AND "deposit_records"."receiver_address" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "financial_ledger_entries" ADD CONSTRAINT "ledger_amount_positive" CHECK ("financial_ledger_entries"."amount_base_units" > 0);--> statement-breakpoint
ALTER TABLE "financial_ledger_entries" ADD CONSTRAINT "ledger_verified_has_token_identity" CHECK ("financial_ledger_entries"."status" <> 'VERIFIED' OR ("financial_ledger_entries"."network" IS NOT NULL AND "financial_ledger_entries"."token_contract" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "kyc_documents" ADD CONSTRAINT "kyc_document_encrypted" CHECK ("kyc_documents"."encrypted" = true);--> statement-breakpoint
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_amount_positive" CHECK ("withdrawal_records"."amount_base_units" > 0);--> statement-breakpoint
ALTER TABLE "withdrawal_records" ADD CONSTRAINT "withdrawal_paid_has_chain_evidence" CHECK ("withdrawal_records"."status" <> 'PAID' OR ("withdrawal_records"."transaction_hash" IS NOT NULL AND "withdrawal_records"."network" IS NOT NULL AND "withdrawal_records"."token_contract" IS NOT NULL AND "withdrawal_records"."token_decimals" BETWEEN 0 AND 36 AND "withdrawal_records"."destination_address" IS NOT NULL));--> statement-breakpoint
CREATE FUNCTION reject_immutable_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'This history record is immutable.'; END; $$;--> statement-breakpoint
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION reject_immutable_history_mutation();--> statement-breakpoint
CREATE TRIGGER financial_ledger_entries_immutable BEFORE UPDATE OR DELETE ON "financial_ledger_entries" FOR EACH ROW EXECUTE FUNCTION reject_immutable_history_mutation();--> statement-breakpoint
CREATE FUNCTION protect_final_payment_record() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF OLD.status::text IN ('CONFIRMED', 'PAID') THEN RAISE EXCEPTION 'Confirmed payment records are immutable.'; END IF; IF TG_OP = 'DELETE' THEN RETURN OLD; END IF; RETURN NEW; END; $$;--> statement-breakpoint
CREATE TRIGGER confirmed_deposit_immutable BEFORE UPDATE OR DELETE ON "deposit_records" FOR EACH ROW EXECUTE FUNCTION protect_final_payment_record();--> statement-breakpoint
CREATE TRIGGER paid_withdrawal_immutable BEFORE UPDATE OR DELETE ON "withdrawal_records" FOR EACH ROW EXECUTE FUNCTION protect_final_payment_record();
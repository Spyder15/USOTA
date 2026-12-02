-- Custom SQL migration file, put your code below! --
CREATE FUNCTION lock_ledger_transaction_for_posting() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM "ledger_transactions" WHERE id = NEW.transaction_id FOR UPDATE;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER ledger_posting_transaction_lock
  BEFORE INSERT ON "ledger_postings"
  FOR EACH ROW EXECUTE FUNCTION lock_ledger_transaction_for_posting();--> statement-breakpoint
CREATE FUNCTION lock_reversal_original() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_type = 'ledger_transaction' THEN
    PERFORM 1 FROM "ledger_transactions" WHERE id = NEW.source_id FOR UPDATE;
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER reversal_original_lock
  BEFORE INSERT ON "ledger_transactions"
  FOR EACH ROW WHEN (NEW.event_type = 'REVERSAL')
  EXECUTE FUNCTION lock_reversal_original();--> statement-breakpoint
CREATE FUNCTION validate_manual_adjustment_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  transaction_id text;
  transaction_row "ledger_transactions"%ROWTYPE;
  reversal_row "ledger_transactions"%ROWTYPE;
  original_row "ledger_transactions"%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'ledger_transactions' THEN
    transaction_id := NEW.id;
  ELSE
    transaction_id := NEW.transaction_id;
  END IF;
  SELECT * INTO transaction_row FROM "ledger_transactions" WHERE id = transaction_id;
  IF transaction_row.event_type = 'REVERSAL' THEN
    reversal_row := transaction_row;
  ELSE
    SELECT * INTO reversal_row FROM "ledger_transactions"
      WHERE event_type = 'REVERSAL' AND source_type = 'ledger_transaction'
        AND source_id = transaction_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
  END IF;
  IF reversal_row.source_type IS DISTINCT FROM 'ledger_transaction'
      OR reversal_row.source_id IS NULL THEN
    RAISE EXCEPTION 'A reversal requires an original ledger transaction.';
  END IF;
  SELECT * INTO original_row FROM "ledger_transactions" WHERE id = reversal_row.source_id;
  IF NOT FOUND OR original_row.event_type <> 'MANUAL_ADJUSTMENT' THEN
    RAISE EXCEPTION 'Only manual adjustments may be reversed.';
  END IF;
  IF EXISTS (
    (SELECT account_id, direction::text, amount_base_units, asset_code, token_decimals, network, token_contract
      FROM "ledger_postings" p WHERE p.transaction_id = original_row.id)
    EXCEPT ALL
    (SELECT account_id, CASE WHEN direction = 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END,
      amount_base_units, asset_code, token_decimals, network, token_contract
      FROM "ledger_postings" p WHERE p.transaction_id = reversal_row.id)
  ) OR EXISTS (
    (SELECT account_id, direction::text, amount_base_units, asset_code, token_decimals, network, token_contract
      FROM "ledger_postings" p WHERE p.transaction_id = reversal_row.id)
    EXCEPT ALL
    (SELECT account_id, CASE WHEN direction = 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END,
      amount_base_units, asset_code, token_decimals, network, token_contract
      FROM "ledger_postings" p WHERE p.transaction_id = original_row.id)
  ) THEN
    RAISE EXCEPTION 'Reversal postings must exactly invert the original adjustment.';
  END IF;
  RETURN NULL;
END;
$$;--> statement-breakpoint
CREATE CONSTRAINT TRIGGER reversal_transaction_integrity
  AFTER INSERT ON "ledger_transactions" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION validate_manual_adjustment_reversal();--> statement-breakpoint
CREATE CONSTRAINT TRIGGER reversal_posting_integrity
  AFTER INSERT ON "ledger_postings" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION validate_manual_adjustment_reversal();
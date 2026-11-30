CREATE TABLE synthetic_ledger_accounts (
  id varchar(128) PRIMARY KEY,
  asset_code varchar(64) NOT NULL,
  token_decimals int NOT NULL,
  network varchar(128) NOT NULL,
  token_contract varchar(255) NOT NULL,
  CHECK (token_decimals BETWEEN 0 AND 36)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE synthetic_ledger_transactions (
  id varchar(128) PRIMARY KEY,
  idempotency_key varchar(128) NOT NULL UNIQUE,
  reason text NOT NULL,
  created_at datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  CHECK (CHAR_LENGTH(reason) >= 10)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE synthetic_ledger_postings (
  transaction_id varchar(128) NOT NULL,
  account_id varchar(128) NOT NULL,
  direction varchar(6) NOT NULL,
  amount_high decimal(39,0) unsigned NOT NULL,
  amount_low decimal(39,0) unsigned NOT NULL,
  PRIMARY KEY (transaction_id, direction),
  FOREIGN KEY (transaction_id) REFERENCES synthetic_ledger_transactions(id),
  FOREIGN KEY (account_id) REFERENCES synthetic_ledger_accounts(id),
  CHECK (direction IN ('DEBIT', 'CREDIT')),
  CHECK (amount_high > 0 OR amount_low > 0)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE synthetic_ledger_audit (
  transaction_id varchar(128) PRIMARY KEY,
  action varchar(64) NOT NULL,
  FOREIGN KEY (transaction_id) REFERENCES synthetic_ledger_transactions(id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

DELIMITER //
CREATE TRIGGER synthetic_account_no_update BEFORE UPDATE ON synthetic_ledger_accounts FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger accounts are immutable.'//
CREATE TRIGGER synthetic_account_no_delete BEFORE DELETE ON synthetic_ledger_accounts FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger accounts are immutable.'//
CREATE TRIGGER synthetic_transaction_no_update BEFORE UPDATE ON synthetic_ledger_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger transactions are immutable.'//
CREATE TRIGGER synthetic_transaction_no_delete BEFORE DELETE ON synthetic_ledger_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger transactions are immutable.'//
CREATE TRIGGER synthetic_posting_no_update BEFORE UPDATE ON synthetic_ledger_postings FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger postings are immutable.'//
CREATE TRIGGER synthetic_posting_no_delete BEFORE DELETE ON synthetic_ledger_postings FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger postings are immutable.'//
CREATE TRIGGER synthetic_audit_no_update BEFORE UPDATE ON synthetic_ledger_audit FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger audit records are immutable.'//
CREATE TRIGGER synthetic_audit_no_delete BEFORE DELETE ON synthetic_ledger_audit FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic ledger audit records are immutable.'//
CREATE PROCEDURE synthetic_post_adjustment(
  IN p_id text, IN p_key text, IN p_reason text,
  IN p_debit text, IN p_credit text, IN p_high text, IN p_low text
) SQL SECURITY DEFINER
BEGIN
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_id IS NULL OR CHAR_LENGTH(p_id) NOT BETWEEN 1 AND 128
    OR p_key IS NULL OR CHAR_LENGTH(p_key) NOT BETWEEN 1 AND 128
    OR p_reason IS NULL OR CHAR_LENGTH(p_reason) < 10
    OR p_debit IS NULL OR p_credit IS NULL OR p_debit = p_credit
    OR CHAR_LENGTH(p_debit) NOT BETWEEN 1 AND 128 OR CHAR_LENGTH(p_credit) NOT BETWEEN 1 AND 128
    OR p_high IS NULL OR CHAR_LENGTH(p_high) NOT BETWEEN 1 AND 39 OR p_high REGEXP '[^0-9]'
    OR p_low IS NULL OR CHAR_LENGTH(p_low) NOT BETWEEN 1 AND 39 OR p_low REGEXP '[^0-9]' THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid synthetic adjustment.';
  END IF;
  IF CAST(p_high AS DECIMAL(39,0)) = 0 AND CAST(p_low AS DECIMAL(39,0)) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Invalid synthetic adjustment.';
  END IF;

  START TRANSACTION;
  IF NOT EXISTS (
    SELECT 1 FROM synthetic_ledger_accounts d
    JOIN synthetic_ledger_accounts c
      ON c.asset_code = d.asset_code AND c.token_decimals = d.token_decimals
      AND c.network = d.network AND c.token_contract = d.token_contract
    WHERE d.id = p_debit AND c.id = p_credit
  ) THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Synthetic accounts must share one token identity.';
  END IF;
  INSERT INTO synthetic_ledger_transactions (id, idempotency_key, reason) VALUES (p_id, p_key, p_reason);
  INSERT INTO synthetic_ledger_postings (transaction_id, account_id, direction, amount_high, amount_low)
  VALUES (p_id, p_debit, 'DEBIT', p_high, p_low), (p_id, p_credit, 'CREDIT', p_high, p_low);
  INSERT INTO synthetic_ledger_audit (transaction_id, action) VALUES (p_id, 'MANUAL_ADJUSTMENT');
  COMMIT;
END//
DELIMITER ;

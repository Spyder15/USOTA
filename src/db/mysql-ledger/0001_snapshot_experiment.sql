CREATE TABLE snapshot_ledger_accounts (
  id varchar(128) PRIMARY KEY,
  code varchar(255) NOT NULL UNIQUE,
  label text NOT NULL,
  account_type varchar(16) NOT NULL,
  owner_user_id varchar(128),
  asset_code varchar(64) NOT NULL,
  token_decimals int NOT NULL,
  network varchar(128) NOT NULL,
  token_contract varchar(255) NOT NULL,
  created_at datetime(6) NOT NULL,
  CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE')),
  CHECK (token_decimals BETWEEN 0 AND 36)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE snapshot_ledger_transactions (
  id varchar(128) PRIMARY KEY,
  event_type varchar(32) NOT NULL,
  status varchar(16) NOT NULL,
  idempotency_key varchar(255) NOT NULL UNIQUE,
  source_type varchar(128),
  source_id varchar(128),
  reason text NOT NULL,
  created_by varchar(128) NOT NULL,
  verified_by varchar(128) NOT NULL,
  verified_at datetime(6) NOT NULL,
  created_at datetime(6) NOT NULL,
  CHECK (event_type IN ('VERIFIED_DEPOSIT', 'SIMULATED_DEPOSIT', 'MANUAL_ADJUSTMENT', 'REVERSAL')),
  CHECK (status = 'POSTED'),
  CHECK (CHAR_LENGTH(reason) >= 10),
  UNIQUE INDEX snapshot_ledger_source_unique (source_type, source_id)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

CREATE TABLE snapshot_ledger_postings (
  id varchar(128) PRIMARY KEY,
  transaction_id varchar(128) NOT NULL,
  account_id varchar(128) NOT NULL,
  direction varchar(6) NOT NULL,
  amount_high decimal(39,0) unsigned NOT NULL,
  amount_low decimal(39,0) unsigned NOT NULL,
  asset_code varchar(64) NOT NULL,
  token_decimals int NOT NULL,
  network varchar(128) NOT NULL,
  token_contract varchar(255) NOT NULL,
  created_at datetime(6) NOT NULL,
  FOREIGN KEY (transaction_id) REFERENCES snapshot_ledger_transactions(id),
  FOREIGN KEY (account_id) REFERENCES snapshot_ledger_accounts(id),
  CHECK (direction IN ('DEBIT', 'CREDIT')),
  CHECK (amount_high > 0 OR amount_low > 0),
  CHECK (token_decimals BETWEEN 0 AND 36)
) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin;

DELIMITER //
CREATE TRIGGER snapshot_account_no_update BEFORE UPDATE ON snapshot_ledger_accounts FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot ledger history is immutable.'//
CREATE TRIGGER snapshot_account_no_delete BEFORE DELETE ON snapshot_ledger_accounts FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot ledger history is immutable.'//
CREATE TRIGGER snapshot_transaction_no_update BEFORE UPDATE ON snapshot_ledger_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot ledger history is immutable.'//
CREATE TRIGGER snapshot_transaction_no_delete BEFORE DELETE ON snapshot_ledger_transactions FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot ledger history is immutable.'//
CREATE TRIGGER snapshot_posting_no_update BEFORE UPDATE ON snapshot_ledger_postings FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot ledger history is immutable.'//
CREATE TRIGGER snapshot_posting_no_delete BEFORE DELETE ON snapshot_ledger_postings FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Snapshot ledger history is immutable.'//
DELIMITER ;

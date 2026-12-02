import { randomUUID } from "node:crypto";
import {
  postVerifiedDepositAction,
  recordManualAdjustmentAction,
  reverseManualAdjustmentAction,
} from "@app/admin/ledger-actions";
import { getAdminLedgerData } from "@/server/admin";
import {
  areFinancialLedgerWritesEnabled,
  getAdminDoubleEntryLedger,
  getAdminLedgerAccounts,
  getConfirmedDepositsPendingLedger,
  getLedgerReconciliation,
} from "@/server/ledger";
import { formatBaseUnits } from "@/lib/money";
import { requireFinancialAdmin } from "@/lib/access";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";

export const dynamic = "force-dynamic";

type AdminLedgerPageProps = {
  searchParams: Promise<{ notice?: string; error?: string; pendingPage?: string; transactionsPage?: string; entriesPage?: string; auditPage?: string }>;
};

const notices: Record<string, string> = {
  "deposit-posted": "Verified deposit was posted with a linked investment account and audit event.",
  "deposit-already-posted": "That deposit already has an idempotent ledger posting.",
  "adjustment-posted": "Manual adjustment was posted and audit logged.",
  "adjustment-duplicate": "That idempotency key has already been used; no duplicate was posted.",
  "adjustment-reversed": "Manual adjustment reversed with a balanced, immutable correction.",
  "reversal-duplicate": "That adjustment was already reversed; no duplicate was posted.",
};

const errors: Record<string, string> = {
  "invalid-deposit-posting": "Provide a valid deposit record, investment phase, and reason of at least 10 characters.",
  "ledger-writes-disabled": "Ledger writes are disabled. The request was not posted.",
  "deposit-not-verified": "Only deposits independently marked confirmed with complete evidence can be posted.",
  "deposit-phase-conflict": "This deposit was already posted under a different contribution phase. No new posting was created.",
  "contribution-out-of-range": "Crowdfunding contributions must be between 500 and 5,000 USDT. The deposit remains unposted for review.",
  "invalid-adjustment": "Provide two accounts, a positive integer base-unit amount, a reference, a reason, and a valid idempotency key.",
  "accounts-must-match": "Choose two distinct ledger accounts with the same token identity.",
  "invalid-reversal": "Select a manual adjustment and provide a reason of at least 10 characters.",
};

function amountLabel(amount: string, decimals: number, asset: string) {
  return `${formatBaseUnits(amount, decimals)} ${asset}`;
}

function safeAuditStatus(
  metadata: Record<string, string | number | boolean> | null,
) {
  return metadata && typeof metadata.status === "string"
    ? metadata.status
    : null;
}

export default async function AdminLedgerPage({
  searchParams,
}: AdminLedgerPageProps) {
  await requireFinancialAdmin();
  const params = await searchParams;
  const pages = {
    pendingPage: parsePage(params.pendingPage), transactionsPage: parsePage(params.transactionsPage),
    entriesPage: parsePage(params.entriesPage), auditPage: parsePage(params.auditPage),
  };
  const [
    ledgerData,
    transactionRows,
    accounts,
    pendingRows,
    reconciliation,
  ] = await Promise.all([
    getAdminLedgerData(pages.entriesPage, pages.auditPage),
    getAdminDoubleEntryLedger(undefined, pages.transactionsPage),
    getAdminLedgerAccounts(),
    getConfirmedDepositsPendingLedger(pages.pendingPage),
    getLedgerReconciliation(),
  ]);
  const pendingPage = pageResult(pendingRows), transactionPage = pageResult(transactionRows);
  const entryPage = pageResult(ledgerData.ledgerEntries), auditPage = pageResult(ledgerData.auditHistory);
  const pendingDeposits = pendingPage.items, transactions = transactionPage.items;
  const ledgerEntries = entryPage.items, auditHistory = auditPage.items;
  const writesEnabled = areFinancialLedgerWritesEnabled();

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Financial ledger & audit history</h1>
          <p>
            Canonical double-entry history is append-only. Corrections must be
            compensating transactions; no balance or history editing is exposed.
          </p>
        </div>
      </div>

      {params.notice && (
        <p aria-live="polite" className="notice notice-success">
          {notices[params.notice] ?? "The action was recorded."}
        </p>
      )}
      {params.error && (
        <p aria-live="polite" className="notice notice-error">
          {errors[params.error] ?? "The requested action could not be completed."}
        </p>
      )}

      <section aria-labelledby="reconciliation-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="reconciliation-title">Reconciliation</h2>
        </div>
        <div className="summary-grid">
          <article className="summary-card">
            <span>Transactions checked</span>
            <strong>{reconciliation.transactionsChecked}</strong>
          </article>
          <article className="summary-card">
            <span>Investment accounts checked</span>
            <strong>{reconciliation.investmentAccountsChecked}</strong>
          </article>
          <article className="summary-card">
            <span>Unbalanced transactions</span>
            <strong>{reconciliation.unbalancedTransactions.length}</strong>
          </article>
          <article className="summary-card">
            <span>Source mismatches</span>
            <strong>{reconciliation.sourceMismatches.length}</strong>
          </article>
        </div>
        {reconciliation.unbalancedTransactions.length > 0 ||
        reconciliation.sourceMismatches.length > 0 ||
        reconciliation.invalidInvestmentAccounts.length > 0 ? (
          <div className="notice notice-error" role="alert">
            Reconciliation found invalid entries. Do not process corrections by
            editing stored history; review evidence and create a traceable
            compensating event after investigation.
          </div>
        ) : (
          <p className="notice notice-success">
            No balance, deposit-source, or investment-principal mismatches found.
          </p>
        )}
      </section>

      <section aria-labelledby="verified-deposits-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <h2 id="verified-deposits-title">Confirmed deposits awaiting posting</h2>
            <p className="muted-note">
              This does not confirm deposits or independently verify blockchain data.
            </p>
          </div>
        </div>
        {!writesEnabled && (
          <p className="pending-rule-note">
            Posting requires an enabled ledger and an integrated verification provider. No real-money
            transaction processing is active.
          </p>
        )}
        {pendingDeposits.length === 0 ? (
          <div className="empty-state">
            <strong>No confirmed deposits are awaiting ledger posting</strong>
            <span>Pending and synthetic unverified records are not eligible.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Amount</th>
                  <th>Network / contract</th>
                  <th>Transaction</th>
                  <th>Investment account</th>
                </tr>
              </thead>
              <tbody>
                {pendingDeposits.map((deposit) => (
                  <tr key={deposit.id}>
                    <td>{deposit.userName}<br /><span className="muted-note">{deposit.email}</span></td>
                    <td>
                      {deposit.tokenDecimals === null
                        ? "Token decimals unavailable"
                        : amountLabel(
                            deposit.amountBaseUnits,
                            deposit.tokenDecimals,
                            deposit.assetCode,
                          )}
                    </td>
                    <td className="mono-cell">{deposit.network}<br />{deposit.tokenContract}</td>
                    <td className="mono-cell">{deposit.transactionHash}</td>
                    <td>
                      <form action={postVerifiedDepositAction} className="portal-form">
                        <input name="depositRecordId" type="hidden" value={deposit.id} />
                        <label>
                          Phase
                          <select disabled={!writesEnabled} name="phase" required>
                            <option value="FOUNDING">Founding</option>
                            <option value="CROWDFUNDING">Crowdfunding</option>
                          </select>
                        </label>
                        <label>
                          Reason (minimum 10 characters)
                          <input disabled={!writesEnabled} maxLength={500} minLength={10} name="reason" required />
                        </label>
                        <button className="small-button" disabled={!writesEnabled} type="submit">
                          Post verified event
                        </button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Pagination path="/admin/ledger" name="pendingPage" page={pages.pendingPage} pages={pages} hasNextPage={pendingPage.hasNextPage} label="verified-deposits-title" title="Pending deposits" />
      <section aria-labelledby="double-entry-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="double-entry-title">Canonical double-entry transactions</h2>
        </div>
        {transactions.length === 0 ? (
          <div className="empty-state">
            <strong>No canonical ledger transactions</strong>
            <span>No deposits, returns, or payouts have been invented.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date / event</th><th>Reason / source</th><th>Postings</th><th>Status</th><th>Correction</th></tr>
              </thead>
              <tbody>
                {transactions.map((transaction) => (
                  <tr key={transaction.id}>
                    <td>
                      {transaction.createdAt.toLocaleString()}
                      <br /><span className="muted-note">{transaction.eventType}</span>
                    </td>
                    <td>
                      {transaction.reason}
                      <br /><span className="muted-note">{transaction.sourceType ?? "—"}: {transaction.sourceId ?? "—"}</span>
                    </td>
                    <td>
                      {transaction.postings.map((posting) => (
                        <div className="ledger-posting-row" key={posting.id}>
                          <strong>{posting.direction}</strong>{" "}
                          {amountLabel(posting.amountBaseUnits, posting.tokenDecimals, posting.assetCode)}
                          {" · "}{posting.account?.label ?? "Unknown account"}
                          {posting.account?.ownerName ? ` · ${posting.account.ownerName}` : ""}
                        </div>
                      ))}
                    </td>
                    <td><span className="state-pill">{transaction.status}</span></td>
                    <td>
                      {transaction.eventType === "MANUAL_ADJUSTMENT" && (
                        <form action={reverseManualAdjustmentAction} className="review-form">
                          <input name="transactionId" type="hidden" value={transaction.id} />
                          <label>Reason <input disabled={!writesEnabled} name="reason" minLength={10} maxLength={500} required /></label>
                          <button className="small-button" disabled={!writesEnabled} type="submit">Reverse adjustment</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Pagination path="/admin/ledger" name="transactionsPage" page={pages.transactionsPage} pages={pages} hasNextPage={transactionPage.hasNextPage} label="double-entry-title" title="Ledger transactions" />
      <section aria-labelledby="manual-adjustment-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="manual-adjustment-title">Manual adjustment</h2>
        </div>
        <p className="pending-rule-note">
          This creates an immutable balanced event between two accounts; it does
          not edit a balance. Use only for reviewed, documented accounting
          corrections. Financial writes are {writesEnabled ? "enabled by local configuration" : "disabled"}.
        </p>
        <form action={recordManualAdjustmentAction} className="portal-form">
          <label>
            Debit account
            <select disabled={!writesEnabled || accounts.length < 2} name="debitAccountId" required>
              <option value="">Select an account</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.label} · {account.ownerName ?? "Platform"} · {account.assetCode} / {account.network}
                </option>
              ))}
            </select>
          </label>
          <label>
            Credit account
            <select disabled={!writesEnabled || accounts.length < 2} name="creditAccountId" required>
              <option value="">Select an account</option>
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.label} · {account.ownerName ?? "Platform"} · {account.assetCode} / {account.network}
                </option>
              ))}
            </select>
          </label>
          <label>
            Amount (integer token base units)
            <input disabled={!writesEnabled} inputMode="numeric" name="amountBaseUnits" pattern="[1-9][0-9]{0,77}" required />
          </label>
          <label>
            External reference
            <input disabled={!writesEnabled} maxLength={200} minLength={3} name="reference" required />
          </label>
          <label>
            Reason (minimum 10 characters)
            <input disabled={!writesEnabled} maxLength={500} minLength={10} name="reason" required />
          </label>
          <input name="idempotencyKey" type="hidden" value={randomUUID()} />
          <button className="button button-primary" disabled={!writesEnabled || accounts.length < 2} type="submit">
            Record adjustment
          </button>
        </form>
      </section>

      <section aria-labelledby="legacy-ledger-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="legacy-ledger-title">Legacy ledger records</h2>
        </div>
        {ledgerEntries.length === 0 ? (
          <div className="empty-state">
            <strong>No legacy ledger entries</strong>
            <span>The canonical double-entry ledger above is authoritative for new postings.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Member</th><th>Type</th><th>Amount</th><th>Status</th><th>Reference</th></tr>
              </thead>
              <tbody>
                {ledgerEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td>{entry.createdAt.toLocaleDateString()}</td>
                    <td>{entry.userName}<br /><span className="muted-note">{entry.email}</span></td>
                    <td>{entry.entryType}</td>
                    <td>{amountLabel(entry.amountBaseUnits, entry.tokenDecimals, entry.assetCode)}</td>
                    <td><span className="state-pill">{entry.status}</span></td>
                    <td className="mono-cell">
                      {entry.referenceType && entry.referenceId
                        ? `${entry.referenceType}: ${entry.referenceId}`
                        : entry.network ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Pagination path="/admin/ledger" name="entriesPage" page={pages.entriesPage} pages={pages} hasNextPage={entryPage.hasNextPage} label="legacy-ledger-title" title="Legacy ledger entries" />
      <section aria-labelledby="audit-history-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="audit-history-title">Audit history</h2>
        </div>
        {auditHistory.length === 0 ? (
          <div className="empty-state">
            <strong>No audit events</strong>
            <span>Financial and administrative events are retained here.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Date</th><th>Actor</th><th>Action</th><th>Target</th><th>Result</th></tr>
              </thead>
              <tbody>
                {auditHistory.map((event) => (
                  <tr key={event.id}>
                    <td>{event.createdAt.toLocaleString()}</td>
                    <td>
                      {event.actorName ?? (event.actorUserId ? "Deleted account" : "System")}
                      {event.actorEmail && <><br /><span className="muted-note">{event.actorEmail}</span></>}
                    </td>
                    <td>{event.action}</td>
                    <td className="mono-cell">{event.targetType}: {event.targetId}</td>
                    <td>{safeAuditStatus(event.metadata) ?? "Recorded"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <Pagination path="/admin/ledger" name="auditPage" page={pages.auditPage} pages={pages} hasNextPage={auditPage.hasNextPage} label="audit-history-title" title="Audit history" />
    </main>
  );
}

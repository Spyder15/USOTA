import { describe, expect, it } from "vitest";
import {
  assertBalancedPostings,
  reconcileLedgerRows,
  type LedgerPostingDraft,
} from "./ledger";

const debit: LedgerPostingDraft = {
  accountId: "custody",
  direction: "DEBIT",
  amountBaseUnits: "1250000",
  assetCode: "USDT",
  tokenDecimals: 6,
  network: "synthetic-network",
  tokenContract: "synthetic-token",
};

const credit: LedgerPostingDraft = {
  ...debit,
  accountId: "member",
  direction: "CREDIT",
};

describe("double-entry posting validation", () => {
  it("balances integer base units for one token identity", () => {
    const result = assertBalancedPostings([debit, credit]);
    expect(result.debitBaseUnits).toBe(1_250_000n);
    expect(result.creditBaseUnits).toBe(1_250_000n);
  });

  it("rejects unbalanced, zero, and cross-token postings", () => {
    expect(() =>
      assertBalancedPostings([debit, { ...credit, amountBaseUnits: "1" }]),
    ).toThrow(/not balanced/i);
    expect(() =>
      assertBalancedPostings([debit, { ...credit, network: "other-network" }]),
    ).toThrow(/same token identity/i);
    expect(() =>
      assertBalancedPostings([debit, { ...credit, amountBaseUnits: "0" }]),
    ).toThrow(/positive/i);
  });

  it("rejects floating-point amounts and missing chain identity", () => {
    expect(() =>
      assertBalancedPostings([
        { ...debit, amountBaseUnits: "1.25" },
        { ...credit, amountBaseUnits: "1.25" },
      ]),
    ).toThrow(/integer token base units/i);
    expect(() =>
      assertBalancedPostings([
        { ...debit, network: "" },
        { ...credit, network: "" },
      ]),
    ).toThrow(/valid network/i);
  });

  it("reconciles verified deposits to their immutable source and investment principal", () => {
    const result = reconcileLedgerRows({
      transactions: [{
        id: "ledger-transaction",
        idempotencyKey: "deposit-event",
        eventType: "VERIFIED_DEPOSIT",
        sourceType: "deposit_record",
        sourceId: "deposit-record",
      }],
      postings: [
        { ...debit, transactionId: "ledger-transaction" },
        { ...credit, transactionId: "ledger-transaction" },
      ],
      accounts: [
        { id: "custody", accountType: "ASSET", ownerUserId: null },
        { id: "member", accountType: "LIABILITY", ownerUserId: "member-id" },
      ],
      deposits: [{
        id: "deposit-record",
        userId: "member-id",
        amountBaseUnits: "1250000",
        assetCode: "USDT",
        tokenDecimals: 6,
        network: "synthetic-network",
        tokenContract: "synthetic-token",
        status: "CONFIRMED",
      }],
      simulatedRequests: [],
      simulatedEvents: [],
      investmentAccounts: [{
        id: "investment-account",
        sourceTransactionId: "ledger-transaction",
        userId: "member-id",
        principalBaseUnits: "1250000",
        assetCode: "USDT",
        tokenDecimals: 6,
        network: "synthetic-network",
        tokenContract: "synthetic-token",
        sourceType: "VERIFIED_DEPOSIT",
        sourceStatus: "POSTED",
        sourceRecordType: "deposit_record",
        sourceRecordId: "deposit-record",
      }],
    });

    expect(result.transactionsChecked).toBe(1);
    expect(result.investmentAccountsChecked).toBe(1);
    expect(result.unbalancedTransactions).toEqual([]);
    expect(result.sourceMismatches).toEqual([]);
    expect(result.invalidInvestmentAccounts).toEqual([]);
  });

  it("flags a balanced transaction whose source or investment amount differs", () => {
    const result = reconcileLedgerRows({
      transactions: [{
        id: "ledger-transaction",
        idempotencyKey: "deposit-event",
        eventType: "VERIFIED_DEPOSIT",
        sourceType: "deposit_record",
        sourceId: "deposit-record",
      }],
      postings: [
        { ...debit, amountBaseUnits: "900", transactionId: "ledger-transaction" },
        { ...credit, amountBaseUnits: "900", transactionId: "ledger-transaction" },
      ],
      accounts: [
        { id: "custody", accountType: "ASSET", ownerUserId: null },
        { id: "member", accountType: "LIABILITY", ownerUserId: "member-id" },
      ],
      deposits: [{
        id: "deposit-record",
        userId: "member-id",
        amountBaseUnits: "1000",
        assetCode: "USDT",
        tokenDecimals: 6,
        network: "synthetic-network",
        tokenContract: "synthetic-token",
        status: "CONFIRMED",
      }],
      simulatedRequests: [],
      simulatedEvents: [],
      investmentAccounts: [{
        id: "investment-account",
        sourceTransactionId: "ledger-transaction",
        userId: "member-id",
        principalBaseUnits: "900",
        assetCode: "USDT",
        tokenDecimals: 6,
        network: "synthetic-network",
        tokenContract: "synthetic-token",
        sourceType: "VERIFIED_DEPOSIT",
        sourceStatus: "POSTED",
        sourceRecordType: "deposit_record",
        sourceRecordId: "deposit-record",
      }],
    });

    expect(result.unbalancedTransactions).toEqual([]);
    expect(result.sourceMismatches).toHaveLength(1);
    expect(result.invalidInvestmentAccounts).toHaveLength(1);
  });

  it("reconciles exact reversal postings and detects balanced but incorrect corrections", () => {
    const transactions = [
      { id: "original", idempotencyKey: "original", eventType: "MANUAL_ADJUSTMENT", sourceType: "manual_adjustment", sourceId: "ref" },
      { id: "reversal", idempotencyKey: "reversal", eventType: "REVERSAL", sourceType: "ledger_transaction", sourceId: "original" },
    ];
    const original = [{ ...debit, transactionId: "original" }, { ...credit, transactionId: "original" }];
    const make = (amount: string) => reconcileLedgerRows({
      transactions,
      postings: [
        ...original,
        { ...debit, direction: "CREDIT", amountBaseUnits: amount, transactionId: "reversal" },
        { ...credit, direction: "DEBIT", amountBaseUnits: amount, transactionId: "reversal" },
      ],
      accounts: [], deposits: [], simulatedRequests: [], simulatedEvents: [], investmentAccounts: [],
    });
    expect(make("1250000").sourceMismatches).toEqual([]);
    const incorrect = make("1000000");
    expect(incorrect.unbalancedTransactions).toEqual([]);
    expect(incorrect.sourceMismatches).toHaveLength(1);
  });

  it("flags duplicated reversal postings even when the reversal remains balanced", () => {
    const transactions = [
      { id: "original", idempotencyKey: "original", eventType: "MANUAL_ADJUSTMENT", sourceType: "manual_adjustment", sourceId: "ref" },
      { id: "reversal", idempotencyKey: "reversal", eventType: "REVERSAL", sourceType: "ledger_transaction", sourceId: "original" },
    ];
    const reversalDebit = { ...credit, direction: "DEBIT" as const, transactionId: "reversal" };
    const reversalCredit = { ...debit, direction: "CREDIT" as const, transactionId: "reversal" };
    const result = reconcileLedgerRows({
      transactions,
      postings: [
        { ...debit, transactionId: "original" }, { ...credit, transactionId: "original" },
        reversalDebit, reversalCredit, reversalDebit, reversalCredit,
      ],
      accounts: [], deposits: [], simulatedRequests: [], simulatedEvents: [], investmentAccounts: [],
    });
    expect(result.unbalancedTransactions).toEqual([]);
    expect(result.sourceMismatches).toHaveLength(1);
    expect(result.sourceMismatches[0].transactionId).toBe("reversal");
  });
});

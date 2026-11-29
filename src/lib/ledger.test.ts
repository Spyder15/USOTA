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
});

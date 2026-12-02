export type LedgerPostingDraft = {
  accountId: string;
  direction: "DEBIT" | "CREDIT";
  amountBaseUnits: string;
  assetCode: string;
  tokenDecimals: number;
  network: string;
  tokenContract: string;
};

export type LedgerReconciliationInput = {
  transactions: {
    id: string;
    idempotencyKey: string;
    eventType: string;
    sourceType: string | null;
    sourceId: string | null;
  }[];
  postings: (LedgerPostingDraft & { transactionId: string })[];
  accounts: {
    id: string;
    accountType: string;
    ownerUserId: string | null;
  }[];
  deposits: {
    id: string;
    userId: string;
    amountBaseUnits: string;
    assetCode: string;
    tokenDecimals: number | null;
    network: string | null;
    tokenContract: string | null;
    status: string;
  }[];
  simulatedRequests: {
    id: string;
    userId: string;
    amountBaseUnits: string;
    assetCode: string;
    simulationDecimals: number;
    status: string;
    simulationOnly: boolean;
    ledgerTransactionId: string | null;
  }[];
  simulatedEvents: {
    depositRequestId: string;
    amountBaseUnits: string;
    assetCode: string;
    tokenDecimals: number;
    network: string;
    tokenContract: string;
    transactionHash: string;
    senderAddress: string;
    receiverAddress: string;
    signatureVerified: boolean;
    result: string;
  }[];
  investmentAccounts: {
    id: string;
    sourceTransactionId: string;
    userId: string;
    principalBaseUnits: string;
    assetCode: string;
    tokenDecimals: number;
    network: string;
    tokenContract: string;
    sourceType: string | null;
    sourceStatus: string | null;
    sourceRecordType: string | null;
    sourceRecordId: string | null;
  }[];
};

export function reconcileLedgerRows(input: LedgerReconciliationInput) {
  const postingsByTransaction = new Map<
    string,
    LedgerReconciliationInput["postings"]
  >();
  for (const posting of input.postings) {
    const rows = postingsByTransaction.get(posting.transactionId) ?? [];
    rows.push(posting);
    postingsByTransaction.set(posting.transactionId, rows);
  }
  const accountsById = new Map(input.accounts.map((account) => [account.id, account]));
  const depositsById = new Map(input.deposits.map((deposit) => [deposit.id, deposit]));
  const transactionsById = new Map(input.transactions.map((transaction) => [transaction.id, transaction]));

  const unbalancedTransactions = input.transactions.flatMap((transaction) => {
    const rows = postingsByTransaction.get(transaction.id) ?? [];
    try {
      assertBalancedPostings(rows);
      return [];
    } catch (error) {
      return [{
        transactionId: transaction.id,
        idempotencyKey: transaction.idempotencyKey,
        reason: error instanceof Error ? error.message : "Ledger validation failed.",
      }];
    }
  });

  const sourceMismatches = input.transactions.flatMap((transaction) => {
    if (transaction.eventType === "REVERSAL") {
      const original = transaction.sourceType === "ledger_transaction" && transaction.sourceId
        ? transactionsById.get(transaction.sourceId)
        : undefined;
      const key = (posting: LedgerPostingDraft, reverse: boolean) => JSON.stringify([
        posting.accountId,
        reverse ? (posting.direction === "DEBIT" ? "CREDIT" : "DEBIT") : posting.direction,
        posting.amountBaseUnits,
        posting.assetCode,
        posting.tokenDecimals,
        posting.network,
        posting.tokenContract,
      ]);
      const originalPostings = original ? postingsByTransaction.get(original.id) ?? [] : [];
      const reversalPostings = postingsByTransaction.get(transaction.id) ?? [];
      const expected = originalPostings.map((posting) => key(posting, true)).sort();
      const actual = reversalPostings.map((posting) => key(posting, false)).sort();
      if (original?.eventType !== "MANUAL_ADJUSTMENT" || expected.length < 2 ||
          expected.length !== actual.length || expected.some((value, index) => value !== actual[index])) {
        return [{
          transactionId: transaction.id,
          sourceId: transaction.sourceId,
          reason: "Reversal does not exactly invert a manual adjustment.",
        }];
      }
      return [];
    }
    if (transaction.eventType === "SIMULATED_DEPOSIT") {
      const request =
        transaction.sourceType === "simulated_deposit_request" && transaction.sourceId
          ? input.simulatedRequests.find(
              (candidate) => candidate.id === transaction.sourceId,
            )
          : undefined;
      const acceptedEvent = input.simulatedEvents.find(
        (candidate) =>
          candidate.depositRequestId === request?.id &&
          candidate.result === "ACCEPTED" &&
          candidate.signatureVerified,
      );
      const matchingCredits = (postingsByTransaction.get(transaction.id) ?? [])
        .filter((posting) => {
          const account = accountsById.get(posting.accountId);
          return (
            account?.accountType === "LIABILITY" &&
            account.ownerUserId === request?.userId &&
            posting.direction === "CREDIT" &&
            posting.amountBaseUnits === request?.amountBaseUnits &&
            posting.assetCode === request?.assetCode &&
            posting.tokenDecimals === request?.simulationDecimals &&
            posting.network === acceptedEvent?.network &&
            posting.tokenContract === acceptedEvent?.tokenContract
          );
        }).length;
      if (
        !request ||
        !request.simulationOnly ||
        request.status !== "VERIFIED" ||
        request.ledgerTransactionId !== transaction.id ||
        !acceptedEvent ||
        acceptedEvent.amountBaseUnits !== request.amountBaseUnits ||
        acceptedEvent.assetCode !== request.assetCode ||
        acceptedEvent.tokenDecimals !== request.simulationDecimals ||
        acceptedEvent.network !== "SIMULATION_ONLY" ||
        acceptedEvent.tokenContract !== "SYNTHETIC_USDT_NO_VALUE" ||
        !acceptedEvent.transactionHash.startsWith("SIMULATED-") ||
        acceptedEvent.senderAddress !== "SIMULATED_SENDER" ||
        acceptedEvent.receiverAddress !== "SIMULATED_RECEIVER" ||
        matchingCredits !== 1
      ) {
        return [{
          transactionId: transaction.id,
          sourceId: transaction.sourceId,
          reason: "Simulated ledger entry does not match an authenticated simulation request.",
        }];
      }
      return [];
    }
    if (transaction.eventType !== "VERIFIED_DEPOSIT") {
      return [];
    }
    const deposit =
      transaction.sourceType === "deposit_record" && transaction.sourceId
        ? depositsById.get(transaction.sourceId)
        : undefined;
    const memberCredits = (postingsByTransaction.get(transaction.id) ?? [])
      .filter((posting) => {
        const account = accountsById.get(posting.accountId);
        return (
          account?.accountType === "LIABILITY" &&
          account.ownerUserId === deposit?.userId &&
          posting.direction === "CREDIT" &&
          posting.amountBaseUnits === deposit?.amountBaseUnits &&
          posting.assetCode === deposit?.assetCode &&
          posting.tokenDecimals === deposit?.tokenDecimals &&
          posting.network === deposit?.network &&
          posting.tokenContract === deposit?.tokenContract
        );
      }).length;
    if (!deposit || deposit.status !== "CONFIRMED" || memberCredits !== 1) {
      return [{
        transactionId: transaction.id,
        sourceId: transaction.sourceId,
        reason: "Verified deposit source or member credit does not match.",
      }];
    }
    return [];
  });

  const invalidInvestmentAccounts = input.investmentAccounts.filter((account) => {
    const deposit =
      account.sourceRecordType === "deposit_record" && account.sourceRecordId
        ? depositsById.get(account.sourceRecordId)
        : undefined;
    const creditedPrincipal = (
      postingsByTransaction.get(account.sourceTransactionId) ?? []
    )
      .filter((posting) => {
        const ledgerAccount = accountsById.get(posting.accountId);
        return (
          ledgerAccount?.ownerUserId === account.userId &&
          ledgerAccount.accountType === "LIABILITY" &&
          posting.direction === "CREDIT" &&
          posting.assetCode === account.assetCode &&
          posting.tokenDecimals === account.tokenDecimals &&
          posting.network === account.network &&
          posting.tokenContract === account.tokenContract
        );
      })
      .reduce((total, posting) => total + BigInt(posting.amountBaseUnits), 0n);
    return (
      account.sourceType !== "VERIFIED_DEPOSIT" ||
      account.sourceStatus !== "POSTED" ||
      !deposit ||
      deposit.status !== "CONFIRMED" ||
      deposit.userId !== account.userId ||
      deposit.amountBaseUnits !== account.principalBaseUnits ||
      deposit.assetCode !== account.assetCode ||
      deposit.tokenDecimals !== account.tokenDecimals ||
      deposit.network !== account.network ||
      deposit.tokenContract !== account.tokenContract ||
      creditedPrincipal !== BigInt(account.principalBaseUnits) ||
      !account.network ||
      !account.tokenContract
    );
  });

  return {
    transactionsChecked: input.transactions.length,
    investmentAccountsChecked: input.investmentAccounts.length,
    unbalancedTransactions,
    sourceMismatches,
    invalidInvestmentAccounts,
  };
}

export function assertBalancedPostings(postings: LedgerPostingDraft[]) {
  if (postings.length < 2) {
    throw new Error("A ledger transaction requires at least two postings.");
  }

  const first = postings[0];
  if (!first) {
    throw new Error("A ledger transaction requires postings.");
  }
  const identity = [
    first.assetCode,
    first.tokenDecimals,
    first.network,
    first.tokenContract,
  ].join(":");
  let debits = 0n;
  let credits = 0n;

  for (const posting of postings) {
    if (
      posting.assetCode !== first.assetCode ||
      posting.tokenDecimals !== first.tokenDecimals ||
      posting.network !== first.network ||
      posting.tokenContract !== first.tokenContract
    ) {
      throw new Error("All postings must use the same token identity.");
    }
    if (
      !Number.isInteger(posting.tokenDecimals) ||
      posting.tokenDecimals < 0 ||
      posting.tokenDecimals > 36 ||
      !posting.network.trim() ||
      !posting.tokenContract.trim()
    ) {
      throw new Error("A valid network and token identity are required.");
    }

    let amount: bigint;
    try {
      amount = BigInt(posting.amountBaseUnits);
    } catch {
      throw new Error("Posting amounts must be integer token base units.");
    }
    if (amount <= 0n) {
      throw new Error("Posting amounts must be positive.");
    }
    if (posting.direction === "DEBIT") {
      debits += amount;
    } else {
      credits += amount;
    }
  }

  if (debits !== credits) {
    throw new Error("Ledger postings are not balanced.");
  }

  return {
    assetCode: first.assetCode,
    tokenDecimals: first.tokenDecimals,
    network: first.network,
    tokenContract: first.tokenContract,
    debitBaseUnits: debits,
    creditBaseUnits: credits,
    tokenIdentity: identity,
  };
}

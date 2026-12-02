import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb, type AppDatabase } from "@/db";
import { depositRecords, investmentAccounts, ledgerTransactions, users } from "@/db/schema";
import { simulateProposedDirectReferralIncome } from "@/lib/referral-rule-simulation";
import { PAGE_SIZE, pageOffset } from "@/lib/pagination";

export async function getPendingReferralAssessments(db: AppDatabase = getDb(), page = 1) {
  const sponsor = alias(users, "referral_sponsor");
  const rows = await db.select({
    investmentId: investmentAccounts.id,
    ledgerTransactionId: ledgerTransactions.id,
    depositRecordId: depositRecords.id,
    transactionHash: depositRecords.transactionHash,
    contributorId: users.id,
    contributorName: users.name,
    sponsorId: users.referredById,
    sponsorName: sponsor.name,
    phase: investmentAccounts.phase,
    principalBaseUnits: investmentAccounts.principalBaseUnits,
    assetCode: investmentAccounts.assetCode,
    tokenDecimals: investmentAccounts.tokenDecimals,
    network: investmentAccounts.network,
    tokenContract: investmentAccounts.tokenContract,
    createdAt: investmentAccounts.createdAt,
  }).from(investmentAccounts)
    .innerJoin(ledgerTransactions, eq(ledgerTransactions.id, investmentAccounts.sourceTransactionId))
    .innerJoin(depositRecords, eq(depositRecords.id, ledgerTransactions.sourceId))
    .innerJoin(users, eq(users.id, investmentAccounts.userId))
    .leftJoin(sponsor, eq(sponsor.id, users.referredById))
    .where(and(
      eq(ledgerTransactions.eventType, "VERIFIED_DEPOSIT"),
      eq(ledgerTransactions.status, "POSTED"),
      eq(ledgerTransactions.sourceType, "deposit_record"),
      eq(depositRecords.status, "CONFIRMED"),
      eq(depositRecords.userId, users.id),
    ))
    .orderBy(desc(investmentAccounts.createdAt), desc(investmentAccounts.id))
    .limit(PAGE_SIZE + 1).offset(pageOffset(page));

  return rows.map((row) => ({
    ...row,
    estimate: row.sponsorId && row.sponsorName && row.sponsorId !== row.contributorId
      ? simulateProposedDirectReferralIncome({ assumedEligibleDepositBaseUnits: BigInt(row.principalBaseUnits) })
      : null,
  }));
}

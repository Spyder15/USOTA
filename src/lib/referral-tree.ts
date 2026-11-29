export type ReferralAccount = {
  id: string;
  name: string;
  email: string;
  referralCode: string;
  referredById: string | null;
  createdAt: Date;
};

export type ReferralRelationship = ReferralAccount & {
  depth: number;
  sponsorName: string | null;
  sponsorEmail: string | null;
  relationshipState: "ROOT" | "LINKED" | "SPONSOR_OUTSIDE_RESULT" | "CYCLE";
};

export function buildReferralTree(
  accounts: ReferralAccount[],
): ReferralRelationship[] {
  const accountsById = new Map(accounts.map((account) => [account.id, account]));

  return accounts
    .map((account) => {
      if (!account.referredById) {
        return {
          ...account,
          depth: 0,
          sponsorName: null,
          sponsorEmail: null,
          relationshipState: "ROOT" as const,
        };
      }

      const visited = new Set([account.id]);
      let current: ReferralAccount | undefined = account;
      let depth = 0;

      while (current?.referredById) {
        if (visited.has(current.referredById)) {
          return {
            ...account,
            depth,
            sponsorName: accountsById.get(account.referredById)?.name ?? null,
            sponsorEmail:
              accountsById.get(account.referredById)?.email ?? null,
            relationshipState: "CYCLE" as const,
          };
        }

        visited.add(current.referredById);
        const sponsor = accountsById.get(current.referredById);
        if (!sponsor) {
          return {
            ...account,
            depth,
            sponsorName: null,
            sponsorEmail: null,
            relationshipState: "SPONSOR_OUTSIDE_RESULT" as const,
          };
        }

        depth += 1;
        current = sponsor;
      }

      const sponsor = accountsById.get(account.referredById);
      return {
        ...account,
        depth,
        sponsorName: sponsor?.name ?? null,
        sponsorEmail: sponsor?.email ?? null,
        relationshipState: "LINKED" as const,
      };
    })
    .sort(
      (left, right) =>
        left.depth - right.depth ||
        left.createdAt.getTime() - right.createdAt.getTime(),
    );
}

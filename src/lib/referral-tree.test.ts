import { describe, expect, it } from "vitest";
import { buildReferralTree, type ReferralAccount } from "./referral-tree";

function account(
  id: string,
  referredById: string | null,
  createdAt = new Date("2026-01-01T00:00:00.000Z"),
): ReferralAccount {
  return {
    id,
    name: `Member ${id}`,
    email: `${id}@usota.test`,
    referralCode: `CODE${id}`,
    referredById,
    createdAt,
  };
}

describe("buildReferralTree", () => {
  it("orders sponsor relationships by depth without assigning binary legs", () => {
    const tree = buildReferralTree([
      account("grandchild", "child", new Date("2026-01-03T00:00:00.000Z")),
      account("child", "root", new Date("2026-01-02T00:00:00.000Z")),
      account("root", null),
    ]);

    expect(
      tree.map(({ id, depth, sponsorName, relationshipState }) => ({
        id,
        depth,
        sponsorName,
        relationshipState,
      })),
    ).toEqual([
      {
        id: "root",
        depth: 0,
        sponsorName: null,
        relationshipState: "ROOT",
      },
      {
        id: "child",
        depth: 1,
        sponsorName: "Member root",
        relationshipState: "LINKED",
      },
      {
        id: "grandchild",
        depth: 2,
        sponsorName: "Member child",
        relationshipState: "LINKED",
      },
    ]);
  });

  it("reports missing sponsors and cycles instead of looping", () => {
    const tree = buildReferralTree([
      account("orphan", "outside"),
      account("cycle-a", "cycle-b"),
      account("cycle-b", "cycle-a"),
    ]);

    expect(tree.find((entry) => entry.id === "orphan")?.relationshipState).toBe(
      "SPONSOR_OUTSIDE_RESULT",
    );
    expect(tree.filter((entry) => entry.relationshipState === "CYCLE")).toHaveLength(
      2,
    );
  });
});

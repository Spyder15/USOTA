import assert from "node:assert/strict";
import { test } from "node:test";
import { APPROVED_COMMIT } from "./staging-release-check.mjs";
import { ENVIRONMENTS, validateApprovals, validateCandidateCI, validateEnvironments } from "./staging-approval-gate.mjs";

function environment(name, id) {
  return {
    name,
    id: id + 100,
    protection_rules: [{
      type: "required_reviewers",
      prevent_self_review: true,
      reviewers: [{ type: "User", reviewer: { id } }],
    }],
  };
}

const environments = ENVIRONMENTS.map(({ name }, index) => environment(name, index + 1));
const reviews = ENVIRONMENTS.map(({ name, marker }, index) => ({
  state: "approved",
  comment: `${marker} ${APPROVED_COMMIT}`,
  environments: [{ name, id: index + 101 }],
  user: { id: index + 1 },
}));

test("requires successful CI for the pinned candidate", () => {
  const ci = {
    id: 46488763541,
    path: ".github/workflows/ci.yml",
    head_sha: APPROVED_COMMIT,
    head_branch: "main",
    head_repository: { full_name: "Spyder15/USOTA" },
    event: "push",
    status: "completed",
    conclusion: "success",
  };
  assert.doesNotThrow(() => validateCandidateCI(ci));
  for (const [key, value] of Object.entries({
    id: 1, path: ".github/workflows/other.yml", head_sha: "other", head_branch: "other",
    head_repository: { full_name: "other/repo" }, event: "pull_request",
    status: "in_progress", conclusion: "failure",
  })) {
    assert.throws(() => validateCandidateCI({ ...ci, [key]: value }));
  }
});

test("requires existing protected environments and independent individual reviewers", () => {
  assert.equal(validateEnvironments(environments).size, 3);
  assert.throws(() => validateEnvironments([]));
  assert.throws(() => validateEnvironments([environment(ENVIRONMENTS[0].name, 1),
    environment(ENVIRONMENTS[1].name, 1), environments[2]]));
  const unprotected = environments.map((item) => structuredClone(item));
  unprotected[0].protection_rules[0].prevent_self_review = false;
  assert.throws(() => validateEnvironments(unprotected));
  unprotected[0].protection_rules[0].reviewers[0].type = "Team";
  unprotected[0].protection_rules[0].prevent_self_review = true;
  assert.throws(() => validateEnvironments(unprotected));
});

test("requires actual per-run approvals for the exact commit and authorized users", () => {
  assert.doesNotThrow(() => validateApprovals(environments, reviews));
  assert.throws(() => validateApprovals(environments, reviews.slice(0, 2)));
  assert.throws(() => validateApprovals(environments, reviews.map((review, index) =>
    index === 1 ? { ...review, user: { id: 1 } } : review)));
  assert.throws(() => validateApprovals(environments, reviews.map((review, index) =>
    index === 0 ? { ...review, comment: "approved" } : review)));
  assert.throws(() => validateApprovals(environments, reviews.map((review, index) =>
    index === 2 ? { ...review, state: "rejected" } : review)));
  assert.throws(() => validateApprovals(environments, [...reviews, { ...reviews[0], state: "rejected" }]));
  assert.throws(() => validateApprovals(environments, reviews.map((review, index) =>
    index === 0 ? { ...review, environments: [{ name: ENVIRONMENTS[0].name, id: 999 }] } : review)));
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { APPROVED_COMMIT, STAGING_PROJECT } from "./staging-release-check.mjs";
import { deploymentRequest, release, requireImplementedSmoke } from "./staging-release.mjs";

const ready = {
  id: "dpl_new", projectId: STAGING_PROJECT, target: null, readyState: "READY",
  url: "usota-secstage-dec61491a47a-test-spyder15s-projects.vercel.app",
  meta: { githubCommitSha: APPROVED_COMMIT },
  gitSource: { type: "github", org: "Spyder15", repo: "USOTA", sha: APPROVED_COMMIT },
};

function harness(overrides = {}) {
  const calls = { approvals: 0, deploy: 0, poll: 0, smoke: 0, reports: [] };
  const adapters = {
    verifyApprovals: async () => { calls.approvals++; },
    ensureSmokeReady: async () => {},
    getProject: async () => ({
      id: STAGING_PROJECT, name: "usota-secstage-dec61491a47a", accountId: "team_eryI4ER6MwpYyK1JdPZzVLB7",
      ssoProtection: { deploymentType: "all_except_custom_domains" },
      link: { type: "github", org: "Spyder15", repo: "USOTA" },
    }),
    getExisting: async () => ({ id: "dpl_existing", projectId: STAGING_PROJECT, target: null }),
    deploy: async () => { calls.deploy++; return { id: ready.id }; },
    getDeployment: async () => { calls.poll++; return ready; },
    wait: async () => {},
    smoke: async () => { calls.smoke++; },
    report: async (result) => { calls.reports.push({ ...result }); },
    ...overrides,
  };
  return { calls, adapters };
}

test("pins the deployment request to the candidate and staging project", () => {
  const body = deploymentRequest();
  assert.equal(body.project, STAGING_PROJECT);
  assert.equal(body.gitSource.sha, APPROVED_COMMIT);
  assert.equal(body.gitSource.ref, APPROVED_COMMIT);
  assert.equal(body.target, undefined);
  assert.equal(body.deploymentId, undefined);
});

test("never deploys without approvals or when the target is not staging", async () => {
  for (const overrides of [
    { verifyApprovals: async () => { throw new Error("unapproved"); } },
    { ensureSmokeReady: async () => { throw new Error("smoke unavailable"); } },
    { getProject: async () => ({ id: "production", name: "usota" }) },
    { getProject: async () => ({ id: STAGING_PROJECT, name: "usota-secstage-dec61491a47a", accountId: "production" }) },
    { getProject: async () => ({
      id: STAGING_PROJECT, name: "usota-secstage-dec61491a47a", accountId: "team_eryI4ER6MwpYyK1JdPZzVLB7",
      ssoProtection: { deploymentType: "all_except_custom_domains" },
    }) },
    { getProject: async () => ({
      id: STAGING_PROJECT, name: "usota-secstage-dec61491a47a", accountId: "team_eryI4ER6MwpYyK1JdPZzVLB7",
      link: { type: "github", org: "Spyder15", repo: "USOTA" },
    }) },
    { getExisting: async () => ({ id: "dpl_other", projectId: STAGING_PROJECT, target: "production" }) },
  ]) {
    const { calls, adapters } = harness(overrides);
    await assert.rejects(release(adapters));
    assert.equal(calls.deploy, 0);
    assert.equal(calls.reports.at(-1).deploymentId, "NOT ATTEMPTED");
  }
});

test("the real workflow stops before deployment while functional smoke is incomplete", async () => {
  const { calls, adapters } = harness({ ensureSmokeReady: requireImplementedSmoke });
  await assert.rejects(release(adapters), /not implemented/);
  assert.equal(calls.deploy, 0);
  assert.equal(calls.reports.at(-1).phase, "Smoke readiness");
});

test("rechecks approvals immediately before deploying", async () => {
  let checks = 0;
  const { calls, adapters } = harness({
    verifyApprovals: async () => { if (++checks === 2) throw new Error("approval revoked"); },
  });
  await assert.rejects(release(adapters));
  assert.equal(checks, 2);
  assert.equal(calls.deploy, 0);
});

test("polls the newly created deployment and never reports incomplete smoke as success", async () => {
  const { calls, adapters } = harness();
  await assert.rejects(release(adapters), /not implemented/);
  assert.equal(calls.approvals, 2);
  assert.equal(calls.deploy, 1);
  assert.equal(calls.poll, 1);
  assert.equal(calls.smoke, 1);
  assert.equal(calls.reports.at(-1).deploymentId, "dpl_new");
  assert.equal(calls.reports.at(-1).status, "INCOMPLETE");
  assert.equal(calls.reports.at(-1).cleanup, "No test data created");
});

test("does not redeploy after an ambiguous request or failed polling", async () => {
  let requests = 0;
  const ambiguous = harness({ deploy: async () => { requests++; throw new Error("private diagnostic"); } });
  await assert.rejects(release(ambiguous.adapters));
  assert.equal(requests, 1);
  assert.equal(ambiguous.calls.reports.at(-1).deploymentId, "REQUESTED - OUTCOME UNKNOWN");
  let polls = 0;
  const failing = harness({ getDeployment: async () => { polls++; throw new Error("private diagnostic"); } });
  await assert.rejects(release(failing.adapters));
  assert.equal(polls, 8);
  assert.equal(failing.calls.deploy, 1);
  assert.equal(failing.calls.smoke, 0);
  assert.equal(failing.calls.reports.at(-1).deploymentId, "dpl_new");
});

test("rejects wrong deployment provenance and records smoke failure", async () => {
  for (const changed of [
    { projectId: "production" },
    { target: "production" },
    { url: "usota.vercel.app" },
    { meta: { githubCommitSha: "wrong" } },
    { gitSource: { ...ready.gitSource, sha: "wrong" } },
  ]) {
    const { calls, adapters } = harness({ getDeployment: async () => ({ ...ready, ...changed }) });
    await assert.rejects(release(adapters));
    assert.equal(calls.smoke, 0);
  }
  const failing = harness({ smoke: async () => { throw new Error("private diagnostic"); } });
  await assert.rejects(release(failing.adapters));
  assert.equal(failing.calls.reports.at(-1).smoke, "FAILED");
  assert.equal(failing.calls.reports.at(-1).status, "BLOCKED");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APPROVED_COMMIT,
  inspectDeployment,
  pollDeployment,
  STAGING_PROJECT,
} from "./staging-release-check.mjs";

const id = "dpl_123";
const ready = {
  id,
  projectId: STAGING_PROJECT,
  target: null,
  readyState: "READY",
  meta: { gitCommitSha: APPROVED_COMMIT },
  url: "usota-secstage-dec61491a47a-test-spyder15s-projects.vercel.app",
};

test("rejects production, wrong commit and untrusted deployment URLs", () => {
  assert.equal(inspectDeployment(ready, id), "ready");
  assert.throws(() => inspectDeployment({ ...ready, projectId: "production" }, id));
  assert.throws(() => inspectDeployment({ ...ready, target: "production" }, id));
  assert.throws(() => inspectDeployment({ ...ready, meta: { gitCommitSha: "wrong" } }, id));
  assert.throws(() => inspectDeployment({ ...ready, url: "usota.vercel.app" }, id));
  assert.throws(() => inspectDeployment({ ...ready, url: "usota-secstage-dec61491a47a-test-spyder15s-projects.vercel.app.evil.example" }, id));
});

test("polls pending deployments and resumes safely using the same ID", async () => {
  let calls = 0;
  let waits = 0;
  const get = async () => {
    calls++;
    return calls < 3 ? { ...ready, readyState: "BUILDING" } : ready;
  };
  await assert.rejects(pollDeployment(id, get, async () => { waits++; }, 2), /polling limit/);
  assert.equal(calls, 2);
  assert.equal(waits, 1);
  assert.equal(await pollDeployment(id, get, async () => {}, 1), ready);
});

test("bounds transient failures and never retries invalid or failed deployments", async () => {
  let calls = 0;
  const unavailable = async () => { calls++; throw new Error("private diagnostic"); };
  await assert.rejects(pollDeployment(id, unavailable, async () => {}, 3), /metadata unavailable/);
  assert.equal(calls, 3);
  calls = 0;
  await assert.rejects(pollDeployment(id, async () => { calls++; return { ...ready, readyState: "ERROR" }; }, async () => {}, 3));
  assert.equal(calls, 1);
  await assert.rejects(pollDeployment("../production", unavailable, async () => {}, 3), /Invalid deployment ID/);
  assert.equal(calls, 1);
});

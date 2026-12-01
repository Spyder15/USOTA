import { execFile } from "node:child_process";
import { appendFile } from "node:fs/promises";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import {
  APPROVED_COMMIT, inspectDeployment, pollDeployment, STAGING_PROJECT,
  stagingDeploymentOrigin, validateDeploymentId,
} from "./staging-release-check.mjs";
import { runSsoSmoke } from "./staging-sso-smoke.mjs";

const execute = promisify(execFile);
const team = "team_eryI4ER6MwpYyK1JdPZzVLB7";
const projectName = "usota-secstage-dec61491a47a";

export function deploymentRequest() {
  return {
    name: projectName,
    project: STAGING_PROJECT,
    gitSource: { type: "github", org: "Spyder15", repo: "USOTA", ref: APPROVED_COMMIT, sha: APPROVED_COMMIT },
  };
}

export function requireImplementedSmoke() {
  throw new Error("Functional smoke tests and scoped synthetic cleanup are not implemented.");
}

export async function release({ verifyApprovals, ensureSmokeReady, getProject, getExisting, deploy, getDeployment, wait, smoke, report, onCreated = () => {} }) {
  const result = { deploymentId: "NOT ATTEMPTED", url: null, smoke: "NOT RUN", cleanup: "No test data created", status: "BLOCKED", phase: "Approvals" };
  try {
    await verifyApprovals();
    result.phase = "Smoke readiness";
    await ensureSmokeReady();
    result.phase = "Target verification";
    const project = await getProject();
    if (project.id !== STAGING_PROJECT || project.name !== projectName || project.accountId !== team) {
      throw new Error("Staging project identity mismatch.");
    }
    if (!["all", "preview", "prod_deployment_urls_and_all_previews", "all_except_custom_domains"]
      .includes(project.ssoProtection?.deploymentType)) {
      throw new Error("Staging Preview SSO protection was not verified.");
    }
    if (project.link?.type !== "github" || project.link.org !== "Spyder15" || project.link.repo !== "USOTA") {
      throw new Error("The staging project is not connected to the approved GitHub repository.");
    }
    const existing = await getExisting();
    validateDeploymentId(existing.id);
    if (existing.projectId !== STAGING_PROJECT ||
        (existing.target !== null && existing.target !== "preview")) {
      throw new Error("An existing staging Preview was not verified.");
    }
    await verifyApprovals();
    result.phase = "Deployment request; do not retry without checking Vercel";
    result.deploymentId = "REQUESTED - OUTCOME UNKNOWN";
    const created = await deploy();
    validateDeploymentId(created.id);
    result.deploymentId = created.id;
    onCreated(created.id);
    result.phase = "Deployment polling";
    await report(result);
    const deployment = await pollDeployment(created.id, getDeployment, wait);
    inspectDeployment(deployment, created.id);
    result.phase = "Deployment provenance verification";
    if (deployment.gitSource?.type !== "github" ||
        deployment.gitSource?.org !== "Spyder15" || deployment.gitSource?.repo !== "USOTA" ||
        deployment.gitSource?.sha !== APPROVED_COMMIT) {
      throw new Error("Vercel Git source attribution was not verified.");
    }
    result.url = stagingDeploymentOrigin(deployment.url);
    result.phase = "Interactive SSO smoke";
    result.smoke = "FAILED";
    await smoke(result.url);
    result.smoke = "CSP and anonymous route passed; functional smoke NOT RUN";
    result.status = "INCOMPLETE";
    result.phase = "Functional smoke";
    throw new Error("Registration, sessions, MFA and migration-state smoke are not implemented.");
  } finally {
    await report(result);
  }
}

function vercel(token) {
  return async (path, body) => {
    const response = await fetch(`https://api.vercel.com${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error("Staging Vercel API request failed.");
    return response.json();
  };
}

async function main() {
  if (process.env.GITHUB_ACTIONS !== "true" || !process.env.GITHUB_TOKEN ||
      !process.env.VERCEL_TOKEN || !process.env.GITHUB_STEP_SUMMARY) {
    throw new Error("The protected GitHub release job is required.");
  }
  const api = vercel(process.env.VERCEL_TOKEN);
  delete process.env.VERCEL_TOKEN;
  const getDeployment = (id) => {
    validateDeploymentId(id);
    return api(`/v13/deployments/${id}?teamId=${team}&withGitRepoInfo=true`);
  };
  await release({
    verifyApprovals: async () => {
      await execute(process.execPath, ["scripts/staging-approval-gate.mjs", "verify"], { timeout: 60_000 });
    },
    ensureSmokeReady: requireImplementedSmoke,
    getProject: () => api(`/v9/projects/${STAGING_PROJECT}?teamId=${team}`),
    getExisting: async () => {
      const list = await api(`/v6/deployments?projectId=${STAGING_PROJECT}&teamId=${team}&limit=1`);
      const id = list.deployments?.[0]?.uid;
      validateDeploymentId(id);
      return getDeployment(id);
    },
    deploy: () => api(`/v13/deployments?teamId=${team}`, deploymentRequest()),
    getDeployment,
    onCreated: (id) => console.log(`Created staging deployment: ${id}`),
    wait: () => new Promise((resolve) => setTimeout(resolve, 30_000)),
    smoke: async (origin) => {
      delete process.env.GITHUB_TOKEN;
      await runSsoSmoke(origin, async (context) => {
        const control = await context.newPage();
        await control.setContent('<button onclick="this.dataset.done = \'yes\'">Continue after completing staging SSO</button>');
        await control.bringToFront();
        console.log("Complete staging SSO in the other browser tab, then press Continue.");
        await control.waitForFunction("document.querySelector('button').dataset.done === 'yes'", null, { timeout: 600_000 });
        await control.close();
      });
    },
    report: async (result) => {
      const lines = [
        "## Staging release",
        `Commit: ${APPROVED_COMMIT}`,
        `Deployment: ${result.deploymentId}`,
        `URL: ${result.url ?? "NOT VERIFIED"}`,
        `SSO smoke: ${result.smoke}`,
        `Cleanup: ${result.cleanup}`,
        `Phase: ${result.phase}`,
        `Result: ${result.status}`,
      ];
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Staging release stopped. No deployment request is retried automatically.");
    process.exitCode = 1;
  });
}

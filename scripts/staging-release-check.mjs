import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";

export const STAGING_PROJECT = "prj_rdLCxnXJekHfgErXlnNAWHy9CNLq";
export const APPROVED_COMMIT = "e650ab832793e5d409561a5a5507d9098e3ecf14";
const execute = promisify(execFile);
const pendingStates = new Set(["QUEUED", "BUILDING", "INITIALIZING"]);

export function validateDeploymentId(id) {
  if (!/^dpl_[A-Za-z0-9]+$/.test(id)) throw new Error("Invalid deployment ID.");
}

export function stagingDeploymentOrigin(hostname) {
  const url = new URL(`https://${hostname}`);
  if (
    url.protocol !== "https:" ||
    !url.hostname.startsWith("usota-secstage-dec61491a47a-") ||
    !url.hostname.endsWith("-spyder15s-projects.vercel.app") ||
    url.username || url.password || url.port || url.pathname !== "/" || url.search || url.hash
  ) {
    throw new Error("Deployment URL is not the designated staging project.");
  }
  return url.origin;
}

export function inspectDeployment(deployment, id) {
  if (deployment.id !== id || deployment.projectId !== STAGING_PROJECT) {
    throw new Error("Deployment does not belong to the staging project.");
  }
  if (deployment.target !== null && deployment.target !== "preview") {
    throw new Error("Deployment is not a staging Preview.");
  }
  if (pendingStates.has(deployment.readyState)) return "pending";
  if (deployment.readyState !== "READY") throw new Error("Deployment failed or has an unknown state.");
  const commit = deployment.meta?.githubCommitSha ?? deployment.meta?.gitCommitSha;
  if (commit !== APPROVED_COMMIT) throw new Error("Deployment metadata does not match the approved commit.");
  stagingDeploymentOrigin(deployment.url);
  return "ready";
}

export async function pollDeployment(id, getDeployment, wait, attempts = 8) {
  validateDeploymentId(id);
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 8) {
    throw new Error("Invalid polling limit.");
  }
  for (let attempt = 0; attempt < attempts; attempt++) {
    let deployment;
    try {
      deployment = await getDeployment(id);
    } catch {
      if (attempt === attempts - 1) throw new Error("Deployment metadata unavailable.");
      await wait();
      continue;
    }
    if (inspectDeployment(deployment, id) === "ready") return deployment;
    if (attempt < attempts - 1) await wait();
  }
  throw new Error("Deployment did not become ready within the polling limit.");
}

async function getDeployment(id) {
  const { stdout } = await execute(
    "npx",
    ["--no-install", "vercel", "api", `/v13/deployments/${id}`, "--scope", "spyder15s-projects"],
    { timeout: 15_000, maxBuffer: 1_000_000 },
  );
  return JSON.parse(stdout);
}

async function main() {
  const [id, ...rest] = process.argv.slice(2);
  if (!id || rest.length) throw new Error("Provide exactly one staging deployment ID.");
  await pollDeployment(id, getDeployment, () => new Promise((resolve) => setTimeout(resolve, 5_000)));
  console.log("Staging Preview is ready and its metadata reports the approved commit.");
  console.log("CLI metadata is not artifact provenance; isolation and approvals remain required.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Staging release check failed: ${error.message}`);
    process.exitCode = 1;
  });
}

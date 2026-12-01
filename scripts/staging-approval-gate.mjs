import { pathToFileURL } from "node:url";
import { APPROVED_COMMIT } from "./staging-release-check.mjs";

export const ENVIRONMENTS = [
  { name: "usota-staging-isolation", marker: "USOTA-STAGING-ISOLATION effective-preview database TLS secrets migration side-effects and production-access controls independently verified PASS" },
  { name: "usota-staging-monitor", marker: "USOTA-STAGING-MONITOR independent monitoring and immediate revocation accepted PASS" },
  { name: "usota-staging-release", marker: "USOTA-STAGING-RELEASE staging Preview synthetic smoke and scoped cleanup approved PASS" },
];

export function validateCandidateCI(run) {
  if (run.id !== 46488763541 || run.path !== ".github/workflows/ci.yml" ||
      run.head_sha !== APPROVED_COMMIT || run.head_branch !== "main" ||
      run.head_repository?.full_name !== "Spyder15/USOTA" ||
      run.event !== "push" || run.status !== "completed" || run.conclusion !== "success") {
    throw new Error("The pinned candidate CI run is not successful.");
  }
}

export function validateEnvironments(environments) {
  const allowed = new Map();
  for (const { name } of ENVIRONMENTS) {
    const environment = environments.find((item) => item.name === name);
    const rules = environment?.protection_rules?.filter((rule) => rule.type === "required_reviewers");
    const rule = rules?.[0];
    if (!Number.isSafeInteger(environment?.id) || rules?.length !== 1 ||
        rule.prevent_self_review !== true || !rule.reviewers?.length) {
      throw new Error(`Protected environment ${name} is not configured.`);
    }
    if (rule.reviewers.some((item) => item.type !== "User" || !Number.isSafeInteger(item.reviewer?.id))) {
      throw new Error(`Environment ${name} requires individually designated reviewers.`);
    }
    allowed.set(name, new Set(rule.reviewers.map((item) => item.reviewer.id)));
  }
  const monitor = allowed.get("usota-staging-monitor");
  for (const id of monitor) {
    if (allowed.get("usota-staging-isolation").has(id) || allowed.get("usota-staging-release").has(id)) {
      throw new Error("The staging monitor must be independent of other reviewers.");
    }
  }
  return allowed;
}

export function validateApprovals(environments, reviews) {
  const allowed = validateEnvironments(environments);
  const approvedBy = new Map();
  for (const { name, marker } of ENVIRONMENTS) {
    const environment = environments.find((item) => item.name === name);
    const matches = reviews.filter((review) =>
      review.environments?.some((item) => item.name === name && item.id === environment.id),
    );
    if (matches.length !== 1 || matches[0].state !== "approved" ||
        matches[0].comment?.trim() !== `${marker} ${APPROVED_COMMIT}` ||
        !allowed.get(name).has(matches[0].user?.id)) {
      throw new Error(`Required approval for ${name} was not verified.`);
    }
    approvedBy.set(name, matches[0].user.id);
  }
  const monitor = approvedBy.get("usota-staging-monitor");
  if (monitor === approvedBy.get("usota-staging-isolation") ||
      monitor === approvedBy.get("usota-staging-release")) {
    throw new Error("The staging monitor approval is not independent.");
  }
}

async function github(path, token) {
  const response = await fetch(`https://api.github.com/repos/Spyder15/USOTA${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("GitHub approval metadata is unavailable.");
  return response.json();
}

async function main() {
  const mode = process.argv[2];
  if (!["preflight", "verify"].includes(mode) || process.argv.length !== 3 ||
      process.env.GITHUB_REPOSITORY !== "Spyder15/USOTA" ||
      process.env.GITHUB_REF !== "refs/heads/main" ||
      !/^[0-9]+$/.test(process.env.GITHUB_RUN_ID ?? "") ||
      process.env.GITHUB_RUN_ATTEMPT !== "1" ||
      !process.env.GITHUB_TOKEN) {
    throw new Error("The gate must run in the designated GitHub Actions workflow.");
  }
  const [run, candidateCI, ...environments] = await Promise.all([
    github(`/actions/runs/${process.env.GITHUB_RUN_ID}`, process.env.GITHUB_TOKEN),
    github("/actions/runs/46488763541", process.env.GITHUB_TOKEN),
    ...ENVIRONMENTS.map(({ name }) => github(`/environments/${name}`, process.env.GITHUB_TOKEN)),
  ]);
  if (run.event !== "workflow_dispatch" || run.head_branch !== "main" ||
      run.path !== ".github/workflows/staging-approvals.yml" ||
      run.head_repository?.full_name !== "Spyder15/USOTA" || run.run_attempt !== 1) {
    throw new Error("The approval run is not the designated workflow.");
  }
  validateCandidateCI(candidateCI);
  if (mode === "preflight") {
    validateEnvironments(environments);
    console.log("Staging reviewer configuration is protected and independent.");
  } else {
    const reviews = await github(`/actions/runs/${process.env.GITHUB_RUN_ID}/approvals`, process.env.GITHUB_TOKEN);
    validateApprovals(environments, reviews);
    console.log("Staging approvals were verified for the pinned commit.");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("Staging approval gate failed; no approvals were inferred.");
    process.exitCode = 1;
  });
}

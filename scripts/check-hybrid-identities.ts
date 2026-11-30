import { loadEnvConfig } from "@next/env";
import { getDb } from "../src/db";
import { users } from "../src/db/schema";
import { getTravelMysqlDb } from "../src/db/mysql-travel";
import { travelAudit, travelEvents, travelRequests } from "../src/db/mysql-travel/schema";

loadEnvConfig(process.cwd());

async function check() {
  const [accounts, requests, events, audit] = await Promise.all([
    getDb().select({ id: users.id }).from(users),
    getTravelMysqlDb().select({ owner: travelRequests.userId, assignee: travelRequests.assignedToId }).from(travelRequests),
    getTravelMysqlDb().select({ actor: travelEvents.actorUserId }).from(travelEvents),
    getTravelMysqlDb().select({ actor: travelAudit.actorUserId }).from(travelAudit),
  ]);
  const ids = new Set(accounts.map((account) => account.id));
  const missing = (id: string | null) => id !== null && !ids.has(id);
  const counts = {
    missingOwners: requests.filter((request) => missing(request.owner)).length,
    missingAssignees: requests.filter((request) => missing(request.assignee)).length,
    missingEventActors: events.filter((event) => missing(event.actor)).length,
    missingAuditActors: audit.filter((event) => missing(event.actor)).length,
  };
  console.log(JSON.stringify(counts));
  if (Object.values(counts).some((value) => value !== 0)) process.exitCode = 1;
}

check().catch(() => {
  console.error("Identity reconciliation failed; database details were suppressed.");
  process.exitCode = 1;
}).finally(() => process.exit(process.exitCode ?? 0));

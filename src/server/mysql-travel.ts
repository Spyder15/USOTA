import "server-only";
import { randomUUID } from "node:crypto";
import { and, count, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { getExperimentalMysqlAuthDb, isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { sessions as mysqlSessions, users as mysqlUsers } from "@/db/mysql-auth/schema";
import { getTravelMysqlDb } from "@/db/mysql-travel";
import { travelAudit, travelEvents, travelRequests } from "@/db/mysql-travel/schema";
import { canTransitionServiceRequest, createServiceRequestReference, type ServiceRequestStatus } from "@/lib/service-request";

async function identities(ids: Array<string | null>) {
  const distinct = [...new Set(ids.filter((id): id is string => !!id))];
  if (!distinct.length) return new Map<string, { id: string; name: string; email: string }>();
  const rows = isExperimentalMysqlIdentityEnabled()
    ? await getExperimentalMysqlAuthDb().select({ id: mysqlUsers.id, name: mysqlUsers.name, email: mysqlUsers.email })
      .from(mysqlUsers).where(inArray(mysqlUsers.id, distinct))
    : await getDb().select({ id: users.id, name: users.name, email: users.email })
      .from(users).where(inArray(users.id, distinct));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function mysqlClientRequests(userId: string) {
  return getTravelMysqlDb().select().from(travelRequests)
    .where(eq(travelRequests.userId, userId)).orderBy(desc(travelRequests.updatedAt)).limit(100);
}

export async function mysqlClientRequest(userId: string, requestId: string) {
  const db = getTravelMysqlDb();
  const [request] = await db.select().from(travelRequests)
    .where(and(eq(travelRequests.id, requestId), eq(travelRequests.userId, userId))).limit(1);
  if (!request) return null;
  const history = await db.select().from(travelEvents).where(
    and(eq(travelEvents.serviceRequestId, requestId), eq(travelEvents.visibility, "CLIENT")),
  ).orderBy(desc(travelEvents.createdAt)).limit(100);
  const names = await identities(history.map((event) => event.actorUserId));
  return { request, history: history.map((event) => ({
    ...event, actorName: event.actorUserId ? names.get(event.actorUserId)?.name ?? null : null,
  })) };
}

export async function mysqlOverview() {
  const rows = await getTravelMysqlDb().select({ status: travelRequests.status, value: count() })
    .from(travelRequests).groupBy(travelRequests.status);
  const counts = new Map(rows.map((row) => [row.status, row.value]));
  return {
    total: rows.reduce((sum, row) => sum + row.value, 0),
    submitted: counts.get("SUBMITTED") ?? 0,
    inProgress: counts.get("IN_PROGRESS") ?? 0,
    awaitingClient: counts.get("AWAITING_CLIENT_INFORMATION") ?? 0,
    completed: counts.get("COMPLETED") ?? 0,
  };
}

export async function mysqlOperationsRequests() {
  const rows = await getTravelMysqlDb().select().from(travelRequests)
    .orderBy(desc(travelRequests.updatedAt)).limit(300);
  const people = await identities(rows.flatMap((row) => [row.userId, row.assignedToId]));
  return rows.map((row) => {
    const client = people.get(row.userId);
    if (!client) throw new Error("Travel request owner is missing from the identity database.");
    return {
      ...row,
      clientId: client.id,
      clientName: client.name,
      clientEmail: client.email,
      assignedToName: row.assignedToId ? people.get(row.assignedToId)?.name ?? null : null,
    };
  });
}

export async function mysqlOperationsRequest(requestId: string) {
  const db = getTravelMysqlDb();
  const [request] = await db.select().from(travelRequests).where(eq(travelRequests.id, requestId)).limit(1);
  if (!request) return null;
  const [history, auditHistory, staff] = await Promise.all([
    db.select().from(travelEvents).where(eq(travelEvents.serviceRequestId, requestId))
      .orderBy(desc(travelEvents.createdAt)).limit(200),
    db.select().from(travelAudit).where(and(eq(travelAudit.targetType, "service_request"), eq(travelAudit.targetId, requestId)))
      .orderBy(desc(travelAudit.createdAt)).limit(100),
    isExperimentalMysqlIdentityEnabled()
      ? getExperimentalMysqlAuthDb().select({ id: mysqlUsers.id, name: mysqlUsers.name, email: mysqlUsers.email }).from(mysqlUsers)
        .where(and(inArray(mysqlUsers.role, ["admin", "operations"]), eq(mysqlUsers.accountStatus, "ACTIVE")))
        .orderBy(mysqlUsers.name).limit(200)
      : getDb().select({ id: users.id, name: users.name, email: users.email }).from(users)
        .where(and(inArray(users.role, ["admin", "operations"]), eq(users.accountStatus, "ACTIVE")))
        .orderBy(users.name).limit(200),
  ]);
  const people = await identities([request.userId, request.assignedToId, ...history.map((e) => e.actorUserId), ...auditHistory.map((e) => e.actorUserId)]);
  const client = people.get(request.userId);
  if (!client) throw new Error("Travel request owner is missing from the identity database.");
  const name = (id: string | null) => id ? people.get(id)?.name ?? null : null;
  return {
    request, clientName: client.name, clientEmail: client.email,
    assignedToName: name(request.assignedToId),
    history: history.map((event) => ({ ...event, actorName: name(event.actorUserId) })),
    auditHistory: auditHistory.map((event) => ({ ...event, actorName: name(event.actorUserId) })),
    staff,
  };
}

export async function mysqlRequestCounts(userIds: string[]) {
  if (!userIds.length) return new Map<string, number>();
  const rows = await getTravelMysqlDb().select({ userId: travelRequests.userId, count: count() })
    .from(travelRequests).where(inArray(travelRequests.userId, userIds)).groupBy(travelRequests.userId);
  return new Map(rows.map((row) => [row.userId, row.count]));
}

export async function mysqlManageableAccounts() {
  return getExperimentalMysqlAuthDb().select({
    id: mysqlUsers.id, name: mysqlUsers.name, email: mysqlUsers.email, role: mysqlUsers.role,
  }).from(mysqlUsers).where(inArray(mysqlUsers.role, ["user", "operations"])).orderBy(mysqlUsers.name).limit(200);
}

export async function mysqlClientProfile(userId: string) {
  const [user] = await getExperimentalMysqlAuthDb().select({
    id: mysqlUsers.id, name: mysqlUsers.name, email: mysqlUsers.email, phone: mysqlUsers.phone,
    accountStatus: mysqlUsers.accountStatus, createdAt: mysqlUsers.createdAt,
  }).from(mysqlUsers).where(eq(mysqlUsers.id, userId)).limit(1);
  return user ?? null;
}

export async function mysqlOperationsClients(search: string) {
  const normalized = search.trim().slice(0, 100).toLowerCase();
  const filter = normalized
    ? and(eq(mysqlUsers.role, "user"), or(
        like(sql`LOWER(${mysqlUsers.name})`, `%${normalized}%`),
        like(sql`LOWER(${mysqlUsers.email})`, `%${normalized}%`),
      ))
    : eq(mysqlUsers.role, "user");
  const clients = await getExperimentalMysqlAuthDb().select({
    id: mysqlUsers.id, name: mysqlUsers.name, email: mysqlUsers.email,
    accountStatus: mysqlUsers.accountStatus, createdAt: mysqlUsers.createdAt,
  }).from(mysqlUsers).where(filter).orderBy(desc(mysqlUsers.createdAt)).limit(200);
  const counts = await mysqlRequestCounts(clients.map((client) => client.id));
  return clients.map((client) => ({ ...client, requestCount: counts.get(client.id) ?? 0 }));
}

export async function mysqlOperationsClient(userId: string) {
  const [client] = await getExperimentalMysqlAuthDb().select({
    id: mysqlUsers.id, name: mysqlUsers.name, email: mysqlUsers.email,
    accountStatus: mysqlUsers.accountStatus, createdAt: mysqlUsers.createdAt,
  }).from(mysqlUsers).where(and(eq(mysqlUsers.id, userId), eq(mysqlUsers.role, "user"))).limit(1);
  return client ? { client, requests: await mysqlClientRequests(client.id) } : null;
}

export async function mysqlUpdateClientProfile(userId: string, name: string, phone: string) {
  return getExperimentalMysqlAuthDb().transaction(async (tx) => {
    const [user] = await tx.select({ role: mysqlUsers.role, status: mysqlUsers.accountStatus })
      .from(mysqlUsers).where(eq(mysqlUsers.id, userId)).for("update").limit(1);
    if (!user || user.role !== "user" || user.status !== "ACTIVE") return false;
    await tx.update(mysqlUsers).set({ name, phone, updatedAt: new Date() }).where(eq(mysqlUsers.id, userId));
    await tx.insert(travelAudit).values({
      id: randomUUID(), actorUserId: userId, action: "CLIENT_PROFILE_UPDATED", targetType: "user",
      targetId: userId, metadata: { changedFields: "name,phone" }, createdAt: new Date(),
    });
    return true;
  });
}

export async function mysqlSetOperationsRole(actorId: string, userId: string, role: "user" | "operations", reason: string) {
  return getExperimentalMysqlAuthDb().transaction(async (tx) => {
    const [actor] = await tx.select({ role: mysqlUsers.role, status: mysqlUsers.accountStatus })
      .from(mysqlUsers).where(eq(mysqlUsers.id, actorId)).for("update").limit(1);
    if (!actor || actor.role !== "admin" || actor.status !== "ACTIVE" || actorId === userId) return false;
    const [target] = await tx.select({ role: mysqlUsers.role, status: mysqlUsers.accountStatus })
      .from(mysqlUsers).where(eq(mysqlUsers.id, userId)).for("update").limit(1);
    if (!target || target.status !== "ACTIVE" || !["user", "operations"].includes(target.role)) return false;
    if (target.role === role) return true;
    await tx.update(mysqlUsers).set({ role, updatedAt: new Date() }).where(eq(mysqlUsers.id, userId));
    await tx.delete(mysqlSessions).where(eq(mysqlSessions.userId, userId));
    await tx.insert(travelAudit).values({
      id: randomUUID(), actorUserId: actorId, action: "OPERATIONS_ROLE_CHANGED", targetType: "user",
      targetId: userId, metadata: { fromRole: target.role, toRole: role, reason }, createdAt: new Date(),
    });
    return true;
  });
}

export async function mysqlCreateRequest(userId: string, data: {
  serviceType: string; subject: string; message: string;
  tripDetails: typeof travelRequests.$inferInsert.tripDetails;
}) {
  const id = randomUUID();
  const now = new Date();
  await getTravelMysqlDb().transaction(async (tx) => {
    if (isExperimentalMysqlIdentityEnabled()) {
      const [user] = await tx.select({ status: mysqlUsers.accountStatus }).from(mysqlUsers)
        .where(eq(mysqlUsers.id, userId)).for("update").limit(1);
      if (!user || user.status !== "ACTIVE") throw new Error("Client identity is unavailable.");
    }
    await tx.insert(travelRequests).values({
      id, reference: createServiceRequestReference(now, id), userId, moduleKey: "travel",
      serviceType: data.serviceType, subject: data.subject, tripDetails: data.tripDetails,
      status: "SUBMITTED", createdAt: now, updatedAt: now,
    });
    await tx.insert(travelEvents).values({
      id: randomUUID(), serviceRequestId: id, eventType: "REQUEST_SUBMITTED",
      visibility: "CLIENT", actorUserId: userId, message: data.message, createdAt: now,
    });
  });
  return id;
}

export async function mysqlClientMessage(userId: string, requestId: string, message: string) {
  return getTravelMysqlDb().transaction(async (tx) => {
    if (isExperimentalMysqlIdentityEnabled()) {
      const [user] = await tx.select({ status: mysqlUsers.accountStatus }).from(mysqlUsers)
        .where(eq(mysqlUsers.id, userId)).for("update").limit(1);
      if (!user || user.status !== "ACTIVE") return false;
    }
    const [request] = await tx.select().from(travelRequests).where(
      and(eq(travelRequests.id, requestId), eq(travelRequests.userId, userId)),
    ).for("update").limit(1);
    if (!request || ["COMPLETED", "CANCELLED"].includes(request.status)) return false;
    const now = new Date();
    await tx.insert(travelEvents).values({ id: randomUUID(), serviceRequestId: requestId, eventType: "CLIENT_MESSAGE", visibility: "CLIENT", actorUserId: userId, message, createdAt: now });
    await tx.update(travelRequests).set({ updatedAt: now }).where(eq(travelRequests.id, requestId));
    return true;
  });
}

export async function mysqlCancelRequest(userId: string, requestId: string) {
  return getTravelMysqlDb().transaction(async (tx) => {
    if (isExperimentalMysqlIdentityEnabled()) {
      const [user] = await tx.select({ status: mysqlUsers.accountStatus }).from(mysqlUsers)
        .where(eq(mysqlUsers.id, userId)).for("update").limit(1);
      if (!user || user.status !== "ACTIVE") return false;
    }
    const [request] = await tx.select().from(travelRequests).where(
      and(eq(travelRequests.id, requestId), eq(travelRequests.userId, userId)),
    ).for("update").limit(1);
    if (!request || !["SUBMITTED", "AWAITING_CLIENT_INFORMATION"].includes(request.status) ||
      !canTransitionServiceRequest(request.status, "CANCELLED")) return false;
    const now = new Date();
    await tx.update(travelRequests).set({ status: "CANCELLED", clientSummary: "Request cancelled by client.", updatedAt: now }).where(eq(travelRequests.id, requestId));
    await tx.insert(travelEvents).values({
      id: randomUUID(), serviceRequestId: requestId, eventType: "STATUS_UPDATED",
      visibility: "CLIENT", actorUserId: userId, fromStatus: request.status, toStatus: "CANCELLED",
      message: "Request cancelled by the client.", createdAt: now,
    });
    return true;
  });
}

export async function mysqlUpdateRequest(actor: { id: string; role?: string | null }, data: {
  requestId: string; status: ServiceRequestStatus; clientMessage: string;
  assignedToId?: string; outcome?: string;
}) {
  return getTravelMysqlDb().transaction(async (tx) => {
    let actorRole = actor.role;
    if (isExperimentalMysqlIdentityEnabled()) {
      const [staff] = await tx.select({ role: mysqlUsers.role, status: mysqlUsers.accountStatus })
        .from(mysqlUsers).where(eq(mysqlUsers.id, actor.id)).for("update").limit(1);
      if (!staff || staff.status !== "ACTIVE" || !["admin", "operations"].includes(staff.role)) return "assignment-forbidden";
      actorRole = staff.role;
    }
    const [current] = await tx.select().from(travelRequests).where(eq(travelRequests.id, data.requestId)).for("update").limit(1);
    if (!current) return "not-found";
    const statusChanged = current.status !== data.status;
    if (statusChanged && !canTransitionServiceRequest(current.status, data.status)) return "invalid-transition";
    const nextAssignee = data.assignedToId || null;
    const assignmentChanged = current.assignedToId !== nextAssignee;
    if (assignmentChanged) {
      if (actorRole !== "admin" && (current.assignedToId !== null || nextAssignee !== actor.id)) return "assignment-forbidden";
      if (nextAssignee) {
        const [staff] = isExperimentalMysqlIdentityEnabled()
          ? await tx.select({ role: mysqlUsers.role, accountStatus: mysqlUsers.accountStatus }).from(mysqlUsers).where(eq(mysqlUsers.id, nextAssignee)).for("update").limit(1)
          : await getDb().select({ role: users.role, accountStatus: users.accountStatus }).from(users).where(eq(users.id, nextAssignee)).limit(1);
        if (!staff || staff.accountStatus !== "ACTIVE" || !["admin", "operations"].includes(staff.role)) return "invalid-assignee";
      }
    }
    if (data.status === "COMPLETED" && !data.outcome?.trim()) return "outcome-required";
    const now = new Date();
    await tx.update(travelRequests).set({ status: data.status, assignedToId: nextAssignee, clientSummary: data.clientMessage, updatedAt: now }).where(eq(travelRequests.id, current.id));
    await tx.insert(travelEvents).values({
      id: randomUUID(), serviceRequestId: current.id, eventType: statusChanged ? "STATUS_UPDATED" : "CLIENT_MESSAGE", visibility: "CLIENT", actorUserId: actor.id,
      fromStatus: statusChanged ? current.status : null, toStatus: statusChanged ? data.status : null, message: data.clientMessage, createdAt: now,
    });
    if (statusChanged && data.status === "COMPLETED") await tx.insert(travelEvents).values({
      id: randomUUID(), serviceRequestId: current.id, eventType: "OUTCOME_RECORDED", visibility: "CLIENT", actorUserId: actor.id, message: data.outcome!.trim(), createdAt: now,
    });
    if (assignmentChanged) await tx.insert(travelEvents).values({
      id: randomUUID(), serviceRequestId: current.id, eventType: "ASSIGNED", visibility: "INTERNAL", actorUserId: actor.id,
      message: nextAssignee ? `Assigned to staff account ${nextAssignee}.` : "Request assignment cleared.", createdAt: now,
    });
    await tx.insert(travelAudit).values({
      id: randomUUID(), actorUserId: actor.id, action: statusChanged ? "SERVICE_REQUEST_STATUS_CHANGED" : "SERVICE_REQUEST_UPDATED",
      targetType: "service_request", targetId: current.id,
      metadata: { fromStatus: current.status, toStatus: data.status, assignedToId: nextAssignee ?? "", reason: data.clientMessage }, createdAt: now,
    });
    return "updated";
  });
}

export async function mysqlInternalNote(actorId: string, requestId: string, message: string) {
  return getTravelMysqlDb().transaction(async (tx) => {
    if (isExperimentalMysqlIdentityEnabled()) {
      const [actor] = await tx.select({ role: mysqlUsers.role, status: mysqlUsers.accountStatus })
        .from(mysqlUsers).where(eq(mysqlUsers.id, actorId)).for("update").limit(1);
      if (!actor || actor.status !== "ACTIVE" || !["admin", "operations"].includes(actor.role)) return false;
    }
    const [exists] = await tx.select({ id: travelRequests.id }).from(travelRequests).where(eq(travelRequests.id, requestId)).for("update").limit(1);
    if (!exists) return false;
    const now = new Date();
    await tx.insert(travelEvents).values({ id: randomUUID(), serviceRequestId: requestId, eventType: "INTERNAL_NOTE", visibility: "INTERNAL", actorUserId: actorId, message, createdAt: now });
    await tx.insert(travelAudit).values({ id: randomUUID(), actorUserId: actorId, action: "SERVICE_REQUEST_INTERNAL_NOTE_ADDED", targetType: "service_request", targetId: requestId, metadata: { reason: message }, createdAt: now });
    return true;
  });
}

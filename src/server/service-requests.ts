import "server-only";
import { and, count, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { getDb } from "@/db";
import {
  auditLogs,
  serviceRequestEvents,
  serviceRequests,
  users,
} from "@/db/schema";
import { decryptPii, getPiiEncryptionKey } from "@/lib/pii";
import { isMysqlTravelEnabled } from "@/db/mysql-travel";
import { isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import {
  mysqlClientRequests, mysqlClientRequest, mysqlOverview, mysqlOperationsRequests,
  mysqlOperationsRequest, mysqlRequestCounts, mysqlManageableAccounts,
  mysqlClientProfile, mysqlOperationsClients, mysqlOperationsClient,
} from "@/server/mysql-travel";

export async function getClientServiceRequests(userId: string) {
  if (isMysqlTravelEnabled()) return mysqlClientRequests(userId);
  return getDb()
    .select({
      id: serviceRequests.id,
      reference: serviceRequests.reference,
      serviceType: serviceRequests.serviceType,
      subject: serviceRequests.subject,
      status: serviceRequests.status,
      clientSummary: serviceRequests.clientSummary,
      createdAt: serviceRequests.createdAt,
      updatedAt: serviceRequests.updatedAt,
    })
    .from(serviceRequests)
    .where(eq(serviceRequests.userId, userId))
    .orderBy(desc(serviceRequests.updatedAt))
    .limit(100);
}

export async function getClientServiceRequest(userId: string, requestId: string) {
  if (isMysqlTravelEnabled()) return mysqlClientRequest(userId, requestId);
  const db = getDb();
  const rows = await db
    .select()
    .from(serviceRequests)
    .where(
      and(
        eq(serviceRequests.id, requestId),
        eq(serviceRequests.userId, userId),
      ),
    )
    .limit(1);
  const request = rows[0];
  if (!request) return null;

  const history = await db
    .select({
      id: serviceRequestEvents.id,
      eventType: serviceRequestEvents.eventType,
      fromStatus: serviceRequestEvents.fromStatus,
      toStatus: serviceRequestEvents.toStatus,
      message: serviceRequestEvents.message,
      createdAt: serviceRequestEvents.createdAt,
      actorName: users.name,
    })
    .from(serviceRequestEvents)
    .leftJoin(users, eq(serviceRequestEvents.actorUserId, users.id))
    .where(
      and(
        eq(serviceRequestEvents.serviceRequestId, request.id),
        eq(serviceRequestEvents.visibility, "CLIENT"),
      ),
    )
    .orderBy(desc(serviceRequestEvents.createdAt))
    .limit(100);

  return { request, history };
}

export async function getOperationsOverview() {
  if (isMysqlTravelEnabled()) return mysqlOverview();
  const db = getDb();
  const [total, submitted, inProgress, waiting, completed] = await Promise.all(
    [
      db.select({ value: count() }).from(serviceRequests),
      db
        .select({ value: count() })
        .from(serviceRequests)
        .where(eq(serviceRequests.status, "SUBMITTED")),
      db
        .select({ value: count() })
        .from(serviceRequests)
        .where(eq(serviceRequests.status, "IN_PROGRESS")),
      db
        .select({ value: count() })
        .from(serviceRequests)
        .where(eq(serviceRequests.status, "AWAITING_CLIENT_INFORMATION")),
      db
        .select({ value: count() })
        .from(serviceRequests)
        .where(eq(serviceRequests.status, "COMPLETED")),
    ],
  );
  return {
    total: total[0]?.value ?? 0,
    submitted: submitted[0]?.value ?? 0,
    inProgress: inProgress[0]?.value ?? 0,
    awaitingClient: waiting[0]?.value ?? 0,
    completed: completed[0]?.value ?? 0,
  };
}

const requestClient = alias(users, "service_request_client");
const requestAssignee = alias(users, "service_request_assignee");
const auditActor = alias(users, "service_request_audit_actor");

export async function getOperationsServiceRequests() {
  if (isMysqlTravelEnabled()) return mysqlOperationsRequests();
  return getDb()
    .select({
      id: serviceRequests.id,
      reference: serviceRequests.reference,
      serviceType: serviceRequests.serviceType,
      subject: serviceRequests.subject,
      status: serviceRequests.status,
      createdAt: serviceRequests.createdAt,
      updatedAt: serviceRequests.updatedAt,
      clientId: requestClient.id,
      clientName: requestClient.name,
      clientEmail: requestClient.email,
      assignedToId: requestAssignee.id,
      assignedToName: requestAssignee.name,
    })
    .from(serviceRequests)
    .innerJoin(requestClient, eq(serviceRequests.userId, requestClient.id))
    .leftJoin(
      requestAssignee,
      eq(serviceRequests.assignedToId, requestAssignee.id),
    )
    .orderBy(desc(serviceRequests.updatedAt))
    .limit(300);
}

export async function getOperationsServiceRequest(requestId: string) {
  if (isMysqlTravelEnabled()) return mysqlOperationsRequest(requestId);
  const db = getDb();
  const rows = await db
    .select({
      request: serviceRequests,
      clientName: requestClient.name,
      clientEmail: requestClient.email,
      assignedToName: requestAssignee.name,
    })
    .from(serviceRequests)
    .innerJoin(requestClient, eq(serviceRequests.userId, requestClient.id))
    .leftJoin(
      requestAssignee,
      eq(serviceRequests.assignedToId, requestAssignee.id),
    )
    .where(eq(serviceRequests.id, requestId))
    .limit(1);
  const row = rows[0];
  if (!row) return null;

  const [history, staff, auditHistory] = await Promise.all([
    db
      .select({
        id: serviceRequestEvents.id,
        eventType: serviceRequestEvents.eventType,
        visibility: serviceRequestEvents.visibility,
        fromStatus: serviceRequestEvents.fromStatus,
        toStatus: serviceRequestEvents.toStatus,
        message: serviceRequestEvents.message,
        createdAt: serviceRequestEvents.createdAt,
        actorName: users.name,
      })
      .from(serviceRequestEvents)
      .leftJoin(users, eq(serviceRequestEvents.actorUserId, users.id))
      .where(eq(serviceRequestEvents.serviceRequestId, row.request.id))
      .orderBy(desc(serviceRequestEvents.createdAt))
      .limit(200),
    db
      .select({ id: users.id, name: users.name, email: users.email })
      .from(users)
      .where(
        and(
          inArray(users.role, ["admin", "operations"]),
          eq(users.accountStatus, "ACTIVE"),
        ),
      )
      .orderBy(users.name)
      .limit(200),
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actorName: auditActor.name,
      })
      .from(auditLogs)
      .leftJoin(auditActor, eq(auditLogs.actorUserId, auditActor.id))
      .where(
        and(
          eq(auditLogs.targetType, "service_request"),
          eq(auditLogs.targetId, row.request.id),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(100),
  ]);
  return { ...row, history, staff, auditHistory };
}

export async function getManageableAccounts() {
  if (isExperimentalMysqlIdentityEnabled()) return mysqlManageableAccounts();
  return getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(inArray(users.role, ["user", "operations"]))
    .orderBy(users.name)
    .limit(200);
}

export async function getClientProfile(userId: string) {
  if (isExperimentalMysqlIdentityEnabled()) {
    const user = await mysqlClientProfile(userId);
    if (!user) return null;
    return { ...user, phone: user.phone ? decryptPii(user.phone, getPiiEncryptionKey()) : "" };
  }
  const rows = await getDb()
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
      accountStatus: users.accountStatus,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const user = rows[0];
  if (!user) return null;
  return {
    ...user,
    phone: user.phone ? decryptPii(user.phone, getPiiEncryptionKey()) : "",
  };
}

export async function getOperationsClients(search = "") {
  if (isExperimentalMysqlIdentityEnabled()) return mysqlOperationsClients(search);
  const db = getDb();
  const normalized = search.trim().slice(0, 100);
  const filter = normalized
    ? and(
        eq(users.role, "user"),
        or(
          ilike(users.name, `%${normalized}%`),
          ilike(users.email, `%${normalized}%`),
        ),
      )
    : eq(users.role, "user");
  if (isMysqlTravelEnabled()) {
    const clients = await db.select({
      id: users.id, name: users.name, email: users.email,
      accountStatus: users.accountStatus, createdAt: users.createdAt,
    }).from(users).where(filter).orderBy(desc(users.createdAt)).limit(200);
    const counts = await mysqlRequestCounts(clients.map((client) => client.id));
    return clients.map((client) => ({ ...client, requestCount: counts.get(client.id) ?? 0 }));
  }
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      accountStatus: users.accountStatus,
      createdAt: users.createdAt,
      requestCount: count(serviceRequests.id),
    })
    .from(users)
    .leftJoin(serviceRequests, eq(serviceRequests.userId, users.id))
    .where(filter)
    .groupBy(users.id)
    .orderBy(desc(users.createdAt))
    .limit(200);
}

export async function getOperationsClient(userId: string) {
  if (isExperimentalMysqlIdentityEnabled()) return mysqlOperationsClient(userId);
  const db = getDb();
  const clientRows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      accountStatus: users.accountStatus,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.role, "user")))
    .limit(1);
  const client = clientRows[0];
  if (!client) return null;
  if (isMysqlTravelEnabled()) return { client, requests: await mysqlClientRequests(client.id) };
  const requests = await db
    .select({
      id: serviceRequests.id,
      reference: serviceRequests.reference,
      subject: serviceRequests.subject,
      serviceType: serviceRequests.serviceType,
      status: serviceRequests.status,
      updatedAt: serviceRequests.updatedAt,
    })
    .from(serviceRequests)
    .where(eq(serviceRequests.userId, client.id))
    .orderBy(desc(serviceRequests.updatedAt))
    .limit(100);
  return { client, requests };
}

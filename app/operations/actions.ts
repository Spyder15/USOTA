"use server";

import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import {
  auditLogs,
  sessions,
  serviceRequestEvents,
  serviceRequests,
  users,
} from "@/db/schema";
import { requireAdmin, requireOperationsUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { isAdminRole } from "@/lib/authorization";
import {
  canTransitionServiceRequest,
  serviceRequestUpdateSchema,
} from "@/lib/service-request";
import { isMysqlTravelEnabled } from "@/db/mysql-travel";
import { isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { mysqlInternalNote, mysqlSetOperationsRole, mysqlUpdateRequest } from "@/server/mysql-travel";

function formString(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}

export async function updateServiceRequestAction(formData: FormData) {
  const actor = await requireOperationsUser();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = serviceRequestUpdateSchema.safeParse({
    requestId: formString(formData, "requestId"),
    status: formString(formData, "status"),
    clientMessage: formString(formData, "clientMessage"),
    assignedToId: formString(formData, "assignedToId"),
    outcome: formString(formData, "outcome"),
  });
  if (!parsed.success) redirect("/operations/requests?error=invalid");

  if (isMysqlTravelEnabled()) {
    const result = await mysqlUpdateRequest(actor.user, parsed.data);
    revalidatePath("/operations");
    revalidatePath("/operations/requests");
    revalidatePath(`/operations/requests/${parsed.data.requestId}`);
    revalidatePath("/client/requests");
    revalidatePath(`/client/requests/${parsed.data.requestId}`);
    redirect(result === "updated"
      ? `/operations/requests/${parsed.data.requestId}?updated=1`
      : `/operations/requests/${parsed.data.requestId}?error=${result}`);
  }
  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(serviceRequests)
      .where(eq(serviceRequests.id, parsed.data.requestId))
      .for("update")
      .limit(1);
    const current = rows[0];
    if (!current) return "not-found";

    const statusChanged = current.status !== parsed.data.status;
    if (
      statusChanged &&
      !canTransitionServiceRequest(current.status, parsed.data.status)
    ) {
      return "invalid-transition";
    }

    const nextAssignee = parsed.data.assignedToId || null;
    const assignmentChanged = current.assignedToId !== nextAssignee;
    if (assignmentChanged) {
      if (
        !isAdminRole(actor.user.role) &&
        (current.assignedToId !== null || nextAssignee !== actor.user.id)
      ) {
        return "assignment-forbidden";
      }
      if (nextAssignee) {
        const staff = await tx
          .select({ role: users.role, accountStatus: users.accountStatus })
          .from(users)
          .where(eq(users.id, nextAssignee))
          .limit(1);
        if (
          !staff[0] ||
          staff[0].accountStatus !== "ACTIVE" ||
          !["admin", "operations"].includes(staff[0].role)
        ) {
          return "invalid-assignee";
        }
      }
    }

    if (parsed.data.status === "COMPLETED" && !parsed.data.outcome?.trim()) {
      return "outcome-required";
    }

    const now = new Date();
    await tx
      .update(serviceRequests)
      .set({
        status: parsed.data.status,
        assignedToId: nextAssignee,
        clientSummary: parsed.data.clientMessage,
        updatedAt: now,
      })
      .where(eq(serviceRequests.id, current.id));

    await tx.insert(serviceRequestEvents).values({
      id: randomUUID(),
      serviceRequestId: current.id,
      eventType: statusChanged ? "STATUS_UPDATED" : "CLIENT_MESSAGE",
      visibility: "CLIENT",
      actorUserId: actor.user.id,
      fromStatus: statusChanged ? current.status : null,
      toStatus: statusChanged ? parsed.data.status : null,
      message: parsed.data.clientMessage,
      createdAt: now,
    });
    if (statusChanged && parsed.data.status === "COMPLETED") {
      await tx.insert(serviceRequestEvents).values({
        id: randomUUID(),
        serviceRequestId: current.id,
        eventType: "OUTCOME_RECORDED",
        visibility: "CLIENT",
        actorUserId: actor.user.id,
        message: parsed.data.outcome!.trim(),
        createdAt: now,
      });
    }
    if (assignmentChanged) {
      await tx.insert(serviceRequestEvents).values({
        id: randomUUID(),
        serviceRequestId: current.id,
        eventType: "ASSIGNED",
        visibility: "INTERNAL",
        actorUserId: actor.user.id,
        message: nextAssignee
          ? `Assigned to staff account ${nextAssignee}.`
          : "Request assignment cleared.",
        createdAt: now,
      });
    }

    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: statusChanged
        ? "SERVICE_REQUEST_STATUS_CHANGED"
        : "SERVICE_REQUEST_UPDATED",
      targetType: "service_request",
      targetId: current.id,
      metadata: {
        fromStatus: current.status,
        toStatus: parsed.data.status,
        assignedToId: nextAssignee ?? "",
        reason: parsed.data.clientMessage,
      },
    });
    return "updated";
  });

  revalidatePath("/operations");
  revalidatePath("/operations/requests");
  revalidatePath(`/operations/requests/${parsed.data.requestId}`);
  revalidatePath("/client/requests");
  revalidatePath(`/client/requests/${parsed.data.requestId}`);
  redirect(
    result === "updated"
      ? `/operations/requests/${parsed.data.requestId}?updated=1`
      : `/operations/requests/${parsed.data.requestId}?error=${result}`,
  );
}

export async function addInternalNoteAction(formData: FormData) {
  const actor = await requireOperationsUser();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = z
    .object({
      requestId: z.string().uuid(),
      message: z.string().trim().min(10).max(4000),
    })
    .safeParse({
      requestId: formString(formData, "requestId"),
      message: formString(formData, "message"),
    });
  if (!parsed.success) redirect("/operations/requests?error=invalid");

  if (isMysqlTravelEnabled()) {
    await mysqlInternalNote(actor.user.id, parsed.data.requestId, parsed.data.message);
    revalidatePath(`/operations/requests/${parsed.data.requestId}`);
    redirect(`/operations/requests/${parsed.data.requestId}?note=added`);
  }
  const db = getDb();
  await db.transaction(async (tx) => {
    const exists = await tx
      .select({ id: serviceRequests.id })
      .from(serviceRequests)
      .where(eq(serviceRequests.id, parsed.data.requestId))
      .limit(1);
    if (!exists[0]) return;

    await tx.insert(serviceRequestEvents).values({
      id: randomUUID(),
      serviceRequestId: parsed.data.requestId,
      eventType: "INTERNAL_NOTE",
      visibility: "INTERNAL",
      actorUserId: actor.user.id,
      message: parsed.data.message,
    });
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: "SERVICE_REQUEST_INTERNAL_NOTE_ADDED",
      targetType: "service_request",
      targetId: parsed.data.requestId,
      metadata: { reason: parsed.data.message },
    });
  });
  revalidatePath(`/operations/requests/${parsed.data.requestId}`);
  redirect(`/operations/requests/${parsed.data.requestId}?note=added`);
}

export async function setOperationsRoleAction(formData: FormData) {
  const actor = await requireAdmin();
  await enforceActionRateLimit(actor.user.id, "operations");
  const parsed = z
    .object({
      userId: z.string().min(1).max(128),
      role: z.enum(["user", "operations"]),
      reason: z.string().trim().min(10).max(500),
    })
    .safeParse({
      userId: formString(formData, "userId"),
      role: formString(formData, "role"),
      reason: formString(formData, "reason"),
    });
  if (!parsed.success) redirect("/operations/staff?error=invalid");
  if (parsed.data.userId === actor.user.id) {
    redirect("/operations/staff?error=self");
  }

  if (isExperimentalMysqlIdentityEnabled()) {
    const changed = await mysqlSetOperationsRole(actor.user.id, parsed.data.userId, parsed.data.role, parsed.data.reason);
    revalidatePath("/operations/staff");
    revalidatePath("/operations");
    redirect(changed ? "/operations/staff?updated=1" : "/operations/staff?error=not-found");
  }
  const db = getDb();
  const changed = await db.transaction(async (tx) => {
    const targetRows = await tx
      .select({ role: users.role, accountStatus: users.accountStatus })
      .from(users)
      .where(eq(users.id, parsed.data.userId))
      .for("update")
      .limit(1);
    const target = targetRows[0];
    if (
      !target ||
      target.accountStatus !== "ACTIVE" ||
      !["user", "operations"].includes(target.role)
    ) {
      return false;
    }
    if (target.role === parsed.data.role) return true;
    await tx
      .update(users)
      .set({ role: parsed.data.role, updatedAt: new Date() })
      .where(eq(users.id, parsed.data.userId));
    await tx.delete(sessions).where(eq(sessions.userId, parsed.data.userId));
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: actor.user.id,
      action: "OPERATIONS_ROLE_CHANGED",
      targetType: "user",
      targetId: parsed.data.userId,
      metadata: {
        fromRole: target.role,
        toRole: parsed.data.role,
        reason: parsed.data.reason,
      },
    });
    return true;
  });
  revalidatePath("/operations/staff");
  revalidatePath("/operations");
  redirect(changed ? "/operations/staff?updated=1" : "/operations/staff?error=not-found");
}

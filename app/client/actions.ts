"use server";

import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getDb } from "@/db";
import {
  auditLogs,
  serviceRequestEvents,
  serviceRequests,
  users,
} from "@/db/schema";
import { requireUser } from "@/lib/access";
import { enforceActionRateLimit } from "@/lib/enforce-action-rate-limit";
import { encryptPii, getPiiEncryptionKey } from "@/lib/pii";
import {
  canTransitionServiceRequest,
  createServiceRequestReference,
  travelRequestInputSchema,
} from "@/lib/service-request";
import { getServiceModule } from "@/modules";
import { isMysqlTravelEnabled } from "@/db/mysql-travel";
import { isExperimentalMysqlIdentityEnabled } from "@/db/mysql-auth";
import { mysqlCancelRequest, mysqlClientMessage, mysqlCreateRequest, mysqlUpdateClientProfile } from "@/server/mysql-travel";

function formString(data: FormData, key: string) {
  const value = data.get(key);
  return typeof value === "string" ? value : "";
}

function parseLegs(value: string) {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return z.array(z.object({
      origin: z.string(),
      destination: z.string(),
      date: z.string(),
    })).max(6).parse(parsed);
  } catch {
    return [];
  }
}

export async function createTravelRequestAction(formData: FormData) {
  const session = await requireUser();
  await enforceActionRateLimit(session.user.id, "client");
  const serviceModule = getServiceModule("travel");
  if (!serviceModule || serviceModule.status !== "ACTIVE") {
    redirect("/client/requests/new?error=module-disabled");
  }

  const parsed = travelRequestInputSchema.safeParse({
    serviceType: formString(formData, "serviceType"),
    subject: formString(formData, "subject"),
    message: formString(formData, "message"),
    tripType: formString(formData, "tripType") || undefined,
    passengers: formString(formData, "passengers") || undefined,
    cabinClass: formString(formData, "cabinClass") || undefined,
    legs: parseLegs(formString(formData, "legsJson")),
  });
  if (!parsed.success) {
    redirect("/client/requests/new?error=invalid");
  }

  const id = randomUUID();
  const now = new Date();
  const tripDetails =
    parsed.data.serviceType === "FLIGHT_SEARCH"
      ? {
          tripType: parsed.data.tripType,
          passengers: parsed.data.passengers,
          cabinClass: parsed.data.cabinClass,
          legs: parsed.data.legs,
        }
      : null;
  if (isMysqlTravelEnabled()) {
    const requestId = await mysqlCreateRequest(session.user.id, {
      serviceType: parsed.data.serviceType, subject: parsed.data.subject,
      message: parsed.data.message, tripDetails,
    });
    revalidatePath("/client");
    revalidatePath("/client/requests");
    redirect(`/client/requests/${requestId}?created=1`);
  }
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.insert(serviceRequests).values({
      id,
      reference: createServiceRequestReference(now, id),
      userId: session.user.id,
      moduleKey: "travel",
      serviceType: parsed.data.serviceType,
      subject: parsed.data.subject,
      tripDetails,
      status: "SUBMITTED",
      createdAt: now,
      updatedAt: now,
    });
    await tx.insert(serviceRequestEvents).values({
      id: randomUUID(),
      serviceRequestId: id,
      eventType: "REQUEST_SUBMITTED",
      visibility: "CLIENT",
      actorUserId: session.user.id,
      message: parsed.data.message,
      createdAt: now,
    });
  });

  revalidatePath("/client");
  revalidatePath("/client/requests");
  redirect(`/client/requests/${id}?created=1`);
}

export async function addClientRequestMessageAction(formData: FormData) {
  const session = await requireUser();
  await enforceActionRateLimit(session.user.id, "client");
  const parsed = z
    .object({
      requestId: z.string().uuid(),
      message: z.string().trim().min(10).max(4000),
    })
    .safeParse({
      requestId: formString(formData, "requestId"),
      message: formString(formData, "message"),
    });
  if (!parsed.success) redirect("/client/requests?error=invalid");

  if (isMysqlTravelEnabled()) {
    if (!(await mysqlClientMessage(session.user.id, parsed.data.requestId, parsed.data.message))) notFound();
    revalidatePath(`/client/requests/${parsed.data.requestId}`);
    redirect(`/client/requests/${parsed.data.requestId}?message=sent`);
  }
  const db = getDb();
  const inserted = await db.transaction(async (tx) => {
    const owned = await tx
      .select({ id: serviceRequests.id, status: serviceRequests.status })
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.id, parsed.data.requestId),
          eq(serviceRequests.userId, session.user.id),
        ),
      )
      .for("update")
      .limit(1);
    if (!owned[0] || ["COMPLETED", "CANCELLED"].includes(owned[0].status)) {
      return false;
    }

    await tx.insert(serviceRequestEvents).values({
      id: randomUUID(),
      serviceRequestId: owned[0].id,
      eventType: "CLIENT_MESSAGE",
      visibility: "CLIENT",
      actorUserId: session.user.id,
      message: parsed.data.message,
    });
    await tx
      .update(serviceRequests)
      .set({ updatedAt: new Date() })
      .where(eq(serviceRequests.id, owned[0].id));
    return true;
  });
  if (!inserted) notFound();
  revalidatePath(`/client/requests/${parsed.data.requestId}`);
  redirect(`/client/requests/${parsed.data.requestId}?message=sent`);
}

export async function cancelClientRequestAction(formData: FormData) {
  const session = await requireUser();
  await enforceActionRateLimit(session.user.id, "client");
  const requestId = z.string().uuid().safeParse(formString(formData, "requestId"));
  if (!requestId.success) redirect("/client/requests?error=invalid");

  if (isMysqlTravelEnabled()) {
    if (!(await mysqlCancelRequest(session.user.id, requestId.data))) {
      redirect(`/client/requests/${requestId.data}?error=not-cancellable`);
    }
    revalidatePath("/client/requests");
    redirect(`/client/requests/${requestId.data}?cancelled=1`);
  }
  const db = getDb();
  const cancelled = await db.transaction(async (tx) => {
    const rows = await tx
      .select({
        id: serviceRequests.id,
        status: serviceRequests.status,
      })
      .from(serviceRequests)
      .where(
        and(
          eq(serviceRequests.id, requestId.data),
          eq(serviceRequests.userId, session.user.id),
        ),
      )
      .for("update")
      .limit(1);
    const current = rows[0];
    if (
      !current ||
      !["SUBMITTED", "AWAITING_CLIENT_INFORMATION"].includes(current.status) ||
      !canTransitionServiceRequest(current.status, "CANCELLED")
    ) {
      return false;
    }
    const now = new Date();
    await tx
      .update(serviceRequests)
      .set({ status: "CANCELLED", clientSummary: "Request cancelled by client.", updatedAt: now })
      .where(eq(serviceRequests.id, current.id));
    await tx.insert(serviceRequestEvents).values({
      id: randomUUID(),
      serviceRequestId: current.id,
      eventType: "STATUS_UPDATED",
      visibility: "CLIENT",
      actorUserId: session.user.id,
      fromStatus: current.status,
      toStatus: "CANCELLED",
      message: "Request cancelled by the client.",
      createdAt: now,
    });
    return true;
  });
  if (!cancelled) redirect(`/client/requests/${requestId.data}?error=not-cancellable`);
  revalidatePath("/client/requests");
  redirect(`/client/requests/${requestId.data}?cancelled=1`);
}

export async function updateClientProfileAction(formData: FormData) {
  const session = await requireUser();
  await enforceActionRateLimit(session.user.id, "client");
  const parsed = z
    .object({
      name: z.string().trim().min(2).max(120),
      phone: z.string().trim().regex(/^\+[1-9]\d{6,14}$/),
    })
    .safeParse({
      name: formString(formData, "name"),
      phone: formString(formData, "phone"),
    });
  if (!parsed.success) redirect("/client/profile?error=invalid");

  if (isExperimentalMysqlIdentityEnabled()) {
    const updated = await mysqlUpdateClientProfile(
      session.user.id, parsed.data.name, encryptPii(parsed.data.phone, getPiiEncryptionKey()),
    );
    if (!updated) redirect("/client/profile?error=not-found");
    revalidatePath("/client");
    revalidatePath("/client/profile");
    redirect("/client/profile?updated=1");
  }
  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    const result = await tx
      .update(users)
      .set({
        name: parsed.data.name,
        phone: encryptPii(parsed.data.phone, getPiiEncryptionKey()),
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, session.user.id), eq(users.role, "user")))
      .returning({ id: users.id });
    if (!result[0]) return false;
    await tx.insert(auditLogs).values({
      id: randomUUID(),
      actorUserId: session.user.id,
      action: "CLIENT_PROFILE_UPDATED",
      targetType: "user",
      targetId: session.user.id,
      metadata: { changedFields: "name,phone" },
    });
    return true;
  });
  if (!updated) redirect("/client/profile?error=not-found");
  revalidatePath("/client");
  revalidatePath("/client/profile");
  redirect("/client/profile?updated=1");
}

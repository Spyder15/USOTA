import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { APIError } from "better-auth/api";
import { getAuth } from "@/lib/auth";
import { isAdminRole, isOperationsRole } from "@/lib/authorization";

export async function getCurrentSession() {
  try {
    return await getAuth().api.getSession({ headers: await headers() });
  } catch (error) {
    if (error instanceof APIError && error.body?.code === "ACCOUNT_SUSPENDED") {
      redirect("/account-suspended");
    }
    throw error;
  }
}

export async function requireUser() {
  const session = await getCurrentSession();
  if (!session) {
    redirect("/login");
  }
  if (session.user.accountStatus === "SUSPENDED") {
    redirect("/account-suspended");
  }
  return session;
}

export async function requireAdmin() {
  const session = await requireUser();
  if (!isAdminRole(session.user.role)) {
    redirect("/forbidden");
  }
  if (!session.user.twoFactorEnabled) redirect("/mfa/setup");
  if (!session.session.mfaVerified) redirect("/mfa/verify");
  return session;
}

export async function requireOperationsUser() {
  const session = await requireUser();
  if (!isOperationsRole(session.user.role)) {
    redirect("/forbidden");
  }
  if (!session.user.twoFactorEnabled) redirect("/mfa/setup");
  if (!session.session.mfaVerified) redirect("/mfa/verify");
  return session;
}

import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getAuth } from "@/lib/auth";
import { isAdminRole, isOperationsRole } from "@/lib/authorization";

export async function getCurrentSession() {
  return getAuth().api.getSession({ headers: await headers() });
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
  return session;
}

export async function requireOperationsUser() {
  const session = await requireUser();
  if (!isOperationsRole(session.user.role)) {
    redirect("/forbidden");
  }
  return session;
}

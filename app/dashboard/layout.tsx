import { PortalHeader } from "@app/ui/portal-header";
import { requireUser } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireUser();
  return (
    <>
      <PortalHeader name={session.user.name} />
      {children}
    </>
  );
}

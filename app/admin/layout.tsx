import { PortalHeader } from "@app/ui/portal-header";
import { requireAdmin } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireAdmin();
  return (
    <>
      <PortalHeader admin name={session.user.name} />
      {children}
    </>
  );
}

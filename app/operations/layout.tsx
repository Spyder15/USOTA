import { PortalHeader } from "@app/ui/portal-header";
import { requireOperationsUser } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function OperationsLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireOperationsUser();
  return (
    <>
      <PortalHeader
        area="operations"
        name={session.user.name}
        role={session.user.role}
      />
      {children}
    </>
  );
}

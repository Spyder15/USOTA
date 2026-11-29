import { PortalHeader } from "@app/ui/portal-header";
import { requireUser } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function ClientLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireUser();
  return (
    <>
      <PortalHeader area="client" name={session.user.name} />
      {children}
    </>
  );
}

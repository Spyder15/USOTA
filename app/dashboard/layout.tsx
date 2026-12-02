import { requireFinancialUser } from "@/lib/access";
import { FinancialPortalHeader } from "@app/ui/financial-portal-header";

export default async function DashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireFinancialUser();
  return (
    <>
      <FinancialPortalHeader area="member" name={session.user.name} role={session.user.role} />
      {children}
    </>
  );
}

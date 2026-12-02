import { requireFinancialAdmin } from "@/lib/access";
import { FinancialPortalHeader } from "@app/ui/financial-portal-header";

export default async function AdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const session = await requireFinancialAdmin();
  return (
    <>
      <FinancialPortalHeader area="admin" name={session.user.name} role={session.user.role} />
      {children}
    </>
  );
}

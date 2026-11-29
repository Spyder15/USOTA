import { redirect } from "next/navigation";

export default function LegacyDashboardLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  void children;
  redirect("/client");
}

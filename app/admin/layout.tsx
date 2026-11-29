import { redirect } from "next/navigation";

export default function LegacyAdminLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  void children;
  redirect("/operations");
}

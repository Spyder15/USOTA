import type { Metadata, Viewport } from "next";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "First Flight Fare — Travel Services & Operations Support",
    template: "%s | First Flight Fare",
  },
  description:
    "Travel service enquiries and business operations support from First Flight Fare. Flight search and booking integrations are not currently connected.",
  applicationName: "First Flight Fare",
  metadataBase: new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000"),
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  themeColor: "#142a3a",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html data-scroll-behavior="smooth" lang="en">
      <body>{children}</body>
    </html>
  );
}

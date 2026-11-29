import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "USOTA — A transparent funding framework",
  description:
    "Learn about USOTA's planned founding-member and crowdfunding phases, including terms that still require confirmation.",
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

import type { ReactNode } from "react";
import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";

export function InfoPage({
  kicker,
  title,
  intro,
  children,
}: {
  kicker: string;
  title: string;
  intro: string;
  children: ReactNode;
}) {
  return (
    <>
      <SiteHeader />
      <main className="info-main">
        <header className="info-hero">
          <span className="section-kicker">{kicker}</span>
          <h1>{title}</h1>
          <p>{intro}</p>
        </header>
        <div className="info-content">{children}</div>
      </main>
      <SiteFooter />
    </>
  );
}

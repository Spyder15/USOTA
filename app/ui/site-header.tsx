"use client";

import Link from "next/link";
import { useState } from "react";
import { BrandMark } from "./brand-mark";

const links = [
  { label: "Travel Services", href: "/travel" },
  { label: "Corporate Solutions", href: "/corporate" },
  { label: "About Us", href: "/about" },
  { label: "Contact", href: "/contact" },
  { label: "Support", href: "/support" },
];

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link aria-label="First Flight Fare home" className="brand" href="/">
          <BrandMark />
          <span className="brand-wordmark">First Flight <strong>Fare</strong></span>
        </Link>
        <nav aria-label="Main navigation" className="main-nav">
          <Link href="/">Home</Link>
          {links.map((link) => (
            <Link href={link.href} key={link.href}>{link.label}</Link>
          ))}
        </nav>
        <div className="header-actions">
          <Link className="header-signin" href="/login">Sign in</Link>
          <Link className="button button-dark button-small" href="/client">Client Portal</Link>
          <button
            aria-expanded={menuOpen}
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            className="menu-toggle"
            onClick={() => setMenuOpen(!menuOpen)}
            type="button"
          >
            <span />
            <span />
          </button>
        </div>
      </div>
      {menuOpen && (
        <nav aria-label="Mobile navigation" className="mobile-nav">
          <Link href="/" onClick={() => setMenuOpen(false)}>Home</Link>
          {links.map((link) => (
            <Link href={link.href} key={link.href} onClick={() => setMenuOpen(false)}>
              {link.label}
            </Link>
          ))}
          <Link href="/login" onClick={() => setMenuOpen(false)}>Sign in</Link>
          <Link href="/client" onClick={() => setMenuOpen(false)}>Client Portal</Link>
        </nav>
      )}
    </header>
  );
}

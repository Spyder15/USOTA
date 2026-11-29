import { getPublicBusinessRules } from "@/server/dashboard";
import type { RuleStatus } from "@/lib/business-rules";

export const dynamic = "force-dynamic";

const statusLabels: Record<RuleStatus, string> = {
  CONFIRMED: "Stated",
  PENDING_CLARIFICATION: "Terms pending",
  DISABLED_PENDING_APPROVAL: "Disabled",
};

const phases = [
  {
    number: "01",
    title: "Founding members",
    detail:
      "A stated goal of 100 founding members, with a minimum contribution of $3,000 USDT. Participation and withdrawal terms still need to be finalized.",
    label: "Planned phase",
  },
  {
    number: "02",
    title: "Crowdfunding",
    detail:
      "A proposed $500–$5,000 USDT deposit range and a stated 2× target over 20 months. The interpretation and payout rules are unresolved; returns are not guaranteed.",
    label: "Terms pending",
  },
  {
    number: "03",
    title: "Referral & community",
    detail:
      "Direct referrals and binary income have been described, but eligibility, placement, timing, caps, and other calculation rules require approval.",
    label: "Rules pending",
  },
];

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
      <path d="M4.2 10h11.6m-5-5 5 5-5 5" />
    </svg>
  );
}

export default async function Home() {
  let rules: Awaited<ReturnType<typeof getPublicBusinessRules>> = [];
  let rulesUnavailable = false;
  try {
    rules = await getPublicBusinessRules();
  } catch {
    rulesUnavailable = true;
  }

  return (
    <>
      <header className="site-header">
        <a aria-label="USOTA home" className="brand" href="#">
          <span className="brand-mark">U</span>
          <span>USOTA</span>
        </a>
        <nav aria-label="Main navigation" className="main-nav">
          <a href="#overview">Overview</a>
          <a href="#phases">How it works</a>
          <a href="#terms">Terms status</a>
        </nav>
        <div className="public-auth-links">
          <a className="header-link" href="/login">Sign in</a>
          <a className="button button-primary public-join-link" href="/register">Create account</a>
        </div>
      </header>

      <main>
        <section aria-labelledby="hero-title" className="hero">
          <div className="hero-copy">
            <div className="eyebrow">
              <span className="eyebrow-dot" />
              A funding framework in development
            </div>
            <h1 id="hero-title">
              Building the next chapter,
              <br />
              <span>with clarity.</span>
            </h1>
            <p className="hero-description">
              USOTA is developing a community funding platform. Explore the
              proposed phases, see what has been stated, and know which terms
              still need to be confirmed.
            </p>
            <div className="hero-actions">
              <a className="button button-primary" href="#phases">
                Explore the framework <ArrowIcon />
              </a>
              <a className="text-link" href="#terms">
                See what&apos;s still pending
              </a>
            </div>
            <div className="trust-note">
              <span className="trust-icon" aria-hidden="true">
                i
              </span>
              No deposits are being accepted through this site.
            </div>
          </div>

          <div aria-label="USOTA funding framework illustration" className="hero-art">
            <div className="art-glow" />
            <div className="orbit orbit-one" />
            <div className="orbit orbit-two" />
            <div className="orbit orbit-three" />
            <div className="orbit-point point-one" />
            <div className="orbit-point point-two" />
            <div className="orbit-point point-three" />
            <div className="art-center">
              <span className="center-logo">U</span>
              <span>USOTA</span>
              <small>COMMUNITY FUNDING</small>
            </div>
            <div className="art-tag tag-top">
              <span className="tag-dot green" /> Transparent by design
            </div>
            <div className="art-tag tag-bottom">
              <span className="tag-dot blue" /> Rules before returns
            </div>
          </div>
        </section>

        <section aria-label="Project overview" className="metrics" id="overview">
          <div className="metric">
            <span className="metric-value">100</span>
            <span className="metric-label">Founding member target</span>
            <span className="metric-note">Stated project goal</span>
          </div>
          <div className="metric">
            <span className="metric-value">$3,000</span>
            <span className="metric-label">Founding contribution minimum</span>
            <span className="metric-note">USDT equivalent</span>
          </div>
          <div className="metric">
            <span className="metric-value">2 phases</span>
            <span className="metric-label">Planned funding structure</span>
            <span className="metric-note">Terms are being developed</span>
          </div>
          <div className="metric metric-status">
            <span className="status-indicator">
              <span />
              In development
            </span>
            <span className="metric-label">Platform status</span>
            <span className="metric-note">No live payment processing</span>
          </div>
        </section>

        <section aria-labelledby="phases-title" className="section phases-section" id="phases">
          <div className="section-heading">
            <div>
              <span className="section-kicker">The framework</span>
              <h2 id="phases-title">A phased approach.</h2>
            </div>
            <p>
              The outline below reflects current project statements. It is not
              an offer, a promise of returns, or a substitute for final terms.
            </p>
          </div>
          <div className="phase-grid">
            {phases.map((phase) => (
              <article className="phase-card" key={phase.number}>
                <div className="phase-topline">
                  <span className="phase-number">{phase.number}</span>
                  <span className="phase-label">{phase.label}</span>
                </div>
                <h3>{phase.title}</h3>
                <p>{phase.detail}</p>
                <a className="phase-link" href="#terms">
                  Review terms status <ArrowIcon />
                </a>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="terms-title" className="section terms-section" id="terms">
          <div className="section-heading terms-heading">
            <div>
              <span className="section-kicker">Clarity first</span>
              <h2 id="terms-title">What&apos;s defined—and what isn&apos;t.</h2>
            </div>
            <p>
              Important financial and operational terms remain subject to
              confirmation. No unresolved term is treated as an active
              calculation or payment rule.
            </p>
          </div>
          {rulesUnavailable ? (
            <div className="error-state compact-error" role="status">
              <strong>Terms status is temporarily unavailable.</strong>
              <span>Refresh after the application database is available. No default rules were substituted.</span>
            </div>
          ) : rules.length === 0 ? (
            <div className="empty-state">
              <strong>No rule records are available</strong>
              <span>Seed the local database to populate the current rules register.</span>
            </div>
          ) : (
          <div className="rule-list">
            {rules.map((rule) => (
              <article className="rule-row" key={rule.id}>
                <div className="rule-copy">
                  <h3>{rule.label}</h3>
                  {rule.note && <p>{rule.note}</p>}
                </div>
                <span className="rule-value">{rule.value}</span>
                <span className={`rule-status status-${rule.status.toLowerCase()}`}>
                  {statusLabels[rule.status]}
                </span>
              </article>
            ))}
          </div>
          )}
        </section>

        <section aria-labelledby="disclaimer-title" className="disclosure">
          <div className="disclosure-icon" aria-hidden="true">!</div>
          <div>
            <h2 id="disclaimer-title">Important information</h2>
            <p>
              Any return figures shown here are project targets only and are
              not guaranteed. The exact meaning of the stated 2× target,
              funding terms, withdrawal and refund conditions, and applicable
              legal disclosures have not been finalized. USOTA has not
              provided verified company registration, regulatory, audit, or
              performance information on this site. Do not send funds or
              sensitive identity documents through this website.
            </p>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <a aria-label="USOTA home" className="brand footer-brand" href="#">
          <span className="brand-mark">U</span>
          <span>USOTA</span>
        </a>
        <span className="footer-copy">A funding framework in development.</span>
        <span className="footer-copy">© {new Date().getFullYear()} USOTA</span>
      </footer>
    </>
  );
}

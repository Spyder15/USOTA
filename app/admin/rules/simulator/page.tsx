import {
  buildSyntheticRuleScenarios,
  type HypotheticalIncomeEstimate,
} from "@/lib/referral-rule-simulation";
import { requireFinancialAdmin } from "@/lib/access";

export const dynamic = "force-dynamic";

const UNIT_DECIMALS = 6;

function formatSyntheticUnits(baseUnits: bigint) {
  const divisor = 10n ** BigInt(UNIT_DECIMALS);
  const whole = baseUnits / divisor;
  const fraction = (baseUnits % divisor).toString().padStart(UNIT_DECIMALS, "0");
  return `${whole}.${fraction}`;
}

function formatHypotheticalIncome(estimate: HypotheticalIncomeEstimate) {
  if (estimate.exactBaseUnits === null) {
    return `${estimate.numeratorBaseUnits} / ${estimate.denominator} synthetic base units`;
  }
  return `${formatSyntheticUnits(estimate.exactBaseUnits)} synthetic units`;
}

export default async function RuleSimulatorPage() {
  await requireFinancialAdmin();
  if (process.env.NODE_ENV === "production") {
    return (
      <main className="portal-main">
        <div className="portal-page-heading">
          <div>
            <span className="section-kicker">Administration</span>
            <h1>Proposed rule scenarios</h1>
            <p>
              Hypothetical rule calculations are unavailable in production.
            </p>
          </div>
          <span className="state-pill">Production calculations disabled</span>
        </div>
      </main>
    );
  }

  const scenarios = buildSyntheticRuleScenarios();

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration · simulation only</span>
          <h1>Proposed rule scenarios</h1>
          <p>
            Fixed synthetic examples illustrate arithmetic for unapproved
            proposals. No member, deposit, investment, or ledger data is read.
          </p>
        </div>
        <span className="state-pill">Hypothetical · no value</span>
      </div>

      <div className="notice notice-error" role="note">
        These examples are not actual earnings, balances, eligibility decisions,
        forecasts, or approved financial calculations. The simulator has no
        ledger or payment integration.
      </div>

      <div className="admin-tool-grid">
        <section aria-labelledby="direct-scenario-title" className="portal-panel">
          <div>
            <span className="section-kicker">Proposed 5% direct rate</span>
            <h2 id="direct-scenario-title">Direct-referral example</h2>
            <dl className="detail-list">
              <div>
                <dt>Assumed synthetic eligible base</dt>
                <dd>
                  {formatSyntheticUnits(
                    scenarios.directReferral.assumedEligibleDepositBaseUnits,
                  )}{" "}
                  synthetic units
                </dd>
              </div>
              <div>
                <dt>Illustrative arithmetic</dt>
                <dd>
                  {formatHypotheticalIncome(scenarios.directReferral)}
                </dd>
              </div>
            </dl>
            <p className="muted-note">
              The full assumed deposit is treated as eligible only for this
              example. The eligible base, reversals, timing, cap treatment, and
              payment rules remain unresolved.
            </p>
          </div>
        </section>

        <section aria-labelledby="binary-scenario-title" className="portal-panel">
          <div>
            <span className="section-kicker">Proposed 1:1 match</span>
            <h2 id="binary-scenario-title">Synthetic weaker-leg example</h2>
            <dl className="detail-list">
              <div>
                <dt>Synthetic month</dt>
                <dd>{scenarios.binaryMatch.month}</dd>
              </div>
              <div>
                <dt>Left / right assumed ROI volume</dt>
                <dd>
                  {formatSyntheticUnits(
                    scenarios.binaryMatch.leftVolumeBaseUnits,
                  )}{" "}
                  /{" "}
                  {formatSyntheticUnits(
                    scenarios.binaryMatch.rightVolumeBaseUnits,
                  )}{" "}
                  synthetic units
                </dd>
              </div>
              <div>
                <dt>Hypothetical weaker-leg match</dt>
                <dd>
                  {formatSyntheticUnits(
                    scenarios.binaryMatch.hypotheticalMatchBaseUnits,
                  )}{" "}
                  synthetic units
                </dd>
              </div>
              <div>
                <dt>Direct sponsor volume excluded</dt>
                <dd>
                  {formatSyntheticUnits(
                    scenarios.binaryMatch.excludedDirectSponsorVolumeBaseUnits,
                  )}{" "}
                  synthetic units
                </dd>
              </div>
            </dl>
            <p className="muted-note">
              Legs and eligible ROI volumes are inputs to this fixture, not
              placement outputs. Placement, eligibility, cycle frequency,
              carry-forward, caps, and payout terms remain unresolved.
            </p>
          </div>
        </section>

        <section aria-labelledby="cap-scenario-title" className="portal-panel">
          <div>
            <span className="section-kicker">Proposed 3× cap concept</span>
            <h2 id="cap-scenario-title">Illustrative cap arithmetic</h2>
            <dl className="detail-list">
              <div>
                <dt>Assumed self-investment</dt>
                <dd>
                  {formatSyntheticUnits(scenarios.cap.selfInvestmentBaseUnits)}{" "}
                  synthetic units
                </dd>
              </div>
              <div>
                <dt>Proposed 3× threshold</dt>
                <dd>
                  {formatSyntheticUnits(scenarios.cap.proposedCapBaseUnits)}{" "}
                  synthetic units
                </dd>
              </div>
              <div>
                <dt>Arithmetic difference from assumed tracked amount</dt>
                <dd>
                  {formatSyntheticUnits(
                    scenarios.cap.hypotheticalArithmeticHeadroomBaseUnits,
                  )}{" "}
                  synthetic units
                </dd>
              </div>
              <div>
                <dt>Re-top-up eligibility</dt>
                <dd>Not modeled · unspecified</dd>
              </div>
            </dl>
            <p className="muted-note">
              The tracked amount is synthetic and its category is not defined.
              Cap inclusion, exclusions, interaction, and any re-top-up
              conditions are unresolved.
            </p>
          </div>
        </section>
      </div>

      <div className="pending-rule-note">
        All outputs are in synthetic units with no monetary value. These
        calculations are isolated from production member records and financial
        posting services. Rewards and Active Builder Fund remain disabled.
      </div>
    </main>
  );
}

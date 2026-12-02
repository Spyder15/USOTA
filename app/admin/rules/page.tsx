import {
  decideBusinessRuleAction,
  proposeBusinessRuleAction,
} from "@app/admin/ledger-actions";
import {
  getBinaryTreeSettings,
  getBusinessRuleApprovalData,
} from "@/server/ledger";
import { requireFinancialAdmin } from "@/lib/access";

export const dynamic = "force-dynamic";

type AdminRulesPageProps = {
  searchParams: Promise<{ notice?: string; error?: string }>;
};

const statusLabels = {
  CONFIRMED: "Confirmed",
  PENDING_CLARIFICATION: "Pending clarification",
  DISABLED_PENDING_APPROVAL: "Disabled pending approval",
} as const;

const noticeLabels: Record<string, string> = {
  "proposal-created": "Immutable version proposal recorded.",
  "decision-recorded": "Approval decision and audit event recorded.",
};

const errorLabels: Record<string, string> = {
  "invalid-proposal": "Complete the proposal fields and provide a reason of at least 10 characters.",
  "invalid-decision": "Select a valid decision and provide a reason of at least 10 characters.",
  "confirmed-proposals-disabled": "Confirmed-rule proposals are disabled pending explicit approval.",
  "approvals-disabled": "Rule approvals are disabled; no rule status was changed.",
  "self-approval": "A proposal must be approved by a different administrator.",
};

export default async function AdminRulesPage({
  searchParams,
}: AdminRulesPageProps) {
  await requireFinancialAdmin();
  const [params, data, binarySettings] = await Promise.all([
    searchParams,
    getBusinessRuleApprovalData(),
    getBinaryTreeSettings(),
  ]);
  const approvalsEnabled = process.env.BUSINESS_RULE_APPROVALS_ENABLED === "true";

  return (
    <main className="portal-main">
      <div className="portal-page-heading">
        <div>
          <span className="section-kicker">Administration</span>
          <h1>Business rules & approval history</h1>
          <p>
            Proposals and decisions are versioned and audited. An unresolved
            rule is not treated as active, and approval controls remain gated.
          </p>
        </div>
        <a className="button button-outline" href="/admin/rules/simulator">
          View synthetic rule scenarios
        </a>
      </div>
      {params.notice && (
        <p aria-live="polite" className="notice notice-success">
          {noticeLabels[params.notice] ?? "The action was recorded."}
        </p>
      )}
      {params.error && (
        <p aria-live="polite" className="notice notice-error">
          {errorLabels[params.error] ?? "The requested rule action could not be completed."}
        </p>
      )}

      <section aria-labelledby="current-rules-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="current-rules-title">Current rule register</h2>
        </div>
        {data.rules.length === 0 ? (
          <div className="empty-state">
            <strong>No business rules are registered</strong>
            <span>Run the local synthetic seed command to load the status register.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Rule</th><th>Current value</th><th>Status</th><th>Version</th><th>Notes</th><th>Last updated</th></tr>
              </thead>
              <tbody>
                {data.rules.map((rule) => (
                  <tr key={rule.id}>
                    <td><strong>{rule.label}</strong></td>
                    <td>{rule.value}</td>
                    <td>
                      <span className={`state-pill rule-status-${rule.status.toLowerCase()}`}>
                        {statusLabels[rule.status]}
                      </span>
                    </td>
                    <td>{rule.version}</td>
                    <td>{rule.note ?? "—"}</td>
                    <td>{rule.updatedAt.toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="rule-proposals-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <h2 id="rule-proposals-title">Propose a new version</h2>
            <p className="muted-note">
              A proposal does not change the active rule. Confirmed status is
              unavailable while BUSINESS_RULE_APPROVALS_ENABLED is false.
            </p>
          </div>
        </div>
        <div className="admin-tool-grid">
          {data.rules.map((rule) => (
            <form action={proposeBusinessRuleAction} className="portal-form portal-panel" key={rule.id}>
              <strong>{rule.label}</strong>
              <input name="ruleId" type="hidden" value={rule.id} />
              <label>
                Proposed value
                <input defaultValue={rule.value} maxLength={1000} name="value" required />
              </label>
              <label>
                Proposed status
                <select defaultValue={rule.status} name="status" required>
                  <option value="PENDING_CLARIFICATION">Pending clarification</option>
                  <option value="DISABLED_PENDING_APPROVAL">Disabled pending approval</option>
                  <option disabled={!approvalsEnabled} value="CONFIRMED">Confirmed (approval gate required)</option>
                </select>
              </label>
              <label>
                Note
                <input defaultValue={rule.note ?? ""} maxLength={1000} name="note" />
              </label>
              <label>
                Proposal reason (minimum 10 characters)
                <input maxLength={500} minLength={10} name="reason" required />
              </label>
              <button className="button button-outline" type="submit">Save immutable proposal</button>
            </form>
          ))}
        </div>
      </section>

      <section aria-labelledby="rule-history-title" className="portal-section">
        <div className="portal-section-heading">
          <div>
            <h2 id="rule-history-title">Version and approval history</h2>
            <p className="muted-note">
              Approvals enabled: {approvalsEnabled ? "Yes (explicit local configuration)" : "No"}.
              A proposer cannot approve their own version.
            </p>
          </div>
        </div>
        {data.versions.length === 0 ? (
          <div className="empty-state">
            <strong>No version history</strong>
            <span>Migration baseline snapshots and later proposals appear here.</span>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Rule / version</th><th>Value / status</th><th>Proposed by</th><th>Reason</th><th>Decision</th></tr>
              </thead>
              <tbody>
                {data.versions.map((version) => (
                  <tr key={version.id}>
                    <td>
                      {version.label}
                      <br /><span className="muted-note">v{version.version} · {version.createdAt.toLocaleString()}</span>
                    </td>
                    <td>
                      {version.value}
                      <br /><span className="state-pill">{version.status}</span>
                      {version.note && <><br /><span className="muted-note">{version.note}</span></>}
                    </td>
                    <td>
                      {version.proposer?.name ?? version.proposedBy}
                      {version.proposer?.email && <><br /><span className="muted-note">{version.proposer.email}</span></>}
                    </td>
                    <td>{version.reason}</td>
                    <td>
                      {version.decision ? (
                        <>
                          <span className="state-pill">{version.decision.decision}</span>
                          <br />{version.decision.approverName ?? version.decision.approverUserId}
                          <br /><span className="muted-note">{version.decision.reason}</span>
                          <br /><span className="muted-note">{version.decision.decidedAt.toLocaleString()}</span>
                        </>
                      ) : (
                        <form action={decideBusinessRuleAction} className="portal-form">
                          <input name="versionId" type="hidden" value={version.id} />
                          <label>
                            Decision reason
                            <input maxLength={500} minLength={10} name="reason" required />
                          </label>
                          <div className="inline-action">
                            <button className="small-button" name="decision" type="submit" value="APPROVED" disabled={!approvalsEnabled}>
                              Approve
                            </button>
                            <button className="small-button small-button-muted" name="decision" type="submit" value="REJECTED">
                              Reject
                            </button>
                          </div>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="binary-placement-title" className="portal-section">
        <div className="portal-section-heading">
          <h2 id="binary-placement-title">Binary placement model</h2>
        </div>
        <div className="portal-panel">
          <p>
            Data model supports sponsor, parent, and left/right leg references.
            Automatic placement, team-volume matching, carry-forward, and
            payout calculations are not implemented or enabled.
          </p>
          <p>
            Placement enabled: <strong>{binarySettings?.placementEnabled ? "Yes" : "No"}</strong>
            {" · "}
            Volume calculations enabled: <strong>{binarySettings?.volumeCalculationsEnabled ? "Yes" : "No"}</strong>
          </p>
          <p className="muted-note">
            Current rule status: {data.rules.find((rule) => rule.id === "binary-income")?.status ?? "Not registered"}.
            Binary placement remains disabled pending owner-approved rules.
          </p>
        </div>
      </section>

      <div className="pending-rule-note">
        A configuration update is not legal or financial approval. All unresolved
        revenue sharing, withdrawal, crowdfunding return, cap, binary, reward,
        and Active Builder Fund terms remain unavailable for calculation or payout.
      </div>
    </main>
  );
}

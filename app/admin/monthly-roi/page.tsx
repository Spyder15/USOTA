import Link from "next/link";
import { requireFinancialAdmin } from "@/lib/access";
import { formatBaseUnits } from "@/lib/money";
import { getMonthlyContributionPreview, getMonthlyRoiClosings } from "@/server/monthly-roi";
import { createMonthlyRoiAction, updateMonthlyRoiAction } from "./actions";
import { pageResult, parsePage } from "@/lib/pagination";
import { Pagination } from "@app/ui/pagination";

export const dynamic = "force-dynamic";

function displayValue(value: string, kind: string) {
  return `${formatBaseUnits(value, 36)} ${kind === "PERCENT" ? "%" : "USDT"}`;
}

export default async function MonthlyRoiPage({ searchParams }: {
  searchParams: Promise<{ period?: string; notice?: string; error?: string; historyPage?: string }>;
}) {
  await requireFinancialAdmin();
  const params = await searchParams;
  const page = parsePage(params.historyPage);
  const closingPage = pageResult(await getMonthlyRoiClosings(undefined, undefined, page));
  const closings = closingPage.items;
  const selected = closings.find((closing) => closing.period === params.period) ??
    (params.period && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(params.period)
      ? (await getMonthlyRoiClosings(undefined, params.period))[0] : undefined);
  const preview = selected ? await getMonthlyContributionPreview(selected.period) : [];

  return <main className="portal-main">
    <div className="portal-page-heading"><div><span className="section-kicker">Administration</span>
      <h1>Monthly ROI input</h1>
      <p>Record actual monthly performance as an amount or percentage. No fixed return or distribution formula is applied.</p>
    </div></div>
    <div className="pending-rule-note">Finalizing locks the input record only. It does not post ROI, create member earnings or authorize payments. The 2× in 20 months figure is a target, not a guaranteed return.</div>
    {params.notice && <p className="notice notice-success" aria-live="polite">{params.notice === "duplicate" ? "A record for this period already exists; review it below." : "Monthly input saved and audit logged."}</p>}
    {params.error && <p className="notice notice-error" aria-live="polite">{params.error === "stale" ? "The record changed or is unavailable. Reload and review its current history." : "Enter a valid period, signed decimal and reason of 10 to 500 characters."}</p>}
    <section className="portal-section" aria-labelledby="create-monthly-roi">
      <div className="portal-section-heading"><h2 id="create-monthly-roi">Create input draft</h2></div>
      <form action={createMonthlyRoiAction} className="review-form">
        <label>Reporting month <input name="period" type="month" required /></label>
        <label>Input type <select name="inputKind" required><option value="PERCENT">Percentage</option><option value="USDT_AMOUNT">USDT amount</option></select></label>
        <label>Performance input <input name="value" inputMode="decimal" maxLength={80} required /></label>
        <label>Source or reason <input name="reason" minLength={10} maxLength={500} required /></label>
        <button className="small-button" type="submit">Save draft and preview</button>
      </form>
    </section>
    <section className="portal-section" aria-labelledby="monthly-history">
      <div className="portal-section-heading"><h2 id="monthly-history">Monthly input history</h2></div>
      {closings.length === 0 ? <div className="empty-state"><strong>No monthly inputs on this page</strong></div> :
        <div className="table-wrap"><table><thead><tr><th>Period</th><th>Current input</th><th>Status</th><th>Revision</th></tr></thead>
          <tbody>{closings.map((closing) => <tr key={closing.id}>
            <td><Link href={`/admin/monthly-roi?period=${closing.period}&historyPage=${page}`}>{closing.period}</Link></td>
            <td>{displayValue(closing.currentValue, closing.currentKind)}</td>
            <td>{closing.finalized ? "Input finalized; not posted" : "Draft; not posted"}</td><td>{closing.revision}</td>
          </tr>)}</tbody></table><p className="muted-note">Inputs are not member balances.</p></div>}
      <Pagination path="/admin/monthly-roi" name="historyPage" page={page} hasNextPage={closingPage.hasNextPage} label="monthly-history" title="Monthly input history" />
    </section>
    {selected && <section className="portal-section" aria-labelledby="monthly-preview">
      <div className="portal-section-heading"><h2 id="monthly-preview">Preview · {selected.period}</h2></div>
      <p>Entered input: <strong>{displayValue(selected.currentValue, selected.currentKind)}</strong>. Contribution totals below are posted verified deposits recorded during the UTC month, grouped by phase and token; they are not an eligible allocation base.</p>
      <p>No member allocation or return can be calculated until the formula, eligibility and funding rules are approved.</p>
      {preview.length === 0 ? <div className="empty-state"><strong>No posted contributions recorded in this period</strong></div> :
        <div className="table-wrap"><table><thead><tr><th>Phase</th><th>Token identity</th><th>Contributions</th><th>Total principal</th></tr></thead>
          <tbody>{preview.map((row) => <tr key={JSON.stringify([row.phase, row.assetCode, row.tokenDecimals, row.network, row.tokenContract])}>
            <td>{row.phase}</td><td>{row.assetCode} · {row.network}<br /><span className="mono-cell">{row.tokenContract}</span></td>
            <td>{row.contributionCount}</td><td>{formatBaseUnits(row.totalBaseUnits, row.tokenDecimals)} {row.assetCode}</td>
          </tr>)}</tbody></table></div>}
      <h3>{selected.finalized ? "Record a correction" : "Revise draft"}</h3>
      <form action={updateMonthlyRoiAction} className="review-form">
        <input type="hidden" name="closingId" value={selected.id} /><input type="hidden" name="period" value={selected.period} />
        <input type="hidden" name="revision" value={selected.revision} /><input type="hidden" name="action" value={selected.finalized ? "CORRECTED" : "REVISED"} />
        <label>Input type <select name="inputKind" defaultValue={selected.currentKind}><option value="PERCENT">Percentage</option><option value="USDT_AMOUNT">USDT amount</option></select></label>
        <label>Performance input <input name="value" inputMode="decimal" maxLength={80} defaultValue={formatBaseUnits(selected.currentValue, 36)} required /></label>
        <label>Reason <input name="reason" minLength={10} maxLength={500} required /></label>
        <button className="small-button" type="submit">{selected.finalized ? "Record correction" : "Revise input"}</button>
      </form>
      {!selected.finalized && <form action={updateMonthlyRoiAction} className="review-form">
        <input type="hidden" name="closingId" value={selected.id} /><input type="hidden" name="period" value={selected.period} />
        <input type="hidden" name="revision" value={selected.revision} /><input type="hidden" name="action" value="FINALIZED" />
        <label>Finalization reason <input name="reason" minLength={10} maxLength={500} required /></label>
        <button className="small-button" type="submit">Finalize input only</button>
      </form>}
      <h3>Input audit history</h3>
      <div className="table-wrap"><table><thead><tr><th>Revision</th><th>Action</th><th>Input</th><th>Actor</th><th>Recorded (UTC)</th><th>Reason</th></tr></thead>
        <tbody>
          {selected.history.map((event) => <tr key={event.id}><td>{event.revision}</td><td>{event.eventType}</td><td>{displayValue(event.valueScaled, event.inputKind)}</td><td className="mono-cell">{event.actorUserId}</td><td>{event.createdAt.toISOString()}</td><td>{event.reason}</td></tr>)}
          <tr><td>0</td><td>CREATED</td><td>{displayValue(selected.valueScaled, selected.inputKind)}</td><td className="mono-cell">{selected.createdBy}</td><td>{selected.createdAt.toISOString()}</td><td>{selected.reason}</td></tr>
        </tbody></table></div>
    </section>}
  </main>;
}

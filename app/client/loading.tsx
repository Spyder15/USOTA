export default function ClientLoading() {
  return (
    <main aria-busy="true" aria-live="polite" className="portal-main">
      <span className="section-kicker">Client portal</span>
      <h1>Loading your requests…</h1>
      <div className="loading-placeholder" />
    </main>
  );
}

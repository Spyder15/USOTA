export default function OperationsLoading() {
  return (
    <main aria-busy="true" aria-live="polite" className="portal-main">
      <span className="section-kicker">Travel operations</span>
      <h1>Loading request queue…</h1>
      <div className="loading-placeholder" />
    </main>
  );
}

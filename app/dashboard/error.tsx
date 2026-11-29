"use client";

export default function DashboardError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="portal-main">
      <div className="error-state" role="alert">
        <h1>Account data is temporarily unavailable.</h1>
        <p>Your records were not replaced with sample values. Try again shortly.</p>
        <button className="button button-primary" onClick={reset} type="button">
          Try again
        </button>
      </div>
    </main>
  );
}

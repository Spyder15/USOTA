"use client";

export default function OperationsError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="portal-main">
      <div className="error-state" role="alert">
        <strong>Operations data could not be loaded.</strong>
        <span>No request changes were saved. Try reloading this workspace.</span>
        <button className="button button-dark button-small" onClick={reset} type="button">Try again</button>
      </div>
    </main>
  );
}

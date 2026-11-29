"use client";

export default function ClientError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="portal-main">
      <div className="error-state" role="alert">
        <strong>We couldn’t load the client portal.</strong>
        <span>Your request data has not been changed. Try again in a moment.</span>
        <button className="button button-dark button-small" onClick={reset} type="button">Try again</button>
      </div>
    </main>
  );
}

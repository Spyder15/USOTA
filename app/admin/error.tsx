"use client";

export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="portal-main">
      <div className="error-state" role="alert">
        <h1>Administrative data is unavailable.</h1>
        <p>No account or financial records were changed.</p>
        <button className="button button-primary" onClick={reset} type="button">Try again</button>
      </div>
    </main>
  );
}

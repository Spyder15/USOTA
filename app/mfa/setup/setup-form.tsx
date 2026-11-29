"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function MfaSetup() {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; codes: string[] } | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    const form = new FormData(event.currentTarget);
    try {
      if (!setup) {
        const response = await fetch("/api/auth/two-factor/enable", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ password: form.get("password"), method: "totp" }),
        });
        if (!response.ok) throw new Error();
        const data = await response.json() as { totpURI: string; backupCodes: string[] };
        const secret = new URL(data.totpURI).searchParams.get("secret");
        if (!secret || !Array.isArray(data.backupCodes)) throw new Error();
        setSetup({ secret, codes: data.backupCodes });
      } else {
        const response = await fetch("/api/auth/two-factor/verify-totp", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code: String(form.get("code") ?? "").trim() }),
        });
        if (!response.ok) throw new Error();
        const signOut = await fetch("/api/auth/sign-out", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        if (!signOut.ok) throw new Error();
        router.replace("/login");
        router.refresh();
      }
    } catch {
      setError("The setup could not be completed. Check your password or code and try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      {!setup ? (
        <label>
          Current password
          <input autoComplete="current-password" name="password" required type="password" />
        </label>
      ) : (
        <>
          <p>Enter this setup key in your authenticator app:</p>
          <code>{setup.secret}</code>
          <p>Save these recovery codes now. Each can be used once; they cannot be shown again.</p>
          <ul>{setup.codes.map((code) => <li key={code}><code>{code}</code></li>)}</ul>
          <label>
            Authenticator code
            <input autoComplete="one-time-code" inputMode="numeric" name="code" pattern="[0-9]{6}" required />
          </label>
          <p>After verification, sign in again with your authenticator code.</p>
        </>
      )}
      {error && <p aria-live="polite" className="form-message form-error">{error}</p>}
      <button className="button button-primary" disabled={pending}>
        {pending ? "Please wait…" : setup ? "Verify and sign in again" : "Begin setup"}
      </button>
    </form>
  );
}

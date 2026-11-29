"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

export function MfaVerify() {
  const router = useRouter();
  const [recovery, setRecovery] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const data = new FormData(event.currentTarget);
      const response = await fetch(`/api/auth/two-factor/${recovery ? "verify-backup-code" : "verify-totp"}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: String(data.get("code") ?? "").trim() }),
      });
      if (!response.ok) throw new Error();
      router.replace("/operations");
      router.refresh();
    } catch {
      setError("The code could not be verified. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      <label>{recovery ? "Recovery code" : "Authenticator code"}
        <input autoComplete="one-time-code" name="code" required />
      </label>
      <label>
        <input checked={recovery} onChange={(event) => setRecovery(event.target.checked)} type="checkbox" />
        Use a one-time recovery code
      </label>
      {error && <p aria-live="polite" className="form-message form-error">{error}</p>}
      <button className="button button-primary" disabled={pending}>{pending ? "Please wait…" : "Verify code"}</button>
    </form>
  );
}

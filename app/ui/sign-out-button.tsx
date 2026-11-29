"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function signOut() {
    setPending(true);
    setFailed(false);
    let response: Response;
    try {
      response = await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
    } catch {
      setPending(false);
      setFailed(true);
      return;
    }
    if (!response.ok) {
      setPending(false);
      setFailed(true);
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  return (
    <div className="sign-out-control">
      <button
        className="button button-quiet"
        disabled={pending}
        onClick={signOut}
        type="button"
      >
        {pending ? "Signing out…" : "Sign out"}
      </button>
      {failed && (
        <span aria-live="polite" className="sign-out-error">
          Sign out failed. Try again.
        </span>
      )}
    </div>
  );
}

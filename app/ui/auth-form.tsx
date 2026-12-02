"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type AuthFormProps = {
  mode: "login" | "register";
  returnTo: string;
  referralCode?: string;
};

export function AuthForm({
  mode,
  returnTo,
  referralCode,
}: AuthFormProps) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [challenge, setChallenge] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const isRegister = mode === "register";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage("");

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim().toLowerCase();
    const password = String(formData.get("password") ?? "");

    try {
      const response = await fetch(
        challenge
          ? `/api/auth/two-factor/${recovery ? "verify-backup-code" : "verify-totp"}`
          : isRegister ? "/api/auth/sign-up/email" : "/api/auth/sign-in/email",
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            ...(isRegister && !challenge && referralCode
              ? { "x-usota-referral-code": referralCode }
              : {}),
          },
          body: JSON.stringify(
            challenge
              ? { code: String(formData.get("code") ?? "").trim() }
              : isRegister
              ? {
                  name: String(formData.get("name") ?? "").trim(),
                  email,
                  password,
                  phone: String(formData.get("phone") ?? "").trim(),
                }
              : { email, password },
          ),
        },
      );
      if (!response.ok) {
        setPending(false);
        setMessage(
          challenge
            ? "The code could not be verified. Check it or sign in again."
            : isRegister
            ? "We could not create your account. Check the details and try again."
            : "Email or password is incorrect.",
        );
        return;
      }
      const payload: unknown = await response.json();
      if (
        typeof payload === "object" && payload !== null &&
        "twoFactorRedirect" in payload && payload.twoFactorRedirect === true
      ) {
        setPending(false);
        setChallenge(true);
        return;
      }
    } catch {
      setPending(false);
      setMessage("The service is temporarily unavailable. Please try again.");
      return;
    }

    setPending(false);
    let destination = returnTo;
    try {
      const sessionResponse = await fetch("/api/auth/get-session", {
        credentials: "same-origin",
      });
      const sessionPayload: unknown = await sessionResponse.json();
      if (
        typeof sessionPayload === "object" &&
        sessionPayload !== null &&
        "user" in sessionPayload &&
        typeof sessionPayload.user === "object" &&
        sessionPayload.user !== null &&
        "role" in sessionPayload.user &&
        (sessionPayload.user.role === "admin" ||
          sessionPayload.user.role === "operations")
      ) {
        destination = "/operations";
      }
    } catch {
      destination = returnTo;
    }
    router.replace(destination);
    router.refresh();
  }

  return (
    <form className="portal-form" onSubmit={submit}>
      {!challenge && isRegister && (
        referralCode && <p className="field-note">Referral code: {referralCode}</p>
      )}
      {!challenge && isRegister && (
        <label>
          Full name
          <input
            autoComplete="name"
            maxLength={120}
            minLength={2}
            name="name"
            required
          />
        </label>
      )}
      {!challenge && isRegister && (
        <label>
          Contact number
          <input
            autoComplete="tel"
            maxLength={24}
            name="phone"
            placeholder="+15551234567"
            required
            type="tel"
          />
          <span className="field-note">Use international format, including country code.</span>
        </label>
      )}
      {!challenge && <label>
        Email address
        <input
          autoComplete="email"
          maxLength={254}
          name="email"
          required
          type="email"
        />
      </label>}
      {!challenge && <label>
        Password
        <input
          autoComplete={isRegister ? "new-password" : "current-password"}
          maxLength={128}
          minLength={isRegister ? 12 : 1}
          name="password"
          required
          type="password"
        />
        {isRegister && (
          <span className="field-note">Use at least 12 characters.</span>
        )}
      </label>}
      {challenge && (
        <>
          <label>
            {recovery ? "Recovery code" : "Authenticator code"}
            <input name="code" autoComplete="one-time-code" required />
          </label>
          <label>
            <input
              checked={recovery}
              onChange={(event) => setRecovery(event.target.checked)}
              type="checkbox"
            />
            Use a one-time recovery code
          </label>
        </>
      )}
      {message && (
        <p aria-live="polite" className="form-message form-error">
          {message}
        </p>
      )}
      <button className="button button-primary portal-submit" disabled={pending}>
        {pending ? "Please wait…" : challenge ? "Verify code" : isRegister ? "Create account" : "Sign in"}
      </button>
      <p aria-live="polite" className="form-message form-success">
        {pending ? "Securely checking your account…" : ""}
      </p>
    </form>
  );
}

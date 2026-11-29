import Link from "next/link";
import { AuthForm } from "@app/ui/auth-form";

export default function LoginPage() {
  return (
    <main className="auth-page">
      <section aria-labelledby="login-title" className="auth-card">
        <Link className="brand auth-brand" href="/">
          <span className="brand-mark">U</span>
          <span>USOTA</span>
        </Link>
        <span className="section-kicker">Member access</span>
        <h1 id="login-title">Welcome back.</h1>
        <p className="auth-intro">
          Sign in to view your account information and records.
        </p>
        <AuthForm mode="login" />
        <p className="auth-switch">
          New to USOTA? <Link href="/register">Create an account</Link>
        </p>
      </section>
    </main>
  );
}

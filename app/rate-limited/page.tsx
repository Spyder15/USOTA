import Link from "next/link";

export default function RateLimitedPage() {
  return (
    <main className="container">
      <h1>Too many requests</h1>
      <p>Please wait a minute before trying again.</p>
      <Link href="/">Return to home</Link>
    </main>
  );
}

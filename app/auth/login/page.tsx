import Link from "next/link";
import { login } from "./actions";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return <main className="auth-page"><section className="auth-panel"><div className="auth-brand"><i>S</i><div><b>ShiftPilot</b><span>Hospitality staffing operations</span></div></div><div><p className="eyebrow">SECURE WORKSPACE</p><h1>Welcome back</h1><p>Sign in to your agency, employee or client portal.</p></div><form action={login} className="auth-form"><label>Email address<input name="email" type="email" autoComplete="email" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>{error && <p className="form-error">{error}</p>}<button type="submit" className="primary">Sign in</button></form><small>New agency? <Link href="/auth/sign-up">Create an account</Link></small></section><aside className="auth-art"><div><span>Built for live operations</span><h2>Every shift, worker and client in one place.</h2><p>Secure scheduling, attendance, approvals and finance workflows for hospitality staffing teams.</p></div></aside></main>;
}

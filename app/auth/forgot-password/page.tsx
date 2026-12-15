import Link from "next/link";
import { requestReset } from "./actions";

export default async function ForgotPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-brand"><i>S</i><div><b>ShiftPilot</b><span>Account recovery</span></div></div>
        <div>
          <p className="eyebrow">PASSWORD RESET</p>
          <h1>Reset your password</h1>
          <p>We will email you a secure link. It brings you back to this workspace.</p>
        </div>
        <form action={requestReset} className="auth-form">
          <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
          {params.error && <p className="form-error">{params.error}</p>}
          {params.notice && <p className="form-notice">{params.notice}</p>}
          <button className="primary" type="submit">Email reset link</button>
        </form>
        <small><Link href="/auth/login">Back to sign in</Link></small>
      </section>
      <aside className="auth-art"><div><span>Private link</span><h2>The reset link only works for this account.</h2></div></aside>
    </main>
  );
}

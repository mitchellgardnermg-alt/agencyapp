import { updatePassword } from "./actions";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const params = await searchParams;
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-brand"><i>S</i><div><b>ShiftPilot</b><span>Choose a new password</span></div></div>
        <div>
          <p className="eyebrow">NEW PASSWORD</p>
          <h1>Set a password</h1>
          <p>Use at least 8 characters. You will sign in with it next time.</p>
        </div>
        <form action={updatePassword} className="auth-form">
          <label>New password<input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
          {params.error && <p className="form-error">{params.error}</p>}
          <button className="primary" type="submit">Save password</button>
        </form>
      </section>
      <aside className="auth-art"><div><span>One account</span><h2>Agency, worker and client access stay on the same sign-in.</h2></div></aside>
    </main>
  );
}

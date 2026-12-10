import Link from "next/link";
import { signUp } from "./actions";

export default async function SignUpPage({searchParams}:{searchParams:Promise<{error?:string}>}) {
  const {error}=await searchParams;
  return <main className="auth-page"><section className="auth-panel"><div className="auth-brand"><i>S</i><div><b>ShiftPilot</b><span>Start your staffing workspace</span></div></div><div><p className="eyebrow">AGENCY SETUP</p><h1>Create your account</h1><p>You’ll create your agency workspace on the next step.</p></div><form action={signUp} className="auth-form"><label>Full name<input name="fullName" required /></label><label>Email address<input name="email" type="email" required /></label><label>Password<input name="password" type="password" minLength={8} required /></label>{error&&<p className="form-error">{error}</p>}<button className="primary">Create account</button></form><small>Already registered? <Link href="/auth/login">Sign in</Link></small></section><aside className="auth-art"><div><span>Multi-portal by design</span><h2>Agency, worker and client operations—connected.</h2></div></aside></main>;
}

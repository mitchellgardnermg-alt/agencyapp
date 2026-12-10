import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAgency } from "./actions";

export default async function Onboarding({searchParams}:{searchParams:Promise<{error?:string;checkEmail?:string}>}){
  const params=await searchParams; const supabase=await createClient();
  const {data:{user}}=await supabase.auth.getUser();
  if(!user) redirect("/auth/login");
  return <main className="auth-page"><section className="auth-panel"><div className="auth-brand"><i>S</i><div><b>ShiftPilot</b><span>Workspace setup</span></div></div><div><p className="eyebrow">ONE LAST STEP</p><h1>Name your agency</h1><p>This creates your secure workspace and the initial hospitality roles.</p></div>{params.checkEmail&&<p className="form-error">If email confirmation is enabled, confirm your email and sign in before continuing.</p>}<form action={createAgency} className="auth-form"><label>Agency name<input name="agencyName" placeholder="Citywide Hospitality Staffing" required /></label>{params.error&&<p className="form-error">{params.error}</p>}<button className="primary">Create agency workspace</button></form></section><aside className="auth-art"><div><span>London-ready</span><h2>Your operations hub starts here.</h2></div></aside></main>;
}

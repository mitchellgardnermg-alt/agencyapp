import Link from "next/link";

export default function Home() {
  return (
    <main className="auth-page">
      <section className="auth-panel">
        <div className="auth-brand"><i>S</i><div><b>ShiftPilot</b><span>UK hospitality staffing</span></div></div>
        <div>
          <p className="eyebrow">FOR TEMP AGENCIES</p>
          <h1>Staff the shift. Keep the records.</h1>
          <p>Bookings, right-to-work checks, food hygiene, clock-in and client-approved timesheets for one agency — ready to host the next.</p>
        </div>
        <div className="intro">
          <Link className="primary" href="/auth/login">Sign in</Link>
          <Link className="secondary" href="/auth/sign-up">Create an agency</Link>
        </div>
      </section>
      <aside className="auth-art">
        <div>
          <span>London hours, sterling pay</span>
          <h2>A proper operations desk for temporary hospitality staff.</h2>
          <p>Workers see their shifts. Clients approve the hours. The agency locks pay only after that approval.</p>
        </div>
      </aside>
    </main>
  );
}

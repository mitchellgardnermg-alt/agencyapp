import Link from "next/link";
import { PublicFrame } from "@/components/public-frame";
import { PLANS } from "@/lib/domain/plans";

const FEATURES = [
  { title: "Book the week", body: "Clients, venues and roles live in one diary. Offers go to workers who are qualified, documented and actually free." },
  { title: "Right to work, before the shift", body: "A share code or a document, a check date, and an in-date Level 2 food hygiene certificate. Assignment stops when any of that is missing." },
  { title: "Clock in at the venue", body: "Workers clock in on their phone, inside the venue geofence. Breaks are deducted. The client approves the hours before anyone is paid." },
  { title: "Invoices and payroll from locked hours", body: "Finance raises a VAT invoice and a payroll CSV only from timesheets the client approved and the agency locked." },
  { title: "Offers that expire", body: "A shift offer lasts a few hours, then the next available worker is asked. Late clock-ins and expiring documents are emailed." },
  { title: "Your brand, their phone", body: "The worker and client portals use your name, colour and logo. Emails go out under your sender name." },
];

const QUESTIONS = [
  { q: "Who is ShiftPilot for?", a: "A UK hospitality temp agency that places chefs, waiting staff, bartenders and kitchen porters. One agency account. Your clients and your workers." },
  { q: "How does the trial work?", a: "A new agency can use ShiftPilot for 14 days. Checkout is in pounds through Stripe. If you subscribe during the trial, the remaining days are kept. There is no second trial." },
  { q: "What happens if the subscription is not paid?", a: "The agency desk becomes read-only: no new bookings, invites, offers or invoices. Workers can still clock in and clients can still approve hours already booked." },
  { q: "Where is worker data kept?", a: "In your Supabase project. Workers can download their data and ask for deletion. Right-to-work evidence is kept for the employment and for two years after they leave." },
];

function pounds(pence: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 }).format(pence / 100);
}

export default function HomePage() {
  return (
    <PublicFrame>
      <section className="hero-market">
        <p className="eyebrow">FOR UK HOSPITALITY AGENCIES</p>
        <h1>Run the week. Pay the hours you can stand behind.</h1>
        <p>ShiftPilot is the desk for a temp agency: bookings, compliance, geofenced clock-in, client-approved timesheets, invoices and payroll. Workers use it on their phone.</p>
        <div className="herocta">
          <Link className="primary" href="/auth/sign-up">Start the 14-day trial</Link>
          <a className="secondary" href="#pricing">See pricing</a>
        </div>
      </section>
      <section id="features" className="featuregrid">
        {FEATURES.map((feature) => (
          <article key={feature.title}>
            <h2>{feature.title}</h2>
            <p>{feature.body}</p>
          </article>
        ))}
      </section>
      <section id="pricing" className="pricing">
        <h2>Simple monthly pricing</h2>
        <p>Sterling, billed monthly. Cancel from the billing portal. Limits are active workers and recruiter seats. Clients do not count as seats.</p>
        <div className="planrow">
          {Object.values(PLANS).map((plan) => (
            <article key={plan.id} className="plancard">
              <b>{plan.name}</b>
              <strong>{pounds(plan.pricePence)}</strong>
              <span>per month</span>
              <span>{plan.activeWorkers} active workers</span>
              <span>{plan.recruiterSeats} recruiter seats</span>
              <Link className="primary" href="/auth/sign-up">Start trial</Link>
            </article>
          ))}
        </div>
      </section>
      <section id="faq" className="faq">
        <h2>Questions</h2>
        {QUESTIONS.map((item) => (
          <details key={item.q}>
            <summary>{item.q}</summary>
            <p>{item.a}</p>
          </details>
        ))}
      </section>
    </PublicFrame>
  );
}

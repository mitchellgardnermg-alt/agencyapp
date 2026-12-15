import { PublicFrame } from "@/components/public-frame";

export const metadata = { title: "Privacy notice — ShiftPilot" };

export default function PrivacyPage() {
  return (
    <PublicFrame>
      <article className="legal">
        <h1>Privacy notice</h1>
        <p>This notice explains how a hospitality agency using ShiftPilot handles personal data, and how ShiftPilot Ltd treats account data when it provides the software. It is written for the UK GDPR and the Data Protection Act 2018.</p>
        <h2>Who is responsible</h2>
        <p>The agency is the controller for worker, client and shift data it enters: names, contact details, right-to-work evidence, availability, attendance and pay. ShiftPilot is the processor for that data and the controller for the agency’s own subscription account, including the billing contact and Stripe customer id.</p>
        <h2>What is held</h2>
        <p>Identity and contact details, job roles, pay and charge rates, right-to-work and food-hygiene evidence, availability, shift offers, clock-in location at the venue, timesheets, invoices, and messages sent about offers, late clock-ins and expiring documents. Card numbers are not stored. Stripe holds payment details.</p>
        <h2>Why it is held</h2>
        <p>To place workers, check the right to work, pay them, invoice clients, and keep a record the agency can show to the Home Office. The lawful bases the agency will usually rely on are contract, legal obligation (right to work) and legitimate interests in running a staffing business. Marketing from ShiftPilot to an agency owner is based on the contract for the software.</p>
        <h2>How long it is held</h2>
        <p>Right-to-work evidence is kept for the duration of the engagement and for two years after it ends, which is the period the Home Office expects an employer to be able to produce the check. Other worker data is kept while the person works with the agency and is then anonymised when a deletion request is completed, except where a longer statutory period applies. Billing records follow Stripe and UK tax retention.</p>
        <h2>Your rights</h2>
        <p>Workers can download their data from their profile and ask the agency to anonymise it. You can also complain to the Information Commissioner’s Office. The agency handles access, correction, deletion and objection requests for worker and client data. Contact the agency that invited you. Agency owners contact the address on their order for questions about the ShiftPilot account.</p>
        <h2>Where it is processed</h2>
        <p>The database is the Supabase project the agency configures. Email is sent with Resend and SMS with Twilio when the agency turns those on. Payments are processed by Stripe in the United Kingdom, in pounds.</p>
      </article>
    </PublicFrame>
  );
}

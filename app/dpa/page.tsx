import { PublicFrame } from "@/components/public-frame";

export const metadata = { title: "Data processing terms — ShiftPilot" };

export default function DpaPage() {
  return (
    <PublicFrame>
      <article className="legal">
        <h1>Data processing terms</h1>
        <p>These terms are the data processing agreement between the agency (the controller) and the ShiftPilot operator (the processor) for personal data the agency stores in the product. They are intended to meet Article 28 of the UK GDPR. They apply from the day the agency creates an account.</p>
        <h2>Subject matter</h2>
        <p>The processor hosts and operates the software so the agency can place temporary hospitality staff. Data subjects are the agency’s workers, client contacts and staff. Categories include identity, contact details, right-to-work and qualification evidence, availability, location at clock-in, hours and pay. Duration is the life of the account plus the retention periods in the privacy notice, including two years after employment for right-to-work evidence.</p>
        <h2>Instructions</h2>
        <p>The processor acts only on the agency’s documented instructions, which are these terms and the agency’s use of the product. The processor will tell the agency if an instruction appears to breach UK data protection law. The processor will not sell the agency’s worker or client data.</p>
        <h2>Security and people</h2>
        <p>Access to a live database is limited to the agency’s own Supabase project and to people who need it to run the service. Each agency’s rows are separated by row-level security. Staff roles inside an agency are limited: a scheduler cannot raise invoices, and finance cannot book shifts. The processor will make sure anyone it authorises to process the data is under a duty of confidence.</p>
        <h2>Sub-processors</h2>
        <p>The agency chooses the Supabase project. Email may be sent by Resend and SMS by Twilio when the agency supplies those credentials. Subscription payments are handled by Stripe. The processor remains responsible for the sub-processors it engages and will tell the agency of a material change.</p>
        <h2>Assistance and deletion</h2>
        <p>The product lets a worker export their data and lets an admin anonymise a worker record. Right-to-work documents are not deleted until two years after the recorded leaving date. On a written request at the end of the contract, the processor will delete or return the remaining personal data unless the law requires it to be kept. The processor will help the agency with access requests, security incidents and consultations with the ICO, taking into account the nature of the processing.</p>
        <h2>Breaches and audits</h2>
        <p>The processor will tell the agency without undue delay after becoming aware of a personal-data breach affecting the agency’s data. The agency may ask for the information it reasonably needs to show these terms are being met. International transfers, if a sub-processor is outside the UK, will use a UK transfer mechanism such as the IDTA or a UK adequacy regulation.</p>
      </article>
    </PublicFrame>
  );
}

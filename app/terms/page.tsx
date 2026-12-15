import { PublicFrame } from "@/components/public-frame";

export const metadata = { title: "Terms of use — ShiftPilot" };

export default function TermsPage() {
  return (
    <PublicFrame>
      <article className="legal">
        <h1>Terms of use</h1>
        <p>These terms cover an agency’s use of ShiftPilot. They are governed by the law of England and Wales. A worker or client using a portal does so under the agency’s instructions as well as these terms.</p>
        <h2>The service</h2>
        <p>ShiftPilot provides software for bookings, compliance records, clock-in, timesheets, invoices and payroll exports. The agency is responsible for the rates it sets, the people it places, and the checks it makes. The software blocks an assignment when right-to-work or food-hygiene evidence is missing or out of date. That is a control, not a legal opinion.</p>
        <h2>Trial and payment</h2>
        <p>A new agency may use the product for 14 days. After that, continued use of the desk requires a paid subscription: Starter, Growth or Pro, billed monthly in pounds through Stripe. If a payment fails or the subscription ends, the agency desk becomes read-only. Clock-in and client approval of hours already booked continue so a week in progress can be finished. Fees already paid are not refunded except where the Consumer Rights Act 2015 or another mandatory rule requires it. An agency can cancel in the Stripe billing portal.</p>
        <h2>Accounts and staff</h2>
        <p>The owner manages billing. Admins invite staff and edit clients. Schedulers book work and check documents. Finance locks timesheets and raises invoices. Each person keeps their own sign-in. The agency must remove access when someone leaves.</p>
        <h2>Acceptable use</h2>
        <p>Do not upload data you have no right to hold, do not attempt to read another agency’s records, and do not use the product to place someone you know is not allowed to work. Location is used only to confirm a clock-in is at the venue.</p>
        <h2>Liability</h2>
        <p>The product is provided with reasonable care. It is not a substitute for the agency’s own right-to-work process, payroll advice or insurance. Liability for loss of profit, loss of a placement, or a penalty arising from the agency’s own checks is excluded to the extent the law allows. Nothing excludes liability for death, personal injury caused by negligence, or fraud.</p>
      </article>
    </PublicFrame>
  );
}

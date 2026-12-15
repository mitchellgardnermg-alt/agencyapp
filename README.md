# ShiftPilot

Operations software for a UK hospitality temp agency: bookings, compliance, clock-in and client-approved timesheets.

## Local development

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` and set the Supabase URL, publishable key and site URL. In the Supabase dashboard, allow `${NEXT_PUBLIC_SITE_URL}/auth/callback` as a redirect URL and enable email sign-in. Magic-link invites and password resets use Supabase Auth email.

Apply every file in `supabase/migrations`, in filename order, to the Supabase project those environment variables point at. This repository does not name a Supabase project.

Offer, late clock-in and document-expiry emails use Resend when `RESEND_API_KEY` and `RESEND_FROM` are set. SMS uses Twilio when `SMS_PROVIDER=twilio` and the Twilio variables are set. Leave `SMS_PROVIDER=none` to send email only. Do not commit those secrets.

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:rls   # needs DATABASE_URL for Postgres 16
npm run build
```

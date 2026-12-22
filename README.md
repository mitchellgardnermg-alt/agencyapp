# ShiftPilot

Operations software for a UK hospitality temp agency: bookings, compliance, clock-in, client-approved timesheets, invoices and agency billing.

The public site is `/`. Signed-in work is on `/agency`, `/employee` and `/client`. `/app` sends a signed-in person to the right desk.

## Local development

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local`. Apply every file in `supabase/migrations`, in filename order, to the Supabase project those environment variables point at. This repository does not name a Supabase project. Do not commit secrets.

## Checks

```bash
npm run lint
npm run typecheck
npm test
npm run test:rls   # needs DATABASE_URL for Postgres 16
npm run build
```

## Setup

### Migrations

Apply these in filename order, on the project behind `NEXT_PUBLIC_SUPABASE_URL`:

1. `202612100001_initial_shiftpilot.sql`
2. `202612100002_auth_onboarding.sql`
3. `202612100003_operational_workflows.sql`
4. `202612100004_function_security.sql`
5. `202612120001_worker_assignment.sql`
6. `202612140001_shift_lifecycle.sql`
7. `202612150001_professional_assignment.sql`
8. `202612151001_integrity_compliance.sql`
9. `202612151002_availability_offers_geofence.sql`
10. `202612151003_invoices_notices.sql`
11. `202612151004_billing_branding_gdpr.sql`
12. `202612151005_function_execute_grants.sql`
13. `202612161600_create_shift_positions_definer.sql`
14. `202612161700_fix_respond_to_shift_offer.sql`
15. `202612161701_offer_shift_reoffer_and_expiry.sql`
16. `202612161702_agency_invoice_details.sql`
17. `202612162300_fix_core_workflow_integrity.sql`
18. `202612171000_booking_changes_rota_dropout.sql`
19. `202612171100_rates_requests_ranking.sql`
20. `202612171200_register_payroll_photo.sql`
21. `202612171300_offer_expiry_worker_cap.sql`
22. `202612211000_applications_profiles_checkin.sql`
23. `20261221223031_account_profiles.sql`
24. `202612212310_alerts_and_notifications.sql` — apply before or after deploying this app. Either order is safe. The current app still marks its own notifications read, and the replacement missed check-in function keeps the same signature. Apply the migration to stop stale alerts and to stop staff rewriting another person's notifications; deploy the app so the dashboard card uses the same end bound.
25. `202612221200_round3_profiles_noshow.sql` — apply before or after deploying this app. Either order is safe. Recommended: apply the migration, then deploy the app. Profile functions keep the same signatures, extra JSON fields are ignored by the live app, and the no-show column is unused until the new app records one. If the app is deployed first, profile saves still work, no-show recording asks for the database update, and client progress falls back until attendance fields exist.

### Environment

`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_SITE_URL`.

`SUPABASE_SERVICE_ROLE_KEY` for the cron route, the Stripe webhook, and the owner's Checkout and Customer Portal (those billing RPCs are not granted to signed-in users). It bypasses row-level security. Keep it on the server.

`RESEND_API_KEY` and `RESEND_FROM` for email. The agency's sender name is used with the address in `RESEND_FROM`.

`SMS_PROVIDER=none`, or `twilio` with `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_FROM`.

`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_GROWTH`, `STRIPE_PRICE_PRO`.

`CRON_SECRET`, a long random string.

`PLATFORM_ADMIN_EMAILS`, a comma-separated list of auth email addresses that may open Creator view. Leave it empty for everyone else. It is not stored in the database, and an agency user cannot add themselves.

### Supabase Auth

Allow `${NEXT_PUBLIC_SITE_URL}/auth/callback` as a redirect URL. Enable email sign-in. Magic-link invites and password resets use Supabase's email provider, so configure SMTP or the built-in mailer. Site URL should match `NEXT_PUBLIC_SITE_URL`.

### Stripe

Create three products, each with one monthly GBP price: Starter £99, Growth £199, Pro £299. Put the price ids in the environment. Do not turn on automatic tax unless a tax registration exists.

Webhook endpoint: `${NEXT_PUBLIC_SITE_URL}/api/stripe/webhook`.

Events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.dispute.created`, `charge.refunded`, `radar.early_fraud_warning.created`.

In the Customer Portal, allow the owner to update the payment method and cancel. Checkout uses `en-GB`. A new agency has a 14-day local trial. Checkout keeps the remaining trial when more than 48 hours are left, and does not add a second trial.

Plans limit active workers and recruiter seats (owner, admin, scheduler, finance): Starter 25 and 2, Growth 100 and 5, Pro 300 and 15. The local trial uses Growth limits until a plan is chosen. An unpaid agency is read-only. Clock-in and client approval of hours already booked still work.

### Cron

`vercel.json` schedules `GET /api/cron/operations` once a day at 06:00 UTC. Vercel sends `Authorization: Bearer CRON_SECRET`. The route expires offers, then emails or texts new offers, late clock-ins and documents expiring within 14 days. It uses the service role because those jobs are not tied to a signed-in user.

The daily schedule is what a Vercel Hobby plan will deploy. Hobby rejects any cron that runs more than once a day, and that rejection fails the whole preview. A shift is marked late once it is 15 minutes past its start; the cron only decides when that check runs. Offers also expire when someone opens them, so a daily sweep still catches up. On a Pro plan, change the schedule in `vercel.json` to `*/15 * * * *` if notices should go out within a quarter of an hour.

pg_cron is not used. The notices go out through Resend and Twilio, which live in this app.

### Creator view

Set `PLATFORM_ADMIN_EMAILS` to the auth email addresses that may switch between the agency desk, a worker portal and a client portal. The link appears in the agency menu only for those addresses. Worker and client screens are read-only: the server loads one real person after writing an audit row, and there is no clock-in, offer response, availability edit or timesheet approval on those screens. An empty list is the real empty state. No migration is required.

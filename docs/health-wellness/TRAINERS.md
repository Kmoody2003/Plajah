# Trainers: first slice

Built 2026-12-04. Hidden, not deployed, never run against real Stripe.

## What is in it

- Health & Fitness → **Trainers**: directory with specialty and faith filters, report button, "my trainer profile".
- Profile: name, headline, bio, specialties, languages, city, online / in person, faith programmes, certificates
  (shown as "stated by trainer, not verified"; numbers stay private).
- Identity check through Stripe Identity: document plus selfie, adults only, at most 3 new checks in 30 days.
- A profile is listed only when it is complete, the check passed, age is confirmed 18+, and the statements are agreed.
- Admin takedown: `POST /api/trainers/:uid/suspend` (no screen yet).
- No Firestore rule changes: `trainerProfiles` is reachable only through the server.

Code: `services/trainers/`, `routes/trainers.ts`, `routes/trainersIo.ts`, `components/health/trainers/`.
Tests: `npm run test:trainers` (12 pass; its type step also reports 3 older errors in `services/backendService.ts`).
Lab: `health-lab` server, `/health-trainers-lab.html`.

## To switch it on

1. Stripe dashboard: turn on **Identity**.
2. Stripe dashboard: create a **restricted key** with read access to Identity verification results (needed to read the
   birth date) and set it as `STRIPE_IDENTITY_KEY`. Without it every check ends as "age not confirmed".
3. Set `TRAINERS_ENABLED=1` on the server.
4. Try it with Stripe test keys before live. The key in the local `.env` is a live key, so it was not used.
5. Set `TRAINERS_RELEASED` to true in `services/trainers/preview.ts` (until then, per device:
   `localStorage.setItem('plajah_trainers_preview','1')`).

## Before release

- Lawyer review of the trainer statements and the directory wording.
- Privacy policy: identity check through Stripe, what is kept (first name, last initial, status).
- Account deletion does not yet remove `trainerProfiles/{uid}`.
- Admin screen for reports and takedowns.
- Cost: Plajah pays each check ($1.50 list price). Decide whether trainers pay.
- Stripe's return page lands on the Plajah home screen; no special "check finished" screen.

## Not built yet

Licence and certificate checking service, programmes, booking, messaging, payments to trainers.

# Plajah Health & Wellness: blueprint

Draft, 2026-12-04. Nothing here is built unless it says "have". The legal notes are research for planning, not legal advice.

## The aim

The most whole-person health and wellness place on the web: body, mind, family, faith and culture, with real
professionals, honest knowledge and daily tracking. Samsung Health, Fitbit and Apple Health set the quality bar for
tracking. Device connections are **not** part of this plan; they come with the Plajah watch / Wear app.

Principles: whole-person and open to traditional remedies; protect people and Plajah around them; payments go straight
to the professional (no held money); children are never in adult or clinical spaces.

## The section, as people see it

| Space | What is in it | Starting point |
|---|---|---|
| **Today** | Daily plan, goals, streaks, trends, reminders | Have: Today screen, workout log |
| **Move** | Exercise library, trainer programmes, live and recorded classes, clients | Have: wger library, Vigor 8.8, playlists |
| **Mind** | Breathing, meditation, mood journal, talks, mental health professionals | Have: breathing timer, short practices |
| **Nourish & Remedies** | Nutrition, herbs, minerals, foods, pharmacy checks | Have: herbal library with safeguards |
| **Body** | Body systems, conditions, doctors' talks and discussions | Have: body pages, MedlinePlus search |
| **Family & Relationships** | Parenting, behaviour, couples, family life; a general track and faith-based tracks | New |
| **Wellness Traditions** | Old and cultural ways of wellness, by lineage | Partly: Ayurveda, TCM, Indigenous in the herbal library |
| **Sexual Health** | Adult education for individuals and couples | New |
| **Professionals** | Directory, profiles, booking, programmes, events | New |
| **Library** | Medical school courses, research, journals, drug information | Have: medicine course drafts (not yet textbook-sourced), PubMed search |

### Wellness Traditions

A room for each lineage, each with history, practices, breathing and meditation, food and herbs, and its teachers:
Indian (Yoga, Pranayama, Ayurveda), Buddhist (mindfulness, Zen, Tibetan), Taoist and Chinese (Qigong, Tai Chi, TCM),
Japanese, Korean and wider East Asian, African, Indigenous peoples of the Americas and Pacific, Greco-Arab and
Unani, Jewish, Christian and Islamic contemplative practice. Includes traditional teaching on intimacy and sexual
wellness, inside the adult space.

Every page says which lineage it comes from, what the tradition teaches, what research has looked at, and cautions.
Teachers from the tradition review it. Some Indigenous and sacred practices are not for publication; ask first.

### Family, relationships and faith

Two clearly labelled tracks side by side: general (psychology and behaviour science) and faith-based (by tradition,
chosen by the user, never mixed in silently). Courses, talks, small groups, and links to church care in Elevate.

### Sexual health

Adults only, opt-in, private (no public history, no feed posts, no ads targeted from it). Anatomy, consent,
contraception, STI prevention and testing, function and ageing, intimacy in relationships and in cultural traditions.
Educational and non-explicit, which also keeps the app stores satisfied.

### Library

- Medical school curriculum as the knowledge base. It was meant to be built from open and public domain textbooks, but
  it was not: the lessons are AI-written and carry no textbook text or links (the authoring brief told writers to use
  their own knowledge and copy nothing). To do: check each lesson against a licensed open textbook, link and credit
  the chapter, record the licence of each book, and keep expert review before pages cite a course as reference.
  Book list and licences: [MEDICAL_BOOKS.md](MEDICAL_BOOKS.md). OpenStax is link-only without permission.
- Research: PubMed (have), saved reading lists, journal clubs, plain-language summaries with the source linked.
- Pharmacy: drug information and interaction checks from openFDA, RxNorm and DailyMed (not built). Herb-and-medicine
  warnings next to each remedy. Never a dosing or prescribing tool.
- Journal support for professionals and students: reading, discussion, and later submissions.

## Professionals

| Who | What they offer | Check before listing | Risk |
|---|---|---|---|
| Trainers, coaches, yoga and movement teachers | Programmes, classes, client coaching | Identity, certificates shown as claimed or checked | Lower |
| Wellness practitioners, faith counsellors | Courses, groups, coaching (not therapy) | Identity, training or ordination, clear scope | Medium |
| Doctors, nurses, pharmacists as educators | Talks, seminars, Q&A, discussion | Licence verified | Medium: general education only |
| Therapists and doctors giving care | One-to-one care | Licence for the client's location, insurance | High: see below |

Shared tools every professional gets: verified profile, storefront, programmes and courses, booking, paid events and
seminars, group and client messaging, client list with progress that the client chooses to share, payouts.

**Programmes (new product type):** a trainer builds weeks of sessions from the exercise library, sells or assigns
them; the client follows them on Today and logs; the trainer sees only what the client shares and can revoke.

## Tracking, to the standard of the big health apps

Manual first: workouts, steps entered or phone-counted, sleep, water, food, mood, weight, measurements, cycle,
medicines and reminders; goals, trends, weekly summaries, export and delete. Private by default. Design the data model
so the watch app can add readings later without changing it. Heart-rate records exist but are hidden until released.

## What we already have to build on

Stripe Connect payouts (5%, 0% with Plajah+), courses with a Health category, store, memberships, ticketed events,
video calls and meetings, clubs, discussions and chat, reporting and appeals, parental controls, consented heart-rate
records, an encrypted clinic vault that no screen uses yet, and a telehealth demo.

## Gaps and defects found

- **Pay-per-view access is free.** `purchasePPVEvent` (services/backendService.ts) only adds the user to
  `purchasedBy`, and firestore.rules lets any signed-in user do it. Fix before selling seminars.
- Clinic `appointments` has no Firestore rule; the screen falls back to demo data on the device.
- No client self-booking, availability or paid booking.
- No professional licence verification and no doctor, therapist or trainer account type.
- No general age check at sign-up; media scanning is not deployed; the direct-message guard runs only in the browser.

## Rules that shape the plan

- **Care is different from education.** `CLINICAL_CARE_LIVE` is false and should stay so until the clinical phase.
- **Licensing follows where the client is** during a session, not where the professional is. Compacts cover some
  professions only.
- **HIPAA** work needs a signed Google agreement and covered services. Third-party sources say Firebase
  Authentication is not covered while Identity Platform and Firestore are; confirm on Google's own list.
- **Consumer health data laws** apply outside HIPAA. Washington's requires opt-in consent, access and deletion, and
  allows private lawsuits. Treat all tracking and sexual health data this way.
- **Claims:** benefits can be shared as traditional or studied use. Claims to cure, treat or replace medicine are out.
- **Crisis:** mental health spaces need emergency routes and a person responsible for urgent reports.
- Lawyer review before professionals or sexual health open.

## Order of building

| Phase | Ships | Needs first |
|---|---|---|
| 0. Foundations | Paid-access fix, age gate, professional verification, account types | none |
| 1. Knowledge spaces | New section layout, Wellness Traditions, Family & Relationships, Library | Content review |
| 2. Daily health | Goals, sleep, water, mood, food, trends, reminders | Privacy wording |
| 3. Move marketplace | Trainer profiles, programmes, clients, payouts | Phase 0 |
| 4. Talks and communities | Seminars, Q&A, discussion rooms, journal clubs | Paid-access fix, moderation |
| 5. Sexual health | Adult space | Age gate, lawyer review |
| 6. Coaching and counselling | Booking, non-clinical one-to-one | Phase 3, scope terms |
| 7. Clinical care | Therapy and medical visits | HIPAA, licensing checks, insurance, counsel |
| Later | Watch / Wear app, then device connections | Phase 2 |

Phases 0 and 1 can run together.

## Decisions made (2026-12-04)

1. **Trainers first.**
2. **Faith tracks first: Christian, Catholic and Orthodox.** Who reviews each is still open.
3. **A paid verification service.** There is no team to check by hand.
4. **Plajah is the software, not the care provider.** It carries health information and resources; doctors, therapists,
   businesses and organisations deliver care as part of their own operations on Plajah's software.

### What decision 4 does not remove (for a lawyer)

- Software that holds patient information for a provider is normally a HIPAA "business associate": agreements with
  each provider and with Google, and the security duties that go with them.
- Taking a percentage of a medical fee can raise fee-splitting and referral rules. A flat software fee is the usual
  safer shape for clinical services.
- The pages must say plainly who is providing care.

These are from general knowledge, not checked for this plan.

## Verification: what can be bought

| Need | Service | Price read | Limit |
|---|---|---|---|
| Who the person is | [Stripe Identity](https://stripe.com/identity) | $1.50 per check, first 50 free | Identity only |
| Professional licence | [Checkr](https://checkr.com/background-check/professional-license-verification) | $12 per check ([pricing](https://checkr.com/pricing)) | Lists nurses, counselors, social workers, physical therapists and others; physicians are not in the examples, so ask |
| Certifications | [Certn](https://certn.co/pricing/) "Credential Verification" | CA$29.99; US price not shown | Says it covers certifications; fitness ones not named |
| Doctors at scale | [Verifiable](https://www.verifiable.com/) | Not shown | Built for health plans |

No service read says it checks fitness certifications or clergy credentials. [USREPS](https://www.usreps.org/),
NASM and ACE offer public lookups for trainers; no official programming access was found.

**Proposed for trainers:** Stripe Identity runs automatically; the trainer enters certifier and certificate number; the
profile says "certificate as stated by trainer" until Certn or Checkr confirms in writing that they check it, and then
"verified". Never show "verified" for something nobody checked. For faith counsellors: the church or organisation on
Plajah vouches for its own people, and the profile says so.

## Sources checked

- Washington My Health My Data Act: https://iapp.org/resources/article/washington-my-health-my-data-act-overview
- Cross-state licensing: https://www.cchpca.org/topic/cross-state-licensing-professional-requirements/
- Firebase and HIPAA (third party): https://www.accountablehq.com/post/is-firebase-hipaa-compliant-baa-covered-services-and-how-to-use-it-safely
- Google Play health apps: https://developer.android.com/health-and-fitness/health-connect/publish

Not checked: the FTC Health Breach Notification Rule, Apple's review guidelines, and any law outside the United States.

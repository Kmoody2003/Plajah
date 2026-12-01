# Plajah Messaging — business model, liability and phases

Status: research and planning only, not being built yet (Kenne, 2026-12-01). Companion to `docs/plajah-business-phone.md`. Question answered: if Plajah runs texting (and later calling) for the orgs and businesses on the platform through Telnyx, what does it unlock, what does it expose us to, who pays whom, and in what order do we build it.

> Not legal advice. **COUNSEL GATE** items need a telecom/TCPA attorney before launch.

## 1. The short answer

- **Yes, we can be the texting service for every org and business on Plajah**, and charge a per-text price with a margin. Telnyx is built for this (Managed Accounts + an ISV registration API).
- **Texting: white label.** The org pays Plajah; Plajah pays Telnyx. Simplest for a church or corner store, best margin, lighter regulation than voice.
- **Calling: decide with counsel.** Same Telnyx structure either way; what changes is who is billed. Reselling calls pulls Plajah into FCC/USF filings; letting the org pay Telnyx directly avoids most of that.
- **Big senders: bring your own account.** Large orgs or developers connect their own Telnyx/Twilio account; Plajah charges for the software only.
- **Biggest risk is the TCPA**, not the carrier bill. It's managed by making the org the sender, enforcing consent and STOP in code, and isolating each org on its own Telnyx account.
- **Build transactional texts first** (order ready, reminders, notifications), then marketing, then text-to-give, then voice, then high-volume and an open API.

## 2. What it unlocks for Plajah

**Revenue**

- Usage margin on every text, number and (later) minute, recurring and growing with the customer's own business.
- Higher plan value: texting included in org plans is a reason to pick the $97 plan over separate tools.
- Stickiness: an org's public phone number and its consent lists living on Plajah raise the cost of leaving (porting out must still be easy; that's the law and our pricing rule).

**Product loops it completes** (things Plajah already has that end in "…and then tell the customer")

| Already on Plajah | What texting adds |
|---|---|
| POS, store orders, kiosk | "Order #142 is ready", shipping updates, receipts |
| Commerce bus offers, loyalty | Rewards earned, birthday offer, double-points weekend |
| Elevate giving (`givingLinks`, receipts) | Text GIVE → personal giving link; year-end statement ready |
| Events / Evite | RSVP confirmations, day-before reminders, "doors open" |
| Huddles, meetings, Prayer Call | "Starting now — tap to join" or dial in by phone |
| Plan | Task due, follow-up reminders to staff |
| Academia / classes | Class moved, assignment due, parent notices |
| Live / Livewire | "We're live now" |
| Elevate members | Prayer chain, service changes, weather closings |
| CRM correspondence | SMS as a template channel next to email, push and mail |

**Replaces tools orgs pay for today:** church texting apps, small-business SMS marketing tools, loyalty-text add-ons, appointment-reminder services, separate business phone lines. One bill, one contact list, one consent record.

**Reach:** push notifications only reach people with the app. Texting reaches every member and customer with a phone, which matters most for older church members and walk-in customers. Push stays first (free); text is the fallback or the choice when it matters.

**Later:** a public messaging API, so apps built on Plajah (Game Studio, Playables, partner apps) send texts through us.

**Illustrative economics** (not a forecast): cost about $0.009 per text (Telnyx ~$0.004 + carrier fees $0.003–0.005), sold at $0.018. A church sending 2,500 texts a month nets Plajah about $22; a shop sending 3,500 nets about $31. At 1,000 active orgs averaging 3,000 texts, that's about $27,000 a month in texting margin before support costs. Numbers resold at $3–5 a month against ~$1 cost add to it.

## 3. Who pays whom

Every org gets its **own Telnyx Managed Account** under Plajah's master account, whichever model it's billed under. Only the billing differs, so moving an org between models is a setting, not a migration. It also means one org's bad traffic gets that org suspended, not all of Plajah.

| | **A. White label** | **B. Org pays Telnyx directly** | **C. Bring your own carrier** |
|---|---|---|---|
| How | Org pays Plajah per text/number/minute on its Plajah bill; Plajah pays Telnyx | Org puts its own card on its Telnyx Managed Account; Plajah charges a software fee | Org connects its own Telnyx or Twilio account by API key |
| Who Telnyx bills | Plajah | The org | The org |
| Plajah revenue | Margin on usage + plan | Software/plan fee (optionally a per-message platform fee) | Software/plan fee |
| Org experience | One bill, simplest | Two bills; must accept Telnyx terms | For orgs that already have a carrier |
| Regulatory weight on Plajah | Highest (we resell) | Lower (counsel to confirm) | Lowest |
| Bad debt risk | Plajah's (we pay Telnyx before the org pays us) | Org's | Org's |
| Fits | Texting for small orgs and shops | Voice, if counsel advises against reselling | Large churches, chains, developers, short codes |

**Recommended mix**

| What they're doing | Model |
|---|---|
| Transactional texts, notifications, rewards, text-to-give (most orgs) | **A** |
| Business phone numbers and calls | **A** if counsel clears Plajah as a VoIP reseller; otherwise **B** |
| Very high volume, short codes, regulated industries | **C** (or B) |
| Developers using the Plajah messaging API | **A** with prepaid packs bought from Plajah (a purchase of service, not a stored balance) |

**Money rules carried over**

- **No held money.** Model A sells a service; Plajah never holds an org's funds. Packs are purchased usage credits that expire on a stated date and are shown as real outputs ("1,000 texts"), not a cash wallet. **COUNSEL GATE** on credits vs. stored value.
- **Text-to-give donations never touch Plajah.** The text carries a link; the gift goes donor → org through the existing Stripe flow. Carrier-billed giving (on the phone bill) is out of scope.
- **Honest pricing.** Per-text price shown up front; registration and carrier pass-through fees on their own lines at cost; cancel in two taps; number released or ported on request.
- **Bad debt in model A:** monthly usage cap per org by default, card on file, texting pauses (not deletes) when unpaid.

## 4. Regulation, legal exposure and liability

### 4.1 Liability map

| Exposure | Size | Who carries it | How we reduce it |
|---|---|---|---|
| **TCPA lawsuits** (texts without consent) | $500 per text, up to $1,500 if willful (47 U.S.C. §227(b)(3)); class actions multiply it | The sender (the org). A platform shares liability if it is so involved it "initiates" the texts, or knowingly lets a customer break the law (FCC 2015 order; courts let some claims against platforms proceed) | Org writes and sends its own messages; Plajah never auto-texts an org's contacts on its own; consent required in code before bulk/marketing sends; STOP enforced platform-wide; suspend on notice; terms with org warranties + indemnity; TCPA-specific insurance |
| **Carrier fines** | T-Mobile charges per violation, e.g. about $2,000 for phishing and up to $10,000 for repeat best-practice violations; passed down through Telnyx | Plajah first (we're the registered ISV), then recovered from the org under our terms | Content screening for banned categories (phishing, illegal, hate, unlicensed cannabis, etc.); new senders start rate-limited; per-org Managed Accounts; fines passed through in terms |
| **State mini-TCPAs** | Florida, Oklahoma, Maryland, Washington, Texas and others: stricter consent, quiet hours (as early as 8 p.m.), limits like 3 texts per 24h on one subject | Sender, platform as above | Strictest-common quiet hours (8 a.m.–8 p.m. recipient time) and frequency caps by default for marketing |
| **Carrier/Telnyx suspension** | Whole sending ability lost | Plajah | Per-org accounts; complaint-rate monitoring; auto-pause an org whose opt-out or complaint rate spikes |
| **Data and privacy** | Breach, misuse of contact lists | Plajah as processor, org as controller | Consent ledger, encryption, role-based access, retention limits, no use of message data for ads |
| **Law enforcement requests** | Subpoenas for message logs | Plajah | Written request process, minimum retention, counsel review |
| **Minors** | Texting under-13s; school parent notices | Org, platform | Academia texts go to parent/guardian numbers only |
| **Charitable solicitation** (text-to-give) | State registration to solicit donations | The org (as today with online giving) | Note in onboarding; nothing changes for Plajah |

### 4.2 Regulatory status by product

| Product | Regulatory weight | Notes |
|---|---|---|
| **Texting only** | Light | The FCC classed SMS/MMS as information services (2018), which keeps texting outside most phone-carrier rules. Main rules: TCPA, CTIA guidelines, 10DLC, state laws. **COUNSEL GATE** to confirm reselling SMS needs no FCC/USAC registration. |
| **Calling (interconnected VoIP), model A** | Heavy | Plajah becomes a VoIP reseller: USAC Form 499 Filer ID and filings, USF/TRS contributions (the USF factor proposed for Q4 2026 is 42% of assessable interstate revenue, passed through as a line item), 911 duties (Kari's Law, RAY BAUM's Act), CPNI rules, CALEA via the carrier, robocall mitigation filing, state telecom taxes. **COUNSEL GATE.** |
| **Calling, model B or C** | Lighter on Plajah | Telnyx or the org's carrier is the provider of record; Plajah is software. Counsel to confirm where the line sits for managed accounts. |
| **Public messaging API** | Light-to-medium | Same as texting, but Plajah has less view of who's sending; strongest vetting (KYC) needed. |

### 4.3 Contracts and policies we need before launch

1. **Messaging terms** for orgs: they are the sender; warranties on consent; indemnity; fine pass-through; suspension rights; data processing terms.
2. **Acceptable use policy** aligned with Telnyx's AUP and CTIA (banned content, consent standards).
3. **Telnyx agreement** as an ISV with Managed Accounts; check reseller clauses, fine pass-through, and volume pricing.
4. **Privacy policy** update: message data, consent records, retention.
5. **Insurance**: cyber plus a policy that explicitly covers TCPA claims (general liability usually excludes them).
6. If voice under model A: FCC/USAC registrations, 911 notices to end users, CPNI certification.

## 5. What goes into the existing plans

Plans this has to fit (decided 2026-11-30): **Non-Profits, Arts & Culture & Faith Institutions $97 + $27/location**, **Business $119 + $29/location**. Rule: every plan keeps ≥20% margin in the worst month (every allowance fully used, Stripe fees included).

### 5.1 Headroom today (my estimate, check against the cost sheet on the mockups canvas)

| | Worst-case cost now | Price | Margin | Room left before 20% |
|---|---|---|---|---|
| Non-profit/faith base | ~$77.50 (1 TB $9.36, 2,500 credits $16.67, 200 meeting person-hrs $30, 500 live viewer-hrs $13.50, 4,000 promo views $4, 90 GB sends $0.90, Stripe $3.11) | $97 | ~20% | **~$0** |
| Business base | ~$78.20 (same allowances, Stripe $3.75) | $119 | ~34% | **~$17** |
| Non-profit location | ~$20.30 | $27 | ~25% | ~$1.30 |
| Business location | ~$20.40 | $29 | ~30% | ~$2.80 |

The non-profit plan is already at the line, mostly because of the meetings allowance ($30 worst case on LiveKit Cloud). Self-hosting LiveKit (~1¢ per person-hour) would free about $27 there.

### 5.2 Worst-case texting costs

| Item | Worst-case cost |
|---|---|
| Text, per segment (Telnyx ~$0.004 + carrier fee up to $0.005) | $0.009 |
| Picture text (MMS) | ~$0.025 |
| Local number | ~$1.10 / month |
| Texting registration, low-volume campaign (fits most small orgs) | ~$1.50 / month + ~$19.50 once |
| Texting registration, standard campaign (higher volume) | ~$10 / month + ~$19.50 once |

### 5.3 The trick that costs nothing: texts paid with plan credits

Plan credits are already budgeted at their worst cost, $0.0067 each. **1 text = 2 credits** costs at most $0.009, which is $0.0045 per credit, less than the credit's worst case. So letting orgs spend credits they already have on texts **cannot break the 20% rule**, on any plan, with no price change. A picture text = 6 credits. On the non-profit plan, 2,500 credits = up to 1,250 texts if they spend them all on texting.

### 5.4 Proposal

| | Non-profit / faith $97 | Business $119 |
|---|---|---|
| Push, in-app notifications, pair-your-own-phone, CRM call logging | Included, unlimited | Included, unlimited |
| Texts paid with plan credits (2 per text, 6 per picture text) | Included | Included |
| Business phone number + texting registration (low-volume) | **$4/month add-on** (cost ~$2.60), or included once LiveKit self-hosting frees headroom | **Included** (cost ~$2.60) |
| Texts included on top of credits | — (use credits) | **500 / month** (cost ~$4.50) |
| Per location | — | +1 number and +100 texts (cost ~$2) |
| Worst-case margin after this | ~20% (unchanged) | ~28% |

**Text packs for heavier senders** (all ≥20% in the worst case, Stripe included):

| Pack | Price | Per text | Worst-case margin |
|---|---|---|---|
| 1,000 texts | $15 | 1.5¢ | ~35% |
| 5,000 texts | $65 | 1.3¢ | ~27% |
| 10,000 texts | $120 | 1.2¢ | ~22% |

Standard-volume registration ($10/month) is passed through at cost on its own line, only for orgs that outgrow the low-volume campaign. Calling minutes are left out until voice ships (phase 4); a first look: 300 minutes costs at most ~$4.20 before regulatory fees, which the Business plan can absorb and the non-profit plan can't yet.

**How it reads on the plan page:** "Texting built in: use your credits (1 text = 2 credits). Business adds a local number and 500 texts a month." No asterisks; pass-through fees listed by name.

## 6. Trust and abuse prevention

Most violations can be stopped before a text goes out, and most of the rest show up in an org's sending pattern within hours. Software can't prove consent an org says it collected offline, so the design makes the right way the easy way, checks what it can, and puts the remaining liability on the org by contract.

### 6.1 Hard rules checked before every send

Nothing sends unless all of these pass:

- **Consent per purpose.** Marketing needs a written opt-in on record. Transactional and notification texts need the customer relationship.
- **STOP is final.** An opted-out number is blocked for that org across every Plajah feature, until the person texts START.
- **Quiet hours** in the recipient's time zone, strictest common window (8 a.m.–8 p.m.) for marketing.
- **Frequency caps**, e.g. no more than 3 texts on one subject in 24 hours.
- **Purpose matches the registration.** A promo can't go out on a number registered only for order notifications.
- **Do Not Call check** for marketing sent without written consent.
- **Reassigned numbers check.** The FCC Reassigned Numbers Database shows when a number changed owner; checking it before texting after a long gap gives a legal safe harbor.
- **Content screen.** Banned categories (phishing, illegal goods, hate, unlicensed cannabis); age gate for alcohol and firearms; links only through a Plajah-branded shortener (carriers filter public shorteners); org name in every message and "Reply STOP to opt out" in marketing.

### 6.2 Watching how each org sends

- **Signals:** opt-out rate per campaign; carrier block and spam-filter error codes from Telnyx; undeliverable rate (old or bought lists); share of recipients who never interacted with the org; sudden volume spikes; near-identical messages across many orgs (one spammer, several accounts); links pointing at domains already used by suspended orgs.
- **New orgs earn their limits.** Low daily caps at first, rising while delivery and opt-out numbers stay healthy. Verified orgs with history get higher limits.

### 6.3 Proving consent

Where consent came from sets how much it's trusted:

| Consent source | Trust | Marketing texts |
|---|---|---|
| Captured on Plajah: sign-up form, QR code, POS/checkout checkbox, keyword JOIN, membership, giving checkout | Full | Yes |
| Confirmed in-app by the Plajah user (see below) | Full | Yes |
| Plajah sign-up sheet, uploaded and read | High | Yes, once numbers match the sheet |
| Other paper or digital records, uploaded with an org attestation | Medium | Yes, after a small watched test batch |
| Pasted list, no records | Low | Order and notification texts only |

**Paper trail uploads.** Orgs importing a list for marketing upload their sign-up records. A forged sheet is still possible, but the upload:

- raises the effort from pasting a CSV to forging hundreds of handwritten entries;
- becomes evidence, the strongest defense in a lawsuit for the org and for Plajah;
- allows checks: numbers on the sheet are read and matched to the list (unmatched numbers flagged); the sheet must carry the required wording (who will text, what kind of texts, how to stop), which makes a signed sheet valid written consent; dates and near-identical handwriting are flagged;
- allows spot audits: for larger imports, a few random numbers are picked and the org shows those specific sign-ups.

**Plajah sign-up sheet.** A printable sheet with the correct wording, a unique sheet ID and a QR code to the same sign-up online. Wording is right by default, our reader handles our own layout reliably, and most people end up scanning the QR code, which records consent directly.

**Matching against Plajah accounts.** Used only as a positive signal:

- If an imported number belongs to a Plajah user with a verified phone number, they get an in-app notice, "Grace Church added you to text updates. Keep or Stop?". No text is sent, so there's no texting-law risk, and it's confirmation from the actual person.
- If many matched numbers belong to people already linked to the org (member, follower, buyer, giver, RSVP), the list is very likely real. Matched numbers with no link to the org are a red flag.
- A low match rate is not evidence of fraud: early on most customers aren't on Plajah. Matches can raise trust; thin coverage never lowers it.
- Privacy: matching runs on the server; the org sees only a score and counts ("312 of 800 confirmed"), never which numbers are Plajah users or who they are; only verified account numbers are used; the privacy policy says account numbers are used to let people confirm or refuse org texting.

### 6.4 Escalation

Allow → warn the org → hold the campaign for review → throttle → pause the campaign → suspend texting for the org. Each step says why and how to fix it, with an appeal. Holds and suspensions go to an admin review queue next to the existing Store alerts.

### 6.5 Record of every send

Each send keeps the consent it relied on, the rules it passed and the message content. This is what defends the org and Plajah in a dispute, and it's a selling point: most texting tools leave orgs without that proof.

### 6.6 What it can't solve

- **Forged records** for people who aren't on Plajah. Caught later by opt-out and complaint rates on the first test batch; liability sits with the org that attested.
- **Carrier filtering** happens on its own; a text that passes every Plajah check can still be blocked.
- **Monitoring creates knowledge.** The FCC weighs whether a platform knowingly let unlawful sending continue, so once the system flags something Plajah must act on it. Escalation has to be automatic and logged. **COUNSEL GATE** alongside the others.

### 6.7 When it lands

Hard rules, consent ledger and send records: phase 0. Behaviour monitoring, trust tiers and escalation: live before marketing opens in phase 2. Paper-trail uploads, the Plajah sign-up sheet and in-app confirmation: phase 2.

## 7. What we build (shared messaging service)

One service every part of Plajah calls, so rules live in one place:

- `services/messaging/` core: send(org, to, body, purpose) where purpose is `transactional | notification | marketing | giving | conversation`.
- **Consent ledger**: per contact, per org, per purpose; source, wording, timestamp; STOP/HELP/START handled automatically and synced to CRM.
- **Gatekeeping in code**: marketing blocked without written consent; quiet hours by recipient time zone; frequency caps; content screen; new-sender rate limits.
- **Push-first routing**: if the person has the app, send push; text only when push fails, or when the org marks a message "text always".
- **Per-org Telnyx Managed Account**, created at onboarding; 10DLC brand + campaigns registered through the partner API; status shown plainly.
- **Metering and billing**: usage per org per purpose, monthly allowance, overage, caps, invoices with pass-through lines.
- **Monitoring**: opt-out and complaint rates per org, auto-pause thresholds, admin console view.

## 8. Phases

| Phase | Ships | Risk | Gate to move on |
|---|---|---|---|
| **0 — Foundation** | Counsel review (terms, AUP, SMS reseller status, credits vs stored value); Telnyx ISV agreement; TCPA insurance quote; messaging core with consent ledger, STOP, quiet hours, metering (internal only) | — | Counsel sign-off on texting model A |
| **1 — Transactional + notifications** | Order ready, shipping, receipts, event/RSVP reminders, meeting "starting now", org notices to members; push-first routing; included allowance + overage on org plans; per-org Managed Account + one notifications campaign | Low | 20 pilot orgs, opt-out rate under 2%, zero carrier fines for 60 days |
| **2 — Marketing + rewards** | Keyword opt-in (JOIN), signup widgets for POS/kiosk/pages, rewards and promos, CRM segments, campaign scheduler with consent gating, frequency caps, content screening | Medium (TCPA) | Consent audit passes; complaint monitoring live |
| **3 — Giving + two-way** | Text GIVE → giving link, prayer chain, member broadcasts, shared two-way inbox in Chat, CRM SMS templates | Low–medium | Detroit church pilot |
| **4 — Voice** | Business numbers and calling from the Business Phone spec, under model A or B per counsel | High (regulatory) | Counsel decision; 911 and CPNI in place |
| **5 — Scale + API** | Toll-free and short codes for big senders, bring-your-own-carrier, public messaging API with KYC and prepaid packs | Medium–high | Proven compliance tooling and support |

### Launch approach: build it dark, light it up as a surprise benefit (Kenne, 2026-12-01)

Build each phase fully, ship it switched off, and turn it on when there are enough customers, as a benefit added to plans people already pay for. They pay only for use beyond what's included.

**Why it works here**

- The included parts are already safe for margins: texts paid with credits can't break the worst-case rule, and Business's number + 500 texts keeps it near 28%. Lighting up costs Plajah nothing for orgs that don't use it.
- Telnyx has no monthly minimum. Numbers and texting registrations are bought per org only when that org turns texting on, so a dark build carries no running cost.
- Building before launch means the counsel review, insurance and carrier agreement can be done against working software instead of a description.

**Rules for doing it honestly**

1. **Nothing is promised before it's on.** Plan pages, checkout and sales copy say nothing about texting or phone until launch (matches the no-unfulfillable-promises rule).
2. **Included = automatic; paid = opt-in.** At launch, every eligible org gets the included benefit with no action. Anything that costs money (packs, extra numbers, standard registration) only starts after an admin with billing rights turns it on and sets a monthly cap. Existing subscriptions are never silently charged more; changing what a subscriber pays needs their agreement (card-network rules and state auto-renewal laws).
3. **The counsel gates still apply before turning on,** not before building.
4. **Announce it as what it is:** "New in your plan: texting and a business number, at no extra cost. You only pay if you go past what's included."

**How it stays off**

- **Server kill switch** per capability (`MESSAGING_TEXT`, `MESSAGING_MARKETING`, `MESSAGING_VOICE`), the same pattern as `MEETINGS_SFU` / `LIVE_PROVIDER`: when off, the send API refuses and nothing reaches Telnyx.
- **Client flags** through the existing `featureFlagService` hide every texting and phone screen.
- **Per-org allow-list** for pilots: the Plajah org and a few invited orgs can be turned on while everyone else stays dark.
- Test mode against Telnyx's sandbox and test numbers while dark; real registrations only for pilot orgs.

**When to light it up** (a mix of readiness and demand, not just a customer count)

- Counsel gates for that phase cleared, insurance bound, Telnyx agreement signed.
- Pilot orgs ran clean for 60 days (opt-outs under 2%, no carrier fines).
- Support can handle it: Aria Support Desk has texting help articles and the admin review queue is staffed.
- Demand: a target number of paying orgs, or enough orgs asking for it. Kenne to set the number.

**Risk of building early:** code that sits dark can drift as the rest of Plajah changes. Keep its tests in the normal test run so it stays working while off.

## 9. Decisions needed

1. **COUNSEL GATE:** Confirm texting-only resale needs no FCC/USAC registration.
2. **COUNSEL GATE:** Voice under model A (Plajah registers as VoIP reseller) or model B (org pays Telnyx).
3. **COUNSEL GATE:** Prepaid texting packs: service credit, not stored value.
4. Per-text price and included allowance per plan (worst-case 20% margin rule).
5. Whether to charge a per-message platform fee in model B/C, or plan fee only.
6. Insurance budget for TCPA coverage.
7. **COUNSEL GATE:** How fast Plajah must act once monitoring flags an org (flagging creates knowledge).
8. Privacy policy wording for matching imported numbers against verified Plajah account numbers.

## 10. Sources (2026-12-01)

- TCPA platform liability: FCC Enforcement Advisory 2016-06 (docs.fcc.gov/public/attachments/da-16-1299a1.pdf); Kelley Drye, "FCC reaffirms potential TCPA liability for text message platforms"; Henson Legal, "TCPA platform liability"; WSGR summary of the 2015 omnibus order
- Carrier fines: Twilio "U.S. carrier penalties for non-compliant messaging"; Vonage "10DLC non-compliance fines"; Twilio "T-Mobile messaging carrier fee changes January 2026"
- State laws: ByteBack Law 2026 state TCPA roundup; Manatt "State mini-TCPA laws continue to proliferate"; DWT on Maryland and Florida
- USF factor: FCC Public Notice DA 26-946 / USAC announcements (proposed Q4 2026 factor 42.0%)
- Reseller obligations, Telnyx structure and pricing: see sources in `docs/plajah-business-phone.md` §12

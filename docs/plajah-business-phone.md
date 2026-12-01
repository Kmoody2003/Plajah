# Plajah Business Phone — phone system, desktop pairing and CRM spec

Status: draft, 2026-12-01. Builds on Plajah Phone (Android default dialer + SMS, `docs/android-phone-sms.md`, commit 07f90a09) and the More-drawer Phone tile (3aa42e69). Nothing in this spec is built yet. US first, Detroit churches, nonprofits and small businesses as the first customers.

> Not legal advice. Sections marked **COUNSEL GATE** need a telecom attorney's sign-off before launch.

Business model, liability, billing models and what goes into existing plans: `docs/plajah-messaging-business-model.md`.

## 1. Goal

One phone life inside Plajah, for a person and for the organization they work for:

- Your **own phone** works from your PC: texts, call log, click-to-call (our own pairing; we can't plug into Microsoft Phone Link).
- A **business or church gets real phone numbers** (new or ported in) that ring staff in the browser, the Windows app and the Android app, with a menu, ring groups, voicemail, hours and business texting.
- **Every call and text lands where the work is**: the caller's CRM record pops up, the conversation is on the contact's timeline, a follow-up becomes a Plan task, Aria can summarise (with consent).

What we deliberately don't do:

| Not this | Why | Instead |
|---|---|---|
| Integrate Microsoft Phone Link | No public API for third parties | Plajah Android ↔ Plajah Windows pairing (§4) |
| Integrate Google Voice | No public API; unofficial clients break and risk the user's number | Our own virtual numbers via a carrier API (§5); port a Google Voice number in if they want to leave |
| Upload anyone's personal phone book | Standing rule since Plajah Phone v1 | Personal contacts stay on the phone; business contacts live in the CRM (§3) |
| Hold customers' money for phone usage | No-held-money rule | Usage billed as a Plajah service at shown prices, or the org pays the carrier directly (§8) |

## 2. The three layers

```
┌───────────────────────────────── Layer 3: work ─────────────────────────────────┐
│ CRM screen-pop · CRM timeline (call/text/voicemail) · Plan tasks · Aria summary │
│ shared team inbox in Chat · Elevate people/households · reports                 │
└───────────────▲─────────────────────────────────────────▲───────────────────────┘
                │ events (call.started, sms.received, …)  │
┌───────────────┴──────── Layer 1 ────────┐  ┌────────────┴──────── Layer 2 ─────────┐
│ PERSONAL: your SIM, your phone          │  │ BUSINESS: org-owned numbers           │
│ Plajah Android = default Phone/SMS app  │  │ Carrier API (numbers, PSTN, SMS)      │
│ paired to Plajah Windows / web          │  │ WebRTC softphone in web/desktop/app   │
│ data stays on the user's devices,       │  │ IVR, ring groups, voicemail, hours    │
│ end-to-end encrypted relay              │  │ org-owned, cloud-synced, audited      │
└─────────────────────────────────────────┘  └───────────────────────────────────────┘
```

Layer 1 never feeds Layer 3 automatically. A person can choose to **log** a personal call or text to a CRM contact (one tap, copies a summary, not the thread). Layer 2 feeds Layer 3 by default, because the line belongs to the org.

## 3. Data ownership

| Data | Owner | Where it lives | Synced? |
|---|---|---|---|
| Personal contacts, texts, call log | The person | On the Android phone (Android providers + `SmsStore`) | Only to the person's own paired devices, end-to-end encrypted, never readable by Plajah servers |
| Business numbers, call records, business texts, voicemail, recordings | The org/business | Server-side collections (§9) | Yes, to every staff seat with the right permission |
| CRM contacts | The org/business | `crmContacts` (exists) | Yes |
| Caller ID match results | Computed | Client for personal, server for business | — |

Business data follows the sync-everywhere rule; personal data follows the never-upload-the-phone-book rule. The line between them is the **number** a call or text arrived on.

## 4. Layer 1 — pair your phone with your PC

Our own Phone Link, possible because we ship both the Android app and the Windows app.

**Pairing.** On the PC: Settings → Phone → "Pair a phone" shows a QR code. The Android app scans it; the two devices exchange keys (X25519) and store each other as a trusted device under the same Plajah account. Unpair from either side.

**Transport.** Messages travel through a Plajah relay (WebSocket on `plajah-api`) as end-to-end encrypted envelopes; the relay sees only device ids and sizes. When both are on the same Wi-Fi, a direct local connection is tried first.

**Phase 1A — texts and calls from the PC (audio stays on the phone):**

| Feature | How |
|---|---|
| Texts on the PC | Phone pushes new SMS/MMS and RCS-bridge messages to paired devices; PC keeps an encrypted local cache only |
| Reply from the PC | PC sends `sms.send` to the phone; the phone sends it through its own carrier |
| Call log + missed calls | Phone pushes call-log entries |
| Click-to-call | PC sends `call.dial`; the phone places the call; you talk on the phone (or its Bluetooth headset) |
| Incoming call alert | Phone pushes `call.ringing`; PC shows caller (matched against your phone's contacts on the phone side) with Answer-on-phone / Decline / Reply-with-text |
| Notifications | Optional: mirror other phone notifications |

**Phase 1B — call audio on the PC (later, hard).** Phone Link does this as a Bluetooth hands-free (HFP) headset. Windows exposes this to apps poorly; it needs native work in `windows-native/` and testing across Bluetooth adapters. Not in v1. Business calls (Layer 2) already ring on the PC natively, which covers most work use.

**Android equivalent.** A second Android device (tablet, foldable) pairs the same way. On the same phone, nothing extra is needed: Plajah already is the phone.

**iPhone.** iOS gives no third-party access to texts or the call log. iPhone users get Layer 2 (business numbers) only.

## 5. Layer 2 — business numbers

### 5.1 What an org gets

- **Numbers:** local or toll-free, picked by area code; or **port in** their existing numbers (from a carrier, RingCentral, Google Voice, etc.) with a guided Letter of Authorization flow.
- **Ring anywhere:** browser, Windows app, Android app. On Android, business calls use a self-managed `ConnectionService` so they look and behave like normal calls (already on the Plajah Phone phase 2 list) and never collide with the person's SIM calls.
- **Call flows** built visually: business hours, holidays, menu ("press 1 for the pastor's office"), ring groups (simultaneous or in order), forward to a cell, overflow to voicemail.
- **Staff extensions** mapped to existing staff seats (`businessPages.staffSeats`) and org roles (`org_permission_model`). A staff member's business line appears as a second line in their Plajah app.
- **Voicemail** with transcripts, per person and per group, delivered into the Plajah inbox.
- **Business texting** from the main number or a person's direct number, to individuals; bulk sends follow §7 consent rules.
- **Caller ID name (CNAM)** registered for outgoing calls; calls signed by the carrier (STIR/SHAKEN) so they aren't flagged as spam.
- **911** works from every endpoint with a registered address per user (§7).
- **Dial-in to Plajah rooms:** a phone number that joins a meeting, huddle or Prayer Call by phone, using LiveKit's SIP bridge on the existing SFU. Big for churches with members who don't use apps.

### 5.2 Carrier choice

Prices are list rates gathered 2026-12-01 from vendor pages and third-party summaries; **confirm in each vendor's console before budgeting**.

| | Telnyx | Twilio | SignalWire | Bandwidth |
|---|---|---|---|---|
| Local number / month | ~$1.00 (+$0.10 SMS), volume tiers down to $0.25 | ~$1.15 (toll-free ~$2.15) | $0.50 (toll-free $0.80) | ~$0.50–1.50, contract |
| Inbound voice / min | ~$0.0052 | ~$0.0085 | $0.0066 | ~$0.0055 |
| Outbound voice / min | ~$0.007 | ~$0.014 | $0.0080 | ~$0.0035–0.010 |
| SMS / segment (+ carrier fees) | ~$0.004 | ~$0.0083 | ~$0.0042 | ~$0.006 |
| Per-customer accounts | Managed Accounts (default cap 3,000) | Subaccounts | Spaces/projects | Sub-accounts, sales-led |
| 10DLC for customers | Partner campaign API | ISV registration API | Yes | Yes (higher fees) |
| Owns its network | Yes (licensed carrier, private IP backbone) | No (buys from carriers) | No | Yes (US CLEC) |
| Porting in | Yes | Yes | Free | Yes |
| Self-serve | Yes | Yes | Yes | Mostly sales/contract |

**Recommendation: Telnyx as primary, abstracted so a second carrier can be added.** Reasons: low per-minute and SMS cost, its own network (fewer hops, better call quality), Managed Accounts that map one-to-one to Plajah orgs with their own billing, an ISV 10DLC flow, and self-serve signup. Twilio is the fallback: highest prices, but the deepest documentation and ecosystem. Keep all carrier calls behind `services/telephony/carrier.ts` (interface: `searchNumbers`, `orderNumber`, `portIn`, `placeCall`, `sendSms`, `registerBrand`, `registerCampaign`, webhook normaliser) so switching or adding SignalWire later is a driver, not a rewrite.

### 5.3 Media path

- **Browser / Windows / Android softphone:** WebRTC to the carrier's WebRTC gateway (Telnyx WebRTC SDK, or SIP over WebSocket). Audio never passes through Plajah servers.
- **Call control:** carrier webhooks hit `routes/telephony.ts` on `plajah-api`, which answers with the org's call flow (Call Control commands).
- **Recording, if enabled:** the carrier records; the file is copied into the org's storage (Firebase by default; B2 only when designated) and deleted at the carrier after copy.
- **Dial-in to rooms:** LiveKit SIP inbound trunk pointed at a Plajah number; dispatch rule maps PIN → room.

### 5.4 Bring your existing system

Orgs already on RingCentral, Zoom Phone or Dialpad shouldn't have to move to get the CRM side. Phase 4 adds connectors using those vendors' official APIs (OAuth, call-log and SMS webhooks, click-to-call) that feed the same Layer 3 events. Generic SIP trunk / desk phone (Yealink, Poly) registration comes in the same phase.

## 6. Layer 3 — CRM, Plan, Aria, Chat

All Layer 2 activity is emitted as normalised events: `call.ringing`, `call.answered`, `call.ended`, `voicemail.created`, `sms.received`, `sms.sent`, `recording.ready`.

| Integration | Behaviour |
|---|---|
| **Screen-pop** | On `call.ringing`, match the caller's number against the org's `crmContacts` (phone digits, `crmCore.phoneDigits`) and Elevate people/households. Show name, pipeline stage, last activity, open tasks, giving/order summary (permission-gated). Unknown caller → "Create contact". |
| **CRM timeline** | Each call writes a `crmActivities` row (`kind: 'call'` already exists; add `'text'` and `'voicemail'`) with direction, duration, who answered, outcome, recording/transcript links. Texts are grouped per conversation per day so the timeline doesn't flood. |
| **Plan** | From any call or text: "Make a task" → Plan task linked to the contact and the call, assignee + due date. Missed calls with no callback in N hours create an auto task (org setting). |
| **Aria** | After a recorded call: summary, action items, sentiment, suggested CRM stage change. Uses the meeting-recording pipeline. Never runs without a recording that passed consent (§7). Prayer requests from church lines can be routed to the prayer team, not the pipeline. |
| **Chat** | Shared team inbox: the org's business texts appear as a Chat space with assignment, internal notes and "claimed by" so two people don't reply. Personal texts keep the existing Texts tab. |
| **Correspondence** | Existing CRM templates (`CorrespondenceStudio`) gain an SMS channel, sent from the business number. |
| **Reports** | Calls by hour, missed-call rate, average answer time, texts sent/received, per staff and per number. |

## 7. Compliance

| Area | Rule | What we build |
|---|---|---|
| **10DLC (business texting)** | US carriers block unregistered app-to-person texting from local numbers. Each org needs a brand + campaign registered with The Campaign Registry. | Guided registration in onboarding (legal name, EIN, website, sample messages, opt-in description) via the carrier's ISV API. Texting stays off until approved; status shown honestly. Toll-free verification offered as an alternative. |
| **Consent (TCPA)** | Marketing texts need prior express written consent; every message needs opt-out. | Consent record per contact per number (source, timestamp, wording); STOP/HELP handled automatically and synced to the CRM; bulk sends blocked to contacts without consent; quiet hours by recipient time zone. |
| **Call recording** | Federal law and most states allow one party to consent; about a dozen states require everyone on the call to consent. | Recording off by default. When on: a spoken notice at call start ("this call may be recorded") on every recorded call, regardless of state. Per-call stop button. |
| **911 (Kari's Law, RAY BAUM's Act)** | Multi-line systems must allow direct 911 dialing (no prefix) and notify on-site staff; 911 calls must carry a dispatchable location. | Registered address per user/endpoint, required before first call; prompt to confirm on new networks; 911 calls notify the org's designated contact. Clear notice that 911 from the browser depends on that address. |
| **Robocall mitigation / STIR/SHAKEN** | Calls must be signed; providers must be in the FCC Robocall Mitigation Database. | Use the carrier's attestation; verify org identity (KYC) before outbound calling to get A-level attestation. |
| **FCC / USF as a reseller** **COUNSEL GATE** | Reselling interconnected VoIP can make Plajah a provider that must register with USAC (Form 499 Filer ID), file 499-A/499-Q, contribute to USF/TRS, and meet 911 and CPNI rules. | Decide before launch: (a) Plajah registers as an interconnected VoIP reseller and passes through regulatory fees, or (b) each org contracts with the carrier directly through a carrier-managed account and Plajah is software only. Spec assumes (a) unless counsel prefers (b). |
| **CPNI** | Call records are protected customer information. | Access by role only; audit log on every read of call records; no use for ads. |
| **State telecom taxes / E911 fees** **COUNSEL GATE** | VoIP service carries state and local fees. | Tax engine decision (ties to the no-Stripe-Tax decision of 2026-11-29); show fees as separate lines, never hidden. |

## 8. Pricing and money

Honest, direct pricing rules apply: real outputs, no asterisks, cancel in two taps.

- **Included with org plan ($97 + $27/location):** 1 local number, the softphone on every staff seat, CRM screen-pop/timeline, voicemail, a starter allowance of minutes and texts. Size the allowance with the worst-case ≥20% margin rule (`plan_pricing_direction`).
- **Add-ons:** extra numbers, toll-free, extra minute/text packs, recording + transcription, Aria call summaries. Shown as real amounts ("500 minutes of calls = $X").
- **Pass-through, shown separately:** 10DLC registration and monthly campaign fees (about $4.50 brand + $15 vetting once, about $10/month per standard campaign, at cost), carrier per-text surcharges, regulatory fees.
- **No held money:** usage is a Plajah service charged on the org's subscription. Plajah keeps no prepaid wallet of customer funds. If counsel picks option (b) in §7, the org pays the carrier directly and Plajah charges only for software.
- **Layer 1 (pair your own phone):** free for everyone; costs only relay bandwidth.

## 9. Data model (server)

All server-only (written by `routes/telephony.ts`, no client rules — keeps `firestore.rules` under the size limit). Clients read through API routes that check org role.

| Collection | Key fields |
|---|---|
| `telNumbers/{e164}` | ownerKind (`org`/`business`), ownerId, carrier, carrierId, capabilities, label, flowId, status (`active`/`porting`/`released`), campaignId |
| `telFlows/{id}` | ownerId, graph (nodes: hours, menu, ring group, forward, voicemail, play), version |
| `telEndpoints/{uid__ownerId}` | extension, ring settings, registered 911 address id, devices |
| `telCalls/{id}` | ownerId, numberE164, direction, from, to, crmContactId?, answeredBy, startedAt, durationSec, outcome, recordingPath?, transcriptPath?, consentNoticePlayed |
| `telMessages/{id}` | ownerId, conversationKey (business number + other party), direction, body, media, status, crmContactId?, assignedTo |
| `telConsent/{ownerId__e164}` | contact phone, status (opted_in/opted_out), source, wording, at |
| `tel10dlc/{ownerId}` | brand id, status, campaigns[] with status and fees |
| `telAudit/{id}` | who read/exported call records, when |

Layer 1 adds only `pairedDevices/{uid}/{deviceId}` (public key, name, platform, lastSeen); message content never touches Firestore.

## 10. Phases

| Phase | Ships | Depends on |
|---|---|---|
| **0 — decisions** | Counsel on §7 reseller question; Telnyx account + Managed Accounts enabled; pricing allowance numbers | — |
| **1 — pair your phone (Layer 1A)** | QR pairing, encrypted relay, texts + call log on PC/web, reply from PC, click-to-call, incoming-call alert | Plajah Phone (built) |
| **2 — business numbers (Layer 2 core)** | Buy number, softphone in web/Windows/Android (self-managed ConnectionService), simple flow (hours → ring group → voicemail), voicemail transcripts, 911 address, CNAM | Phase 0 |
| **3 — CRM + Plan (Layer 3)** | Screen-pop, CRM timeline rows, Plan tasks from calls, missed-call auto task, call reports | Phase 2 |
| **4 — texting** | 10DLC onboarding, business texting, shared inbox in Chat, consent/STOP, SMS templates | Phase 2, 10DLC approval lead time (days–weeks) |
| **5 — flows + porting** | Visual flow builder (menu, holidays), port-in wizard, toll-free, multiple numbers | Phase 2 |
| **6 — recording + Aria** | Consent notice, recording to org storage, transcripts, Aria summaries, prayer routing | Phase 3, meeting-recording pipeline |
| **7 — dial-in + bring-your-own** | Phone dial-in to meetings/huddles/Prayer Call (LiveKit SIP); RingCentral/Zoom Phone/Dialpad connectors; desk phones via SIP | Phase 2 |
| **8 — call audio on PC (Layer 1B)** | Bluetooth HFP for personal calls on Windows | Native research |

Recommended first slice: **Phase 1 + Phase 2 minimal + screen-pop from Phase 3**, demoed to one Detroit church and one small business.

## 11. Open questions

1. **COUNSEL GATE:** Plajah as registered VoIP reseller (a) vs carrier-direct accounts per org (b).
2. **COUNSEL GATE:** Telecom tax/fee engine without Stripe Tax.
3. Included minutes/texts per org plan (needs the worst-case margin model).
4. Does a personal user (not an org) get a Plajah number (a Google Voice-style second line)? Recommended: later, as a Plajah+ add-on, after business lines are proven.
5. Should Elevate member households be screen-pop targets for church lines by default, or opt-in per org?
6. Play Store: business calling through ConnectionService needs no extra declaration, but the existing SMS/Call Log declaration form is still required for the personal side.

## 12. Sources (2026-12-01)

- Telnyx pricing summaries: cloudtalk.io/telnyx-pricing, cekura.ai/blogs/telnyx-pricing, superdupr.com/blog/telnyx-pricing
- Twilio pricing summaries: quiq.com/blog/twilio-voice-pricing, superdupr.com/blog/twilio-pricing, messagecentral.com (Twilio SMS 2026)
- SignalWire official rate deck: signalwire.com/pricing/rates
- Bandwidth comparisons: signalmash.com (Twilio competitors; SIP trunking 2026)
- 10DLC fees: support.telnyx.com (10DLC fees and charges), textbolt.com/blog/10dlc-compliance, tychron.com/the-campaign-registry
- ISV structures: developers.telnyx.com (ISV reseller onboarding), telnyx.com/resources/managed-account, twilio.com/docs (ISV API registration, onboarding ISV)
- VoIP reseller obligations: usac.org (Who must contribute; 2026 499-A VoIP providers; VoIP reseller revenue reporting), skyswitch.com (FCC compliance for VoIP resellers)

# Plajah Licensing & Royalties — Spec

2026-11-30 · Owner: Kenne · Build: later the week of 2026-11-30, after plans + unified checkout. Shared doc: https://claude.ai/artifact/SoaXZ8mqYziPSzWs52Qczb

Creators set the terms, price and royalties for using their work outside Plajah, sell licenses from a marketplace, and get paid directly as the work is used; Plajah keeps 5% for running it. This adds to the plans and checkout already designed (see `services/payments/planCatalog.ts`) and does not change them.

## What it is

A creator's Plajah account becomes their licensing office: they decide who may use their songs, videos, books, art and designs outside Plajah, on what terms, and for how much.

- **Creators** pick a license template, set the price, royalties, territory and length, and publish license offers next to their work.
- **Licensees** (a store, a church, a filmmaker, an ad agency, a publisher, an app) browse the Licensing Marketplace, read the terms in plain bullets, sign, and pay in the same checkout as everything else on Plajah.
- **Plajah** serves or tracks the use, writes every license and every use to a tamper-evident ledger, bills royalties automatically, and pays the creator directly. Plajah never holds the money.
- Custom deals work too: a licensee asks for different terms, the creator edits the contract, and the revised version goes through the same checkout.

## License types

| License | Example | How use is tracked | Typical fee shape |
| --- | --- | --- | --- |
| Play / stream | A café plays a playlist, a church shows a video on its screens, an app streams a song | Plajah serves the file (embed player, signage, API) and counts every play | Flat monthly fee or per-play royalty |
| Sync | A song in a film, ad, game or podcast intro | Licensee reports placements and audience; Plajah film/Fabula projects report automatically | Up-front fee + optional royalty on revenue |
| Publishing | A book excerpt in a textbook, a translation, an audiobook, a print run | Licensee reports copies or sales; Plajah print and Lorea sales report automatically | Advance + royalty per copy |
| Download / master | Stock footage, a beat, a design file used in someone's product | File carries a watermark and license ID; licensee reports use; audit right | One-time fee by tier (personal, small business, commercial) |
| Merch / likeness | Art on a T-shirt, a character on packaging | Plajah merch reports automatically; outside makers report units | Per-unit royalty, minimum guarantee |

Creators can turn any license off, cap how many they sell, and limit by territory, length of time and type of use.

## Money

Recommendation: keep 5% for running the deal, charge delivery to the licensee at cost plus 20%, and let paid plans drop the fee to 3%. The creator keeps 95–97% and never pays for bandwidth.

| Who pays what | Free creators | Creators on any paid plan |
| --- | --- | --- |
| Plajah orchestration fee on license fees and royalties | 5% | 3% |
| Card processing (~2.9% + 30¢) | Passed through, shown on the contract | Same |
| Delivery when Plajah serves the content off-platform | Licensee pays ~$0.012/GB (CDN cost + 20%), or a per-1,000-plays rate the creator can bundle into the price | Same |
| Ledger anchoring, contracts, usage reports, invoicing | Included | Included |

- **Delivery is the real cost.** Charging it to the licensee keeps every deal profitable without eating the creator's share.
- **3% on paid plans** mirrors Plajah+ dropping the store fee to 0%; licensing keeps a small fee for ongoing tracking, billing and enforcement.
- **Royalties are billed automatically**: monthly totals of tracked plays or reported units, charged to the licensee's saved card, paid straight to the creator's payout account. Advances and minimum guarantees supported.
- **Splits are built in** via the existing split payouts ledger.

The 5% / 3% split and the delivery rate are proposals; they pass the 20% worst-case rule because delivery is paid by the licensee.

## Contracts

Every license is two things that always match: a readable Tela contract both sides sign, and machine-readable terms Plajah enforces.

1. **Templates** per license type, lawyer-reviewed before launch; creators fill in price, royalty, territory, length, allowed uses, credit line, and can add clauses.
2. **Plain-language summary** at the top, generated from the same terms: may, may not, length, territory, cost, royalties, how it ends.
3. **Signatures** with Tela SIGNATURE/INITIALS fields, tied to each person's Plajah ID.
4. **Self-enforcing terms ("smart contract")**: playback stops at expiry or outside territory, plays past a cap are billed or blocked, royalties invoiced on schedule, renewals offered before the end date.
5. **Tamper-evident record**: every signed license, change and usage report goes to a hash-chained license ledger, rolled into the Rights DAO epoch anchor (OpenTimestamps → Bitcoin). No token, no crypto payments; dollars through Stripe.

## The license checkout

Same unified checkout sheet, one extra step: read and sign before paying.

1. Summary + "Where your money goes" (creator share, Plajah 5%/3%, processing, delivery).
2. Terms card with the plain bullets, always visible.
3. Full Tela contract inside the checkout (read, PDF, comment to ask for changes).
4. Sign (legal name + Plajah ID).
5. Pay the up-front fee; royalty licenses save the card for monthly billing and say so plainly.
6. Confirmation: signed contract, license ID, embed code or API key, link to the license dashboard.

"Ask for different terms" opens a thread with the creator; the revised contract comes back as a new checkout link.

## Tracking off-platform use

If Plajah serves the content, Plajah counts it; if it can't, the licensee reports and the contract gives the creator an audit right.

- **Plajah-served playback**: embed player, Plajah Signage, the app or the Licensing API; signed links tied to the license, limited to the licensee's domains/devices, expiring with the license.
- **Licensing API**: license keys, signed playback URLs, usage-report endpoint, webhooks (renewals, expiry, royalty invoices); rate-limited; every call on the ledger.
- **Live-linked stats** from the licensee's own systems, with gap flags.
- **Reported use** monthly for print runs, sync placements, merch units; Plajah's own print, merch, film and Lorea sales report automatically.
- **Watermarks** on downloaded masters carry the license ID.

One license dashboard for the creator: holders, where it's used, plays/units, royalties, renewals.

## What already exists to build on

| Piece | Where it lives | State |
| --- | --- | --- |
| Direct payouts, no held money, 5% fee rule | `services/payments/saleFees.ts`, `directRoute.ts` | Live |
| Collaborator splits | Split payouts ledger | Built |
| Signature and initials fields in Tela documents | `services/tela/share/shareModes.ts` | Committed, not pushed |
| Permanent identity with hash-chained history | Plajah ID (`services/plajahId`) | Phase 1 committed, not shipped |
| License ledger + Bitcoin timestamp anchoring | Rights DAO design (`docs/CHORA_RIGHTS_DAO.md`) | Design and types only |
| Rights questions per track | `services/rights/trackClearance.ts` | Built, client-side only |
| Brand deals with sponsorship slots | `PlajahBrandConnect` | Built |
| Signed expiring CDN links | `services/drive/cdnLinks.ts` (Bunny) | Live |
| In-store screens | `SignageStudio` | Built |
| One price list + unified checkout | `services/payments/planCatalog.ts`, checkout mockups | Catalog built; checkout UI not yet |
| Music law library | `MusicLawLibrary` | Built, uncommitted |

## Build phases

1. **Offers and checkout** — templates, offer editor, marketplace listing, license checkout with embedded Tela contract + signatures. Flat-fee licenses only.
2. **Plajah-served playback** — embed player, signage, signed links tied to licenses, automatic play counts, expiry/territory enforcement, license dashboard.
3. **Royalties and API** — monthly royalty billing, advances/minimum guarantees, splits, Licensing API (keys, usage reports, webhooks).
4. **Ledger and proof** — hash-chained license ledger, Rights DAO anchoring, download watermarks, custom-terms negotiation threads.

## Open decisions

- [ ] Fee: 5% for everyone, or 5% free / 3% on paid plans (recommended)?
- [ ] Delivery: bill the licensee by GB, by 1,000 plays, or let the creator choose?
- [ ] Which lawyer reviews the base templates, and in which states first?
- [ ] Do education (minor) accounts get licensing, or only with parent/school approval?
- [ ] Offer a public-blockchain contract option later, or stay with ledger anchoring only?

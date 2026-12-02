# Floor Plan Builder

To-scale event floor plans for planners, venues and organisations, integrated with Event Production, Elevate
(facilities), Tela, Plajah chat/meetings and the AI lane stack (offline rules → on-device GPU → Gemini).

Open it from:
- **Event Production Studio → Floor Plan** tab (seeded with the event's title, capacity and type).
- **Elevate → Facilities & Rooms → "Floor plan"** on any room. Facility bookings opened in Tela now get a
  real auto-laid-out plan instead of placeholder zones.
- Anywhere: `window.dispatchEvent(new CustomEvent('plajah:openFloorPlan', { detail: { brief, templateKey, start: 'CAPTURE' } }))`.
- Standalone lab: `npm run lab:floorplan` → http://127.0.0.1:3162/floor-plan-lab.html

Tests: `npm run test:floorplan` (40 tests). Types: `npm run typecheck:floorplan` (strict).

## Market research (Dec 2026) and how this answers it

The category splits into four camps: accurate-but-hard (CAD/Vectorworks), easy-but-not-to-scale (Canva,
couple seating apps), CRMs with weak canvases (Planning Pod, Aisle Planner, Tripleseat, Perfect Venue), and AI
decor toys that produce pretty images disconnected from any plan. Cvent is consolidating the high end and
**shutting down Prismm (formerly AllSeated)**: from Oct 2026 events must be built in Cvent Event Diagramming, and a
competitor reports templates and object groups will not migrate. That leaves a stranded user base.

| Pain point (from G2/Capterra/forums) | What we built |
|---|---|
| Not to scale; scale lost tracing PDFs | Every fixture has real dimensions. Trace mode scales from one known length; photo mode rectifies the floor with a 4-point homography; one tape measurement rescales any captured room. |
| Printouts unusable for crews | Print packet: auto-fit crew diagram with large table numbers, dimensions, exits, scale bar, legend with counts; then a materials sheet and the rule check. SVG export. |
| Rental/linen counts by hand in spreadsheets | Materials list generated from the layout: tables, chairs (+3% spares), linens by stocked size for the chosen drop (60" round floor = 120"), napkins (+5%, packs of 10), chargers, place settings, centerpieces, staging by 4×8 deck, dance floor by 3×3 panel, uplights, staff hours, rental fees, tax. CSV for the rental company. |
| Budget disconnected from layout | Three-tier estimate × regional index, live with every edit; benchmark against the whole-event budget; ranked savings swaps priced by re-running the BOM. |
| Fire-marshal / capacity compliance | Live NFPA 101 / IBC occupant load, exit count, egress width (0.2"/occupant), exit separation, travel distance, and door keep-outs. Clearly labelled as model-code defaults; posted occupancy overrides. |
| Accessibility | A real 36" path search (ADA 403.5.1) from the entrance to every table, around seated chairs. The auto-layout spaces tables so occupied chair backs clear 36". |
| Seating chart out of sync with the floor plan | Seating lives on the plan: CSV import (Zola/Knot/Sheets), households kept together, groups together, keep-apart pairs, VIPs nearest the focal point, wheelchair users at reachable tables; escort-card and caterer meal-count exports. |
| Learning curve | Auto-layout from an event brief using pro rules (focal wall, dance floor sizing, bar 1/100, buffet 1/110, aisles, door zones); natural-language edits ("180 guests, 72-inch rounds, blush lamour floor-length"). |
| One editor at a time; emailed PDFs for approval | Review thread per plan on Plajah chat: versions as native Tela documents with a change list, pinned comments, client/venue approvals (append-only, rule-enforced), file sharing, and a one-click review **video meeting** (CallContext/VideoChat). |
| AI renders don't match what gets set up | Renders are prompted with the plan's exact counts, sizes, linen sizes/colours, chairs and lighting, and use the to-scale 3D eye-level snapshot as the reference image; follow-ups edit the previous render conversationally. Cloud (Gemini image) or local (Plajah GPU sidecar img2img). |
| Venue capture is manual; scans don't understand events | Photos or a walkthrough video (sharpest 8 keyframes) → vision model returns rooms, doors, columns, ceiling height, existing furniture and the scale clues it used, with confidence. Rooms stitch together through a shared doorway. |
| Object library gaps | 60+ rentals across tables, chairs, staging, bars, service, lounge, AV, ceremony, décor and utility, with clearances and price ranges. |
| Mobile / offline on site | Autosaves to the device; the editor, checker, materials, seating and the rule-based assistant all run with no network. Touch pan/pinch on the canvas. |

## Architecture

```
services/floorPlan/
  model.ts        Plan/room/item types (feet), templates
  fixtures.ts     Rental library: sizes, seats, clearances, price ranges
  fabrics.ts      Linen sizing (top + 2×drop, snapped to stock), fabrics, table dressing
  knowledge.ts    Pro rules + code: sq ft/guest, occupant loads, exits, clearances, ratios,
                  event-type guides, design principles, budget split, regional index, labour
  geometry.ts     Polygons, SAT collisions, openings, homography, squaring, room stitching
  layout.ts       Auto-layout (entry frame, focal zone → dance → service → seating), nearestFree
  validate.ts     Checker incl. chamfer-distance clearance grid + BFS route/travel searches
  materials.ts    BOM + budget, swaps, CSV
  seating.ts      Guest CSV, constraint seating + local search, escort cards, meal counts
  agent.ts        Op language, offline parser, sanitiser, prompts (shared by local & cloud)
  capture.ts      Trace/rectify → rooms, vision prompt + sanitiser, keyframe picking
  decor.ts        Plan-grounded render prompts and presets
  export.ts       Crew SVG, print packet, TelaDoc (vector plan + BOM table + brief)
  review.ts       Versions, diff, approval state, roles
  reviewService.ts  Firestore/Storage/chat: thread, versions, comments, decisions, files
  client.ts       Browser lanes: agent, venue analysis, video keyframes, renders
  store.ts        Local autosave + undo
  units.ts        Lengths, precision (1/16"), tolerances; ft-in / metric parse + format
  integrity.ts    normalizePlan (validate + repair every incoming plan), planFingerprintOf, reconcile
  cad.ts          DXF export (feet, AIA layers) and DXF import (units, polylines, chained lines, columns, door arcs)
  liveFeed.ts     Evite RSVPs + ticket sales/check-ins → seat target, meals, dietary, room fill; guests for seating
  liveFeedClient.ts  host-only fetches (/api/evite/*, /api/events/*)
  vendors.ts      Vendor book (shared with the artist Vendors tab), RFQs prefilled from the materials list
routes/floorPlan.ts   /api/floor-plan/{analyze,agent,vendors/search} (Gemini, Google Places; auth-gated, hourly caps)
Renders: services/genCloud (master) — /api/gen-cloud jobs on the 'edit-image' / 'pro-image' engines
components/floorPlan/ Builder shell, 2D canvas, 3D view, panels
```

Firestore: `chat_rooms/{room}/floorPlanReviews/{entry}` — participants read; members append as themselves;
versions only by the thread owner; no updates or deletes.

Server env (see `.env.example`): `FLOORPLAN_VISION_MODEL`, `FLOORPLAN_AGENT_MODEL`, `GOOGLE_PLACES_API_KEY`
(falls back to `GOOGLE_MAPS_API_KEY`; needs Places API (New) enabled), and hourly caps
`FLOORPLAN_ANALYSES_PER_HOUR` / `_AGENT_CALLS_PER_HOUR` / `_VENDOR_SEARCHES_PER_HOUR`. Renders need GenCloud on
(`GENCLOUD_ENABLED=1` and its provider keys, already configured on master).

## Model stack

| Job | On-device (private, $0) | Cloud |
|---|---|---|
| Chat edits | Desktop LLM (Gemma 4 / Qwen…) | Gemini |
| Venue photos / video → rooms | **Gemma 4 vision** (desktop app `nativeLlmLook`, model + mmproj downloadable in the app) | Gemini vision |
| Décor renders | Plajah GPU sidecar img2img from the 3D snapshot (free) | **GenCloud** `edit-image` (Kontext on fal, keeps the layout) or `pro-image`; credits held and charged only on success, Plajah+ tiers + Stripe credit packs |
| Offline | Rule parser, trace / photo rectification, DXF import | — |

Auto = on-device first, then cloud. Every model's output goes through the same validators (`sanitizeOps`,
`sanitizeVision`, `normalizePlan`), so a result means the same thing whichever model produced it.

On-device vision: the desktop app downloads Gemma 4 E4B and its vision projector (~6 GB) from its AI settings;
`LOCAL_LLM_STATUS` reports `vision: true` once both are on disk.

## Consistency & accuracy

- **One source of truth.** The `FloorPlan` is the only thing anyone edits. Checker, materials, crew sheet, DXF,
  GLB, Tela, seating and renders are derived from it.
- **One gate in.** Model ops, AI vision, DXF import, restored versions, storage and shared Tela snapshots all pass
  `normalizePlan()`: finite numbers, unique ids and table numbers, known fixtures, items in real rooms, doors on
  their walls, seats a table can hold, 1/16" rounding, crossing outlines reported.
- **One set of units.** `units.ts` for every length shown, typed or exported; one homography (Tela's solver).
- **Traceability.** `planFingerprintOf()` is stamped on review versions, posted in the thread, and carried by every
  render. The Decorate panel warns when a render is from an older plan.
- **Reconciliation.** `reconcile()` re-derives each artifact and checks they agree (chairs ordered = seats + spares,
  cloths = dressed tables + spares, printed table numbers = numbered tables, Tela shapes = items, drawn chairs =
  seats). Shown in Check → Consistency and asserted in tests for every layout style.
- **Deterministic engine, AI at the edges.** Models never write coordinates; they emit validated ops, and layout,
  checks and pricing are deterministic code with tests.

## Reused from the platform

Tela geometry kernel (`snapPoint` alignment snapping and guides in the 2D editor), Tela's homography solver,
the Tela 3D GLB export pattern (`GLTFExporter`), physical-material fabric sheen (as in the merch studio), the AI
lanes (`geminiLane`, `localLane`, `aiLane` cost model), the GPU sidecar / Tela diffusion runtime, chat, meetings,
Storage and Tela documents. Not present in the codebase to reuse: IFC/BIM, DWG, a constraint solver, or an AI plan /
credits system. Allowances are env-driven until plan tiers exist.

## Honest limits

- AI vision estimates are estimates; the UI shows confidence and clues and asks for one tape measurement.
  It is not photogrammetry/LiDAR. Precise capture is the trace/rectify path.
- On-device vision reads one photo per look (master's `nativeLlmLook`); the floor plan sends up to three and keeps
  the most confident room.
- Tier-2 vendor connectors (rental platforms with APIs) are not built yet — see below.
- IFC export (BIM) is not built; DXF + GLB cover CAD and 3D handoff today.
- Life-safety checks use model-code defaults and flag problems; they do not certify compliance.
- Prices are planning estimates from 2025-2026 US rental price lists × a regional index, not quotes.
- Importing Prismm / Social Tables files is not built yet (their export formats need samples).


## Live feed (Evites + ticketing)

Link a plan to the host's Plajah invitation and/or ticketed event (Live tab). Every minute it reads RSVPs (adults,
kids, +1s, maybes, waitlist, meal and dietary answers) and ticket sales by tier plus check-ins, then:
- **Seat target** = yes × 88% + maybe × 50% × 88% + tickets × 95% + a 2% / 2-seat buffer (never below paid tickets).
- Shows the drift against seats on the plan; **Plan for N** re-lays out (locked / hand-placed items stay);
  **Auto-sync** does it whenever the drift is ≥ 4 seats or 3%.
- **Seat these guests** turns RSVPs and ticket holders into seating guests (parties kept together, VIP tiers up
  front, kids flagged, access notes respected).
- Event day: checked-in tickets vs seats = live room fill.
- Event date, venue and address flow into vendor quote requests.

## Vendors & quote requests

- One vendor book: the music-artist Vendors tab (now with Rentals, Linen, Décor, Florals and Tents categories),
  vendors saved on the plan, and **Find nearby** (Google Places text search near the venue).
- **Quote requests are prefilled from the live materials list** per category (rentals, linen, florals, décor,
  staging/AV, lighting, catering staff): exact quantities, cloth sizes for the chosen drop, colours, fabric, event
  date, venue, guest count, load-in / strike windows, reply-by date and the plan fingerprint (APEX ESG field set).
- Send with **Plajah Send** (Drive transfers: emails the vendor a 30-day link to the quote sheet, item CSV with
  price/availability columns, and the to-scale floor plan), a prefilled email, or copy into a vendor's web form.
- Sent requests are tracked; if the plan changes afterwards the list flags them for re-sending.

### Vendor APIs researched (Dec 2026)

No linen supplier, The Knot / WeddingWire, Bark or PartySlate publishes an API. Platforms where a vendor can paste
their own key so a request lands directly in their system — the next connectors to build:
Rentman (`POST /projectrequests`, an RFQ inbox), Current RMS (opportunities), Booqable (draft orders),
InflatableOffice (leads), Tripleseat (public-key lead form, venues & caterers), Flex (beta). Partner-only:
Point of Rental, Goodshuffle, TapGoods, Cvent Supplier Network, Thumbtack. Discovery alternatives: Yelp Fusion
(paid). Field names for these were gathered from search results and must be confirmed against each vendor's docs.

## Event Workspace (one place per event)

`components/eventWorkspace/EventWorkspaceView.tsx`, `services/eventWorkspace/*` — open from Events → "Plan the
whole event" (or "Plan it" on the next invitation), Event Production → Floor Plan → "Open the event workspace", or
`window.dispatchEvent(new CustomEvent('plajah:openEventWorkspace', { detail: { id?, seed? } }))`.

- **One record, links not copies**: `eventWorkspaces/{id}` links the invitation, ticketed event, Event Production
  project, Elevate booking, review thread and (next) Tela Sign contracts. Date, venue and headcount resolve from the
  links (tickets › invitation › production › workspace).
- **Floor plans saved in the event** (`eventWorkspaces/{id}/plans`), on every device; saves are revision-guarded, so a
  second planner gets "load their version" instead of a silent overwrite.
- **Scale-aware timeline**: personal events get the friendly checklist; professional events get planner milestones
  (venue contract, vendor quotes, contracts, insurance, approvals, final count, seating, run of show) plus the event
  type's musts. Tasks marked "auto" tick themselves from the systems (invite live, tickets on sale, plan created /
  approved / passing checks, quotes sent, seating done, contracts signed).
- **Budget with actuals**: estimate → contract → paid → next due per line; the floor plan's materials estimate is a
  live line; over-budget and next payment surface on the overview.
- **Readiness score + "what's missing"**, countdown, this-week / overdue, run of show anchored to the start time.
- **Team & roles**: owner, planners (edit), client (view + budget), venue / vendor / crew (view). Firestore rules:
  members read, owner + planners write one revision at a time, the owner can't be changed or removed.

Next: contracts and deposits through Tela Sign (envelopes from the workspace; signed amounts flow into the budget).

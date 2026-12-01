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
routes/floorPlan.ts   /api/floor-plan/{analyze,agent,decorate} (Gemini, server-held key, auth-gated)
components/floorPlan/ Builder shell, 2D canvas, 3D view, panels
```

Firestore: `chat_rooms/{room}/floorPlanReviews/{entry}` — participants read; members append as themselves;
versions only by the thread owner; no updates or deletes.

Server env: `FLOORPLAN_IMAGE_MODEL` (default `gemini-2.5-flash-image`), `FLOORPLAN_VISION_MODEL`,
`FLOORPLAN_AGENT_MODEL` (default: the platform lane model).

## Honest limits

- AI vision estimates are estimates; the UI shows confidence and clues and asks for one tape measurement.
  It is not photogrammetry/LiDAR. Precise capture is the trace/rectify path.
- The desktop on-device LLM bridge is text-only today, so on-device vision is not offered; on-device is used
  for the agent and for decor renders (GPU sidecar).
- Life-safety checks use model-code defaults and flag problems; they do not certify compliance.
- Prices are planning estimates from 2025-2026 US rental price lists × a regional index, not quotes.
- Importing Prismm / Social Tables files is not built yet (their export formats need samples).

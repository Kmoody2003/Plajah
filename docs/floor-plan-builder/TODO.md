# Event planning — paused work & to-do

Status: **paused 2026-12-02** at commit `70e2e1b` on `claude/event-floor-plan-builder-5jl5mu` (branch is merged up to
`master`; open the PR against `master`, not `main`). Everything below is not started unless marked.

## Before going live (deploy steps)
- [ ] Deploy `firestore.rules` (floorPlanReviews, eventWorkspaces + plans) and `firestore.indexes.json` (eventWorkspaces list index).
- [ ] Enable Places API (New) on `GOOGLE_MAPS_API_KEY` or set `GOOGLE_PLACES_API_KEY` (vendor "Find nearby").
- [ ] Confirm `GENCLOUD_ENABLED=1` for cloud décor renders.
- [ ] Smoke-test signed in: create an event workspace, save a floor plan from two browsers (revision guard), link an
      evite + ticketed event (Live tab, auto tasks), send a quote request with Plajah Send, review thread + meeting.

## Next up (paused here)
- [ ] **#2 Contracts & deposits via Tela Sign** (`routes/telaSign.ts`, `services/tela/sign/*`): create envelopes from
      the workspace Contracts tab (venue, vendor, client), store `ContractRef` on the workspace, signed amounts → budget
      `contractCents`, deposit schedule → budget `dueAt`/`paidCents`, `CONTRACTS_SIGNED` auto task already wired.
- [ ] **#3 Vendor replies**: tokenized reply page for quote requests (price + availability per line), compare quotes,
      accept → budget line + contract.

## Remaining gaps (from the event-lifecycle review)
- [ ] Event Production projects live only in the device's localStorage (`plajah_eps_v1`) — move to Firestore so the
      workspace can read them everywhere.
- [ ] Real-time co-editing of floor plans (today: revision-guarded saves, not live merge).
- [ ] Day-of mode: offline checklist, vendor load-in schedule, room flips (ceremony → reception) tied to plan phases.
- [ ] Partiful-style small-party touches: text blasts, date polls, payment-link splits (check what Evites already has).
- [ ] Guided "plan my party" flow for small events (theme → invite → shopping list with buy links → games → day-of).
- [ ] Permits / alcohol / insurance checklist, post-event survey and final settlement.
- [ ] Vendor platform connectors (vendor pastes their key): Rentman project requests, Current RMS opportunities,
      Booqable draft orders, Tripleseat leads, InflatableOffice leads — confirm field names against their docs first.
- [ ] IFC (BIM) export; Prismm / Social Tables importers (need sample files).

## Known issues
- `tests/genCloudRoutes.test.ts` "org plan shared pool" fails on `master` itself (not from this branch).
- Full-repo `tsc` reports ~1,000 pre-existing errors outside this work; floor-plan / workspace code typechecks clean
  under `npm run typecheck:floorplan`.

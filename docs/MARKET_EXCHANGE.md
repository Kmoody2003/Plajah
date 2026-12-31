# Plajah Local Market — Architecture & Pilot Guide

## Why this sits inside Health & Fitness (and costs almost nothing to run)

Standalone farm-direct startups fail on **last-mile cold-chain logistics**, **25–35% marketplace take-rates**, **middleman payment custody**, and **high customer acquisition cost**. Plajah Local Market sidesteps every one of those failure modes by acting as a **contextual, asset-light facilitator** woven directly into Plajah's existing rails:

- **Zero logistics / zero inventory custody:** Plajah connects households, restaurants, and community organizations to producers. Producers own their stands, pickup windows, cold-chain compliance, and direct fulfillment.
- **Zero payment custody (`services/payments/directRoute.ts` + `saleFees.ts`):** Producers either link their existing **Plajah Store** (Stripe Connect destination charge: **0% Plajah fee with Plajah+, 5% standard**, supports online pre-order pickup in `ShopCheckoutBox.tsx` + live booth `StoreKioskMode.tsx` from the same `commerceBus.ts` stock) or link their own order-ahead / CSA URL directly.
- **Six producer verticals (`services/market/types.ts`):**
  1. `farm` — Farms & Produce (vegetables, fruits, greens, mushrooms)
  2. `butcher` — Butchers & Pasture Meat (grass-fed beef, poultry, pork, lamb, broth, eggs)
  3. `dairy` — Dairy & Creameries (milk, butter, ghee, cheese, yogurt, kefir)
  4. `seafood` — Fresh Seafood & Fisheries (Great Lakes fresh catch, wild-caught fish, shellfish, smoked fish)
  5. `nursery` — Plant Nurseries, Herbs & Spices (fresh culinary & medicinal herbs, live garden starts, dried spices, teas)
  6. `pantry` — Honey, Ferments & Pantry (raw honey, sourdough, live ferments, maple syrup)
- **Three exchange lanes:**
  1. **Order-Ahead Pickup & Plajah Sheds:** Producers publish pickup windows at public market sheds, farm stands, docks, or partner **Plajah Elevate** churches and **Trainer** gym hubs.
  2. **Farm Plans / Subscriptions (CSA):** Optional weekly/biweekly/monthly produce, meat, milk, catch, or herb shares for supplemental recurring producer income.
  3. **Wholesale & Orgs (RFQ Board):** Reuses the `ExchangeRoom.tsx` / `makerBuild.ts` pattern so restaurants, chefs, Elevate churches, and buying clubs post standing or one-off harvest needs and receive direct producer quotes.
- **Contextual discovery without health tracking:** `services/market/ingredientMatch.ts` bridges `HolisticHealthView` recipes, botanical herbs, and mineral food sources directly to matching local farms, nurseries, dairies, butchers, and fisheries. Private health/heart-rate data (`services/health/healthCore.ts`) is **never** read or used for targeting.
- **Cross-Plajah advertising:** `HARVEST_MARKET` is a first-class promoted type in `AdCreator.tsx` and `AdBillboardRenderer.tsx`, so listed farms/shops can promote Saturday drops or seasonal shares across Plajah and deep-link straight back to their Local Market card.

## Code Map

| Layer | Files |
| --- | --- |
| Pure domain, sanitization & categories | `services/market/types.ts` |
| Contextual recipe/herb/mineral matcher | `services/market/ingredientMatch.ts` |
| Swappable client adapter | `services/market/client.ts` |
| Preview lab seed data (Metro Detroit) | `services/market/sampleData.ts` |
| Express API (`/api/market`) | `routes/market.ts`, `routes/marketIo.ts`, mounted in `server.ts` |
| Health & Fitness UI | `components/health/market/LocalMarketPanel.tsx`, `components/health/market/ProducerEditor.tsx` |
| Contextual bridges | `components/holistic/HolisticHealthView.tsx`, `components/health/hub/TodayPanel.tsx`, `components/PlajahHealthFitnessView.tsx` |
| Cross-Plajah ads | `types.ts`, `components/AdCreator.tsx`, `components/AdBillboardRenderer.tsx`, `App.tsx` |
| Interactive preview lab | `health-market-lab.html`, `labs/health/market.tsx`, `health-lab.vite.config.mjs` |
| Tests & typecheck | `tests/market.test.ts`, `tsconfig.market.json` (`npm run test:market`) |

## Spring / Summer Local Pilot Playbook

1. **Seed one metro food-shed first (e.g., Metro Detroit / SE Michigan):** Onboard 10–20 real local producers spanning produce, butcher, dairy, seafood, herb nursery, and honey/pantry so every category feels alive year-round.
2. **Pair with Elevate & Trainers as zero-cost "Plajah Sheds":** Invite 3–5 onboarded churches, community centers, or gyms to host a 90-minute weekend pickup window for their existing members.
3. **Bring on 5–10 independent restaurants/chefs:** Have them post standing spring/summer harvest needs in **Wholesale & Orgs** so farms see immediate B2B pull.
4. **EBT / Double Up Food Bucks pragmatic V1:** Participating producers toggle "SNAP / EBT at pickup" + "Double Up Food Bucks" so customers reserve online and swipe EBT at the shed while avoiding slow online-EBT authorization blockers.
5. **Kill switch:** Server mounts `/api/market` on by default; set `MARKET_ENABLED=0` in server env to return `404` across all market endpoints if ever needed.

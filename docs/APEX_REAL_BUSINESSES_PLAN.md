# Real businesses in Apex: the plan

Status, 2026-12-30: plan only. Nothing here is built. It covers the first street in full and the later stages in outline.

## The goal

A business or organization on Plajah can turn on "Show in Apex", claim a storefront, and be a real place in the city. Players find it on the map, walk or drive up, look at its real products and buy them. The first version is one Ironport street with about 10 storefronts and a few Detroit businesses. It answers one question before we build more: **do businesses want this, and do players go in?**

## What the first street includes

- A storefront with the business's name, logo, colours, hours and up to 6 products in the window.
- A map pin and a satnav destination.
- A shop panel in the game with the real products, and checkout through the store Plajah already has.
- A claim page on Plajah, with a person approving each claim.
- Simple numbers for the business: visits, product views, checkouts started, orders.
- People on the pavement who stop, look and go in. They never count in the numbers.

**Not in it:** paid ads, radio and TV, cosmetics, branded cars, property, player businesses, walk-in interiors.

## What the code check found

| Finding | What it means |
|---|---|
| **"Verified" can't be trusted today.** The database rules let the owner of a business page, and the people who run an organization, set `isVerified` themselves (`firestore.rules`, `businessPages` and `organizations`). | Apex must not read that field. Approval goes in a new record only the server can write. The same gap affects any other screen that shows the badge, so it deserves its own fix. |
| **Checkout exists and pays the business directly.** `/api/store/create-order` prices items on the server, sends the money to the business's own Stripe account and takes our 5% (0% with Plajah+). | We reuse it unchanged. It needs a signed-in player and a business with Stripe connected. |
| **Checkout returns to the Plajah home page**, not to the game. | It must open in its own tab or window, so the player keeps their place in Apex. |
| **Shopfronts exist as a building kit.** `playkit/parts/families/building.ts` makes doors, windows, awnings and a sign board. In Apex the block that uses it is a trial, only on with `?assetblock=1`. | The parts are ready, but turning them on for one normal street is real work. |
| **Shop signs are invented names picked at random** from one shared sheet. | We need a second shared sheet for real businesses, filled while the game runs. |
| **The car's "Plajah FM" isn't the real station yet.** It shows the right host and show, but I found no code that plays the station's actual songs. | Matching the radio is a stage 2 job, not a switch. |
| **Apex doesn't check whether a player may see ads.** The rule for under-18, child and school accounts exists (`adAudienceFor`) but the game never reads it. | Must be in place before any real business appears. |
| **Apex is limited by the processor, and downtown street objects are the largest single cost** (measured 2026-12-29). | The street gets a strict budget, below. |

## The street

**Best candidate: Labrosse St**, a 200 m stretch near x 6890, z -240.

- About 12 buildings on one side and 13 on the other.
- All of them are 30 m tall or less, so shops at street level look right.
- It is about 1.7 km from the Ironport Grand Circuit and over 1 km from the civic, harbor and industrial race courses, so races never close it.
- None of the planned landmark towers stand on it.

Woodward Ave has the better name, but its best stretch has only 6 buildings beside it in the map data. It could be a later flagship street once we design it properly.

Measured from the map data. Still to check before building: how the stretch looks in the game.

The street follows `games/apex/URBAN-LANDSCAPE-COUNCIL.md`: every object has a reason. Unclaimed storefronts keep invented Ironport shops, so the street never looks empty or for rent.

## How claiming works

1. The owner opens their business page or organization on Plajah and chooses **Show in Apex**.
2. They pick an open storefront from a map of the street. It is held for them for 7 days.
3. They choose a sign style, awning colour and up to 6 products, and see a preview.
4. A Plajah admin approves or declines, with a reason. The admin checks that the business is real, that this person represents it, and that the name, logo and products are allowed.
5. It goes live the next time a player loads the city. No new game version is needed.

Rules:

- One storefront per business, free during the pilot.
- A storefront is a **place to appear, not property**. It can't be sold or passed on.
- Any change to the name or logo is approved again. Product and price changes are live, because they come from the store.
- A report button in the shop panel, and an admin switch that takes a storefront down at once.
- If the business closes its page or loses approval, the invented shop comes back.
- No adult products, alcohol, tobacco, cannabis, gambling or weapons in the pilot.

Organizations such as churches and nonprofits can claim too. They show events, a "visit us" link and their merch. **No donations inside the game** in the pilot.

## What the player sees

- **On the map:** a pin with the business name, and a filter to turn businesses off.
- **At the door:** one line with the name and hours, then E (or the pad button) to open.
- **In the shop:** the real products and prices, a clear "Real store, real money" label, and the shipping or pickup choice.
- **Buying:** checkout opens outside the game. When payment goes through, Apex says so.
- **Under-18, child and school accounts:** they see the invented shops. No real businesses, prices or checkout. If we can't tell who the player is, they are treated the same way.

Real prices never sit next to Apex credits. Credits can't buy real products, and real money can't buy credits.

## How it is built

**On the server**, a new `routes/apexPlaces.ts`:

| Address | Who | Does |
|---|---|---|
| `GET /api/apex/places` | the game | live storefronts: slot, name, logo, colours, hours, product ids |
| `POST /api/apex/places/claim` | business owner | asks for a slot |
| `POST /api/admin/apex/places/:id` | admins | approve, decline, take down; written to the audit log |
| `POST /api/apex/places/event` | signed-in player | visit, product view, checkout started |
| `GET /api/apex/places/:id/stats` | business owner | totals only, never who visited |

- Claims are written only by the server. Two people can't take the same slot.
- The server confirms ownership from the business page or organization itself.
- Each player counts once per storefront per day. Orders are counted from real paid orders, not from the game.
- Stats show nothing until at least 10 different players have visited, so nobody can be picked out.
- `/api/ads/event` is not used for this. It is open to anyone, so its counts can be faked.

**In the game**, a new folder `games/apex/src/places/`:

- `slots.ts`: the 10 or so storefront positions, checked by a test for clear doors and pavement.
- `street.ts`: the buildings, from the existing kit.
- `signs.ts`: one shared picture sheet for every real sign and window.
- `shopPanel.ts`: the shop screen, made for mouse, pad and phone.
- `index.ts`: pins, the door prompt, loading and `?places=0` to turn it all off.

The game never waits for the server. If the list is slow or missing, players see the invented shops.

**Speed budget**, measured on the finished build, same drive, on and off:

- No more than 12 extra draws for the whole street, and none when it is out of view.
- No more than 0.5 ms of processor time per frame.
- One 2048 x 2048 picture sheet, loaded in the background.
- No video on the street in this stage.

## Build order

1. **Safety base.** Server-only approval record, the under-18 check inside Apex, the claim rules and their tests.
2. **The street.** The Labrosse St buildings with invented shops only. Shown to Kenne before going further.
3. **Claiming.** The Plajah claim page, preview and admin approval.
4. **Real shops.** Signs, pins, shop panel and checkout, tried first in Stripe test mode.
5. **Numbers.** The business's stats page and the admin view.
6. **Pilot.** 3 to 5 Detroit businesses or organizations, then the rest of the street.

After any road or building change, the Apex world has to be recompiled, the game rebuilt, its shader list recorded and the game check run, or players won't get the new street.

## Before the pilot opens

- A test business goes from claim to paid order to refund in Stripe test mode.
- An under-18 account, a child account, a school account and a signed-out player see no real business anywhere: street, map, satnav or shop.
- Someone who doesn't own a business can't claim for it, and an owner can't approve themselves.
- Taking a storefront down works within a minute for new visitors.
- The speed budget holds on the laptop.
- The street works with a pad and on a phone. Phone apps show the shop, but **digital items stay out**, because Apple and Google usually require their own payment system for those.
- Store checkout itself is live and confirmed in production.
- A lawyer reads the short business terms: right to use the logo, what is allowed, how we remove a listing.

## How we decide whether to go on

Run the pilot for 30 days, then go on if:

- at least 5 businesses finish a claim, and most want to stay;
- at least 1 in 10 players who load Ironport opens a shop;
- at least one real order comes from the game;
- there are no safety problems and no measurable slowdown.

These targets are a starting guess, since we have no earlier numbers. If players visit but don't buy, the value is advertising, and stage 2 matters more than the shops.

## After the first street

**Stage 2: radio, TV and billboards.**
- Radio: use the same daily song order and clock that Plajah FM uses on the site, so the car and the site play the same moment. Business ads don't have a shared place in that rotation yet, so that has to be added for both.
- TV: the server already publishes which ads air in the coming hours on a channel (`/api/fast/:ownerId/ads/air`). City screens use the real channel, one playing screen at a time, only when near.
- Billboards: sold through our own ad platform. No Google ads on the channels, as decided.
- Paid ads are labelled, and never shown to restricted accounts.

**Stage 3: cosmetics and branded cars.** Liveries, clothing, wheels, then cars. Each is reviewed, works in our own art style and gives no speed advantage. Ownership is recorded on the server. Phone app payments need their own answer first.

**Stage 4: property and player businesses.** Apex credits are saved on the player's device today and can be edited, so credits must move to the server first. Then players can buy property and run shops, with city people as the main customers. Credits never become cash, and property can't be sold for real money. This stays within the "no token or points currency" decision only if credits remain an ordinary game score, so Kenne confirms that before this stage starts.

## Decisions for Kenne

| Question | Recommendation |
|---|---|
| Which street? | Labrosse St, after seeing it in the game |
| Who comes first? | 3 businesses and 2 organizations you already know in Detroit |
| What does it cost them? | Free for the pilot; price it after the 30 days |
| Who approves claims? | You, for the pilot |
| Must a shop have Stripe connected? | Only to sell. Without it, a business can still show its place, hours and website |

# Plajah Newsroom: outlet stack + Tutto Edition layouts (scoping spec)

Status: research and scoping only, 2026-12-09. Nothing here is built. It is based on a read-only scan of the repo (feat/apex-elohim).

Naming: **Tutto** is the canvas people create on (formerly Tela); **Telaio** is the engine underneath. Code paths and identifiers still say `tela`.

## 0. The product in one paragraph

Anyone, whether a solo writer, a five-person tech blog or a 40-person newsroom, can start an **outlet** on Plajah. An outlet gets a branded site with a homepage, section fronts, topic hubs, reviews, live coverage, newsletters, memberships, ads/affiliate revenue and a real editorial workflow. That is the vertical stack sites like The Verge, Engadget or Windows Central run on their own CMS (WordPress VIP and in-house platforms). Plajah's differences: the outlet can run as a **network** (a 24/7 channel launched from its video library, podcasts, live shows and curated music, all from the same staff and revenue; §4), and **Tutto Editions**: the same story can be published as a normal web article *and* as a designed magazine, newspaper or catalog layout that reads on-page. We are not trying to win those sites over. This is for new people who want that kind of stack without building or licensing one.

---

## 1. What already exists (more than expected)

| Layer | What's there | Where |
|---|---|---|
| Article model | title/deck/cover, blocks, tags, category, status DRAFT/SCHEDULED/PUBLISHED/RETRACTED, embargo, `publicationId`, `section`, `access` FREE/SUBSCRIBERS/PAID, disclosures, image rights, `draft` working copy | `types.ts` `Article`, `services/journalist/articleService.ts` |
| Tutto-backed articles | each publish freezes a Tutto version (write-once `articles/{id}/versions`), and the reader follows the live version | `services/journalist/articleTela.ts`, `components/journalist/ArticleTelaBody.tsx` |
| Trust layer | append-only corrections/retractions, publish gate (image rights, disclosures, disputed claims, silent edits), human-only fact-check verification | `correctionLog.ts`, `publishGate.ts`, `FactCheckBench` |
| Newsroom tools | pitch tracker, story kanban (PITCH→…→PUBLISHED, assignee/editor/deadline/budget line), sources vault (AES-GCM), interviews/quotes, AP-style linter, headline tester, press credentials + verified badge | `components/journalist/*`, `docs/JOURNALIST_TOOLSET.md` |
| Masthead entity | `Publication`: name, slug, sections[], editors (display only), access, ethics/corrections policy, optional orgId; public masthead page | `PublicationManager`, `PublicationPage` (`?type=publication&id=`) |
| Periodicals | `Periodical` with 12 staff roles, issues with flatplan, an approval chain, a print spec, an issue reader with spreads, and Lorea/Newstand shelf | `services/publication/*`, `components/publication/*` |
| Distribution out | RSS/Atom per author + publication, AMP-lite, Apple News JSON, email HTML, OG cards (server-injected) | `routes/articleFeeds.ts`, `server.ts` OG block |
| Layout art | 12 article, 12 magazine and 6 catalog Tutto designs, plus 44 word-page templates | `services/tela/designs/publications/*`, `services/tela/docTemplates/` |
| Print | preflight, CMYK press PDF, imposition | `services/print/`, `docs/print/PRINT_STACK.md` |
| Adjacent | comments, ad platform, campaigns/email service, Plajah+ subs, Stripe, Bunny CDN video, ActivityPub, Aria, Journalism School | various |

**Bottom line:** the *journalist* half (desk, ethics, corrections) is strong. The *outlet* half (the site, its staff, its money and its reach) and live layout in the *Telaio engine* are where the gaps are.

---

## 2. Gaps: the outlet stack (CMS side)

Priority key: **P0** = can't run an outlet without it · **P1** = needed to compete · **P2** = polish/scale.

### 2.1 Outlet entity + staff (P0) — **decided: an outlet belongs to an org** (see §2.9)
- Promote `Publication` into a real **Outlet** owned by an org (`orgId` becomes required). One org can run many outlets. Staff hold outlet roles (EIC, Managing Editor, Section Editor, Copy Editor, Writer, Contributor, Photo/Video, Ads/Commerce, Analyst). Today editors are display-only. Reuse `Periodical.staff` roles and the existing org permission model.
- **Articles owned by the outlet, not only the author.** Today the rules allow only `authorId == uid` to write. Needed: the outlet's editors can edit, the copy desk can edit, and an editor can publish a reporter's piece. This is the single biggest backend change: rules, `articleService` and the editor UI.
- **Multi-author bylines** (`authors[]` with role: by / with / photos by / additional reporting), author pages per outlet, and a staff directory.
- Sections → a **taxonomy**: sections, topics/tags with hub pages, series/storystreams (a running story grouped over time) and franchises (e.g. a weekly "Week in Review").

### 2.2 Editorial workflow on the article itself (P0)
- Article states gain **IN_REVIEW / COPY / READY / SCHEDULED**, plus per-state permissions (writer can't publish if the outlet requires an editor). Today the pipeline lives on `newsroom_stories` and the article itself has no approval state.
- **Real scheduled publish**: a server job (Cloud Scheduler or the existing ops worker) that flips SCHEDULED → PUBLISHED, then fires newsletter, push, social and ActivityPub at release. Today embargo is a lazy read-time check, and nothing announces the release.
- Revision history with diff, plus inline editor comments/suggestions (`coedit` already exists for Tutto; wire it into articles).
- Assignment → draft → edit → publish handoffs with notifications. The kanban exists; tie a card's stage to the article state.

### 2.3 Content types tech sites live on (P1)
| Type | What it needs |
|---|---|
| **Review** | score (0–10 or stars), verdict, pros/cons, spec sheet (from a product record), price/where-to-buy, "tested by" + test methodology link, update history ("re-reviewed after firmware X") |
| **Live blog** | timestamped entries pushed in real time, pinned key points, multiple contributors, embedded posts/video, ends to a static archive. Reuse Stage/Livewire for an optional live video header |
| **Deals / commerce** | product cards with price, merchant and affiliate URL, link manager (rewrite, track, expire), auto "Prices may change" + affiliate disclosure (the disclosure flag exists) |
| **Guides / evergreen** | "Updated on" with change note, best-of lists with ranked product cards, how-to steps |
| **Galleries / video / podcast** | photo galleries, Reello/Bunny video posts, podcast episodes in the outlet's feed |
| **Briefs / quick posts** | short-form river items (the "quick post" format used by tech sites) |

### 2.4 Media library (P1)
- A shared outlet library: uploads with credit, license and rights basis (the fields already exist per image), alt text required, focal-point crop, reuse search, and expiry for licensed wire photos. Store on Firebase Storage by default (B2 only when designated).

### 2.5 The public site (P0)
- **Homepage + section-front builder**: zones (hero, top stories, river, rails, newsletter signup, ad slots), pinned or curated vs. automatic ("latest in Section"). Editors drag stories into slots, and the layout is saved and versioned. Nothing exists here today.
- **Outlet theme**: logo/wordmark, fonts, colours and nav from a brand kit, with layout presets (Tech Daily, Magazine, Broadsheet, Minimal Blog). Outlets get their own look; Plajah's design language is only the default.
- **URLs**: `/{outlet}/{section}/{yyyy}/{mm}/{slug}` canonical slugs (today it is `/?type=article&id=`). Redirects when a slug changes.
- **Custom domains** (P1): CNAME + TLS via the CDN (Bunny), with the outlet resolved by host header. Nothing exists here today.
- Search within the outlet, archives by date/section/author, and tag pages.

### 2.6 SEO + distribution (P0 for SEO, P1 for the rest)
- **Server-rendered article HTML at the canonical URL.** Today it's an SPA with injected OG tags, and only AMP-lite has NewsArticle JSON-LD. Render `bodyHtml` + JSON-LD (NewsArticle / Review with rating / LiveBlogPosting / Product) server-side so crawlers and Google News get the real page. The designed Tutto edition hydrates on top.
- `sitemap.xml` + **Google News sitemap** per outlet, robots, canonical/hreflang, and Publisher Center readiness checklist.
- **Newsletters that send**: `buildEmailIssue` exists but nothing sends it. Wire it to the campaigns service, with per-outlet lists, daily/weekly digests auto-built from the front page, and paid newsletter tiers.
- Web push for breaking news, social auto-post (Threads/Bluesky/fediverse already integrated), ActivityPub actor per outlet, and Apple News/RSS (exist).
- Feed route scale fix: replace the 2,000-doc in-memory scan with indexed queries.

### 2.7 Money (P1)
- **Per-outlet memberships**: the outlet's own tiers, not just "any Plajah+". Server-enforced paywall: body served only to entitled readers from the server, never readable straight from Firestore (today it's a soft UI paywall). Metered (N free/month) option.
- Paid issues: add an `issue` kind to content purchase (noted open item).
- **Ads**: article and front-page slots served by the existing `routes/adPlatform.ts`, with the outlet's direct-sold campaigns first. Payouts go straight to the outlet (no held money). The 5% direct-sales fee rule applies without Plajah+.
- Affiliate revenue reporting from the link manager; sponsored content labels (exist).
- Tips/donations to an outlet or writer (split payouts ledger exists).

### 2.8 Analytics (P1)
- Article view tracking isn't called from `ArticleView` (ingest supports 'article'). Add views, read depth, time on page, referrers, newsletter/push attribution and a real-time "what's hot now" board for editors, plus a per-author dashboard.
- Headline A/B test (the tester exists; add live split by view).

### 2.9 Outlet ownership model + Phase 1 data model (decided 2026-12-09)

**Decision:** an outlet is a child of an org. It is not the org itself and not a standalone entity. Every outlet has exactly one owning org; an org can run any number of outlets (a media company with several brands; a church with a bulletin and a youth magazine).

**Why:**
- Staff, permissions, billing, Plajah ID (PJO-), Drive, Plan and direct payouts already exist on orgs. A parallel entity would mean a second permission system that drifts from the first.
- Existing customers (churches, nonprofits, schools) turn on an outlet the way they already toggle org site sections.
- The org permission model already says department members see only their department. An outlet behaves like a department: outlet staff see and edit only that outlet's work, and freelancers can join one outlet without any org-wide access.

**How roles layer:**

| Layer | Who | Power over outlets |
|---|---|---|
| Org owner / IT Admin | inherited | full: create/close outlets, assign EICs, see outlet revenue |
| Org admin | inherited | create outlets, see all outlet content; **not** outlet revenue amounts unless finance grants it (same finance rule as the rest of the org) |
| Org finance | inherited | outlet revenue, payouts, memberships money |
| Outlet EIC / Managing Editor | outlet role | everything inside the outlet: staff, sections, front pages, publish any story |
| Section Editor | outlet role, scoped to sections | edit + publish in their sections |
| Copy Editor | outlet role | edit any story in review; cannot publish |
| Writer / Contributor | outlet role | own drafts; submit for review; publish only if the outlet allows self-publish |
| Photo/Video, Ads/Commerce, Analyst | outlet role | media library / ad + affiliate slots / analytics only |

Outlet roles are granted on an `outletMembers` record, not on the org membership. A freelancer can be a Contributor on one outlet with no org role at all. When an org seat ends, outlet roles end with it through the existing access-index rebuild.

**Solo writers:** starting an outlet without an org quietly creates a **personal org** (the user is owner + IT Admin + EIC). The user never sees org setup. Upgrading to a full org later turns on more of the same org, with no migration. Pricing (open, see §5): an outlet tier for one to three people, priced below the $97 org plan, showing exactly what's included and when an upgrade is needed.

**Phase 1 data model (sketch):**

```
orgs/{orgId}                         existing; + outletIds[] (denormalised list)
outlets/{outletId}                   evolves `publications`
  orgId (required), name, slug, tagline, sections[{id,name,slug,editorUids[]}],
  theme {brandKitId?, preset: 'tech-daily'|'magazine'|'broadsheet'|'minimal'},
  policy {selfPublish: bool, requireCopyEdit: bool, correctionsPolicy, ethicsUrl},
  access 'FREE'|'MEMBERS'|'METERED', domain? , plajahId (PJO- child id), createdAt, updatedAt
outletMembers/{outletId}_{uid}       role, sectionIds[] (for section editors), addedBy, since
                                     (server-written, like orgMemberships.protectedRoles)
articles/{id}                        + outletId, authors[{uid, role:'by'|'with'|'photos'|'additional'}],
                                       state DRAFT|IN_REVIEW|COPY|READY|SCHEDULED|PUBLISHED|RETRACTED,
                                       slug, canonicalPath, reviewedBy?, publishedBy?
outletFronts/{outletId}_{frontId}    zones[{kind, storyIds[] | rule}], version, updatedBy  (home + section fronts)
```

**Rules shape:** reads stay public for published, unlocked articles. Writes go through an `outletRole(outletId)` helper that reads `outletMembers`, and the org owner / IT Admin is checked through the existing org helpers. `outletMembers` is written only by a server route (same pattern as `routes/elevateAccess.ts`), so a client can never grant itself EIC. Migration: each existing `publications` doc without an `orgId` gets a personal org, and its `editors[]` become `outletMembers` with role Section Editor (display-only today, so nothing widens unexpectedly until the owner confirms).

### 2.10 Must-fix before any of this ships
- Newsroom/journalist Firestore rules are **undeployed**. Confirm which collections are in `firestore.ops.rules` (the deployed file) and deploy via CI from master.
- `isValidArticle` rule mismatch (requires `id` + numeric `timestamp`; `createArticle` doesn't send them), flagged in `JOURNALIST_TOOLSET.md`.
- Nothing was exercised against an emulator or in a running app.

---

## 3. Gaps: Tutto Editions (the layout side)

### 3.1 What the Telaio engine does today
- Tutto pages are frames on an infinite canvas, rendered as SVG with DOM text, so text is selectable.
- 30 publication designs exist, but they are **hand-coded designer functions with sample copy baked in at build time**.
- The article bridge fills only **headline/deck/byline into one opener page**. The body is a 720 px stack of Writer frames, and the template's body, pull quote, caption and folio slots are dropped.
- The issue builder makes a basic nameplate + excerpt layout. There is no broadsheet design.
- The reader scales fixed pages down on phones (no reflow). The issue reader has spreads but no zoom, swipe or page-flip (`PageTurn` exists in Lorea but isn't wired in).
- Studio type tool can thread text between boxes, but only inside one vector device, not across pages.
- The Writer engine paginates properly (columns, footnotes, widows/orphans, wrap floats), but only inside its own device.

### 3.2 What "Edition mode" needs
1. **Slot-based layout templates (the keystone).** A declarative template format: pages, master pages and named slots (`headline`, `deck`, `byline`, `hero`, `body`, `pullquote[n]`, `figure[n]`, `caption`, `folio`, `running-head`, `sidebar`, `product[n]`). Convert the existing 30 designer functions to *emit* slot templates instead of filled art. Then users and the Art Council can make new styles without code, and outlets can save house styles.
2. **Live story binding.** An article (or several, for an issue/front page) binds to a template. Slots fill from article fields, the body flows, and editing the article re-flows the edition. A binding replaces the one-shot `buildArticleTelaDoc` projection.
3. **Threaded body flow across frames and pages.** `body` slots chain across columns and pages. Overflow adds pages from the master (variable page count), with "continued on p. N" jumps for newspapers. Best path: drive vector text frames with the **Writer paginator** (it already does columns, widows/orphans and keep-with-next) instead of the build-time `pour`.
4. **Text wrap** around images and shapes on designed pages, plus spanning heads across columns, a baseline grid snap and drop caps (these exist).
5. **Master pages + live grid** from `TelaPublicationPrint` (columns, gutter, baseline, margins, facing pages) with guides in the editor.
6. **Data merge for catalogs.** Base rows (product, price, SKU, image) map to repeating product-card slots, and pages are generated from data. The roles (SKU, PRICE) already exist in templates. The same mechanism serves **review spec sheets and deal roundups**.
7. **Three renderings from one source:**
   - *Designed*: page/spread view for desktop/tablet, with zoom, swipe and page-flip (wire `PageTurn`).
   - *Linear*: a phone reflow that walks slots in reading order as a normal article (no shrunken pages).
   - *Indexable*: server HTML + JSON-LD for SEO and feeds (extends the current `bodyHtml`).
   A reader toggle ("Article / Magazine view") sits on every Edition story.
8. **Accessibility**: reading order across frames, headings/landmarks in the SVG output, required alt text and captions from the media library.
9. **New design families**: a broadsheet/tabloid newspaper front + inside pages, a **tech-site web edition** (hero, specs box, verdict, deals rail) and a digital catalog with a shoppable product card (tap → product sheet/checkout via the store).
10. **Edition products**: a front-page edition (today's paper from the live front page), a weekly magazine issue auto-assembled from top stories into the flatplan (the periodicals flow already exists), a single-story "feature edition" for longform, and print PDF from the same doc (the print stack exists).

### 3.3 Editor experience
Writers keep the block editor; they don't need Tutto. A **Layout tab** in the article editor opens an embedded Tutto with the bound template, so there is no device round-trip. Today it's a "Fine-tune in Tutto" save, then reopen, on one device only. Hand-tuned layouts are stored in the cloud on the article version (sync-everywhere rule), not in local OPFS.

---

## 4. Rich media: the outlet as a network

Text-first CMSs bolt video and audio on from outside. On Plajah an outlet can be a **network**: articles, a 24/7 channel, podcasts, live shows and music, all from the same staff, library and revenue. Most of the engine already exists; what's missing is wiring it to the outlet and making it news-shaped.

### 4.1 What already exists (from a code scan, 2026-12-09)

| Capability | State | Where |
|---|---|---|
| **24/7 channel from a video library, one tap** | Built | `activateFastChannel` (`services/backendService.ts`) opts in up to 100–400 playable videos and auto-builds the schedule. `components/FastChannelManager.tsx` has sources, schedule, weekly rotation, fan vote, bumpers, ads and assets tabs |
| Deterministic playout, channel numbers (N.1 live / N.2 channel), guide | Built | `services/fastChannelTimeline.ts`, `services/fast/channelNumbers.ts`, `services/fastChannelEpg.ts` (XMLTV + MRSS), `components/tv/PlajahEpgGuide.tsx` |
| Ad breaks, idents, "up next" | Built | `services/fast/breakPlan.ts`, `stationIdents.ts`, `channelBranding.ts` |
| **Live interrupt** (cut the channel to live) | Built | `scheduleLiveInterrupt` in `services/backendService.ts`. This is the hook for breaking news |
| External carriage (HLS out for other platforms) | Pilot | `services/fastChannelHls.ts` stitches content only, with no bumpers/ads and no server-side ad insertion |
| Org channel playback on the org page | Built | `components/elevate/OrgOnAirPlayer.tsx`, `OrgHub` `onOpenChannel` |
| **Podcasts**: studio, episodes, RSS out with iTunes + Podcasting 2.0 tags, chapters, transcripts, call-ins, ad rolls, RSS import | Built | `PodcastStudio`, `routes/podcast20.ts` (`/podcast/:albumId/feed.xml`), `services/podcast20/*`, `services/podcastStudio/*` |
| **Livestream** via Livewire (own origin + Bunny CDN), in-app Go Live, cloud recording to replay | Built (live in prod since 11-26) | `GoLiveWizard`, `MobileLiveStreamer`, `services/livewire/*`, `services/liveCloudRecorder.ts` |
| Simulcast to other platforms | Partial | `services/broadcastDestinations.ts`; desktop app only, server relay gated off |
| Reello department channels under an org | Built | `services/reello/orgChannelsCore.ts`. Maps directly to outlet desks |
| **Video → article** (Story Intelligence) | Built | `routes/reelloIntel.ts` watches an upload and drafts an article, clips and teases for owner approval |
| **Channel airing → article** (Event Intelligence) | Built | `services/elevateChannelAiring.ts` + `elevateLiveWorker.ts` transcribe what aired and publish a briefing |
| Chora curated playlists, share cards, listen-together | Built (uncommitted 2f86dc28) | `services/chora/playlistShare.ts`, `components/chora/PlaylistActions.tsx` |
| Article → lower third / ticker docs | Built (manual) | `services/journalist/broadcastBridge.ts`; nothing is pushed to air automatically |

### 4.2 Gaps and what to build

**A. Outlet Network channel (P1)** — "Launch our 24/7 channel" on the outlet dashboard.
- An org-first launch flow: one channel per outlet, owned by the outlet (today channels key on a user uid). It picks up the outlet's Reello library and the desk channels, and gets an outlet channel number (N.1 live, N.2 the 24/7 channel).
- **News programming format**, new as a schedule preset over the existing scheduler:
  - top-of-hour newscast slot (latest news package or a live anchor block);
  - rotating "what's new" segments built from the newest uploads;
  - evergreen fill (reviews, explainers, interviews) from the library, by topic;
  - overnight replays of the day's live shows.
- **Breaking news** (decided: always editor-confirmed, §6.7): publishing an article marked BREAKING, or starting a live from the desk, offers the interrupt. An editor confirms, then `scheduleLiveInterrupt` fires. Nothing goes to air on its own, and there is no auto setting.
- **On-air graphics**: a headline ticker and lower thirds fed live from the outlet's published articles (`broadcastBridge` turns from manual export into a live feed), drawn by the channel player (`FastChannelPlayer` / Live TV+).
- **Article ↔ segment links**: every segment that came from a story carries "Read the story" on screen and in the guide, and every article shows "Watch on [Outlet] TV" when it has a segment.
- **Ads on the channel**: breaks carry only Plajah's own inventory and the outlet's direct-sold spots (no Google/third-party VAST in channel breaks). Music on air must pass `canAirTrack`.
- Later: server-side ad insertion and bumpers in the external HLS origin, so the outlet channel can be carried on other FAST platforms.

**B. Outlet podcasts (P1)**
- A podcast show belongs to the outlet (`outletId` on the show album); episodes credit outlet staff as hosts/guests with the same multi-byline model as articles.
- The outlet front page and newsletter get a podcast zone; episodes appear in the outlet's RSS hub next to articles.
- **Article → audio**: an episode drafted from an article (narrated with a Plajah Voice host or the author's own read). Decided (§6.6): synthetic voices and avatar anchors are allowed, with an AI disclosure that can't be turned off, and never a real person's likeness or voice without their recorded consent. The reverse of Story Intelligence.
- Video podcasts post to Reello and can slot into the channel automatically.

**C. Live shows + live coverage (P1)**
- Go Live picks "Stream for: [Outlet] / [Desk]" the way it picks departments today, so the stream lands on the outlet's channel N.1 and in its replay library.
- **Live blog with a live player**: the live-blog content type (§2.3) gets an optional Livewire player header; entries and the stream share one page and one "Live" badge on the front.
- **Scheduled premieres**: announce a live show or video premiere with a countdown on the front, guide and followers' feeds (not built in Go Live today).
- Server-side simulcast relay (turn on the gated relay) so outlets can push to YouTube/X/Twitch from Plajah without the desktop app.
- Replays become articles automatically via Event Intelligence (draft for editor approval).

**D. Music in the outlet (P2)**
- A **playlist / track embed** in articles and on fronts: a curated Chora playlist renders as a playable card (art, tracks, Listen together), not a link. Culture and music outlets can run "playlist of the week" as a franchise.
- Outlet editors can curate Chora playlists *as the outlet* (credited, followable), following the curation rule: Plajah artists always in and first, Audius for depth.
- Artists featured in a story are linked to their Chora page; reviews of releases embed the release.
- Only tracks cleared for the use (`canAirTrack` / rights checks) are allowed on the channel; embeds that only play on Plajah follow the normal listen rights.

**E. Typed media embeds in articles (P0 for this section)**
Today `ArticleBlock` is TEXT / IMAGE / AUDIO / VIDEO / QUOTE / HEADING with a raw URL, and HTML export turns video into a "Watch:" link. Add typed blocks that render real players in the web view, Tutto Editions (as a poster + QR/link in print) and feeds:
`REELLO_VIDEO`, `LIVE_STREAM`, `CHANNEL` (the outlet's 24/7 channel, live), `PODCAST_EPISODE`, `CHORA_TRACK`, `CHORA_PLAYLIST`, `GALLERY`. Each carries the referenced id (not a URL), so access, rights and embargo checks apply through one path, and structured data (`VideoObject`, `PodcastEpisode`, `MusicPlaylist`) is emitted for search.

**F. One media desk**
The outlet dashboard gets a **Network** tab: channel status + guide editor, podcast shows, live schedule, playlists, and the Story/Event Intelligence drafts waiting for approval. Analytics (§2.8) count watch time and listens next to reads, and revenue (§2.7) covers channel breaks, podcast ad rolls, live tips and members in one ledger, paid directly to the outlet.

### 4.3 Data model additions (sketch)
```
outlets/{outletId}          + network { channelOwnerKey, channelNumber, newsFormat: { topOfHour, breakingNeedsEditor: true } }
fastChannels/*              + outletId (channel owned by the outlet, not a uid)
albums (PODCAST shows)      + outletId, hosts[{uid, role}]
articles/{id}.blocks[]      + typed media blocks { type, refId, startSec?, caption }
articles/{id}               + breaking: bool, segmentIds[] (links to aired segments)
```

## 5. Suggested phasing

| Phase | Goal | Contents |
|---|---|---|
| **1. Outlet foundation** | a small team can run a real web outlet | Outlet under org + outletMembers roles + personal-org onboarding (§2.9), outlet-owned articles, multi-byline, article review states, scheduled-publish job, slug URLs + SSR + JSON-LD + sitemaps, homepage/section-front builder v1, outlet theme presets, deploy rules |
| **2. Tech-site formats + reach** | parity with what tech blogs publish daily | Reviews (score/specs/pros-cons), live blog, quick posts, media library, newsletter sending + digests, push, analytics board |
| **3. Outlet Network** | the outlet becomes a network | typed media embeds, outlet-owned 24/7 channel with news format + live ticker, breaking-news interrupt (editor-confirmed), Go Live "Stream for outlet", live blog player, outlet podcasts + article→audio, premieres, Network tab |
| **4. Tutto Editions v1** | the differentiator | slot templates (convert 12 article designs first), live binding, threaded body via Writer paginator, linear/designed/indexable renders, reader toggle, embedded Layout tab |
| **5. Money** | outlets earn | per-outlet memberships + server paywall, ad slots via ad platform, channel breaks + podcast ad rolls in one ledger, affiliate/deal link manager, paid issues |
| **6. Editions v2 + reach** | newspaper, catalog, carriage | broadsheet family, jumps, master pages/grid, Base data merge for catalogs and deal roundups, page-flip issue reader, auto weekly issue, custom domains, Chora playlist franchises, server simulcast relay, channel carriage on outside FAST platforms (SSAI) |

---

## 6. Decisions for Kenne
1. ~~**Outlet = Org?**~~ **Decided 2026-12-09:** an outlet belongs to an org (one org → many outlets); solo writers get a quiet personal org. See §2.9.
2. **Domain strategy**: `plajah.com/{outlet}` only at first, or custom domains in Phase 1? (Custom domains matter for SEO credibility; they need CDN TLS work.)
3. **Paywall strictness**: should Phase 5 (Money) move locked bodies server-side? Yes, if outlets will sell memberships; the soft paywall is readable from Firestore.
4. **Template authoring**: convert all 30 designer functions to slot templates, or only the 12 article designs first and let the Art Council make the rest?
5. **Pricing**: what does the solo/small outlet tier cost (below the $97 org plan), and do larger outlets pay per staff seat or is the outlet bundled into the org plan?
6. ~~**Synthetic anchors / narration**~~ **Decided 2026-12-09: yes.** Outlets may use Plajah avatar hosts and Plajah Voice for newscasts and article audio. An AI disclosure shows on screen, in the guide, in podcast/RSS metadata and in feeds, and the outlet can't turn it off. A real person's face or voice (including the outlet's own staff) is never synthesised without that person's recorded consent.
7. ~~**Breaking-news interrupts**~~ **Decided 2026-12-09: always editor-confirmed.** Marking a story BREAKING or going live from the desk only *offers* the interrupt. An editor with publish rights on that section (or the EIC) confirms before `scheduleLiveInterrupt` fires. There is no auto-interrupt setting, not even for the EIC.

# Plajah — Platform Features & Differentiators
**Updated: June 2026 · 250+ components · 30+ services · 14 science disciplines**

---

## What Plajah Is

Plajah is a multi-format creative media platform unifying music, video, film, TV, books, games, live streaming, education, science, and commerce under a single creator identity. Unlike single-format platforms, Plajah gives creators one home for every piece of work they produce — and gives fans one place to consume all of it, with 90% of revenue going directly to the creator.

---

## Core Differentiators

### 1. FAST Channel — 24/7 Creator-Owned Broadcast TV
Every creator on Plajah can run their own Free Ad-Supported Streaming TV channel:
- **Zero-setup auto-scheduling**: Toggle FAST on, add videos, platform generates a 24/7 looping broadcast
- **Dual-feed**: FAST channel + live stream run simultaneously; viewers tab between them
- **Owner-scheduled live interruptions**: Creator schedules a "live interrupt" — at the exact set time the FAST channel hands off to live, then returns automatically
- **Channel bumpers**: Short intro/outro/station ID/transition clips inserted automatically between content blocks
- **Per-video ad markers**: Set exact timestamps within videos as mid-roll commercial break points
- **Cross-creator asset licensing**: Creators grant others access to their FAST content (free or paid monthly)
- **Public domain integration**: Classic Internet Archive films add to any FAST schedule at no cost
- **Runs on**: FireTV, Samsung Tizen, Roku, Chromecast, iOS, Android, web

---

### 2. Museion — Scientific Research Community
The only social platform with a dedicated science layer across 15 disciplines:

**Disciplines:** Physics, Chemistry, Biology, Computer Science, Engineering, Mathematics, Neuroscience, Earth Science, Astronomy, Data Science, Environment, Networks, Medicine, Archaeology, Linguistics, **Architecture**, **History**

**Live data integrations (no key required):**
- Open-Meteo — weather for any GPS coordinate
- USGS — earthquake + volcano alert feeds
- Macrostrat — geological formations (NSF-funded)
- PubChem (NIH) — chemical compound data
- CrossRef — DOI paper resolution
- arXiv — physics, math, CS preprints
- RCSB PDB — protein crystal structures
- GBIF — global biodiversity occurrences
- FEMA — flood hazard zones
- Wikidata — linked open data for history/architecture
- OpenStreetMap Overpass — architectural building data
- Wikipedia REST — article summaries
- Library of Congress — historical records
- Getty Art & Architecture Thesaurus — architectural vocabulary
- OpenContext — archaeological datasets

**Live data integrations (API key configured):**
- NASA APOD + Near-Earth Objects (astronomy/physics)
- NOAA Climate Data Online (meteorology/ecology)
- NCBI: PubMed, Gene, Taxonomy (biology/medicine/neuroscience)
- Wolfram Alpha Short Answers (mathematics/physics)
- Materials Project (materials science — crystal structures, band gaps)

**Muse AI (ANTHROPIC_API_KEY required):** Plain-language translation of scientific posts for any audience, `@Muse` question answering in comment threads, cross-discipline connection discovery

**Integrity Desk:** Checks references against Crossref, DataCite and DOI records, recalculates statistics, looks for generated or copied data, and seals files. See `docs/MUSEION_RESEARCH_INTEGRITY.md`.

**Research home:** Its own door on the front page and a link beside Learn on Social. Picks up the last project, opens a dropped file in the right tool, and has chat, calls and boards in every project.

**Research projects:** Plan, tasks, lab log, signed notebook pages, protocols, samples with barcodes, papers, checked references, reviewer links that hide names, Zenodo drafts with a DOI, team, live data from instruments or public feeds, figures anyone on the project can make again, and a record timestamped in Bitcoin. See `docs/MUSEION_PROJECTS.md`.

**Moving from OSF:** Paste an OSF project's address and its people, components, wiki, file list, history and registered plans come into a Museion project. Everyone credited on OSF stays credited, and files can be copied to Plajah Drive and matched to OSF's fingerprints.

**Statistics:** Guided tests, analysis of variance, 22 fitted curves, survival curves, counts and correlation, mixed models for repeated measures, groups inside groups and yes/no results, and sample size planning, with figures, a methods sentence and R code. Checked against R.

**Tools for your subject (Tutto):** One row above the page holds only the tools for what you are making: everyday, creative, teaching, research, maths, science or engineering. Tutto can suggest the set from the words on the page, on the device, and says why. Every other tool is under More.

**Citing and LaTeX (Tutto):** Type @ to cite while writing. Thousands of journal styles, footnotes, a reference list that keeps itself right, equations, and LaTeX out with its .bib and pictures.

**Files, DNA and freezers:** Files open inside the project, including 3D models and DNA sequences. Boxes, racks and plates are drawn place by place.

**Assemblies (Build, CAD room):** Standard bolts, bearings, gears, motors and frame parts, joined with moving joints, with a clash check, a parts list with weights, a strength check for steady loads, and STEP, STL, 3MF or GLB out.

**Drawing Check (Build and Museion):** Drop in every drawing and document for a building or product. It finds what does not add up and rings it on the sheet, builds a 3D model, runs rain, snow, wind and heat over it, compares trades and survey, and gives a rough cost with alternatives. On the device. See `docs/DRAWING_CHECK.md`.

**Learn to read drawings:** Any sheet explained step by step, with the reasons behind the design and small questions along the way.

**Reviewers and AI use:** Papers are matched to people who offered to review, with reasons and no scores. AI use is recorded and turned into the statement journals ask for.

**Moving from Prism:** Brings LaTeX projects from an OpenAI export or an Overleaf zip into Museion and Tutto.

**Compute:** Live maths, exact algebra with its steps, block diagrams, Python and R in Tutto documents and in Museion, with 169 ready-made formulas across all 16 fields, a dating toolset (radiocarbon calibration, layers in order, tree rings, luminescence, argon, uranium, calendars) and Plajah Build simulations in 3D. See `docs/COMPUTE.md`.

**Drawings from the archives:** Measured drawings, patents, 3D scans and NASA reports from open archives, opened at full size, traced to scale in Plajah Build and built in 3D from a floor plan, elevations or a part's views, then tested in wind, shaking or under load.

**Credit and campuses:** Every contributor keeps a permanent record of their part that no lead, university or administrator can remove. Whole-project export, notebook import, ORCID iD, and campus sign-in with a research office that sees only what a lead shares. Campus drafts are in `docs/museion/`.

**Building tools:** Roads, rail and bridges in IFC 4.3, COBie handover, sun studies, roofs on any outline, LAZ and E57 laser scans, full IDS checks, and a reader for printed circuit diagrams.

**Pioneers' writings:** Original works by scientists in 16 fields, read inside Plajah.

**Peer Review:** Open submissions, signed or unsigned reviews, replications, author-first questions, versions and a linked history.

**Science post types:** Hypothesis, Observation, Established Finding, Replication, Peer Review, Extension, Null Result, Dataset, Preprint

---

### 3. Stripe Connect Creator Payout System
Full creator monetization stack with automatic payouts:
- **Stripe Express onboarding**: Creator connects bank account in under 5 minutes
- **Auto-transfer on payment**: Every tip, sale, membership payment transfers to the creator's account automatically — no manual withdrawal needed
- **Revenue splits**: Creator designates up to 100% of their net to collaborators — transfers fire automatically per payment
- **Per-category split control**: Splits can apply to tips only, all categories, or any combination
- **Earnings dashboard**: 4-tab dashboard — Overview (KPIs + revenue bar chart), By Category, Transaction log, Split Config
- **Direct Stripe Express dashboard link**: Creator accesses full Stripe portal from within Plajah

**Payment categories tracked:**
Tips & gifts · Digital sales (music/books/movies) · Sanctuary memberships · Plajah+ subscriptions · Store orders · Club memberships · SeedRaiser pledges

---

### 4. World Builder — Interactive Creative Universe System
- **3D Force Graph visualization**: All entities (characters, lore, timeline events, linked content) render as an interactive glowing 3D node graph
- **Lore conflict detection**: Platform automatically flags contradictions between lore entries
- **Custom timeline units**: Creators define their own time units (Ages, Eras, Cycles), place events along a visual branching timeline
- **Per-world visual themes**: Each world has independent color palette, background, fonts
- **Content linking**: Music, videos, articles, and characters cross-linked inside a world

---

### 5. Guest Browsing — No Account Wall
All platform content is publicly accessible without an account. Music plays, videos stream, movies load — everything works for guests. Sign-in required only for interactions (upload, follow, tip, comment). Removes the #1 friction point that causes visitor drop-off.

---

### 6. Artist Radio — Algorithmic Channel from Any Catalog
One click launches a continuous radio station algorithmically built from an artist's catalog and similar music. No playlist curation required — algorithm builds automatically from genre, mood, and listening patterns.

---

### 7. Hide N Seek — Discovery as a Game
Creators hide tracks across the platform. Fans search for the "?" icon while browsing. Finding a hidden track plays it and rewards the fan with PlajahBucks — turning music discovery into an active experience.

---

### 8. Pay-It-Forward — Built-In Charitable Redistribution
When a creator receives tips or payments, they designate a percentage to automatically pass forward to other creators or causes. Visible as a badge on the profile. No other major creative platform has charitable redistribution built into the payment flow.

---

### 9. Sanctuary — Tiered Fan Membership
Native membership system — not a third-party add-on:
- Set a monthly price (or free); any visitor can join
- Per-content toggle: Public, Private, or Members Only — locked content shows a gold lock icon
- Members get private chat, exclusive content, and broadcast messages via Postman
- Multi-tier membership levels with different benefit sets

---

### 10. SeedRaiser — Integrated Crowdfunding
- Campaign types: Music, Video, Art, Tech, Community, Business
- Tiered rewards with limited counts and delivery estimates
- Anonymous pledging supported
- 5% platform fee; creator keeps 95%
- Campaign status lifecycle: DRAFT → ACTIVE → FUNDED / FAILED / CANCELLED

---

### 11. Full TV & Film Stack (Taleo)
- Season/episode organization with runtime, season dropdowns, resume-from-position
- Trailers as a content subtype — filter any section to trailers only
- Cast & crew metadata on film detail pages
- Public domain film library from the Internet Archive
- AI film assistant for distribution planning

---

### 12. Classroom System
- Structured lesson blocks (video, audio, or text)
- Assignments with student submission
- Student progress tracking and enrollment management
- Live session integration — schedule live lessons, auto-notify enrolled students, archive recordings

---

### 13. Digital Avatar Studio
Fully customized avatar — appearance, outfit, accessories, animation — representing the creator across the platform. Appears on profiles, feeds, and interactive experiences.

---

### 14. PlajahBucks Gamification System
- Earn points through uploads, engagement, Hide N Seek discoveries, platform challenges
- Unlock achievements (animated on-screen celebration when triggered)
- Collect badges (Pioneer, Artist, Admin-awarded Custom) visible publicly
- Points usable for platform features and rewards — closed incentive loop

---

### 15. Theme System — Per-Creator Visual Identity
- 9 built-in themes (Dark, Light, Pastel, Plajah, Big Screen, Phone, Ethereal, Nebula, Citrus)
- Custom theme builder: color picker, background image/video, glass/blur control
- Theme applies to the creator's profile for ALL visitors — every artist's channel looks like their brand
- World Builder has its own independent per-world theme
- **Custom theme marketplace**: Creators can publish and sell preset themes to other creators

---

### 16. Pitch Deck Studio
- Professional investor pitch deck builder built into the platform
- Pre-built templates for music, film, tech, and business pitches
- Export to PDF or present directly from the browser
- Deck viewer shareable via direct link with analytics (views, time spent per slide)

---

### 17. Fediverse Integration
- Cross-post to Bluesky (AT Protocol) and Mastodon simultaneously from every Plajah post
- Unified fediverse timeline inside the platform
- Followers from Bluesky/Mastodon show on Plajah profile
- Direct messages via Bluesky DMs routed through Plajah's chat system

---

### 18. Multi-Format Content from a Single Identity
A creator on Plajah can publish:
Music · Podcasts · Short and long-form video · TV series · Movies · Books · Audiobooks · Articles · Games · Merch · Courses · Live streams · Stories · FAST channel content · Science research posts · Pitch decks · Worlds/lore

All under one profile, one link, one fan subscription.

---

### 19. Book Authoring Studio
Full in-browser book writing environment:
- Chapter-by-chapter composition with rich text editor
- Cover art generator
- EPUB + PDF export
- Audiobook narration via Muse voice synthesis (Lorea / MAI Voice 2)
- Publish directly to the Library section from the studio

---

### 20. Platform Expansion (All Prepped)
| Platform | Status |
|---|---|
| Web (PWA) | Live |
| Android (Capacitor + Compose 3) | In development |
| iOS (Capacitor) | Shell ready |
| Amazon FireTV | Leanback + D-pad complete |
| Samsung Tizen TV | config.xml complete |
| Roku | SceneGraph channel complete |
| Google Chromecast | Cast provider wired |
| Amazon Alexa | Skill fulfillment live |
| Google Home / Assistant | Actions webhook live |
| Windows (WinUI 3) | Shell + SMTC + Jump List complete |

---

## Content Format Summary

| Format | Platform Section |
|---|---|
| Music, Albums, Singles | Chora |
| Podcasts | Chora |
| Audiobooks | Chora / Library |
| Short & Long-Form Video | Reello |
| Movies | Taleo |
| TV Series | Taleo |
| Books (EPUB) | Library |
| Articles, Editorial | Newsstand |
| Radio Stations | Radio |
| FAST Channels | Live Hub |
| Live Streams | Live Hub |
| Stories (24h) | Feed |
| Science Posts | Museion |
| Pitch Decks | Pitch Deck Studio |
| Games | Arcade |
| Sports & Teams | Sports Center |
| Courses & Lessons | Classrooms |
| Merch | Store |
| Digital Worlds | World Builder |
| Business Pages | Plajah Business |
| Crowdfunding | SeedRaiser |

---

## Technical Foundation

- **Firebase named database** with custom Firestore rules across 40+ collections
- **Mux** for professional video delivery, adaptive bitrate, and live streaming
- **WebRTC** for real-time peer-to-peer broadcast
- **Stripe Connect** for direct creator payouts with automatic split transfers
- **Internet Archive API** for public domain content discovery
- **3D force graph rendering** (react-force-graph) for World Builder
- **Framer Motion** animations throughout — every state transition animated
- **Lazy-loaded component architecture** with retry logic for resilient loading
- **Guest-first data access** — all public content queries work without auth tokens
- **Science enrichment pipeline** — 20+ live APIs auto-enrich science posts at publish time

# Film Production Books — spec

**Status:** draft for owner approval · 2026-11-29
**Owner:** Kenne · **Lives in:** Plajah Film (the production's workspace, beside footage, Fabula edits and Plan) and Tela Books (a Grid links to the same production books). **Not** Elevate Books — decided 2026-11-30.
**Out of scope here:** pricing of the Film Production plan (settled in the plans/checkout session). This spec only assumes the plan unlocks the "Production" workspace for an org.

---

## 0. The promise

An independent production runs its whole money life on Plajah: build the budget, raise the money, spend it with approvals, see a cost report that is right *today*, and hand the auditor (and the state film office) a clean package at wrap. One ledger, no re-keying, no separate budgeting app, cost-report spreadsheet, petty-cash binder or PO book.

What an indie typically stitches together today, and what replaces each:

| Today (separate tools) | On Plajah |
|---|---|
| Budgeting app (top sheet, fringes, globals) | **Budget** — §2 |
| Spreadsheet cost report rebuilt weekly | **Cost Report**, live from the ledger — §3 |
| Paper PO log, petty-cash envelopes, receipt shoebox | **Spend** — POs, PC envelopes, receipt capture, approvals — §4 |
| Payroll company timecard portal + manual journal | **Timecards → payroll export → posted register** — §4.4 |
| Investor spreadsheet, waterfall model in Excel | **Financing** — sources, incentives, waterfall — §5 |
| Small-business accounting app + accountant's workbook | the production's own **sealed ledger** (Tela Books format), close, wrap, audit export — §6 |

## 1. Ground rules (carried from existing decisions)

1. **One set of books per production, owned by a person or a business — never an Elevate org.** The books use the Tela Books engine (`services/books`): film chart template, integer cents, balanced entries, reversals not edits, period close, SHA-256 seal chain. Two entry points open the *same* books: the **Plajah Film workspace** (what the Plajah Film plan pays for; unlimited crew, no seats) and **Tela Books** (a Grid links to the production, like it links to an org's Elevate Books). Nothing is copied into a workbook.
2. **Plajah never holds money.** Every payment goes straight from the production's own bank/card/payroll company/collection account to the party. Plajah *records, computes and prepares*; it does not custody investor funds, run a collection account, or pay crew. Waterfall distributions are statements + payment instructions, not transfers by Plajah.
3. **No Stripe Tax, US first, no certification.** Incentive figures are **estimates** with their source and "last checked" date shown on every screen; Plajah does not file with a film office or certify a cost report. Tools ship as **Preview** with the acknowledged disclaimer (tela-sheets-parity §8.6).
4. **No vendor-proprietary charts.** Plajah ships its own chart that follows the common industry convention (thousand-series: above-the-line, production, post, other). Productions coming from another budgeting app import by **mapping** their account numbers onto ours (§2.6); we never ship another vendor's list.
5. **Cents-exact math** (`cents()`/`dollars()` from `acctPosting.ts`), pure functions with no Firebase/React imports so server, client, lab and tests share them.

## 2. Production budget

### 2.1 Structure

```
Production
 └─ Budget version (Draft · Approved/Locked · Revised n)        ← cost report compares against the LOCKED one
     ├─ Globals      (shoot days, weeks per phase, locations, union status, state, currency)
     ├─ Fringe sets  (payroll tax + benefit % groups)
     └─ Series → Account → Line items (detail)
```

**Series** (thousand-ranges, the common industry convention):

| Series | Section | Above/below the line |
|---|---|---|
| 1000 | Above-the-line — story & rights, writers, producers, director, cast, ATL travel | ATL |
| 2000 | Production — crew departments, sets, wardrobe, camera, grip/electric, locations, transport, catering | BTL |
| 3000 | Post-production — editorial, music, sound, VFX, picture finishing, deliverables | BTL |
| 4000 | Other — insurance, legal, accounting, publicity, financing costs, general expense | BTL |
| 5000 | Distribution & marketing — festivals, P&A, deliverables to distributors | (outside negative cost) |

**Phase** is a separate dimension on every line, not a numbering range: `DEV · PREP · SHOOT · POST · DIST` (development, pre-production, production, post, distribution). The top sheet can be viewed by series (standard) or pivoted by phase (cash-flow view). This keeps account numbers stable when a cost moves between phases.

### 2.2 Plajah Feature Chart (default template)

About 60 accounts, generic names, numbered in the series above (e.g. `1100 Story & Rights`, `1300 Director`, `1400 Cast`, `2100 Production Staff`, `2300 Set Construction`, `2700 Camera`, `2800 Electric`, `2900 Grip`, `3100 Editorial`, `3300 Music`, `3500 Sound Post`, `3600 Visual Effects`, `4100 Insurance`, `4200 Legal`, `5100 Festivals & Markets`). Templates after the feature chart: **Short / micro-budget** (~25 accounts), **Documentary**, **Episodic** (adds episode dimension), **Commercial / music video** (single-day bid layout).

### 2.3 Line items

`description · qty · unit (day/week/flat/allow/hour) · rate · x (multiplier) · fringe set · phase · location/set tag · notes`. Total = `qty × rate × x`. Fringe = total × fringe-set rate (only labour lines carry a fringe set). Globals can drive qty (e.g. `qty = shootDays`), so moving the schedule re-prices the budget.

### 2.4 Fringes

Fringe sets are percentages the production enters, with suggested defaults that are clearly labelled:

- **Payroll taxes** (suggested): employer FICA 7.65 %, FUTA 0.6 % (to wage base), SUTA by state (entered — rates vary per employer).
- **Workers' comp / payroll-company fee** — entered.
- **Union pension & health** — entered from the production's own agreement. Plajah ships **no union rates** (contract- and year-specific).
- Caps (wage bases) per fringe so FUTA/FICA stop at the base.

### 2.5 Top sheet totals

```
Above-the-line total
Below-the-line: production + post + other
= Total direct cost
+ Contingency (default 10 % of BTL; editable %, editable base)
+ Completion bond fee (optional %, on direct cost)
+ Insurance / overhead lines if kept outside the chart (optional %)
= Grand total (negative cost)
Distribution & marketing (5000) shown below the line, outside negative cost
```

### 2.6 Import / export

- Import: CSV/XLSX budget export from any app → column map → **account map** (their number → our account, remembered per production) → preview → create Draft version.
- Export: top sheet + detail as PDF, XLSX, CSV; Tela Grid via `FILM.TOPSHEET()`, `FILM.BUDGET(acct)`.

## 3. Cost report

One row per account (rolling up to series and grand total), always computed from the locked budget + the ledger + open commitments:

| Column | Source |
|---|---|
| **Budget** | locked budget version (incl. fringes) |
| **Actual this period** | posted journal lines tagged to the production + account, inside the reporting week/month |
| **Actual to date** | same, all periods |
| **Committed (open POs)** | PO amount − invoices already applied (§4.1) |
| **Cost to date** | actual to date + committed |
| **ETC** (estimate to complete) | accountant's entry per account; **default = max(0, budget − cost to date)** and flagged "auto" until someone sets it |
| **EFC** (estimated final cost) | cost to date + ETC |
| **Variance** | budget − EFC (negative = over; red only when over, per semantic colour rule) |
| **% spent** | cost to date ÷ budget |

Rules:
- Updates the moment spend is posted, a PO is approved, or an ETC is edited. Weekly **snapshots** are frozen on close of the reporting week, so "last week vs this week" (the movement column producers read first) is exact.
- Contingency is its own row; drawing on it is an explicit **budget transfer** entry (from contingency to account), logged, never a silent edit of the locked budget.
- Fringes on actuals: payroll register posts the real employer cost; for labour lines with no payroll posted yet, the cost report applies the fringe set to accrued timecards (§4.4) so labour isn't understated.
- Drill-down from any number to the journal lines / POs / envelopes behind it.
- Phone layout: series cards (budget · EFC · variance bar), tap → accounts list, tap → transactions. Desktop: the full grid with sticky account column.

## 4. Spend control

Built on `acctSpending.ts` (submit → route → approve → pay → post, receipts, Gemini receipt read, dual approval above a threshold). The film layer adds production coding and film-specific instruments.

### 4.1 Purchase orders
- PO = commitment: vendor, account(s), phase, amount, dates, department, approver chain. Approved POs appear in **Committed**.
- Invoices/bills match to a PO; matched amount relieves the commitment. Over-PO invoices need a re-approval. Closing a PO releases the remainder.

### 4.2 Petty cash (PC envelopes)
- **Float** issued to a crew member (journal: Dr Petty Cash Floats / Cr Bank). The person — not Plajah — holds the cash.
- **Envelope**: the holder photographs receipts on their phone, codes each to account + phase (Gemini suggests); envelope total + cash returned must equal the float issued. Dept head approves, then accountant posts (Dr expense accounts / Cr Petty Cash Floats) and optionally replenishes.
- Floats outstanding are listed on the wrap checklist until returned.

### 4.3 Receipt capture
- Camera capture on phone (uses existing receipt upload + OCR), works offline and syncs later; one receipt can split across accounts. Missing-receipt affidavit option with reason.

### 4.4 Crew timecards and payroll export
- Crew start paperwork (rate, union/non-union, guarantee, kit rental, box rental) on a deal memo.
- Daily timecards on phone (in/out, meal breaks, mileage); dept head approves, then line producer.
- Plajah calculates **gross estimate** for accrual only (straight time + simple OT multipliers the production configures). Union rules engines and tax withholding stay with the payroll company.
- **Export** approved week to the payroll company (CSV with configurable column map). **Import** the payroll company's register back → posts one journal per week (gross by account + employer fringes, Dr labour accounts / Cr Payroll Clearing; funding Dr Payroll Clearing / Cr Bank). Plajah never pays crew.

### 4.5 Approvals
- Chain per production: **Department head** (own department's accounts) → **Line producer / UPM** (all) → **Producer** above a threshold. Production accountant posts. Nobody approves their own submission (existing rule).
- An approval shows the account's budget, cost to date and EFC *after* this spend, so approvers see the effect before saying yes.
- Phone-first inbox: swipe approve / reject with note.

## 5. Financing

### 5.1 Sources ledger
Each source is a record + the journal it posts when money actually lands in the production's account:

| Source | Fields | Books |
|---|---|---|
| **Equity investor** | investor, committed, received (tranches), premium % (e.g. 120 % recoup), backend points, pari passu group | Dr Bank / Cr Investor Equity (on receipt) |
| **Loan** (senior, gap, bridge, mezz) | lender, principal, rate, fees, collateral (pre-sales / tax credit), maturity | Dr Bank / Cr Loans Payable; interest accrues to 4000 financing costs |
| **Pre-sale / MG** | territory, buyer, MG amount, deposit %, balance on delivery | deposit Dr Bank / Cr Pre-sale Deposits (deferred), recognised on delivery |
| **Grant** | funder, amount, restrictions, reporting dates | Cr 4100 Grants, with the line's `fund` tag for restricted grants |
| **Tax incentive** | state, estimate, status (estimate → certified → received / sold) | Dr Tax Credit Receivable / Cr reduction of film costs when certified (ASC 926 style); cash on sale/refund |
| **Deferments** | person, amount, position in waterfall | memo only until paid |

Financing plan view: sources vs. budget grand total, **gap** shown in plain words ("$184,000 still to raise").

### 5.2 Incentive estimator (estimates only)
Data file `services/film/incentives/*.json`, one per state, every field with `source` URL and `checkedAt`; the UI always shows "Estimate — verify with the state film office".

| State | Model (to verify before shipping) |
|---|---|
| **Georgia** | Transferable tax credit, 20 % base + 10 % uplift for the promotional logo, minimum qualified spend $500k |
| **California** | Film & TV Tax Credit Program 4.0 (expanded 2025) — allocation by application; base/uplift percentages and independent-film rules to be entered from the CFC's current guidelines |
| **Michigan** | Program status to be confirmed (legislation proposed 2025); estimator shows **"No active program"** until a verified source is entered |

Estimator input = the budget's qualified spend by category (resident/non-resident labour, in-state vendors, ATL caps) using per-account `qualifies` flags; output = estimated credit, cash-flow timing, and the audit/expenditure-report checklist that state requires. Credit sale (broker discount %) and loan against the credit flow into §5.1.

### 5.3 Recoupment waterfall
- Ordered tiers: collection-account fee → sales agent fee + capped expenses → senior debt (principal + interest) → mezz/gap → equity (pari passu by group, to its premium) → deferments → backend split (producers' pool / investors' pool %).
- Inputs: revenue receipts (entered or imported from the collection account statement).
- Output: per-party statement (PDF) and a **payment instruction list** the collection-account manager or production bank executes. Plajah records distributions when they are reported paid; it never moves the money.
- "What if" mode: revenue slider shows who is paid at each gross.

## 6. Bookkeeping

### 6.1 The production's ledger
- **Chart:** Tela Books template `film` (`services/books/templates.ts`): `1000 Production bank account`, `1020 Petty cash`, `1150 Tax credit receivable`, `1400 Film costs — in production` (capitalised), `1410 Petty cash floats (crew)`, `1420 Deposits`, `2000 Accounts payable`, `2150 Payroll clearing`, `2300 Credit card`, `2400 Pre-sale deposits`, `2500 Loans payable`, `3000 Investor equity`, `3100 Producer contributions`, `4000 Film revenue`, `4100 Grants`, `6100 Financing costs`, `6200 Film production costs (expensed)`. Editable like any Tela Books chart.
- **Cost-report coding is a tag, not more accounts:** each ledger line can carry `film: { acct: "2700", phase, po }`. The tag is part of the seal (added only when present, so seals made before film tags still verify). Reversals copy it, so a reversed cost nets to zero in the cost report.
- **Posting** (`services/film/posting.ts`, pure): `filmSpendEntry` builds the draft (Dr 1400 or 6200 with the tag / Cr what paid: bank, petty cash, card, payable, crew floats); `sealFilmEntry` validates (accounts, balance, closed periods) and seals after the chain head. `store.postFilmEntry` runs that in one Firestore transaction that also advances the head, so two people posting at once can't fork the chain; rules require each entry to advance the head in the same write.
- Indie default: costs capitalised to `1400` during production (ASC 926 style). A "simple expense" option for micro-budgets posts to `6200`.

### 6.2 Close and wrap
- Weekly close = freeze the cost-report snapshot, and close the ledger through a date (Tela Books period close: nothing posts on or before it).
- **Wrap checklist**: all POs closed or cancelled · all floats returned · final payroll register posted · deposits recovered · asset sales/returns logged · incentive expenditure report generated · final cost report locked · books period closed.

### 6.3 Audit-ready export (one ZIP)
General ledger detail (CSV), trial balance, final cost report (PDF + XLSX), budget vs final by account, PO register, petty-cash register with receipt images, payroll register summaries, vendor list with 1099 flags, financing schedule, waterfall statements, and a **fingerprint** of the journals included (SHA-256, as `BOOKS.VERIFY` does) so the auditor can tell the export wasn't altered. The fingerprint and chain head come from the production's seal chain (`verifyChain`).

## 7. Roles and access

| Role | Can |
|---|---|
| Owner (the person, or the business owner) | everything, plus adding/removing people and roles |
| Producer | everything except membership; approves above threshold; financing + waterfall |
| Line producer / UPM | budget edits, transfers from contingency, approve all spend |
| Production accountant | post, reverse, close periods, ETC, exports |
| Department head | own department: submit, approve, view its accounts' cost report rows |
| Crew | own timecards, own PC envelopes, own receipts |
| View only | read the books (investors, bond company, auditors the producer adds) |

**Ownership and storage** (plajah-ops database, rules in `firestore.ops.rules` — not deployed):
- `filmProductions/{id}`: `owner { kind: USER | BUSINESS, id, name }` (a business id is its owner's uid, so the business owner creates it), `roles { uid: role }`, `memberUids`, budget, transfers, ETC, ledger meta (chart, closes, chain head). Read = members; edit = Owner/Producer/Line producer/Accountant; membership changes = Owner only; owner and creator never change; no deletes.
- Subcollections: `entries` (sealed, append-only; each create must advance the head in the same write), `pos` (commitments; only status/close/memo change), `snapshots` (frozen weeks). Later: `envelopes`, `timecards`, `financing`.
- Rules are per production, not per org, so they stay small for the rules-size limit.

## 8. Data model (pure types, `services/film/model.ts`)

```ts
type Phase = 'DEV'|'PREP'|'SHOOT'|'POST'|'DIST';
interface FilmAccount { code: string; name: string; series: 1000|2000|3000|4000|5000; atl: boolean; qualifies?: boolean }
interface FringeSet { id: string; name: string; parts: { name: string; pct: number; capCents?: number }[] }
interface BudgetLine { id: string; acct: string; desc: string; qty: number; unit: string; rateCents: number; x: number; fringeSetId?: string; phase: Phase; dept?: string }
interface BudgetVersion { id: string; name: string; status: 'DRAFT'|'LOCKED'; lines: BudgetLine[]; fringeSets: FringeSet[]; contingencyPct: number; bondPct: number; globals: Record<string, number> }
interface SpendEntry { id: string; date: string; acct: string; phase: Phase; amountCents: number; kind: 'ACTUAL'|'PO'|'PO_RELIEF'; vendor?: string; journalId?: string }
interface CostReportRow { acct: string; budget: number; actualPeriod: number; actualToDate: number; committed: number; costToDate: number; etc: number; etcAuto: boolean; efc: number; variance: number }
```
In the app `SpendEntry` is derived from tagged ledger lines (`spendFromBooks`) + POs; in the lab it is entered directly or (Ledger mode) sealed into an in-memory production ledger.

## 9. Slices

| Slice | What ships | Done when |
|---|---|---|
| **F1** (this session) | `services/film/` pure model + Plajah Feature Chart + fringes/contingency/bond math + cost-report engine; **lab page** (desktop + phone) with a sample feature: top sheet, detail editing, enter spend/POs/ETC → cost report updates; unit tests | lab works, tests pass, committed, not pushed |
| F2 | Persistence + the production's own ledger: film Books template, film tags on lines, sealed posting, Film workspace + Tela Grid link, cost report from the ledger, weekly snapshots, crew roles | spend posted in the Film workspace moves the cost report and shows in a linked Grid |
| F3 | POs, petty-cash floats/envelopes, receipt capture on phone, approval chain with budget impact | full spend loop on phone |
| F4 | Deal memos, timecards, payroll export/import, labour accrual | weekly payroll round-trip posts |
| F5 | Financing sources, incentive estimator (GA/CA/MI data with sources), waterfall + statements | gap and waterfall views |
| F6 | Wrap checklist, audit ZIP, `FILM.*` Tela Grid formulas, budget import mapping | auditor package from a sample production |

### Status
- **F1 done** (d240d45d): pure engine, workspace, lab, tests.
- **F2, first cut** (01af154a) put productions inside Elevate Books. **Owner decision 2026-11-30: wrong home.** Reworked:
- **F2 done (rework)**: Production tab, hub entries and `AcctJournalLine` film fields removed from Elevate. Productions are owned by a person or a business with per-person roles (`services/film/store.ts`). Each production keeps its own Tela Books-format ledger: `film` template, `film` tag on lines (sealed), transaction-sealed posting, reversals, period close, chain check. Entry points: `components/film/FilmWorkspace.tsx` (Plajah Film: budget, cost report, spend, ledger, crew access, start a production as yourself or your business) and Tela Grid → Books → **Film production** link (`filmBooksSource.ts`, `BooksLink { kind: 'film' }`; `BOOKS.VERIFY` checks the production's chain). Lab Ledger mode uses the same seal.
- Not yet: the Film workspace shell (where `FilmWorkspace` mounts, App wiring for `plajah:open-film-production`, people search for adding crew), plan gating, rules deploy + emulator tests, a signed-in run.

## 10. Open questions for the owner

1. ~~Production = its own org?~~ Decided 2026-11-30: a production is owned by a person or a business, never an Elevate org.
2. **Capitalise vs expense default** — recommend capitalise (`1400`) for features, expense for shorts/micro-budget.
3. **Investor portal** in F5 or later? (Read-only statements via share link is cheap; a full investor login is more.)
4. **Payroll company exports** — which providers first? Recommend a generic CSV map first, named presets later.

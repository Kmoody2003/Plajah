# Tela Sheets — parity assessment vs Excel and Google Sheets

*Assessment only, nothing built yet. 2026-11-29. Branch `feat/apex-elohim`.*

## 1. Bottom line

Tela has a much better spreadsheet engine than its UI suggests. Users can't reach most of it yet.

- **Engine (`services/tela/sheet/`, about 9,400 lines of TS, no new dependencies)**: Excel-grade. It has **432 function names** (391 implementations plus 41 aliases), dynamic arrays with spill and `#SPILL!`, LAMBDA, LET, MAP, REDUCE, SCAN, MAKEARRAY, BYROW and BYCOL, structured table refs, 3D refs, defined names, iterative calc, incremental pull-based recalc (100k formulas recalc in about 120 ms), conditional formats, data validation, sort, filter, find/replace, xlsx import and export, and Excel/Google clipboard. `npm run test:sheet` passes **76/76** today. It agreed with GridCraft on all 416 Excel-verified fixture cases. Design notes are in `docs/tela/SHEET_ENGINE.md`.
- **UI (`components/tela/TelaGrid.tsx`)**: still the P0 component. It is an HTML `<table>` of one sheet that edits the legacy `cells` map (A1 → string) through `onSetCell`. It shows engine-computed values but has no formula bar, multi-select, formatting, sheet tabs, or any of the ops the engine exposes.
- **Wave-2 canvas grid is built but not mounted.** `components/tela/grid/{paint,selection,axis,fillHandle,formulaAssist}.ts` (about 1,350 lines) hold a frozen-quadrant canvas renderer with overflow text, `####`, merges, borders, CF visuals, a selection model, a fill handle, and formula autocomplete. **No component imports them.**
- **xlsx import in the UI bypasses the engine.** `TelaView.tsx:326 parseXlsx` is a separate minimal reader: sheet 1, values only. `Sheet.importXlsx` (all sheets, formulas, styles, CF/DV, names, tables) goes unused.

**Scope (expanded 2026-11-29).** Kenne widened the goal beyond Excel/Sheets parity. The sheet should also hold full accounting and finance tools, comply with regulations and tax codes worldwide where possible, support engineering, science and mathematics to PhD level, and carry formulas from as many technical disciplines as possible, including published research. Sections 7–11 cover that scope, and the roadmap in §12 folds it in. Plainly: "every formula" and "every country's tax code" are not finite deliverables. The plan builds the *systems* that make them reachable: typed money and units, jurisdiction packs, a CAS, and citation-tracked formula packs. It then seeds them with the highest-value content first.

**So the first and cheapest step to parity is wiring, not engine work.** Mount the canvas grid on the `workbook` model, route every edit through `Sheet.*` ops, and swap in the real xlsx path. That closes roughly half of the Excel/Sheets gap in UI-visible features. After that come pivots, charts from ranges, real-time co-editing of the workbook, and the MATLAB/simulation layer, which no competitor has natively.

## 2. What exists today (inventory)

| Area | Where | State |
|---|---|---|
| Formula engine | `services/tela/sheet/{parser,ast,engine,coerce,values}.ts` | Pratt parser, compile-to-closure, dependency graph (segment tree for ranges), spill, cycles, volatile set, external resolver |
| Functions | `services/tela/sheet/functions/*` | 432 names: math 81, stat 145, logical 20, lookup 34, text 43, date 25, financial 27, info 20, engineering 24, database 12 |
| Model | `services/tela/sheet/model.ts`, `types.ts` `TelaGridDevice.workbook` | Multi-sheet sparse rows, interned styles, CF/DV/filter/table types, Firestore-safe |
| Ops | `ops.ts`, `fill.ts` | Pure `{workbook, patch}` ops for undo/redo: insert/delete, move, copy/paste-special, autofill, sort, filter, merge, freeze, hide, sheets, names, tables, CF, DV, find/replace |
| Number formats | `numfmt.ts`, `dates.ts` | Full Excel format codes, input guessing, 1900 serials |
| I/O | `xlsx.ts`, `csv.ts`, `clipboard.ts` | xlsx in/out (fflate), CSV/TSV, Excel `x:fmla` and Google `data-sheets-*` paste |
| Canvas UI kit | `components/tela/grid/*` | Built, **unmounted** |
| Shipped UI | `components/tela/TelaGrid.tsx` | P0 table, single sheet, legacy cells |
| Cross-device | `services/tela/sheet/tela.ts`, `grid/runtime.ts` | `GridName!A1`, `SUM(Base.field)`, `COUNT(Base)`. One shared engine per Grid feeds Charts, embeds and Fabula |
| Charts | `TelaChart.tsx`, `TelaChartKind` | 12 kinds (incl. 3D bar/scatter/surface), 12 broadcast-grade styles, animation presets, bound to Grid ranges |
| Base / Form | `TelaBase.tsx`, `TelaForm.tsx` | Airtable-style typed tables, forms, signature fields |
| Co-editing | `services/coedit/crdt.ts` | JSON CRDT (LWW + HLC, fractional lists, text logs) used by creative apps |
| Cloud + history | `services/creativeCloud/cloudStore.ts` | Autosave, version history, IndexedDB outbox, three-way merge |

**Math and simulation already in the repo, reusable for sheets:**

| Capability | File | Notes |
|---|---|---|
| ODE solvers | `services/bio/ode.ts` | dopri5 (adaptive RK45), ros23 (stiff, ode23s scheme), auto stiffness switch, sparse Jacobian colouring. MATLAB-grade |
| FFT | `services/fft.ts` | Radix-2 Cooley-Tukey, power-of-two only |
| Statistics | `services/dataStats.ts`, `functions/statcore.ts` | Distributions, regression (LINEST/LOGEST), inverse CDFs |
| Matrix | `functions/math.ts` | MMULT, MINVERSE, MDETERM, MUNIT only. No decompositions |
| Units | `functions/engineering.ts` CONVERT | 12 quantity families. No unit-carrying values |
| Physics solvers | `services/machineAtlas/solvers/*` | friction, hydraulics, kinematics, thermal, tire |
| Fluids | `services/realtimeSim/realtimeFluid.ts`, `services/anima/fluids.ts`, plajahPixels fluid sim | GPU/CPU fluid fields |
| Interactive sims | `components/labs/Simulators.tsx`, `components/architecture/SimulationEngines.tsx` | Canvas science sims for Academia and architecture |
| Math typesetting | `components/LabsFormulaEditor.tsx` | KaTeX (CDN) |
| Charts lib | `recharts` | Only charting dependency |

## 3. Feature matrix

Legend: ✅ parity · 🟡 partial · 🔧 engine has it, UI doesn't · ❌ missing · ⭐ Tela ahead

| Feature | Excel 365 | Google Sheets | Tela today | Notes |
|---|---|---|---|---|
| Function coverage | ~510 | ~520 (incl. QUERY, IMPORT*, GOOGLEFINANCE) | 🟡 432 | Missing: complex IM* (~26), bonds/securities (~30: PRICE, YIELD, ACCRINT, DURATION…), CUBE* (7), FORECAST.ETS* (6), GETPIVOTDATA, IMAGE, WEBSERVICE/FILTERXML, PY, GROUPBY/PIVOTBY/PERCENTOF, TRIMRANGE. Sheets-only: QUERY, IMPORTRANGE, SPARKLINE, GOOGLEFINANCE, GOOGLETRANSLATE, DETECTLANGUAGE, ARRAYFORMULA |
| Dynamic arrays / spill / `A1#` / `@` | ✅ | ✅ (ARRAYFORMULA style) | 🔧 | Full in engine |
| LAMBDA / LET / MAP / REDUCE / named LAMBDAs | ✅ | ✅ | 🔧 | Full in engine |
| Named ranges (workbook + sheet scope) | ✅ | ✅ | 🔧 | No Name Manager UI. Relative-ref names treated as absolute |
| Cross-sheet / 3D refs | ✅ | 🟡 (no 3D) | 🔧 | Plus ⭐ cross-device `Grid!A1`, `Base.field` |
| Cross-workbook refs | ✅ (external links) | ✅ IMPORTRANGE | 🟡 | Other Grids in the same project only |
| Data validation (lists, ranges, custom, dropdown) | ✅ | ✅ (chips, multi-select) | 🔧 | `validateValue`, `listOptions` exist. No dropdown UI |
| Conditional formatting (scales, bars, icons, formula) | ✅ | 🟡 (no icons, bars) | 🔧 | Engine and painter both done |
| Pivot tables | ✅ (+ Data Model) | ✅ | ❌ | Biggest functional gap. Also GETPIVOTDATA, GROUPBY/PIVOTBY |
| Charts from ranges | ✅ ~20 types + sparklines | ✅ ~30 types + SPARKLINE | 🟡 ⭐ | 12 kinds with motion and broadcast styles (beyond both), but bound as a separate Chart device. No insert-chart-from-selection, no combo/histogram/box/treemap/sunburst/map/candlestick, no sparklines |
| Sort / filter | ✅ | ✅ + filter views | 🔧 | `sortRange`, `setFilter` in engine. No header-filter UI. No per-user filter views |
| Slicers / timelines | ✅ | ✅ (slicers) | ❌ | Needs tables or pivots first |
| Tables (structured, banded, totals) | ✅ | ✅ (Tables 2024) | 🔧 | `addTable` and structured refs. No auto-expand, no UI |
| Freeze panes | ✅ | ✅ | 🔧 | Op plus four-quadrant painter |
| Cell formatting (fonts, fills, borders, wrap, rotation, merge) | ✅ | ✅ | 🔧 | Model and painter done. No toolbar |
| Number formats (custom codes) | ✅ | ✅ | 🔧 | Full format engine |
| Locale (decimal comma, localized function names) | ✅ | ✅ | ❌ | US only |
| Find / replace (regex, formulas) | ✅ | ✅ | 🔧 | `findAll`, `replaceAll` |
| Undo / redo | ✅ | ✅ | 🔧 | Every op returns a patch. P0 UI has none |
| Multiple sheets / tabs | ✅ | ✅ | 🔧 | Ops exist. UI shows sheet 1 only |
| Real-time co-editing | ✅ | ✅ (best in class) | 🟡 | `services/coedit/crdt.ts` exists for creative apps. Needs a workbook-aware merge (cell-level ops, row/col insert transform) |
| Comments / threads / @mentions | ✅ | ✅ | 🟡 | Model has `note`. Imported, not exported. No threaded UI |
| Version history | ✅ | ✅ (named versions, cell history) | 🟡 ⭐ | creativeCloud versions. Plajah ID hash chain enables tamper-evident history (§6) |
| xlsx import | ✅ | ✅ | 🟡 | Engine importer full, but UI uses a sheet-1 values-only reader |
| xlsx export | ✅ | ✅ | 🔧 | No charts, images, pivots, comments (VML), print settings |
| CSV / TSV | ✅ | ✅ | ✅ | |
| ODS | ✅ | ✅ | ❌ | Same XML family as xlsx. Moderate effort |
| Google Sheets interop | n/a | n/a | 🟡 | Clipboard paste with formulas works. No Drive API import/export |
| PDF / print layout | ✅ | ✅ | ❌ | Tela has a print stack and PDF engine to reuse |
| Macros / scripting | ✅ VBA, Office Scripts (TS) | ✅ Apps Script | ❌ | Plan: TypeScript scripts in a sandboxed worker (§5) |
| Python in cells | ✅ PY (cloud) | ❌ | ❌ | Option: Pyodide in a worker, offline |
| Power Query / connectors | ✅ | 🟡 (Connected Sheets, IMPORTDATA) | ❌ | ⭐ Plajah sources are first-party (§6) |
| What-If: Goal Seek, Data Tables, Scenarios | ✅ | 🟡 (add-ons) | ❌ | Small. `engine.evaluate` plus a root finder |
| Solver (LP / NLP / integer) | ✅ add-in | 🟡 add-on | ❌ | §5 |
| AI in sheet | ✅ Copilot, `=COPILOT()` | ✅ Gemini, `=AI()` | ❌ | Aria (§6) |
| Large-sheet performance | 1M rows × 16k cols | 10M cells cap | 🟡 | Engine: 100k formulas recalc in 123 ms. Canvas painter is O(visible). Firestore 1 MB doc limit is the real ceiling: big workbooks move to Plajah Drive in chunks (§13) |
| Mobile | ✅ apps | ✅ apps | 🟡 | P0 table works but is cramped. Canvas grid needs touch handles. APK and iOS shells exist |
| Offline | ✅ desktop | 🟡 (offline mode) | 🟡 ⭐ | Engine is pure TS. MSIX is offline-first. IndexedDB outbox |
| Accessibility (screen reader, keyboard) | ✅ | ✅ | ❌ | Canvas grid needs an ARIA grid shadow and live region |
| Protection (sheet/range locks) | ✅ | ✅ | ❌ | Ops don't enforce protection. Map onto the org permission model |
| Hyperlinks / images in cells | ✅ IMAGE, Place in cell | ✅ IMAGE | 🟡 | `link` in model. No IMAGE |
| Formula auditing (trace precedents, evaluate) | ✅ | 🟡 | 🔧 | `getPrecedents`, `getDependents`, `getCircularRefs` |

**Score (about 40 rows):** ✅ 1 · 🔧 engine-ready 19 · 🟡 partial 11 · ❌ missing 10 · ⭐ ahead 4.

## 4. Gap list ranked by impact ÷ effort

Effort: S (≤2 days) · M (≤1 week) · L (2–4 weeks) · XL (more than a month).

| # | Gap | Impact | Effort | Why this rank |
|---|---|---|---|---|
| 1 | **Mount the canvas workbook UI**: formula bar, selection, sheet tabs, toolbar (font, fill, border, number format, merge, wrap), freeze, fill handle, context menu, undo/redo on patches | Huge | M | Unlocks 19 🔧 rows at once. The parts are already written and tested |
| 2 | **Use `Sheet.importXlsx` / `exportXlsx` in TelaView**, drop the duplicate reader | High | S | One-file change. Instant fidelity jump |
| 3 | Header filter/sort menus, find/replace dialog, Name Manager, DV dropdowns, CF rules panel | High | M | Thin UI over existing ops |
| 4 | **Workbook co-editing**: cell-op CRDT on `services/coedit`, presence cursors, threaded comments, @mentions | High | L | Table stakes vs Sheets. Needs row/col insert transforms |
| 5 | **Chunked storage** (sheet or row-block docs in Firestore/Drive) beyond 1 MB | High | M | Blocks real-world workbooks |
| 6 | Insert chart from selection; combo, histogram, box, treemap, candlestick; SPARKLINE | High | M | Chart device exists. Needs binding UI and new kinds |
| 7 | **Pivot tables** plus GROUPBY / PIVOTBY / PERCENTOF / GETPIVOTDATA | High | L | Most-requested business feature |
| 8 | Goal Seek, Data Table (1/2-var), Scenario Manager | Medium | S | Uses `engine.evaluate`, Brent root finder |
| 9 | Missing function packs: complex IM* (26), bonds (30), FORECAST.ETS (6), IMAGE, TRIMRANGE | Medium | M | Gets past ~495, i.e. Excel parity on coverage |
| 10 | Mobile touch grid and accessibility layer | Medium | M | Required for edu, churches, phone-first users |
| 11 | Protection mapped to org roles | Medium | S | Org permission model already exists |
| 12 | Scripting (TS in worker) plus `onEdit` / scheduled triggers | Medium | L | Apps Script / Office Scripts equivalent |
| 13 | Solver (LP/MIP/NLP) | Medium | M | §5 |
| 14 | Locale: decimal comma, localized names | Medium | M | Needed for global orgs. Function names map one to one |
| 15 | ODS import/export; Google Drive import/export | Low–Med | M | Interop |
| 16 | PDF / print setup | Medium | M | Reuse Tela print stack |
| 17 | Slicers and timelines | Low | M | After tables and pivots |
| 18 | Python cells (Pyodide worker) | Low–Med | L | Nice to have. TS math layer covers most needs |

## 5. Simulation and MATLAB-style math plan

**Principle:** one value system. Extend the engine's `Matrix` so every cell formula can take and return real n-D arrays, complex numbers and quantities with units. The MATLAB layer is then more functions over the same engine and the same spill rules, not a second language bolted on. Everything runs in a Web Worker so long solves never block the canvas.

### 5.1 Value types (engine change, L)

- **Complex scalar.** Add `{re, im}` to `Scalar` (or use Excel's text form `"3+4i"` at the boundary for xlsx). Arithmetic operators accept complex. Excel's IM* functions become thin wrappers.
- **Typed numeric arrays.** `Matrix` is currently a scalar grid. Add a `Float64Array` fast path for all-numeric matrices (column-major, as in MATLAB) so `MMULT` on 1000×1000 doesn't allocate objects.
- **Quantities with units.** A `{value, unit}` value with dimensional analysis: `=5 [m] / 2 [s]` gives `2.5 m/s`, and adding m to s gives `#UNIT!`. Extend the CONVERT tables into a unit algebra (SI base plus prefixes).
- **Array literals and ranges as vectors.** Already broadcast. Add `A1:A10 .* B1:B10` style element-wise operators as aliases (`.*`, `./`, `.^`, `'` transpose) in a "matrix mode" formula prefix (see below).

### 5.2 Function packs (pure TS, each M)

| Pack | Functions (proposed `MAT.` / `SIM.` namespace, kept out of Excel's namespace for xlsx safety) | Reuse |
|---|---|---|
| Linear algebra | `MAT.LU`, `QR`, `CHOL`, `SVD`, `EIG`, `SOLVE` (A\b), `PINV`, `RANK`, `NORM`, `COND`, `KRON`, `TRACE`, `NULL` | New, LAPACK-style algorithms in TS |
| Complex | Excel IM* (26) plus `ABS`, `ANGLE`, `CONJ` on complex | New |
| Calculus | `INTEGRATE(LAMBDA, a, b)` (adaptive Gauss-Kronrod), `DIFF`, `TRAPZ`, `CUMTRAPZ`, `GRADIENT`, `INTERP1`, `SPLINE`, `POLYFIT`, `POLYVAL`, `ROOTS`, `FZERO` | Uses LAMBDA, which already exists |
| ODE | `SIM.ODE(LAMBDA(t,y,…), tspan, y0, [opts])` spills a t × states table. `ODE45` and `ODE23S` aliases | **`services/bio/ode.ts` (dopri5, ros23) as is** |
| Optimisation | `FMINSEARCH` (Nelder-Mead), `FMINBND`, `LSQCURVEFIT` (Levenberg-Marquardt), `LINPROG` (simplex / HiGHS-style), `INTLINPROG` (branch and bound). Solver dialog uses the same core | New |
| Signal | `FFT`, `IFFT` (any length, Bluestein), `CONV`, `FILTER`, `BUTTER`, `PERIODOGRAM`, `SPECTROGRAM`, `XCORR`, `WINDOW` | Extend `services/fft.ts` |
| Statistics+ | `REGRESS`, `ANOVA1`, `ANOVA2`, `KMEANS`, `PCA`, `BOOTSTRAP`, `HISTCOUNTS`, quantile methods | `statcore.ts`, `dataStats.ts` |
| Random / Monte Carlo | Seeded `RAND.SEED`, `RANDN`, `RAND.DIST(dist, params, n)`, Latin hypercube | New |
| Physics | `SIM.KINEMATICS`, `SIM.THERMAL`, `SIM.HYDRAULIC`, `SIM.FRICTION`, `SIM.TIRE` | **`services/machineAtlas/solvers/*`** |
| Symbolic (later) | `SYM.SIMPLIFY`, `SYM.DIFF`, `SYM.SOLVE`, `SYM.LATEX` (render with KaTeX) | Small CAS in TS. KaTeX already used in Labs |

**Naming (decided 2026-11-29):** every Compute function carries a short domain prefix, written the way Excel already writes `NORM.DIST` and `T.TEST`: `MAT.` (matrices), `CALC.` (calculus), `ODE.`, `OPT.` (optimisation), `SIG.` (signal), `STAT.`, `SYM.` (symbolic), `SIM.` (simulation), `UNIT.` / `CONST()`, `PHYS.`, `CHEM.`, `ENG.`, `BIO.`, `EARTH.`, plus `ACCT.` and `TAX.` for Books. Autocomplete matches the bare name, so typing `EIG` offers `MAT.EIG` and typing `molar` offers `CHEM.MOLAR.MASS`. Prefixes never collide with Excel's own names, group functions by discipline, and let a reader tell at a glance where a function comes from.

Function count after packs: ~495 Excel-compatible + ~120 MAT/SIM = **~615**, more than either competitor.

### 5.3 Named functions, the Compute notebook and panel

- **Decided 2026-11-29: named functions in cells, MATLAB-style syntax only in the Compute notebook.** Cells use Excel-style named functions (`=MAT.SOLVE(A1:C3, E1:E3)`), which spreadsheet users already know. They get autocomplete and argument hints, and they stay safe in xlsx. MATLAB-style lines (`x = A \ b`, `A'`, `.*`, `1:0.1:10`) are written in the Compute notebook, where people who know MATLAB expect them. Both compile to the same functions and read and write the same named ranges. A `==` matrix-syntax cell is dropped. It may return later as an opt-in for power users if there's demand.
- **Compute panel**: a side REPL against the active workbook (`workspace` = named ranges), with history. "Pin result" turns an expression into a named spill.
- **Naming and the earlier plan.** "Compute (open MATLAB)" is the working name already used in `docs/TELA_UNIFIED_WORKSPACE_PLAN.md`, where it is listed as *not started*, and in `docs/CAD_BIM_ENGINEERING_SUITE_PLAN.md` §2/§8. That plan specifies a Pyodide notebook (NumPy, SciPy, SymPy), native Python or Julia on desktop, and Museion Labs (`LabsNotebook`, `LabsFormulaEditor`) as the public face. This doc keeps that name. The two plans fit together:
  - **In-cell math** is native TS (`MAT.` / `SIM.`), which is fast and offline, recalcs in the graph, and needs no 10 MB download.
  - **The Compute notebook** is the Pyodide/Julia layer for heavy scripting and symbolic work. It reads and writes the same named ranges.

### 5.4 Simulation model

- **Scenario manager and Monte Carlo** (`SIM.MONTECARLO(model_cell, inputs, n)`): re-evaluate a cell's precedent subgraph n times in a worker with sampled inputs, then spill distribution stats and histogram buckets. The engine's incremental graph makes this cheap: recompute only the subgraph.
- **Time-stepped sims**: a sheet-level `Clock` (t, dt, play/pause/scrub). A `SIM.STATE(init, LAMBDA(prev, t))` cell holds state across ticks, so a sheet becomes a system-dynamics model (stocks and flows) without circular-ref hacks. Recorded runs persist as a table.
- **Sim cells that animate**: a cell or chart bound to the Clock renders a live trace, phase plot, or 3D surface (`SURFACE_3D` exists).

**Effort for the whole math/sim layer:** value types L, packs 6 × M, sims L. That is about 3 months for one strong engineer. Packs can ship one at a time after value types land.

## 6. What only a Plajah sheet can do

Each item is grounded in a service that already exists.

1. **Cells that hold live Tela objects.** A cell value can be a reference to a Tela device (3D model from `tela3dService`, image layer, video clip, Writer block, Lottie). `=OBJECT("Hero.glb")` shows a thumbnail. `=MODEL3D(B2:D200)` turns a point table into a mesh. Dimensions in a CAD model (`services/cad/*`) bind two-way to cells, so a parametric drawing is driven by the sheet.
2. **First-party data connectors (no Power Query needed).** `=DRIVE.FILES(folder)`, `=STORE.ORDERS(range_of_dates)` and ledger lines (`split_payouts_ledger`), `=ORG.MEMBERS()`, attendance, giving and grants (Elevate), `=DATACOMMONS(place, "population")` (Census, FEMA, HUD, Grants.gov via `routes/dataCommons.ts`), `=TERRA.PARCEL(pin)` (Oakland and Ottawa live parcels, privacy-filtered by `stripOwnerData`). Each is permission-checked by the org model and refreshes on push, not polling.
3. **Aria in cell.** `=ARIA(prompt, range)`, `=ARIA.CLASSIFY`, `=ARIA.EXTRACT`. Results are cached in `c` with a provenance hash, so they don't re-bill on every recalc. A "Explain this formula", "Build pivot" and "Clean column" side panel. Text lane (Pokee) per `ai_lanes_gemini`.
4. **Tamper-evident audit history.** Every committed op (already a `{workbook, patch}`) appended to a Plajah ID SHA-256 hash chain (`services/plajahId/core.ts`). Org treasurers and grant reports get a verifiable "who changed which cell, when" that neither Excel nor Sheets can prove. Export as a signed audit PDF with Tela Sign.
5. **Sheet → Stage / broadcast output.** A range or chart becomes an Ambo / Stage layer source (`services/ambo/layerSources.ts`): live scoreboards, giving thermometers, election tallies, sports stats on air with broadcast chart styles and motion presets that already exist in `TelaChartKind` and its styles.
6. **Sims that animate and render.** Time-stepped sheets drive 3D charts, Game Studio entities, or Fabula overlays. A physics or finance model can be exported as a video clip.
7. **Game Studio data tables.** Item, enemy and loot tables, dialogue trees and balance curves live in a Grid and hot-reload into Game Studio and playkit games. Monte Carlo balancing runs in the sheet.
8. **Offline-first by construction.** The engine is pure TS in the MSIX and APK bundles. The IndexedDB outbox plus three-way merge means a church office or classroom with bad Wi-Fi keeps full recalc and syncs later.
9. **One file, many devices.** A Tela project already mixes Writer, Grid, Base, Form, Chart and 3D. Cross-device refs (`Grid!A1`, `SUM(Base.field)`) mean a report doc's numbers *are* the sheet. Forms feed Base rows that feed Grid formulas that feed Charts that feed Stage.
10. **Education-native.** Worksheet keys and scanner, Academia Simulators, and Investigation Studio stats can bind to sheets. Teachers get auto-graded formula exercises from the engine's `tryParseFormula` and `evaluate`.
11. **Money without holding money.** Store and ledger cells are read-only mirrors of direct transactions (no held funds), with Sponsor and split-payout reconciliation as built-in templates.
12. **Signed sheets.** Tela Sign and Base SIGNATURE fields make a budget approval or vendor quote a signed, versioned workbook.

## 7. Accounting and finance

### 7.1 What the platform already has

| Piece | File | What it gives the sheet |
|---|---|---|
| Sales tax engine | `services/taxCore.ts` (`npm run test:tax`) | Integer cents, per-ticket rounding, tax classes, VAT-style inclusive mode, SNAP. Rates are owner-entered. A TODO notes Stripe Tax lookup for later |
| Store orders and inventory | `services/businessOpsService.ts` (`storeProducts`, `storeOrders`) | Revenue, COGS and inventory lines |
| POS | `components/PosRegister.tsx` and Register sheets | Tenders, returns, drawer counts |
| Creator earnings and split payouts | `services/splitPayouts.ts` (`creatorEarnings`, `creatorSplitPayouts`) | Payee-level payable and paid lines, written before money moves, with refund and dispute reversals. Direct charges keep the **no held money** rule |
| Payroll | `services/payrollImport.ts`, `routes/payrollConnect.ts` (Paychex, read-only) | Employee directory and payroll import |
| Hash-chained ledger | `routes/ledger.ts` + `services/ledger/licenseLedger.ts`, `services/plajahId/core.ts` | A proven SHA-256 chain pattern for an audit trail |
| Balanced-books model | `services/bizSim/engine.ts` | Categorised cash (revenue, COGS, opex, interest, tax, capex, loans, equity), so the balance sheet always balances. A good reference for statement mapping |
| Usage ledger | `services/genCloud/ledger.ts` | Metered usage and credits |
| Org billing | `routes/billing.ts`, `revenue_pricing` | Plajah's own plan revenue |

### 7.2 Gaps vs Excel/Sheets on finance functions

- **Missing bond and security functions (28):** ACCRINT, ACCRINTM, AMORDEGRC, AMORLINC, COUPDAYBS, COUPDAYS, COUPDAYSNC, COUPNCD, COUPNUM, COUPPCD, DISC, DURATION, INTRATE, MDURATION, ODDFPRICE, ODDFYIELD, ODDLPRICE, ODDLYIELD, PRICE, PRICEDISC, PRICEMAT, RECEIVED, TBILLEQ, TBILLPRICE, TBILLYIELD, YIELD, YIELDDISC, YIELDMAT. They share one day-count core (30/360 US and EU, Actual/Actual, Actual/360, Actual/365). That makes them one M-sized pack.
- **Market data:** STOCKHISTORY (Excel), GOOGLEFINANCE (Sheets), and Excel's linked Stocks/Currencies data types. All need a licensed price feed. Free sources fit only some uses:
  - ECB reference FX rates (free, daily) and the Fed H.10 series cover FX well.
  - Equities need a paid vendor and a redistribution licence. Defer, or let orgs bring their own key.

### 7.3 Beyond Excel: built-in accounting

The real gap isn't functions. Excel has no books. It's a grid people *build* books in, and they make errors doing it. The proposal is a **Books** workspace: a set of linked Tela devices that enforce accounting rules.

1. **Money as a value type.** Excel uses binary doubles, so cents drift. Add a `Money {amount: decimal (scaled bigint), currency: ISO 4217}` scalar. Arithmetic is exact, mixing currencies without a rate gives `#CURRENCY!`, and rounding follows each currency's minor unit (JPY 0, BHD 3). `taxCore.ts` already works in integer cents, so this extends a rule the platform already follows.
2. **Chart of accounts.** A Base with account number, name, type (asset, liability, equity, income, expense), normal balance, parent (for roll-ups), tax line mapping, fund or class, and department. It is seeded from templates: small business, nonprofit (ASC 958 net assets with and without donor restrictions), church, school, and creator.
3. **Journals with double-entry enforced.** A Journal Base where each entry's debits must equal its credits before it can post. Posted entries are immutable: corrections are reversing entries. Each post is appended to the hash chain (§6.4). Period close locks a date range, and only an owner with a role can reopen it.
4. **Sub-ledgers fed by the platform.** These are read-only mirrors with no money held, synced from the source:
   - **Store and POS:** sales, tax payable, COGS and inventory.
   - **Split payouts:** creator payables and payouts.
   - **Elevate giving:** contributions by fund, with donor receipts.
   - **Payroll import:** wages, withholdings and employer taxes.
   - **genCloud and billing:** expenses.
   - **Bank and card feeds:** CSV/OFX/CAMT.053 import first, aggregators (Plaid and similar) later.

   Each feeds journal entries through mapping rules.
5. **Reports as spill functions:**
   - `=TRIAL.BALANCE(period)`, `=GL(account, from, to)`
   - `=BALANCE.SHEET(date)`, `=INCOME.STATEMENT(period)`, `=CASH.FLOW(period, "indirect")`
   - `=STATEMENT.ACTIVITIES()` for nonprofits
   - AR/AP aging, `=BUDGET.VARIANCE()`

   They spill formatted tables that recalc live, so a board-report Writer doc embeds them.
6. **Schedules:**
   - `=DEPR.SCHEDULE(cost, salvage, life, method)` for SL, DDB, SYD, units of production, and MACRS. The MACRS tables come from IRS Pub 946 and are public domain.
   - `=AMORT.SCHEDULE(principal, rate, n, …)`, lease schedules (ASC 842 / IFRS 16 right-of-use and liability), deferred revenue, and prepaid expenses.
7. **Multi-currency:** transactional currency per entry plus a functional currency per entity, `=FX.RATE(from, to, date)` (ECB, Fed, or org-entered), period-end revaluation, and realised and unrealised FX gain or loss entries.
8. **Consolidation:** multiple entities (an org and its locations, matching the $97 + $27/location plan), intercompany eliminations, minority interest, and currency translation (current-rate method).
9. **Budgeting and forecasting:** budget versions, driver-based models, rolling forecasts, `FORECAST.ETS` (added in §4 #9), scenario manager, and Monte Carlo on cash runway (§5.4).
10. **Audit trail:** every post, edit, close and reopen is on the hash chain. `=AUDIT.VERIFY()` proves the chain. Exports include an audit pack (GL detail, TB, journal listing with hashes) as signed PDF and xlsx.
11. **Finance beyond Excel:**
    - Options: Black-Scholes and binomial pricing, with Greeks.
    - Risk and valuation: VaR, CVaR, CAPM, WACC, DCF.
    - Portfolio: mean-variance optimisation, using the §5 optimiser.
    - Actuarial: life tables, commutation functions, annuities and reserves. US SSA period life tables are public domain. SOA tables need a licence check.

**Firm rule carried into the design.** Ledgers record money. They never hold it. Books mirror direct transactions (`feedback_no_held_money`) and never initiate transfers. Any "pay this bill" action hands off to the provider's own flow.

## 8. Regulation and tax compliance worldwide

### 8.1 What's realistic

| Tier | What it means | Realistic scope |
|---|---|---|
| **Calculate** | Correct rates and rules, applied in formulas and journals | Broad: many countries, through data packs |
| **Prepare** | Produce the forms, workpapers and files a preparer or filer uses | Medium: priority jurisdictions |
| **File** | Submit to a tax authority directly | Narrow. Each authority certifies software separately: HMRC MTD recognition, IRS MeF authorised e-file provider, ZATCA, Portugal certified invoicing, Italy SDI, India IRP, Mexico PAC for CFDI. Each is a legal and engineering project of its own |

The honest promise is **Calculate widely, Prepare for priority markets, File only where we certify.** Until then, export the file the user or their accountant submits.

**Decided (Kenne, 2026-11-29):** the US market comes first. No certification is pursued yet, so Tela stays at Calculate and Prepare.

### 8.2 Jurisdiction packs

A **jurisdiction pack** is versioned data plus pure functions, in the same shape as `taxCore.ts` but generalised:

```
pack: { id: "GB-VAT", jurisdiction: "GB", domain: "vat", version: "2026.1",
        effective: { from: "2026-04-06", to: null },          // tax-year versioning
        sources: [{ title, url, retrieved, licence }],          // every rate cites its source
        rates/tables/thresholds (data), rules (pure TS fns),
        tests: [golden cases from official worked examples],
        reviewer: PJ-ID of the qualified reviewer, reviewedAt }
```

- **Versioned by tax year.** A formula or journal uses the pack in force on the transaction date, so restating 2024 uses 2024 rules. `=TAX(...)` takes a date.
- **Domains:** sales tax / VAT / GST, payroll withholding, income tax (individual and corporate), depreciation (MACRS, UK capital allowances, IFRS useful-life), e-invoicing, and statutory reporting.
- **Reporting frameworks:**
  - **US GAAP:** ASC topics as mapping rules. The FASB taxonomy is free.
  - **IFRS:** IFRS Foundation taxonomy, free to use under its licence terms.
  - **Nonprofit:** ASC 958, IRS Form 990 schedules.
- **Filing formats** (prepare first):
  - XBRL and iXBRL: SEC, UK Companies House and HMRC CT600, EU ESEF. **Arelle** (Apache-2.0) is an open validator.
  - SAF-T: OECD schema, required in Portugal, Poland (JPK), Norway, Lithuania and Romania.
  - UK MTD VAT: HMRC API, which requires recognition.
  - E-invoicing: Peppol BIS 3 (EU, open), Italy FatturaPA, Mexico CFDI, India GST e-invoice, Brazil NF-e, Saudi ZATCA.
  - US: 1099-NEC and 1099-K data (useful for creator payouts), W-2 data, and 941 and 940 worksheets.

### 8.3 Data sources

| Domain | Free / authoritative | Paid / partner |
|---|---|---|
| EU VAT rates | EU TEDB (Taxes in Europe Database), EU VIES for VAT-number validation | — |
| US sales tax | Streamlined Sales Tax member-state rate and boundary files (free, about 24 states), state DOR publications | Not used. Kenne decided against Stripe Tax on 2026-11-29. Avalara and TaxJar are not planned either |
| Global indirect tax | OECD Consumption Tax Trends, national authority sites | Vertex, Sovos, Fonoa |
| Payroll | IRS Pub 15-T (federal percentage method, public domain), state publications, HMRC PAYE tables | Payroll providers (Paychex connector exists, read-only) |
| Taxonomies | FASB US GAAP, IFRS, ESEF, SAF-T XSDs | — |
| FX | ECB, Federal Reserve H.10 | Market data vendors |

**Decided: no Stripe Tax. Plajah owns US sales-tax data.** The `taxCore.ts` TODO for Stripe Tax is dropped. The plan:

1. **Michigan first.** One statewide rate with no local sales tax makes it easy, and it matches the Detroit GTM.
2. **Streamlined Sales Tax states next** (about 24). They publish free, standard rate and boundary files, so one importer covers them all.
3. **The other states**, starting with home-rule states that have local rates (Colorado, Louisiana, Alabama, Arizona and others). Rates come from each state DOR's own publications, and every rate cites its source.
4. **Fallback:** owner-entered rates (today's `taxCore.ts` behaviour) stay available. Any jurisdiction without a reviewed pack shows "rate entered by owner".

Owning roughly 11k US jurisdictions is real ongoing work. It needs the rules watch (§8.4) and a reviewer for each release, and that cost is part of T1. Order of markets: **US federal + Michigan → other US states → later, if Kenne chooses, UK, EU, Canada and Australia.**

### 8.4 Keeping rules current

- Each pack has an owner and a review cadence (annual plus mid-year changes). A **rules watch** job diffs the official source pages and feeds each pack's `sources` URLs. On change it opens a review task. It never auto-publishes.
- Aria can draft a pack update from the official publication. A qualified human reviewer signs it with their Plajah ID before release. That is the same review loop as formula packs (§10.3).
- Packs ship through the normal update channel and work offline, which matters for the MSIX. A workbook records which pack versions it used, so results are reproducible.
- Golden tests come from each authority's own worked examples (IRS Pub 15-T examples, HMRC VAT notice examples) and gate every pack release.

### 8.5 Legal posture

- Every tax or regulatory output carries a visible line: **"Calculations for preparation and planning. Not tax, legal or accounting advice. Review with a qualified professional before filing."** It also shows which pack and version was used, and when that pack was last reviewed.
- Terms of Service need a tax-tools section (limits of liability, user responsible for filings). The Copyright + Terms intake (`copyright_intake_terms`) is the place to add it, and it needs counsel review.
- No "certified" or "compliant" badge appears until a jurisdiction actually certifies the software.
- A **Find an accountant** path (marketplace of CPAs and EAs on the Store, paid directly to them) turns the limit into a feature.

### 8.6 Testing before legal review (Preview)

Kenne asked whether people can test the tools before legal review, with a disclaimer that a professional must check their work. Yes, with these guardrails:
- The tools carry a **Preview** label wherever tax or Books calculations appear.
- **First use:** a one-time acknowledgement the user has to accept: "Preview tool. Results may be wrong. Not tax, legal or accounting advice. Have a qualified professional check your work before you rely on it or file anything." The acceptance is recorded on the user's Plajah ID history.
- **Every output** (cell, statement, worksheet, export) carries a footer with that line, plus which pack version was used and its review date. Exported PDFs and xlsx files carry it too.
- **Nothing is filed or sent** to a tax authority, matching the decision not to pursue certification.
- **Roll-out:** invited orgs first (for example the Detroit church and nonprofit pilots), then an open Preview.
- **Feedback:** a "Report a wrong result" button on every output feeds the pack's review queue.

The legal review should still look at the disclaimer wording itself before the open Preview. This plan isn't legal advice either.

## 9. Advanced mathematics (PhD level)

Section 5 covers applied numerics. This section covers depth. The guiding split is: **native TS for anything in the recalc hot path, and lazily loaded proven open-source kernels for depth.** Licences follow the CAD plan's §1 rules. **Almost everything here runs inside the Windows app**, because MIT, BSD, Apache and MPL code can be bundled. GPL code (Giac, Maxima, GAP, Octave, CalculiX) can't be *compiled into* our app, because that would oblige us to publish the app's source under the GPL. It can still run on Windows as a **separate helper program** the app calls, either installed by the user or downloaded on demand, or on the server. In practice permissive libraries cover every row, so no GPL helper is required.

| Area | What PhD users expect | Approach | Proven libraries (licence) |
|---|---|---|---|
| Symbolic CAS | Simplify, expand, factor, solve, limits, series, integrals, ODE closed forms, Gröbner bases, LaTeX out | SymPy in a Pyodide worker, behind `SYM.*` cell functions and the Compute notebook. Results cache in `c` | **SymPy** (BSD-3), Pyodide (MPL-2.0). Lighter JS fallback: Algebrite (MIT). Giac, Maxima and GAP (GPL) only as optional helper programs |
| Arbitrary precision | 50+ digit constants, exact rationals | Decimal and rational value types, `PREC()` context | decimal.js (MIT), **mpmath** (BSD-3, via Pyodide) |
| Special functions | Bessel, Airy, gamma family, hypergeometric, elliptic, zeta and polylog, orthogonal polynomials, Lambert W | Native TS ports for common functions, mpmath for the rest | **stdlib-js** (Apache-2.0, ~200 special functions, pure JS), Cephes (permissive), Boost.Math (BSL-1.0) for desktop |
| Linear algebra | Dense and sparse decompositions, eigenproblems, Krylov solvers, matrix functions (expm, logm) | Native TS for ≤500×500. WASM LAPACK for larger. Native GPU engine on desktop | LAPACK/OpenBLAS (BSD-3), Eigen (MPL-2.0) |
| Tensors | n-D arrays, einsum, broadcasting, tensor contractions, index notation | Extend `Matrix` to n-D, `TENSOR()`, `EINSUM("ij,jk->ik", A, B)` | Own code. TF.js (Apache-2.0) for GPU |
| ODE / DAE / DDE | Stiff, events, sensitivity, BVPs | `services/bio/ode.ts` (dopri5, ros23) now. Add events, BVP (collocation) and DAE index-1 | SUNDIALS (BSD-3) via WASM or desktop for large systems |
| PDE | Heat, wave, Poisson, Navier-Stokes, reaction-diffusion | Method of lines (finite differences into ode.ts) for 1D/2D in-sheet. FEM via the CAD suite's solver adapters | FEniCSx (LGPL, separate module), deal.II (LGPL), FiPy (NIST, permissive), CalculiX (GPL, helper program) |
| Optimisation | LP, MIP, QP, NLP, global, convex | §5 native core plus a HiGHS WASM build | **HiGHS** (MIT), IPOPT (EPL-2.0, separate module) |
| Transforms | Fourier, Laplace, Z, wavelets, Hilbert | FFT native (Bluestein), symbolic transforms via SymPy | — |
| Units and dimensional analysis | SI and CGS, natural units, dimension checking, conversions | Native unit algebra (§5.1) on **UCUM** codes | UCUM (free licence), QUDT (CC-BY 4.0) |
| Uncertainty | GUM propagation, correlation, Monte Carlo (GUM Supplement 1) | `x ± σ` value type with first-order propagation through the graph. `UNC.MC()` for non-linear | JCGM 100/101 (free) |
| Interval arithmetic | Verified bounds | `INTERVAL(a, b)` type | Own code |
| Statistics | GLM, mixed models, survival, time series (ARIMA/ETS), non-parametrics, Bayesian | Native for GLM, ARIMA and survival. Pyodide statsmodels for depth. Stan (desktop or server) for MCMC | statsmodels (BSD-3), Stan (BSD-3) |
| Machine learning | Regression, trees, clustering, PCA, neural nets | `ML.FIT` / `ML.PREDICT` cells. Training in a worker or the native GPU engine (`feedback_desktop_first_ai`) | ml.js (MIT), TF.js (Apache-2.0), ONNX Runtime Web (MIT) |
| Discrete math | Number theory, combinatorics, graph theory, group theory | Native graph functions (`GRAPH.SHORTEST`, flows). SymPy number theory | NetworkX (BSD-3, Pyodide) |
| Geometry and topology | Differential geometry, manifolds, computational geometry | SymPy diffgeom. `services/tela/geometry` and the CAD NURBS code for computational geometry | — |
| Verified proofs (stretch) | Machine-checked results | A "verified" badge on formula packs that ship a Lean proof | Lean 4 + Mathlib (Apache-2.0), desktop or server |

**Math typesetting.** Show any formula cell as rendered math with `=LATEX(cell)`, or by toggling the formula bar to math view. KaTeX is already used in `LabsFormulaEditor`, and bundling it (MIT) instead of loading it from a CDN makes it work offline.

## 10. Formula libraries across disciplines

### 10.1 Seed packs (built and verified in-house)

| Discipline | Pack contents | Data (licence) |
|---|---|---|
| Physical constants | CODATA 2022 values with uncertainties as `CONST("h")` | NIST CODATA (US government, public domain) |
| Physics | Mechanics, E&M, optics, thermo and stat mech, relativity, quantum (hydrogen levels, tunnelling), fluids, acoustics | Wikidata "defining formula" (P2534, CC0), OpenStax (CC-BY; `services/openstaxImport.ts` exists) |
| Chemistry | Periodic table (masses, electronegativity, radii), `MOLAR.MASS("C6H12O6")`, `BALANCE("H2+O2->H2O")`, stoichiometry, gas laws, equilibrium, pH and buffers, thermochemistry, Arrhenius and kinetics, electrochemistry (Nernst), colligative properties | IUPAC/CIAAW standard atomic weights, PubChem (NCBI, public domain), **Cantera** (BSD-3) for kinetics and thermo, **CoolProp** (MIT) for fluid properties. NIST WebBook data has redistribution terms, so check before bundling |
| Mechanical | Beams (deflection and stress), columns, shafts, springs, gears, bearings, fatigue (Goodman, Miner), heat transfer, `services/machineAtlas/solvers/*` | Engineering formulas (facts). Own implementations |
| Civil / structural | Load combinations, section properties, retaining walls, hydrology (rational method, Manning), traffic | Code-specific formulas (ASCE 7, Eurocode) go in jurisdiction packs (§8). Code *text* is copyrighted, but formulas and coefficients are used with citation. Check each standard's terms |
| Electrical | Circuits (Ohm, Kirchhoff, AC phasors, which need complex numbers), filters, power, transmission lines, semiconductor basics, wire sizing (NEC tables cited, not copied wholesale) | — |
| Chemical engineering | Mass and energy balances, unit ops (distillation McCabe-Thiele, heat exchangers LMTD/NTU), reactor design, pressure drop | Cantera, CoolProp |
| Biology / biochem | Michaelis-Menten, Hill, population models, pharmacokinetics, Hardy-Weinberg, growth curves | `services/bio/ode.ts` models. SBML models via libRoadRunner (Apache) per CAD plan |
| Earth / space science | Geodesy (haversine, Vincenty), atmosphere (ISA), seismology, orbital mechanics (Kepler, Hohmann), astronomy (ephemerides) | NOAA/USGS (public domain), JPL ephemerides (public) |
| Finance / actuarial | §7.3 item 11 | SSA life tables (public domain) |
| Statistics / data science | §9 | — |
| Music / audio (Plajah-specific) | Tuning systems, frequencies, room acoustics (RT60) | Ties to Chora/Melos |

Each formula is `{name, expr, params with units, result unit, validity range, assumptions, citation, test vectors}`. Units are checked when the formula is defined, so a dimensionally wrong formula can't install. Target for the seed set: about 2,000 formulas, each with test vectors.

### 10.2 Formula packs from published research

- **Format:** an internal pack manifest (`.telapack`, JSON) that organises the built-in library and carries a citation per formula. It holds DOI, authors, year, venue, equation number, plus licence, version, Plajah ID signature of the author, and test vectors from the paper's own tables.
- **Import paths:**
  1. **Wikidata** (CC0): formulas with defining-formula and quantity data. Bulk-seedable.
  2. **DOI lookup:** Crossref metadata (largely CC0) fills the citation. The user or Aria pastes the equation (LaTeX). Aria converts it to a Tela expression, infers units, and proposes test vectors from the paper's tables. A human confirms each step.
  3. **arXiv LaTeX source:** extract equations by label. Licences vary per paper, but metadata is CC0.
  4. **Author-published packs:** a researcher publishes the official pack for their own paper, with a DOI link back.
- **Copyright posture:** mathematical formulas and facts are generally not copyrightable. Paper text, figures and tables are. Packs store the formula, units, citation and test vectors, never the paper's prose. Counsel should confirm this before outside contributions open.
- **Trust levels**, shown on every formula cell as a chip:
  - `Draft`
  - `Units-checked`: automatic.
  - `Tests pass`: automatic, against vectors from the source.
  - `Peer-reviewed`: two reviewers with relevant credentials sign with their Plajah ID.
  - `Verified`: Lean proof, or derivation checked by CAS.
- **Peer review:** an open review thread per formula, like Museion/Academia, where reviewers' Plajah IDs are visible. Review history is on the hash chain, and errata produce a new version with a deprecation notice in workbooks that use the old one.
- **Distribution (decided 2026-11-29): every formula is built into the platform and free.** There is no paid formula marketplace. Researchers and the community *contribute* formulas through the review flow, and once reviewed they ship in Tela's built-in library with credit and a DOI link to the author. Academia uses the same library as course material.

### 10.3 One review system for formulas and tax rules

Formula packs (§10) and jurisdiction packs (§8) share one format, one review flow (sources, Aria draft, human signoff with Plajah ID, golden tests) and one update channel. Build it once.

## 11. Expansion gaps ranked by impact ÷ effort

| # | Item | Impact | Effort | Why this rank |
|---|---|---|---|---|
| E1 | **Money value type + chart of accounts + journals with enforced double-entry + period close** | Huge (Detroit churches and nonprofits are the paying wedge) | M | The foundation for all accounting. Small once S1 lands |
| E2 | **Sub-ledger feeds** from Store/POS, split payouts, Elevate giving, payroll import | Huge | M | Data already exists. Plajah books fill themselves, which no competitor offers |
| E3 | **Statements as spill functions** (TB, BS, IS, cash flow, statement of activities, budget variance) | High | M | Board reports are the visible payoff |
| E4 | Bond/security functions (28) + day-count core | Medium | M | Closes Excel finance parity |
| E5 | **Units + CODATA constants + uncertainty type** | High (science, engineering) | M | Every discipline pack depends on it |
| E6 | Pack format + review flow (shared by formula and jurisdiction packs) | High | M | Unlocks §8 and §10 at scale |
| E7 | **US federal + Michigan pack** (Plajah-owned sales-tax data, payroll Pub 15-T, 990 worksheets, 1099 data), then the other US states | High | L (MI) + L (other states) | Matches the Detroit GTM. Owning the data instead of Stripe Tax adds the states work |
| E8 | Depreciation, amortisation and lease schedules (MACRS, ASC 842) | High | S–M | Common asks. Public data |
| E9 | Seed discipline packs: physics, chemistry (periodic table, stoichiometry, balancing), mechanical, electrical | High | L | Visible "beyond Excel" value. Needs units first |
| E10 | SymPy CAS via Pyodide (`SYM.*` + Compute notebook) | High (academia) | M | Proven kernel. Mostly integration work |
| E11 | Multi-currency + FX revaluation | Medium–High | M | Needed for international orgs |
| E12 | Special functions (stdlib-js), tensors, arbitrary precision | Medium | M | Depth for PhD users |
| E13 | Research import (DOI, Wikidata, Aria extraction) into the built-in library | Medium–High | L | Unique, but the trust system must exist first |
| E14 | UK VAT, EU VAT, Canada, Australia packs (calculate and prepare only) | Medium | L each | On hold: US first |
| E15 | XBRL/iXBRL, SAF-T, Peppol export (prepare tier) | Medium | L | Arelle validates. Needed for statutory filers |
| E16 | Consolidation + intercompany | Medium | L | Multi-location orgs |
| E17 | PDE (method of lines in-sheet, FEM via CAD adapters), DAE/BVP | Medium | L | Engineering depth |
| E18 | Stats/ML depth (GLM, ARIMA, Stan, TF.js) | Medium | L | Research users |
| E19 | Direct e-filing (IRS MeF, MTD, e-invoicing certifications) | High per market | XL each | Not pursued for now (decided 2026-11-29) |
| E20 | Lean-verified formulas | Low | XL | Stretch goal |

## 11b. Where each piece lives: Compute, Books and Sheets

Kenne asked whether all of this goes into Compute, the open-MATLAB platform already scoped but not built. **Mostly yes, but not the accounting.** Three layers share one engine:

| Layer | What it is | What goes in it |
|---|---|---|
| **Compute** (shared math and science kernel) | The engine-level library every Tela surface calls. It is not a separate app | §5 and §9 math (matrices, equation solvers, optimisation, signal, symbolic, special functions, units, uncertainty, statistics/ML), simulation (§5.4), and the whole formula library (§10: constants, physics, chemistry, engineering, biology, earth science, research formulas) |
| **Books** (accounting workspace) | A Tela workspace of linked Grid, Base and Writer devices with accounting rules enforced | §7: money type, chart of accounts, journals, statements, schedules, platform feeds, FX, consolidation, audit trail. §8 tax and regulation packs |
| **Sheets** (the Grid device) | The spreadsheet surface: Excel/Sheets parity (§3–4) | The cells where people use both. `=MAT.SOLVE(...)`, `=CHEM.MOLAR.MASS(...)` and `=INCOME.STATEMENT(...)` all work in any cell |

How they connect:
- **One function registry.** Compute functions register in the same registry as the 432 sheet functions, so they work in Sheets cells, the Compute notebook, CAD parameters, Museion Labs, Academia lessons and Game Studio data tables without a rewrite.
- **One pack and review system** (§10.3) serves Compute's formula library and Books' tax packs.
- **One value system** (Money, Unit, Complex, Uncertainty, Decimal) lands once in S2, and all three layers use it.
- **The Compute notebook** (Pyodide/Julia, from `docs/CAD_BIM_ENGINEERING_SUITE_PLAN.md`) is Compute's scripting face. Museion Labs is its public face. Sheets is its everyday face.

So building M1, M2, L1 and L2 *is* building Compute. The roadmap below runs it as track M/L, and the earlier plans' "not started" item is delivered by this track.

## 12. Phased roadmap

**S1 status (2026-11-29): feature-complete in the lab, not shipped.** `components/tela/TelaWorkbook.tsx` (plus `components/tela/grid/WorkbookPanels.tsx`) mounts the canvas grid kit on the workbook engine. `renderDevice` uses it for Grid devices (live-doc overlays keep the light table). Each edit is one `GRID_WORKBOOK` op, so Tela's document undo/redo covers it. Built:
- formula bar with reference colouring, function autocomplete and argument hints; click-to-insert references
- multi-range selection, Excel keyboard navigation, fill handle, column and row resize, frozen panes, auto-scroll while dragging
- clipboard (Excel and Sheets HTML), sheet tabs (add, rename, delete), and a status bar with sum, average and count
- toolbar: bold, italic, underline, strike, font size, text and fill colour, borders, align, wrap, merge, number formats, freeze, insert/delete rows and columns, sort, filter, Export .xlsx
- column filter menus (sort, value checklist, text contains), Find and replace (Ctrl+F / Ctrl+H, regex, whole cell, all sheets), Name Manager, conditional-format rules panel, data-validation panel with in-cell dropdowns and stop/warn/inform checks on entry
- a right-click menu for cells, rows and columns (cut, copy, paste, insert, delete, hide, unhide, clear, sort, filter, freeze, rules, validation, names)
- works when the Tela canvas is zoomed (CSS-transform aware hit-testing, sharp rendering at zoom)
- `.xlsx` import in TelaView now goes through the engine (all sheets, formulas, styles) in one Grid

Verified in `tela-grid-lab.html` (port 3306), including at 150% canvas zoom. **Not yet verified:**
- inside the full Tela app on a real canvas, which needs a signed-in dev session

**Known gaps carried to later phases:**
- Find searches cell contents but not spilled results
- the right-click Paste reads plain text only; Ctrl+V keeps formulas and formats

**S2 status (2026-11-29): built and tested, not shipped.**
- **Co-editing merges by identity.** Rows and columns have stable ids (`services/tela/sheet/identity.ts`). Every Grid workbook travels on the co-editing wire in a sync form keyed by those ids, with formula references stored by id (`syncForm.ts`, `components/tela/grid/workbookWire.ts`). Covered by tests:
  - a cell or formula typed while someone inserts or deletes rows lands where its author meant
  - two inserts at the same place both survive
  - a reference to a deleted row becomes #REF!
  - cross-sheet refs survive a concurrent rename
  - the CRDT never splices a formula or cell text (one whole value wins)

  Conversion costs about 20 ms per edit on a 60,000-cell sheet.
- **Value types** (`rich.ts`, `functions/rich.ts`):
  - **Money:** exact minor units with an ISO 4217 code and per-currency rounding. Mixing currencies without a rate gives #CURRENCY!.
  - **Quantities with units:** SI algebra with prefixes, US customary units, and °C/°F conversion. Adding mismatched dimensions gives #UNIT!.
  - **Values with uncertainty (±):** propagated by the GUM first-order rules.
  - **Typed input:** "12.50 EUR", "9.81 m/s^2", "1.2 ± 0.1".
  - **Functions:** MONEY, QUANTITY, UNIT.CONVERT/OF/VALUE, UNC, UNC.VALUE/SIGMA. SUM, AVERAGE, MIN and MAX keep the type.
  - **Compatibility:** every other function sees the plain number. xlsx export writes money as numbers and the rest as text.
- **Presence:** collaborators' cursors show as coloured cell boxes with name tags. They ride the existing presence channel by stable ids, so a box follows its cell through inserts.
- **Cell notes:** add, edit and delete, with a hover bubble.
- **Sheet protection:** protect the whole sheet or all but the selected cells. Edits elsewhere are refused with a message, and only the document owner can unprotect. Like Excel's, this guards against accidents; document roles remain the access control.
- **Version history:** the existing document-level history and restore (CollabHistory) covers workbooks. Versions in sync form render through the runtime.

**Re-scoped in S2:**
- **Chunked Drive storage was not needed yet.** Tela documents already save to the device (OPFS) and to Firebase Storage as gzipped files, and co-editing snapshots are already chunked, so no 1 MB document limit applies. Moving big workbooks into Plajah Drive stays the plan if measured sizes call for it.
- **Threaded comments with @mentions** need the notification system; single notes ship now.
- **"Who changed this cell"** labels in history are still to do.

**Not yet verified:** two people editing one workbook in the signed-in app. The merge logic is covered by tests; the lab simulates one collaborator.

**A1 Books status (2026-11-29): core built and tested, not shipped.** `services/books/` attaches a double-entry ledger to a Grid workbook (`Workbook.books`), so undo, co-editing, cloud save and history cover it. Built:
- **Starter charts of accounts:**
  - church, nonprofit, small business and creator
  - nonprofit and church charts carry donor-restriction defaults and Form 990 line tags
  - the church chart includes a pastor housing allowance account
- **Journals:**
  - amounts are exact minor units
  - an entry posts only when debits equal credits, with a live "off by" check in the entry form
  - posted entries can't be edited; reversal is the correction
  - period close and reopen (owner only)
- **Audit seal:** every posted entry gets a SHA-256 hash chained to the previous one (a pure TypeScript SHA-256, checked against the FIPS vectors). `BOOKS.VERIFY()` and the Close & audit tab catch altered or removed entries. Entries posted at the same moment by two people are noted, not flagged as broken.
- **Statements as live spill formulas:**
  - TRIAL.BALANCE, INCOME.STATEMENT, BALANCE.SHEET (net assets by donor restriction for nonprofits)
  - STATEMENT.ACTIVITIES (with and without donor restrictions, plus releases)
  - CASH.FLOW (direct method), GL, ACCT.BALANCE
  - all recalculate whenever the ledger changes
- **Schedules:** DEPR.SCHEDULE (SL, DDB, SYD, MACRS from IRS Pub 946 Table A-1), AMORT.SCHEDULE, LEASE.SCHEDULE (ASC 842 operating lease).
- **UI:** a Books button in the Grid. Setup from a template adds live Trial Balance, Activities/Income Statement, Balance Sheet and Cash Flow sheets. The Journal, Accounts and Close & audit tabs carry the Preview disclaimer.
- **Exit test passes:** a church's year (giving, building fund, payroll with housing, utilities, a roof paid from restricted funds, equipment) gives a balanced trial balance and balance sheet, a statement of activities that ties to the balance sheet, a cash flow that ties to the bank accounts, and a verified chain that catches a one-cent edit and a deleted entry.

**Tela Books ↔ Elevate Books (2026-11-29): connected.** Plajah already had a full organization ledger, Elevate Books (`services/acct*.ts`, `chmsFinance*.ts`, the Accounting Hub). It covers:
- Stripe gift, fee, refund and payout postings, plus gift backfill
- bank CSV import, matching and reconciliation
- period close, budgets and Budget Pulse
- spending approvals, restricted-fund guardrails and Form 990 worksheets

So Tela no longer plans a second ledger or second feeds for organizations. Instead:
- **Linking:** a Grid can link to an organization's books (`Workbook.booksLink`). The document stores only the link, never the figures.
- **Live statements:** each viewer loads the org's journals with their own Elevate access (VIEW_ACCOUNTING / MANAGE_ACCOUNTING, and Firestore rules still apply). The same statement formulas (TRIAL.BALANCE, STATEMENT.ACTIVITIES, BALANCE.SHEET, CASH.FLOW, GL, ACCT.BALANCE) report from them live (`services/books/elevateAdapter.ts`, `components/tela/grid/elevateBooksSource.ts`). Restriction comes from each line's giving fund, as in Elevate's own reports.
- **Fingerprint:** `BOOKS.VERIFY()` shows a fingerprint of the journals the statements were computed from.
- **Panel:** the Books panel offers "Link" for each organization the person can see the books of. Linked books are read-only in Tela; entries, feeds, close and budgets stay in Elevate.
- **Workbook ledger:** the in-workbook ledger remains for individuals, creators and small businesses without Elevate.
- **Tests:** they cover Elevate-shaped data (dollars to the cent, fund-based restriction, Stripe clearing and payouts, a reversed gift) and the runtime link, including a viewer with no access.

**A2, re-scoped:**
- For organizations, feeds, bank matching and budgets are Elevate's and already exist.
- For workbook ledgers (no org), Store sales and creator earnings feeds should reuse Elevate's posting rules (`acctPosting.ts`) and bank-statement parser (`acctBank.ts`) rather than new copies.
- Multi-currency and consolidation are still open.
- "Open in Elevate" currently opens the organization's Elevate home; a direct jump to its Finance Hub needs a small App.tsx route.

**Still to do for A1/A2:**
- the one-time Preview acknowledgement recorded on Plajah ID (§8.6)
- feeds from Store/POS, split payouts, Elevate giving and payroll (A2)
- multi-currency, budgets and consolidation (A2)
- the statement sheets' column layout is basic

There are three tracks after the shared foundation. Estimates are for one strong engineer per track. With two or three engineers, tracks A, M and L run in parallel after S2.

| Phase | Scope | Exit test | Est. |
|---|---|---|---|
| **S1 — Wire the engine** | Mount canvas grid on `workbook`, formula bar, tabs, toolbar, undo/redo, freeze, fill handle, real xlsx import/export, filter/sort, find/replace, Name Manager, DV, CF. **Design the value-type extension now** (Money, Unit, Complex, Uncertainty, Decimal), so `values.ts` and `coerce.ts` change once | Real 10-sheet xlsx round-trips. 100k rows at 60 fps | 3–4 wk |
| **S2 — Collaboration, scale, value types** | Workbook CRDT, presence, comments, chunked storage, protection by org role, version browser. **Land the value types** | Insert-row race converges. 50 MB workbook saves. `Money` and `Unit` arithmetic tests pass | 4–5 wk |
| **S3 — Analysis parity** | Pivots, GROUPBY/PIVOTBY, charts from selection, SPARKLINE, Goal Seek, Data Tables, Scenarios, IM*, **bond pack (E4)**, ETS, IMAGE → ≥520 functions | Function oracle green. Pivot of 100k rows under 500 ms | 4–5 wk |
| **A1 — Books core** | Chart of accounts templates (business, nonprofit, church, creator), journals with enforced balance, period close, hash-chained posting, statements as spill functions, depreciation, amortisation and lease schedules | A church's year of giving and expenses produces a balanced TB, statement of activities, and verified audit chain | 5–6 wk |
| **A2 — Platform feeds + FX** | Store/POS, split payouts, Elevate giving, payroll import → journals. Bank CSV/OFX/CAMT import. Multi-currency and revaluation. Budgets and forecasts | A Store month reconciles to Stripe payouts to the cent. FX revaluation matches a hand-checked example | 4–5 wk |
| **T1 — Pack system + US federal/MI** | Shared pack format and review flow (E6), rules watch, Michigan sales tax, Pub 15-T payroll, Form 990, 1099 and W-2 worksheets, disclaimer and pack-version stamping | IRS and Michigan worked examples pass as golden tests. Every output shows pack version and disclaimer | 5–6 wk |
| **T1b — Other US states** | SST importer (about 24 states), then DOR-sourced packs for the rest, with home-rule local rates last. Owner-entered fallback stays | Golden tests for each state from its DOR examples. Every rate cites its source | 8–10 wk, then ongoing upkeep |
| **M1 — Compute core** (was S4) | Linear algebra, calculus, ODE (wrap `bio/ode.ts` + events/BVP), optimisation + Solver (HiGHS), signal, units + CODATA + uncertainty functions, special functions (stdlib-js) | Validation suite against reference outputs (Robertson, Lorenz, Hilbert SVD, LP benchmarks, GUM examples) | 6–8 wk |
| **M2 — Symbolic + depth** | SymPy/mpmath via Pyodide (`SYM.*`), Compute notebook (shared with Museion Labs), tensors and einsum, arbitrary precision, PDE by method of lines, stats/ML basics | SymPy round-trips integrals and ODE solutions into cells. Notebook and sheet share named ranges | 6–8 wk |
| **L1 — Discipline seed packs** | Physics, chemistry (periodic table, `MOLAR.MASS`, `BALANCE`, Cantera/CoolProp), mechanical, electrical, civil basics, earth/space, biology, actuarial. About 2,000 formulas with test vectors | Every formula units-checked with tests passing. Chemistry balancer passes a 200-reaction set | 8–10 wk |
| **L2 — Research formulas** | Wikidata bulk seed, DOI/Crossref import, Aria LaTeX extraction, trust chips, peer review on Plajah ID, contributor credit. Everything ships free in the built-in library | A published paper's formula imports, is units-checked, reproduces the paper's table, and is reviewed by two signers | 6–8 wk |
| **S5 — Simulation + Plajah-only** | Clock/SIM.STATE, Monte Carlo, animated sim cells, Plajah data connectors, Aria cells, Stage layer source, Game Studio tables | A system-dynamics model plays on Stage | 6–8 wk |
| **T2 — International (on hold)** | Only if Kenne opens markets beyond the US: UK, EU, Canada, Australia at Calculate/Prepare. XBRL/iXBRL (Arelle), SAF-T, Peppol export. Consolidation for multi-entity orgs can move earlier if needed | iXBRL validates in Arelle | 8–12 wk |
| **S6 — Reach** | Mobile, accessibility, locale (needed for T2 markets), scripting, ODS, Google Drive interop, print/PDF | Screen-reader walkthrough passes | 4–6 wk |
| **Later** | Direct e-filing (not pursued for now), Lean-verified formulas, Stan/MCMC, FEM through CAD adapters at scale | — | Ongoing |

**Order recommendation:** S1 → S2 (with value types) → **A1 + T1** (the paying wedge: churches and nonprofits get real books, 990 worksheets and payroll), then M1 and L1 (the science and engineering promise), then S3/A2/T1b/M2/L2, with S6 as needed. T2 stays on hold. Total, with three engineers in parallel after S2: about 9–12 months, plus ongoing upkeep of US state tax data.

## 13. Decisions

**Decided by Kenne, 2026-11-29**
- **Stripe Tax:** no. Plajah owns US sales-tax data (§8.3), with owner-entered rates as the fallback.
- **First market:** US (federal + Michigan, then other states).
- **Certification / direct e-filing:** not pursued yet. Calculate and Prepare only.
- **Formula marketplace:** none. All formulas are built in and free. Outside researchers contribute through review and get credit.
- **Placement:** the math, science and formula library is Compute. Accounting and tax are Books. Sheets is the surface for both (§11b).

**Decided by Kenne, 2026-11-29 (second round)**
- **Syntax:** named functions in cells. MATLAB-style syntax in the Compute notebook only (§5.3).
- **Python:** Pyodide confirmed for `SYM.*` and the Compute notebook. It loads lazily, is cached offline, and runs inside the Windows app.
- **Big workbooks:** stored in the user's or org's **Plajah Drive**. Recommended shape:
  - Small workbooks stay inline in the Tela document.
  - Above about 512 KB, the workbook moves to a Drive file split into one chunk per sheet and row block, so opening a sheet loads only what's visible.
  - Recent edits go in a short Firestore op log for live co-editing and are compacted into the Drive file.
  - It counts toward Drive storage like other creative work.
- **Function names:** short domain prefixes (`MAT.`, `CHEM.`, `ACCT.` and so on, §5.2), with autocomplete on the bare name.
- **Product names:** keep Grid, Compute and Books as working names.
- **GPL helpers:** skip them. If a real need appears, offer them only as optional downloads, never bundled.
- **Legal:** a review will happen. Until then, tax and Books tools can be tested as **Preview** (§8.6).

**Still open**
- None blocking S1. The next decision point is the S1 design review.

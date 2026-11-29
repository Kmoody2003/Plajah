# Tela Sheets — parity assessment vs Excel and Google Sheets

*Assessment only, nothing built yet. 2026-11-29. Branch `feat/apex-elohim`.*

## 1. Bottom line

Tela has a much better spreadsheet engine than its UI suggests. Users can't reach most of it yet.

- **Engine (`services/tela/sheet/`, about 9,400 lines of TS, no new dependencies)**: Excel-grade. It has **432 function names** (391 implementations plus 41 aliases), dynamic arrays with spill and `#SPILL!`, LAMBDA, LET, MAP, REDUCE, SCAN, MAKEARRAY, BYROW and BYCOL, structured table refs, 3D refs, defined names, iterative calc, incremental pull-based recalc (100k formulas recalc in about 120 ms), conditional formats, data validation, sort, filter, find/replace, xlsx import and export, and Excel/Google clipboard. `npm run test:sheet` passes **76/76** today. It agreed with GridCraft on all 416 Excel-verified fixture cases. Design notes are in `docs/tela/SHEET_ENGINE.md`.
- **UI (`components/tela/TelaGrid.tsx`)**: still the P0 component. It is an HTML `<table>` of one sheet that edits the legacy `cells` map (A1 → string) through `onSetCell`. It shows engine-computed values but has no formula bar, multi-select, formatting, sheet tabs, or any of the ops the engine exposes.
- **Wave-2 canvas grid is built but not mounted.** `components/tela/grid/{paint,selection,axis,fillHandle,formulaAssist}.ts` (about 1,350 lines) hold a frozen-quadrant canvas renderer with overflow text, `####`, merges, borders, CF visuals, a selection model, a fill handle, and formula autocomplete. **No component imports them.**
- **xlsx import in the UI bypasses the engine.** `TelaView.tsx:326 parseXlsx` is a separate minimal reader: sheet 1, values only. `Sheet.importXlsx` (all sheets, formulas, styles, CF/DV, names, tables) goes unused.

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
| Large-sheet performance | 1M rows × 16k cols | 10M cells cap | 🟡 | Engine: 100k formulas recalc in 123 ms. Canvas painter is O(visible). Firestore 1 MB doc limit is the real ceiling: needs chunked storage |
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

Function count after packs: ~495 Excel-compatible + ~120 MAT/SIM = **~615**, more than either competitor.

### 5.3 Matrix-mode cells and Compute panel

- **`==` prefix** (or a cell toggle) marks a MATLAB-syntax cell: `==A = B1:D3; x = A \ F1:F3` with `;` statements, `'` transpose, `.*`, `1:0.1:10` ranges and `end` indexing. It compiles to the same AST (LET plus MAT functions), so it stays inside the dependency graph and recalcs like any formula. xlsx export writes the cached spill values plus a `_tela` note.
- **Compute panel**: a side REPL against the active workbook (`workspace` = named ranges), with history. "Pin result" turns an expression into a named spill.

### 5.4 Simulation model

- **Scenario manager and Monte Carlo** (`SIM.MONTECARLO(model_cell, inputs, n)`): re-evaluate a cell's precedent subgraph n times in a worker with sampled inputs, then spill distribution stats and histogram buckets. The engine's incremental graph makes this cheap: recompute only the subgraph.
- **Time-stepped sims**: a sheet-level `Clock` (t, dt, play/pause/scrub). A `SIM.STATE(init, LAMBDA(prev, t))` cell holds state across ticks, so a sheet becomes a system-dynamics model (stocks and flows) without circular-ref hacks. Recorded runs persist as a table.
- **Sim cells that animate**: a cell or chart bound to the Clock renders a live trace, phase plot, or 3D surface (`SURFACE_3D` exists).

**Effort for the whole math/sim layer:** value types L, packs 6 × M, matrix-mode L, sims L. That is about 3–4 months for one strong engineer. Packs can ship one at a time after value types land.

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

## 7. Phased roadmap

| Phase | Scope | Exit test | Est. |
|---|---|---|---|
| **S1 — Wire the engine (parity foundation)** | Mount canvas grid on `workbook`, formula bar with autocomplete, tabs, toolbar, undo/redo, freeze, fill handle, context menu, real xlsx import/export, filter/sort UI, find/replace, Name Manager, DV dropdowns, CF panel | Open a real 10-sheet xlsx, edit, round-trip with formulas and styles. 100k rows scroll at 60 fps | 3–4 wk |
| **S2 — Collaboration and scale** | Workbook CRDT (cell ops plus row/col transforms), presence, threaded comments and @mentions, chunked storage beyond 1 MB, protection mapped to org roles, version browser | Two users editing the same sheet with an insert-row race converge. A 50 MB workbook saves | 3–4 wk |
| **S3 — Analysis parity** | Pivots plus GROUPBY/PIVOTBY/GETPIVOTDATA, insert-chart-from-selection plus new kinds and SPARKLINE, Goal Seek, Data Tables, Scenarios, missing function packs (IM*, bonds, ETS, IMAGE) to ≥495 | Function oracle vs GridCraft and Excel fixtures green. Pivot of 100k rows under 500 ms | 4–5 wk |
| **S4 — MATLAB core** | Complex, typed arrays and unit values. Packs: linalg, calculus, ODE (wrap `bio/ode.ts`), optimisation plus Solver dialog, signal (extend `fft.ts`) | Validation suite vs known MATLAB/Octave outputs (Robertson stiff, Lorenz, SVD of Hilbert, LP benchmarks) | 6–8 wk |
| **S5 — Simulation and Plajah-only** | Clock/SIM.STATE, Monte Carlo, animated sim cells, matrix-mode `==` cells, Compute panel, Plajah connectors (Drive, Store/ledger, Org, Data Commons, Terra), Aria cells, hash-chained audit, Stage layer source, Game Studio tables | A system-dynamics model plays on Stage. A treasurer report verifies its hash chain | 6–8 wk |
| **S6 — Reach** | Mobile touch grid, accessibility (ARIA grid shadow), locale, scripting (TS worker plus triggers), ODS, Google Drive interop, print/PDF, optional Pyodide | Screen-reader walkthrough passes. Script `onEdit` trigger runs offline | 4–6 wk |

**Recommendation:** start S1 now. It is the highest leverage and almost entirely assembly of tested parts. S4 value types should be designed during S1, because complex and unit values touch `values.ts` and `coerce.ts`. That way the model isn't migrated twice.

## 8. Open decisions for Kenne

1. **MATLAB syntax:** `==` matrix-mode cells (as proposed), or functions only (`MAT.SOLVE(A,b)`)?
2. **Python:** add Pyodide (about 10 MB, offline) in S6, or skip and rely on the TS math layer?
3. **Storage for big workbooks:** Firestore row-block docs, or a single Drive/Storage blob plus an op log?
4. **Function namespace:** keep MATLAB functions under `MAT.` / `SIM.` (safe for xlsx), or allow bare names (`EIG`, `FFT`) when they don't clash with Excel?
5. **Product name:** keep "Grid" as the device name, or brand the sheet experience (see `product_naming`)?

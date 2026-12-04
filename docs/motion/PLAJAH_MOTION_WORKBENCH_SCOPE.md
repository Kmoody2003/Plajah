# Plajah Motion Core & Live Visual-to-Code Workbench — Scope & Todo List

**Status:** Scoped (not started) · **Date:** 2026-12-03  
**Inspired by:** Anime.js v5 / `@animatorkit/editor` live visual-to-code workflow, redesigned natively so it integrates holistically across Plajah's entire animation stack (`motion/react`, `LivingEngine` / Tela, `Anima`, `Fabula CG` & Titles, `Lorea` / `Evite`, `Motion Council`, and optional `playkit` / Three.js hooks).

---

## 1. Why Build Native Instead of Adopting an External Tool

1. **Holistic integration across all 5 Plajah animation pillars:** Our stack is not just DOM tweens—we run `motion/react` (~495 UI files), compositor-only WAAPI with `composite: 'add'` and `var:<name>` scrubbing (`services/living/runtime/engine.ts`), deterministic frame-exact offline MP4/Canvas2D engines (`services/anima/`, `services/fabula/cg/`, `services/fabula/titleAnimators.ts`), bespoke direct-DOM springs (`services/lorea/pageTransitions.ts`, `services/evite/motionRecipes.ts`), and `playkit/` Three.js rigs. One shared core + widget kit upgrades *both* dev-time app UI authoring **and** creator-facing studios (`AnimaStudio`, `TelaBehaviorsPanel`, `Fabula CG`).
2. **Built for Plajah's Vite architecture (`hmr: false`):** `vite.config.ts` intentionally runs with `hmr: false` and a custom `vite.watch-ignore.mjs` (to avoid leaking ~120k watch handles). A native Vite middleware plugin can update live motion state in memory (zero reload) and watch *only* files containing registered motion IDs, broadcasting disk/agent edits over SSE without HMR.
3. **First-class Plajah invariants:** Reduced-motion twins (`services/motionPref.ts`), `< 3 Hz` photosensitivity checks (`services/living/runtime/validate.ts`), deterministic seeded rendering for offline export parity, and direct hooks into the **Motion Council** (`services/motion/council/motionCouncilService.ts` `localAdvice` beat-grid/shutter/ease checks).
4. **Human + AI coding agent roundtrip (no MCP required):** Source code stays the single source of truth. Agents (Claude / Gemini) draft animations with literal IDs and inline specs → humans visually tune feel/timing in the browser and hit **Save** → AST patcher writes clean literals back into source → agents read the exact saved code on the next turn.

---

## 2. Target Architecture

```text
services/motion/
  core/                      # Pure TypeScript (zero DOM/React/WASM) — deterministic for offline export + tsx --test
    easing.ts                # Analytical spring(), cubicBezier(), steps(), irregular() → JS sample(t) + WAAPI linear()
    stagger.ts               # Multi-axis stagger() (from center/edges/first/last/idx, 2D grid, axis, ease)
    random.ts                # Seeded deterministic random distribution (uniform/gaussian, min/max/seed/round)
    layout.ts                # Framework-agnostic FLIP Auto-Layout engine (reparenting, scale compensation, interruption)
    scroll.ts                # Declarative ScrollObserver / scrub progress (enter/leave/sync/scrub → LivingEngine var:*)
    safety.ts                # Reduced-motion twin compiler + <3 Hz strobe/photosensitivity validator
  workbench/                 # Dev-only registry, takes & AST sync (tree-shaken out of production builds)
    defineMotion.ts          # defineMotion(id, spec) + adapters (motion/react, Living, Anima, CG, Lorea/Evite, 3D)
    registry.ts              # Live in-memory override store + subscriber notifications (zero React reload)
    takes.ts                 # Take branching: SAVED vs V1/V2/... (persisted in tab storage, Shift+1..9 hot-swap)
    sseClient.ts             # Receives live disk/agent updates from Vite plugin when hmr: false
    vitePlugin.ts            # Vite dev middleware: POST /__plajah_motion/save (TS AST literal patcher) + SSE watcher

components/motion/
  widgets/                   # Reusable micro-editors shared by Dev Workbench, AnimaStudio, Tela & Fabula CG
    TakeSwitcherBar.tsx      # SAVED | V1 | V2 | + | Revert | Save + unsaved edit badge
    EaseEditorPopover.tsx    # Interactive cubic-Bézier, analytical Spring, Steps, Irregular + Motion Council presets
    StaggerEditorPopover.tsx # Stepped bar-chart histogram (from, grid, axis, ease)
    RandomEditorPopover.tsx  # Distribution bar graph (min, max, seed, round)
    InlineCurveTrack.tsx     # Keyframe diamonds + inline SVG easing curve sparklines on timeline rows
    TransformGizmo3D.tsx     # On-stage 2D/2.5D/3D reticle gizmo (x/y/z, rotateX/Y/Z, scale, pivot/origin)
    ScrollThresholdOverlay.tsx # Visual viewport enter/leave markers + live 0..1 scrub needle
  workbench/                 # Dev-only docked browser overlay (loaded lazily only when import.meta.env.DEV)
    MotionWorkbenchShell.tsx # Docked split-frame (never overlaps app) or floating toggle (Alt+Shift+M)
    WorkbenchTree.tsx        # Registered IDs grouped by surface (UI, Living, Anima, CG, Layouts, Scroll)
    WorkbenchTimeline.tsx    # Scrub, play/pause/loop, clamp range {}, segment resize, beat-grid overlay
    WorkbenchInspector.tsx   # Target/gizmo controls, keyframe toggles, property popovers, Council & A11y checks

docs/motion/
  AGENTS_MOTION_RULES.md     # Machine-readable conventions so Claude & Gemini always write visually editable motion code
```

---

## 3. Non-Negotiable Constraints & Guardrails

- **Zero production bundle bloat:** Everything under `services/motion/workbench/` and `components/motion/workbench/` must dead-code-eliminate in `npm run build` (`defineMotion(id, spec)` collapses to returning `spec` directly in production).
- **Offline/live export parity preserved:** `services/motion/core/` stays pure TypeScript with zero DOM/React/WASM imports so `Anima`, `Fabula CG`, `titleAnimators`, and `Dossier film` evaluate identically on live canvas and offline MP4 export.
- **No watch-handle leaks:** The Vite plugin watches *only* source files that register a `defineMotion(...)` call and respects `vite.watch-ignore.mjs`.
- **Safe AST rewriting:** `/__plajah_motion/save` runs only in dev mode (`apply: 'serve'`), restricts writes strictly inside workspace root, modifies only matched literal AST nodes (preserving comments/formatting), and rejects uneditable dynamic expressions clearly in the UI.
- **Pure TS tests:** Core math, safety checks, take branching, and AST patcher round-trips tested with `tsx --test tests/motionCore.test.ts` and `tests/motionAstPatcher.test.ts` (following `npm run test:<name>` repo convention).

---

## 4. Phased Implementation Todo List

### Phase 0 — Contract, Rules & Test Harness
- [ ] Finalize `MotionSpec` schema covering transforms (`x/y/z`, `rotateX/Y/Z`, `scale/X/Y`, `skew`), opacity/filter/color, timing (`duration`, `delay`, `loop`, `alternate`, `playbackRate`), easings (`cubicBezier`, `spring`, `steps`, `irregular`), `stagger`, `random`, `keyframes`, `scroll`, and `reducedMotion` twin.
- [ ] Write `docs/motion/AGENTS_MOTION_RULES.md` defining editable-code rules for Claude & Gemini (literal string `id`s, inline value objects, standard core helpers, reduced-motion requirements, no indirection on editable properties).
- [ ] Add `npm run test:motion-core` and `npm run test:motion-workbench` scripts in `package.json`.

### Phase 1 — Unified Pure Motion Core (`services/motion/core/`)
- [ ] Build `services/motion/core/easing.ts`:
  - [ ] Analytical damped harmonic `spring({ mass, stiffness, damping, velocity })` with automatic settle-duration calculation.
  - [ ] Dual output: pure `sample(t) => number` (for Canvas2D/Anima/Fabula/3D) AND WAAPI `linear(...)` string compiler (for `LivingEngine`/DOM).
  - [ ] `cubicBezier(x1, y1, x2, y2)`, `steps(count, position)`, and seeded `irregular(steps, randomness, seed)`.
- [ ] Build `services/motion/core/stagger.ts` supporting `from` (`first` | `last` | `center` | `edges` | index), 2D `grid: [cols, rows]`, `axis: 'x' | 'y'`, `start`, and easing distribution.
- [ ] Build `services/motion/core/random.ts` with deterministic PRNG (`min`, `max`, `seed`, `round`, distribution curve) replacing ad-hoc scatter/hash math.
- [ ] Build `services/motion/core/safety.ts` unifying reduced-motion twin generation (`services/motionPref.ts`) and `< 3 Hz` strobe/photosensitivity checks (`services/living/runtime/validate.ts`).
- [ ] Write pure unit tests in `tests/motionCore.test.ts` verifying determinism, spring settle accuracy, WAAPI `linear()` fidelity, stagger grids, and strobe warnings.

### Phase 2 — Shared Visual Micro-Editors & Take Branching (`components/motion/widgets/`)
- [ ] Build `services/motion/workbench/takes.ts` + `components/motion/widgets/TakeSwitcherBar.tsx`:
  - [ ] `SAVED` baseline + auto-created `V1` on first edit + `+` fork new take + delete take + `REVERT`.
  - [ ] Tab-persistent storage (`sessionStorage`) surviving reload + `Shift+1`–`9` hot-swap shortcuts during live playback.
- [ ] Build `EaseEditorPopover.tsx` (draggable cubic-Bézier graph, spring mass/stiffness/damping sliders with live waveform, steps/irregular controls, and one-click `EASING_PRESETS` from `services/motion/council/motionKnowledge.ts`).
- [ ] Build `StaggerEditorPopover.tsx` (visual bar-chart delay histogram updating live as `from` / `grid` / `axis` / `ease` change).
- [ ] Build `RandomEditorPopover.tsx` (live bar distribution preview with `min` / `max` / `seed` / `round`).
- [ ] Build `InlineCurveTrack.tsx` (keyframe diamond row with inline SVG easing curve thumbnails between consecutive keys).
- [ ] Build `TransformGizmo3D.tsx` (on-stage 2D/2.5D/3D reticle for move, pivot/origin, scale, and perspective `rotateX`/`rotateY`/`rotateZ` + `z`).

### Phase 3 — Dev Visual-to-Code Workbench & Vite Plugin
- [ ] Build `services/motion/workbench/defineMotion.ts` & `registry.ts`:
  - [ ] Zero-overhead production passthrough (`import.meta.env.DEV` guard).
  - [ ] React hook `useMotionSpec(id, spec)` bridging directly to `motion/react` props (`initial`, `animate`, `exit`, `transition`) with instant re-trigger/scrub in dev.
- [ ] Build `services/motion/workbench/vitePlugin.ts` and register it in `vite.config.ts` (dev-only):
  - [ ] Compile-time source location tagging (`__file`, `__line`) or workspace literal-ID index for `defineMotion(...)` calls.
  - [ ] `POST /__plajah_motion/save` endpoint using TypeScript AST (`typescript` compiler API) to patch only modified property literals in place while preserving comments/formatting.
  - [ ] `GET /__plajah_motion/events` SSE endpoint watching *only* files containing registered motion IDs so external/AI-agent disk edits live-sync to the browser even with `hmr: false`.
- [ ] Build `tests/motionAstPatcher.test.ts` testing round-trip AST saves (nested objects, arrays/keyframes, helper calls `spring(...)`/`stagger(...)`, comments preservation, rejection of non-literal expressions).
- [ ] Build the docked browser overlay (`components/motion/workbench/`):
  - [ ] `MotionWorkbenchShell.tsx` (toggle via `Alt+Shift+M` or `?motionEditor=1`, isolated docked frame + floating mode).
  - [ ] `WorkbenchTree.tsx` (grouped by surface/ID with dirty indicators and mute/solo toggles).
  - [ ] `WorkbenchTimeline.tsx` (play/pause/restart/loop, `{ }` clamp range, draggable/resizable segment bars, time/frame counter, optional Motion Council BPM beat-grid overlay).
  - [ ] `WorkbenchInspector.tsx` (Target selector, `TransformGizmo3D` toggles, property rows with keyframe diamonds & color/ease/stagger/random popovers, live Reduced-Motion preview toggle, and deterministic `localAdvice` check from `services/motion/council/motionCouncilService.ts`).
- [ ] Pilot the Dev Workbench end-to-end on 2–3 real Plajah surfaces (e.g., `components/ArtistModeLanding.tsx`, `components/evite/EviteStage.tsx`, and one `LivingEngine` page in `living-lab.html`) including a real Agent → Browser Edit → Save → Agent Read roundtrip test.

### Phase 4 — Holistic Integration into Plajah Creative Studios
- [ ] **Anima (`components/Fabula/anima/` & `services/anima/`):**
  - [ ] Extend `InterpolationEase` in `services/anima/types.ts` and `services/anima/evaluator.ts` with unified `spring`, `steps`, and `irregular` eases from `services/motion/core/easing.ts`.
  - [ ] Drop `TakeSwitcherBar` (`SAVED` / `V1` / `V2` + `Shift+1..9`) into `AnimaStudio.tsx` for instant motion-feel A/B testing alongside cloud version history.
  - [ ] Embed `InlineCurveTrack` sparklines inside `AnimaTimeline.tsx` property rows and wire `EaseEditorPopover` / `StaggerEditorPopover` / `RandomEditorPopover`.
  - [ ] Upgrade `AnimaStage.tsx` handles with `TransformGizmo3D` for 2.5D perspective multiplane layers (`z`, `rotateX`, `rotateY`, pivot).
  - [ ] Allow `services/anima/codeAnimation.ts` scripts to declare `defineMotion(...)` / tweakable parameters inspectable in the timeline/inspector.
- [ ] **Living Runtime & Tela (`services/living/runtime/` & `components/tela/TelaBehaviorsPanel.tsx`):**
  - [ ] Compile `spring`, `steps`, and `irregular` specs to WAAPI `linear(...)` in `services/living/runtime/anim.ts` (keeping compositor-only + reduced-motion twin compliance).
  - [ ] Add `TakeSwitcherBar`, `EaseEditorPopover`, `StaggerEditorPopover` (for `{ group: '...' }` / prefix targets), and `RandomEditorPopover` (replacing raw `seed` input) in `TelaBehaviorsPanel.tsx`.
  - [ ] Wire `TransformGizmo3D` onto `TelaLivePreview.tsx` / Tela canvas so authors drag live offsets/pivots directly instead of typing `x`/`y`/`rotate`.
- [ ] **Fabula CG & Titles (`services/fabula/cg/` & `services/fabula/titleAnimators.ts`):**
  - [ ] Unify `CgEase` (`cgTypes.ts`, `cgEvaluate.ts`) onto `services/motion/core/easing.ts` (adding analytical `spring`, `steps`, `irregular` with offline MP4 export parity).
  - [ ] Upgrade `titleAnimators.ts` scalar `stagger` to `services/motion/core/stagger.ts` (center-out, edges-in, eased stagger curves) + wire `StaggerEditorPopover` & `TakeSwitcherBar` into the CG/Title editor.
- [ ] **Lorea & Evite (`services/lorea/pageTransitions.ts`, `services/evite/motionRecipes.ts`):**
  - [ ] Replace duplicated ad-hoc spring steppers with `services/motion/core/easing.ts` spring math and expose key recipe parameters via `defineMotion(...)` for live tuning.

### Phase 5 — Framework-Agnostic FLIP Auto-Layout & Declarative `onScroll`
- [ ] Build `services/motion/core/layout.ts` (`createLayout`):
  - [ ] First/Last measurement across arbitrary DOM class, Flex, Grid, and reparenting transitions.
  - [ ] Child inverse-scale compensation, enter/leave choreography, interruption handoff, and `defineMotion` registration so layout parameters (card/grid sizing, stagger, ease, fadeDelay) are visually tunable in the Workbench.
- [ ] Build `services/motion/core/scroll.ts` (`createScrollLink`):
  - [ ] Declarative `enter` / `leave` / `sync` / `scrub` thresholds with container-aware progress (`0..1`).
  - [ ] Connect directly to `LivingEngine`'s existing `easing: 'var:<name>'` WAAPI scrubbing (`services/living/runtime/engine.ts`), `services/anima/comicMotion.ts` 2.5D scroll panels, and `components/tela/telaMotion.tsx`.
  - [ ] Wire `ScrollThresholdOverlay.tsx` into the Workbench so scroll trigger lines and scrub state are visible live on the page.

### Phase 6 — 3D / Playkit Bridge & Production Hardening
- [ ] Add an optional `defineMotion` numeric/vector track adapter for Three.js / `playkit` camera beats, shader uniforms (`components/plajahPixels/`), and HUD overlays (read-only/dev-tweakable without pulling Three.js into core).
- [ ] Add automated production build verification asserting 0 KB of `workbench/` code leaks into `dist/` bundles.
- [ ] Verify reduced-motion mode, `< 3 Hz` photosensitivity warnings, keyboard-only navigation, and zero watcher handle regression under `vite.config.ts`.

---

## 5. Open Design Decisions to Confirm Before Phase 1

1. **Primary first pilot surface:** Start the Phase 3 visual-to-code pilot on **App UI (`motion/react` + `ArtistModeLanding` / `EviteStage`)**, **`LivingEngine` (`living-lab.html`)**, or **`AnimaStudio` (`codeAnimation.ts`)** first?
2. **Saved source location for studio JSON vs. code:** Dev Workbench saves directly to `.ts`/`.tsx` source via AST; inside user-facing studios (`AnimaStudio`, `TelaBehaviorsPanel`, `Fabula CG`), the same `TakeSwitcherBar` & widgets commit to the existing document reducers (`SET_LIVING_PAGE`, `AnimaAction`, `CgGraphic`). Confirm if `codeAnimation.ts` in Anima should also support local AST/code-buffer writeback for creators.
3. **Keyboard shortcut & URL opt-in:** Default dev trigger `Alt+Shift+M` (plus `?motionEditor=1`) so it never collides with Anima (`V`/`B`/`P`/`F`), Fabula NLE, or browser shortcuts.

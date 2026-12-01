# Car pipeline: reference art to a drivable, trainable car

Every car in Apex Elohim goes through the same steps. Each step writes its numbers into the car's `spec.json` and one line into
`games/apex/car/_training/runs.jsonl`, so the next car starts from measured priors instead of guesses.
First car through it: Kestrel Sovereign GT-R (`games/apex/car/sovereign/`).

## Rule zero (Kenne, 2026-11-16): never reference the texture atlas picture
Do not open or use the scan's baked texture atlas image (a jumbled collage of car fragments) as a reference; it misleads about where
windows, lamps and intakes are. Take positions from the video frames (`views/frame*.png`), the design sheet, and ray casts of the scan geometry.
The scan body itself is the shell: a lofted body built only from the silhouette profile and width rows (`src/sovbody.ts`, spec `body: "modelled"`)
was tried and rejected, it came out as a different car (side silhouette 80%, wrong hood / greenhouse proportions). The mesh surgery in
`scanparts.ts` (planar cuts, gaps, liners) works on the scan once the cut planes are measured from it, so the panels, glass, grille and intakes
are real pieces on the scan body.

## Rules that came out of the first car
- The generated mesh is only the **shell**. Paint, glass, wheels, brakes, suspension, engine, exhaust, lamps and trim are real parts
  built from the spec. Never keep the baked image as paint: it carries studio reflections and smears and reads as a decal.
- Paint is one solid clearcoat colour. The baked texture is only read to find things (glass, old wheel spokes).
- Measure positions from the scan itself (its own wheels, its own surfaces). Do not reuse numbers from a stand-in car: the first
  wheel placement was 16 cm (front) and 34 cm (rear) off because it came from the stand-in.
- Place anything that sits on the body (lamps) by ray cast against the scan surface, not by typed coordinates.
- Never leave floating hardware: check every added part from the side, front and rear before calling a step done.
- Score against the reference from several angles and report each number; do not average a good view into a bad one.
  Gate is 95% silhouette on side, front, rear and top. The Sovereign is at 79.1% side (single-image mesh), so it is not at the gate.

## Cloud bake-off (2026-12-01): the default route for a new shell

No hand modelling. The quality comes from exact views and from letting the best engines compete:

1. **Exact views from the turntable video, not evenly spaced frames.** Scan every 3rd frame, cut each out at low res,
   and read the outline: the sides are where the car is longest, the ends where it is shortest and mirror-symmetric
   (0.98), the rear is the end with the red tail lights. Sovereign (`Kestrel_Sovereign_GT-R_turntable*.mp4`, 360 frames):
   front 351, left side 273 (nose right), back 192, right side 117 (nose left), front three-quarters 312 and 78.
   Frame 39 is a generation glitch (ghosted car) — never use it. Cut-outs at 1024² in `views/tt/<tag>_f<frame>.png`.
2. **Bake-off on fal** (Game Studio job `props.vehicleViews`, or
   `npx tsx scripts/gamestudio/vehicleBakeoff.ts --views <car>/views/tt --out <car>/bakeoff --tag r1 --cap 5`):
   Hunyuan3D v3.1 Pro (6 views, 800k faces, PBR), Tripo H3.1 multiview (detailed, PBR), Rodin Gen-2 (5 views,
   500k triangles, PBR), TRELLIS multi (6 views, cheap baseline). Endpoints and fields: `services/genCloud/fal3d.ts`.
   It refuses to send anything when the estimate is over the cap; every run is logged in `bakeoff/spend.jsonl`.
3. **Score every result with the same tool**, against the exact views and the design's dimensions:
   `python -I games/apex/car/score_shell.py games/apex/car/<car> <glb> --views views/tt --dims 4.78,1.98,1.37`.
   Gate: every view and the proportions score ≥ 95. fal GLBs carry a C2PA content-credentials chunk; the scorer
   skips it in memory and the file keeps it.
4. Keep the best, then the usual steps below (orient, measure, spec, build, review).


## Steps
1. **Intake.** Put the turntable video frames in `views/` (`frame0..7.png`). Cut the car out of each (`cutouts.py`, rembg) to `cut0..7.png`.
2. **Profile fit.** `fit_profile.py` reads the side cut-outs and writes `fit.json` (roofline, ride height, wheel columns, front/rear widths).
3. **Mesh.** `gen_hunyuan.mjs [frame]` calls the local Tela 3D runtime (Hunyuan3D-2mini, port 51124) for one frame. `orient.py` rotates it
   (nose +Z, ground at y = 0, 4.78 m) to `sov_base.glb`; the painted copy goes to `public/games/apex/car/`.
   Single-image meshes are guessed on the far side. Prefer a multi-view mesh when one is available.

   **Multi-view shell (2026-12-01):** Tela 3D now has `hunyuan_mv` (Hunyuan3D-2mv turbo, weights via
   `engines/tela-3d/fetch_weights.py hunyuan_mv`, route `POST /tela3d/multiview-to-mesh`). From cleaned frames:
   `"D:\Plajah Runtime	ela3d-py\Scripts\python.exe" -u games/apex/car/run_tela_shell.py --car sovereign --views left=3,back=4,right=6 --tag a`
   (defaults: 10 steps, octree 380, 150k faces; it refuses to overwrite a try). Hunyuan's view order is front, then the
   camera turned 90° clockwise round the object (left), back, 270° (right); when unsure which side is which, generate both
   mappings and let the score decide. Score any shell, old or new, with the same tool:
   `python -I games/apex/car/score_shell.py games/apex/car/sovereign <shell.glb> 3,4,6` (best-yaw silhouette IoU per frame;
   numbers from car.html's carScore() are a different measure and not comparable).

   **Which Plajah workflow:** the shape generator is **Tela 3D**, also used by Argilla's generated-geometry route
   (`services/tela/tela3dService.ts`, `services/argilla/understand/`). The desktop starts it through
   `TELA3D_ENSURE`; the dev server starts it with `POST /api/local-ai/tela3d/ensure` (`routes/localAi.ts`).
   A failed health request does not prove the engine is missing: `connect EACCES` means the caller cannot
   access that local socket. Do not substitute Argilla's procedural car block-outs or the old asset-sheet
   meshes for the measured shell-and-parts assembly described here.

   For a file-based job without the HTTP service, use the installed Tela Python:
   `"D:\Plajah Runtime\tela3d-py\Scripts\python.exe" -u games/apex/car/run_tela_shell.py --car corsair --frame 0`.
   This imports the existing `engines/tela-3d/tela3d_runtime.py` and calls its own `cut_out` and `image_to_mesh`
   functions. It uses the Sovereign settings (Hunyuan-mini, 380 octree, 5 steps, 60k faces, 0.92 foreground),
   existing offline weights, and the engine's temperature guard. `--check` reports installed backend and GPU
   readiness. The runner refuses to overwrite a shell and records the engine's metrics. Generation is only
   the shell step; orientation, each car's own measurements, panel surgery and visual review still follow.

4. **Measure the scan.** Open `car.html?scan=1&nodisc=1` (shows the baked wheels without the replacements). From the side view read the baked
   wheel centres and the px/metre (car length / pixels), and write `wheels` into `spec.json`.
5. **Spec.** `spec.json` holds: `glb`, `paint`, `wheels` (z, x, scale, discard radius), `panels` (door/hood/trunk boxes, hinge, axis, open angle),
   `engine`, `exhaust`. Coordinates are the car frame: x across (+left), y up from the ground, z along (+nose), metres, origin centred.
6. **Build (src/scancar.ts, `loadScanCar(spec)`).**
   - Shell is split into fixed body + panels: a triangle belongs to a panel when all three vertices are inside its box. Panels pivot on their hinge.
   - Shader: solid paint, seams where the surface crosses a panel box, black bumpers / skirts / arch lips, honeycomb grille and intakes, glass
     (tinted, keeps the baked pattern), black roof, back faces dark.
   - Parts: wheels (10 split-Y spokes, drilled discs, calipers), suspension (arms, coil springs, dampers, anti-roll bars, driveshaft), engine bay
     and V8, quad exhaust, diffuser, splitter, headlight and taillight assemblies (ray cast onto the surface).
   - Smooth normals by shared position (the generated mesh is lumpy and flat normals make the clearcoat blotchy).
7. **Review.** `car.html?scan=1` has views, door/hood/trunk toggles, `?nodisc=1`, and `carScore()` for silhouette scoring.
8. **Log the run** (see below).

## Game-ready step (2026-12-01): the bake-off winner into the game

`"D:\Plajah Runtime\tela3d-py\Scripts\python.exe" -I games/apex/car/game_ready.py games/apex/car/<car> <winner.glb> public/games/apex/car/<car>_hy --paint <spec paint hex>`
writes `lod0/1/2.glb` (150k / 40k / 12k triangles, position + normal + uv only), `base|nrm|mr_{2048,1024}.jpg` with
KTX2 twins, `wheels.json` and `report.json`. Then in `spec.json`: `"textured": {"dir", "lods": [[0,"lod0"],[14,"lod1"],[45,"lod2"]], "roughnessScale"}`
and the measured `wheels` (the old shell's wheels move to `wheelsScan`, used by `?scanshell=1` and by opponents, which still build the old shell).
`scancar.ts` `loadTexturedScanCar()` builds the body from the LODs with one shared MeshStandardMaterial (no onBeforeCompile:
WebGL and WebGPU alike); lean tiers skip lod0 and load the 1024 maps.

Lessons from the Sovereign:
- **fal GLBs carry a C2PA chunk** (content credentials). trimesh refuses unknown chunks: read only JSON + BIN (`score_shell.load_mesh`, `game_ready.glb_parts`). The downloaded files keep it.
- **Apply the node transform.** Hunyuan's node rotates +90° about X (z-up to y-up); raw accessor positions are sideways.
- **Decimate on merged positions.** UV seams split vertices and quadric collapse treats them as boundaries (it stopped at 166k).
  Merge by position, carry the seams in per-corner UVs, and give pymeshlab an OBJ + MTL (its constructor cannot set the
  per-face texture index the texture-aware collapse needs).
- **Wheels: circle fit for z, rim dish for radius.** The lowest points include splitter and diffuser (rear axle 9 cm off);
  a free circle fit grows into the arch (r 0.45 cut 220k faces). Sovereign: front z 1.455 r 0.345, rear z -1.355 r 0.365, sides agree to 1 cm.
  The old spec (1.37 / -1.59) was measured on the old, 13 % too wide shell.
- **KTX2 cannot flip on upload:** every map keeps `flipY = false` and the v flip is in the texture transform (repeat y -1, offset 1).
- **De-lit paint comes out dark** (red channel 2.2x under the design paint in linear light): `--paint` gains the paint pixels
  toward the spec colour. **Generated roughness runs too smooth** (paint 0.11): `roughnessScale` 2.2.

### Paint, panels and wheels (same day, step 5 of game_ready.py)
With `--paint`, every LOD is split into named primitives: `paint` / `trim` for the body and `<panel>_paint` / `<panel>_trim`
for each opening panel in `spec.json` `textured.panels` (door: side, z and y range, belt and A-pillar line; hood and trunk: a
box and a minimum upward normal). `paint_{2048,1024}` holds the base map's light and shade in grey (0.5 = design paint).
`--split-only` redoes just this step from the unsplit LODs kept in `<car>/_lods/` (not in public/, not committed).
The game gives paint a clearcoat MeshPhysicalMaterial (`paint.set` recolours it, finish and flake change roughness,
clearcoat and metalness), trim keeps the base/normal/metal-roughness maps. Panels hang on hinge pivots from the spec; the
cabin and driver, engine and boot are built only while their panel is open. Lean driving tiers fold panels into the body.
- **Paint is hue 20-34° on this texture, red lamps 0-12°:** the paint band is 14-46°, saturation over 0.25 (shadowed paint).
  A wider band turned the tail lamps blue with the paint.
- **Pale rear haunches:** the generated maps make paint a mirror metal, and a full clearcoat reflected the bright sky white
  at grazing angles in the driving scene. Paint is metalness 0.36 with clearcoat 0.3 (roughness 0.1).
- **The panel cut follows the region, not a shut line** (the generated texture has none). `cut_panels()` splits the faces
  along every straight edge of each region (box faces; door z/y/x limits and the A-pillar line) before assigning them, so
  the edges come out straight (+7.3k faces at lod0).
- **Shadowed paint:** paint low on the rear arches is under the brightness cut; the mask grows into darker same-hue
  texels that touch it (`binary_propagation`), so those slivers recolour too.
- **Open-panel insides:** paint and trim draw front faces only; a dark lining material draws the back faces (door cards,
  hood and boot liners), sharing the geometry so dents carry over. Viewer only: lean tiers have no panels or lining.
- Wheels: `wheels.style: "forged-dark"`, the design sheet's gloss-black split ten-spoke with gold calipers.

## Making the tools learn
- `car/_training/runs.jsonl`: one JSON line per build or correction, appended by hand or by `car/log_run.py`:
  `{ "car", "step", "date", "predicted": {...}, "measured": {...}, "score": {...}, "note": "what was wrong and the rule it produced" }`.
- Wheel positions, panel boxes and lamp positions are logged as fractions of overall length / width / height as well as metres, so the
  next car's first guess is `length * fraction`, then measured and corrected.
- When a correction repeats across two cars it graduates to a rule in this file and to a default in the spec generator.
- Corrections to date: wheel z measured from the scan (front 0.287 L, rear -0.333 L); hood box must stay inside the fender line or
  one-sided scan sheets show as black fins; exhaust tips sit flush in the bumper, diffuser tucked under; lamp parts ray-cast to the surface.

## Cinematic target
The game should reach the graphic fidelity of the stills and videos in the racer folder (aerial coastal turn, trackside telephoto with the
REPLAY tag and timing tower, kerb-level sparks, aerial dune highway). The replay system (`src/replay.ts`) records the drive and a camera
director cuts aerial / trackside telephoto / kerb / chase / nose / wheel shots with TV overlays. Fidelity work still open: sparks and tyre
smoke, depth of field and motion blur in replay, reflections and wet surfaces, night lights, crowd and trackside props.

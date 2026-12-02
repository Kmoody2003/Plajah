# Apex physics baseline (step 1), 2026-12-01

These are measurements of today's car physics (`games/apex/src/physics.ts`, `stepCarPhysics`) taken before anything changes. Every one of the 81 garage cars drove the same standard tests:

- **Setup:** headless, on a flat endless asphalt pad, at a fixed 60 Hz step, with stock specs (`stockSpec`).
- **Harness:** [`games/apex/tools/physicsBaseline.ts`](../../games/apex/tools/physicsBaseline.ts).
- **Raw numbers:** every car, every test, in [`physics-baseline.json`](physics-baseline.json).

Run it again with:

```
npx tsx games/apex/tools/physicsBaseline.ts            # all cars, ~5 s
npx tsx games/apex/tools/physicsBaseline.ts --cars kestrel,aurelia --hz 120 --out <dir>
```

The new model gets judged against these numbers ("before") and against the real-world bands below ("target").

## Headline findings

1. **The car cannot slide.** Every car shows a sideslip angle of 0.0° in every test: steady corners, lift-off, flooring it mid-corner, and the handbrake. Each step rebuilds the velocity along the car's new heading, and lateral speed only comes from collisions. "Drifting" is a flag that drives smoke and audio, not a motion. Without sideslip there is no slip angle, no tyre curve and no oversteer, so this is the single change everything else depends on.
2. **Yaw is scripted, not produced by forces.**
   - Turn rate is kinematic (`v / wheelbase × tan(steer)`), clamped by a grip ceiling.
   - Step-steer response settles in 0.15–0.25 s with ~0% overshoot on every car. Real cars take about 0.25–0.45 s and overshoot a little, and that difference between cars is much of their "feel".
   - Lift-off tuck-in is under 2% on every car. A real car rotates noticeably on lift.
   - RWD power-on adds a fixed +11% yaw multiplier (`rwdPowerOversteer`) on every RWD car, from a 390 hp classic to a 760 hp GT.
   - The handbrake adds a fixed 1.52× yaw multiplier (yaw +60–110%) but still no slide.
3. **Grip is about 30–60% too high, and it rises with speed on every car.**

   | Car | Lateral g at 100 km/h | Real-world (ballpark) |
   |---|---|---|
   | Kestrel Sovereign (road GT) | 1.41 | 1.05–1.15 |
   | Aurelia Zephyr | 1.68 | — |
   | Compact hatchback | 1.10 | 0.80–0.85 |
   | 3.8 t e-cargo van | 0.96 | about 0.7 |

   Lateral g climbs with speed on every car, including a van with almost no aero, because `aeroLoadFactor` is applied as grip, not as load. Grip comes from one number (`corneringGrip`) times an archetype, so 81 cars produce only 18 distinct cornering limits, and 30 cars share exactly 1.18 g.
4. **Braking is the same for everyone, and too strong.**
   - 100–0 km/h stops in 18–24 m with peak decelerations of 1.7–2.5 g, compared with 32–36 m for a real sports car and 40 m or more for trucks and vans.
   - A 3,850 kg delivery van stops in 24.0 m, a 1,480 kg GT in 22.3 m.
   - The brake force is capped at weight × grip × 1.58, so brake torque, tyres and load barely separate the cars.
5. **Straight-line numbers don't match the garage card or the spec.**
   - Every car tops out 25–50 km/h under its own `topSpeedMps`. The median shortfall is 33 km/h: the Kestrel reaches 253 against a spec of 293, and the Aurelia 262 against 310.
   - The 0–100 times shown in the garage (`ratings().zeroTo100`) are optimistic by a median of 1.3 s: the Kestrel claims 3.32 s and runs 4.07 s, the Helios claims 1.60 s and runs 3.23 s.
   - Everyday cars are far too slow: a 112 hp compact takes 18.4 s (real cars run about 11–12 s), and a 490 hp pickup takes 10.9 s (real ones run about 6 s). The power cap uses 82% of peak power at all speeds, and the traction cap is a flat weight × grip × 0.66, not a load-dependent tyre force.
6. **Shared hardware hides car identity.** All 79 generated cars use the Kestrel's gear ratios, final drive and steering lock. Suspension changes only per archetype. Springs and dampers move the body for looks: wheel loads come from a weight-transfer formula (scaled by 0.55), and the tyres never see them.
7. **Good news: the step rate is stable, and it's cheap.**
   - The same car at 30, 60, 120 and 240 Hz gives the same 0–100 (4.06–4.07 s), the same lateral g (1.414) and a 100–0 within 0.6 m.
   - One step costs about 2.4–3.1 µs, so even a 360 Hz tyre model with 50× the work would fit easily in a worker.

## Hero cars

All cars at 60 Hz with stock setup. Lateral g is the steady state at 100 km/h with full lock.

| Car | Drive | hp / kg | 0–100 (garage claim) | ¼ mile | Top vs spec km/h | 100–0 m (peak g) | Lateral g |
|---|---|---|---|---|---|---|---|
| Kestrel Sovereign GT-R | RWD | 760 / 1480 | 4.07 (3.32) | 11.55 s | 253 / 293 | 22.3 (1.90) | 1.41 |
| Aurelia Zephyr Apex | AWD | 820 / 1260 | 2.95 (2.32) | 10.38 s | 262 / 310 | 19.0 (2.33) | 1.68 |
| Halcyon Helios X1 | AWD EV | 1450 / 1410 | 3.23 (1.60) | 9.85 s | 304 / 340 | 21.1 (2.03) | 1.51 |
| Ironport Corsair RS | RWD | 640 / 1620 | 4.48 (4.29) | 12.40 s | 228 / 263 | 23.5 (1.77) | 1.30 |
| Apex TCR Spec-2 | FWD | 380 / 1210 | 4.62 (5.18) | 13.15 s | 194 / 231 | 22.2 (1.89) | 1.39 |
| Veloce Stratos WRC | AWD | 420 / 1190 | 4.22 (4.31) | 12.75 s | 197 / 235 | 23.2 (1.77) | 1.32 |
| Meridian Continental 67 | RWD | 390 / 1640 | 7.63 (7.14) | 15.82 s | 164 / 189 | 23.7 (1.71) | 1.12 |
| Meridian Kodiak 1500 | AWD | 490 / 2350 | 10.93 (7.41) | 17.85 s | 159 / 182 | 23.9 (1.69) | 1.13 |
| Nexis City (compact) | FWD | 112 / 1060 | 18.35 (15.66) | — | 130 / 182 | 23.4 (1.73) | 1.10 |
| Vectra eCargo (3.8 t) | RWD | 240 / 3850 | 36.22 (27.34) | — | 142 / 182 | 24.0 (1.67) | 0.96 |

## Fleet spread (81 cars)

| Measure | Min | Median | Max | Distinct values |
|---|---|---|---|---|
| 0–100 km/h, s | 2.95 | 9.93 | 39.67 | 78 |
| Top speed reached, km/h | 130 | 159 | 304 | 81 |
| Spec top speed, km/h | 182 | 182 | 340 | 22 |
| 100–0 km/h, m | 18.1 | 23.8 | 24.2 | 79 (within 6 m) |
| Lateral g, 60 km/h | 0.95 | 1.17 | 1.63 | 17 |
| Lateral g, 100 km/h | 0.96 | 1.18 | 1.76 | 18 |
| Lateral g, 150 km/h | 0.98 | 1.20 | 2.00 | 19 |
| Max sideslip in any test, ° | 0 | 0 | 0 | 1 |

## What the new model must show on this same track

This test track becomes the regression suite: each later step re-runs it, and these become its pass marks.

- **Sideslip exists.**
  - Steady cornering at the limit shows 2–6° (road tyres).
  - Lift-off at the limit raises yaw rate by 10–30%.
  - A RWD car with over about 500 hp, floored at 60 km/h mid-corner, goes past 10° (Simulation, assists off). With Arcade assists on, the same car stays under about 8° and is caught.
- **Grip in realistic bands, falling with load.**
  - Road cars: 0.85–1.15 g.
  - Track cars on semi-slicks: 1.2–1.4 g, plus real aero load at speed.
  - Trucks and vans: 0.7–0.85 g.
  - Arcade may add a grip multiplier, but it's a labelled assist and not part of the tyre.
- **Braking from tyres and load.** 100–0 should be 30–36 m for sports cars and 38–48 m for trucks and vans, with ABS as a controller on top of the tyre and not a cap.
- **The spec and the card are honest.** Measured top speed within 3% of `topSpeedMps`, and the garage 0–100 is the measured number from this harness, not a formula.
- **Cars feel different because their parts differ.** Per-car gearing, steering ratio, spring and damper rates, and tyre compound should spread lateral g and step-steer time (0.25–0.45 s) across the fleet, not collapse into 18 values.
- **The step rate stays stable.** The same results at 120–480 Hz within 1%, and under 50 µs per car step.

## Step 2: the tyre model (2026-12-01)

[`games/apex/src/vehicleDynamics.ts`](../../games/apex/src/vehicleDynamics.ts) is a force-based car:

- **Body:** a planar rigid body (mass, yaw inertia, CG height, weight distribution), integrated in fixed substeps of 1/360 s.
- **Tyres:** four of them, each with Magic Formula combined slip, load sensitivity, a 0.45 m relaxation length and wider rear rubber on RWD.
- **Wheels:** each spins on its own, integrated implicitly so locks and burnouts are stable.
- **Drivetrain:** a torque curve rescaled to the quoted power, a launch clutch, an auto gearbox with shift cut, a clutch LSD and a 40/60 AWD split.
- **Speed and drag:** gearing and drag are set so the car reaches its quoted top speed.
- **Load transfer:** through the CG and a front-biased roll-stiffness split.
- **Assists:** ABS, traction control (it watches each driven tyre's whole grip budget) and a steering-lock limit are controllers on top of the tyres. The handbrake declutches.
- **Shared code:** vertical motion, collisions and pitch/roll come from the arcade code (`stepChassisVertical`, split out of `physics.ts` with byte-identical arcade results).

How to drive it:

- In the game, add `?physics=sim` for the player car, and `&assists=off` to drive with no help. Arcade stays the default.
- On this test track, use `--model sim [--assists off]`. The results are in [`physics-sim.json`](physics-sim.json) and [`physics-sim-noassist.json`](physics-sim-noassist.json).

### Before and after, whole fleet

The range columns read min / median / max, with the number of distinct values in brackets.

| Measure | Arcade (before) | Sim, assists on | Sim, assists off | Target |
|---|---|---|---|---|
| Sideslip in a steady 100 km/h corner, ° | 0 / 0 / 0 (1) | 0.8 / 1.7 / 2.5 | 0.6 / 1.7 / 2.2 | 2–6 at the limit |
| Lateral g at 100 km/h | 0.96 / 1.18 / 1.76 (16) | 0.69 / 0.85 / 1.14 (20) | 0.57 / 0.76 / 1.07 (24) | road 0.85–1.15, trucks/vans 0.7–0.85 |
| 100–0 km/h, m | 18.1 / 23.8 / 24.2 | 27.0 / 38.1 / 46.0 | 33.1 / 45.0 / 55.8 (no ABS) | sports 30–36, trucks/vans 38–48 |
| Top speed as a share of spec, median (min) | 84% (72%) | 97% (95%) | 97% (95%) | within 3% |
| Lift-off yaw gain, median | +1% | +16% | +18% | +10–30% |
| RWD over 500 hp floored mid-corner, sideslip ° | 0 | 1.3–4.1 (caught) | 5–74 (8 of 8 spin at 150) | over 10 off, under 8 on |
| Step-steer time to 90% yaw rate, s | 0.15–0.25 | 0.22–0.30 | 0.12–0.17 | 0.25–0.45 |
| 30 / 60 / 120 / 240 Hz, Kestrel 0–100 · 100–0 · lateral g | identical | 4.50 / 4.48 / 4.48 / 4.35 s · 32.2–32.3 m · 1.01 | same | within 1% |
| Cost per step | 3 µs | 13–18 µs | 13–17 µs | under 50 µs |

On the "assists off" step-steer row: without the steering limit the same 30% input is a far bigger wheel angle, so it is quicker and saturates the front tyres.

### Hero cars, Simulation with assists on

| Car | 0–100 s | ¼ mile s | Top / spec km/h | 100–0 m | Lateral g at 100 | Step t90 s | Lift-off yaw | Power-on slip ° |
|---|---|---|---|---|---|---|---|---|
| Kestrel Sovereign GT-R | 4.48 | 11.72 | 281 / 293 | 32.3 | 1.01 | 0.23 | +12% | 4.1 |
| Aurelia Zephyr Apex | 2.62 | 9.95 | 300 / 310 | 28.3 | 1.13 | 0.23 | +16% | 2.0 |
| Halcyon Helios X1 | 2.67 | 9.23 | 327 / 340 | 30.2 | 1.08 | 0.23 | +16% | 3.0 |
| Ironport Corsair RS | 4.77 | 12.38 | 251 / 263 | 33.7 | 0.96 | 0.25 | +10% | 4.1 |
| Veloce Stratos WRC | 3.57 | 11.68 | 228 / 235 | 32.8 | 0.94 | 0.25 | +8% | 2.4 |
| Apex TCR Spec-2 | 5.52 | 13.45 | 222 / 231 | 33.1 | 1.01 | 0.25 | +5% | 0.9 |
| Meridian Continental 67 | 5.95 | 14.13 | 183 / 189 | 38.4 | 0.86 | 0.23 | +8% | 4.0 |
| Meridian Kodiak 1500 | 5.22 | 13.50 | 177 / 182 | 39.3 | 0.82 | 0.25 | +23% | 0.9 |
| Nexis City (compact) | 11.22 | 17.97 | 177 / 182 | 40.4 | 0.82 | 0.25 | +2% | 0.6 |
| Vectra eCargo (3.8 t) | 14.90 | 19.78 | 177 / 182 | 44.5 | 0.69 | 0.30 | +12% | 0.8 |

### Still open (for the next steps)

- **Assist layer:** done in step 3 (below).
- **Per-car identity.** Gearing, steering ratio, tyre compound, weight distribution and LSD come from class and drivetrain today, not from each car's own data. Step-steer times cluster at 0.22–0.30 s and lateral g gives only 20 distinct values.
- **Garage card honesty.** `ratings().zeroTo100` is still a formula. It should read the harness's measured number.
- **Suspension into the tyres.** Loads come from algebraic transfer with a 60 ms lag. The spring and damper solve still only moves the body for looks. Bumps, kerbs and jumps should change tyre load (step 4: the 4-corner suspension as a real model).
- **Other fixes.** Tyre temperature and wear, wet-road water depth per tyre (region.ts still scales `corneringGrip` for the whole car), and a measured skidpad radius test.

## Step 3: Arcade and Simulation on the same tyres (2026-12-01)

**Settings > Driving > Driving model** has three choices:

- **Classic:** the original handling. It is still the default until the new models have been driven.
- **Arcade:** the tyre model with help. All tyres get 12% more grip. A stability moment pulls the yaw rate toward what the steering asks for, loosely while you drift on purpose, and holds any slide under 34°. Automatic counter-steer (65%) steers into slides. ABS, traction control and the steering limit stay on.
- **Simulation:** the tyre as it is. It has stability control (STM), which brakes the outside front when the car over-rotates, the inside rear when it pushes wide, and trims power.

Four toggles sit underneath: ABS, Traction control, Stability control (Simulation only) and Steering (Assisted or Simulation, where Simulation means full lock with no counter-steer). They are saved in `apex.assist`. `?physics=classic|arcade|sim` overrides the choice for one session. `&assists=off` removes every aid.

On the test track, use `--model sim --preset arcade|simulation`. The results are in [`physics-arcade.json`](physics-arcade.json) and [`physics-simulation.json`](physics-simulation.json).

| Whole fleet (min / median / max) | Classic | Arcade | Simulation (STM on) | Simulation, no aids |
|---|---|---|---|---|
| Lateral g at 100 km/h | 0.96 / 1.18 / 1.76 | 0.81 / 0.98 / 1.31 | 0.69 / 0.85 / 1.14 | 0.57 / 0.76 / 1.07 |
| 100–0 km/h, m | 18.1 / 23.8 / 24.2 | 24.5 / 37.5 / 45.4 | 27.0 / 38.1 / 46.0 | 33.1 / 45.0 / 55.8 |
| Sideslip in a steady corner, ° | 0 | 1.0 / 3.3 / 5.0 | 0.8 / 1.6 / 2.5 | 0.6 / 1.7 / 2.2 |
| RWD over 500 hp floored mid-corner, ° | 0 | 0.9–3.6 | 1.3–4.2 | 5–74 |
| Handbrake pull for 1 s at 80 km/h, ° | 0 | 37–53, recovers | 32–64 | 68–90 |
| Steady-corner tests that spun | 0 | 0 | 0 | 8 |
| Cost per step | 2.4 µs | 17 µs | 20 µs | 17 µs |

Holding a drift, Kestrel, Arcade, traction control off: a handbrake flick at 80 km/h, then 75% throttle and half steer. It holds 10–40° for 3 s and straightens by itself on exit. The same inputs in Simulation with STM peak at 20°.

The AI, police and traffic cars still drive Classic: their controllers are tuned to it.

## Step 4: each car is itself, and the garage card is measured (2026-12-01)

Every garage car now carries a tyre-model identity (`CarSpec.dyn`, built in `garage/catalog.ts` `identityFor`). Classic handling never reads it, and the test track confirms Classic results are unchanged. The identity sets:

- **Tyre compound:**
  - eco: compacts, vans, commercial vehicles
  - touring: sedans, SUVs, classics
  - sport: GTs, muscle cars, EVs
  - semi-slick: track and touring race cars
  - all-terrain: rally cars, buggies, trucks

  Each compound has its own peak slip angle, falloff past the peak, relaxation length and load sensitivity.
- **Weight distribution:**
  - mid-engine track cars: 43–44% front
  - FWD cars: 60–62% front
  - EVs: under 50% front (battery in the floor)
  - big engines in heavy bodies add a little nose weight
- **Gearbox:**
  - 4-speed classic
  - close-ratio 6- and 7-speeds for touring, rally and track cars
  - 8-speed automatics for trucks, SUVs and vans
  - single-speed EVs
  - the Kestrel and Aurelia keep their own ratios and final drive
- **Steering lock and limited-slip strength:** an open diff for a compact, near-locked for a buggy or rally car.

Tuning and parts now act on the physics:

- The final-drive tune multiplies the tyre model's final drive.
- Downforce adds drag.
- The steering part scales the lock.
- Power and weight act directly.

Electric cars run on a motor model: full torque up to 30% of maximum rpm, then constant power, with no clutch. The Zephyr E-Motion's 0–100 went from 7.25 s to 3.05 s.

**The garage card is measured.** `ratings()` now reads `measurePerformance(spec)`: a real 0–100 run on the tyre model (Simulation assists) and the top speed where power meets drag. The Speed and Acceleration ratings follow from those two numbers. Measuring all 81 cars takes 0.76 s the first time, and each card is cached after that.

| Whole fleet (min / median / max, distinct values) | Arcade | Simulation | No aids |
|---|---|---|---|
| Lateral g at 100 km/h | 0.79 / 0.97 / 1.37 (24) | 0.65 / 0.84 / 1.20 (23) | 0.53 / 0.79 / 1.00 (27) |
| 100–0 km/h, m | 24.0 / 37.3 / 45.3 (75) | 26.5 / 37.9 / 46.1 (72) | 32.9 / 45.2 / 55.9 (75) |
| 0–100 km/h, s | 2.53 / 6.17 / 15.53 | 2.70 / 6.35 / 15.60 | 2.97 / 7.13 / 15.83 |
| Top speed as a share of spec | 96–104%, median 97.5% | same | same |
| Step-steer overshoot, % | 0–10 | 0–22 (eco tyres most) | 25–78 |
| Steady-corner tests that spun | 0 | 0 | 10 |
| Cost per step | 13 µs | 18 µs | 24 µs |

Lateral g still clusters (23–27 values), because cornering grip comes from `corneringGrip`, which is set per archetype. Giving each car its own tyre width and grip number from its real data is the next step for identity. Step-steer times sit within the test's 1/60 s frame resolution (0.18–0.27 s), so the harness needs a finer clock to separate cars there.

## Step 5: tyre widths, a garage card per driving model, a finer clock (2026-12-01)

**Tyre widths from each car's own data** (`tyreWidths` in `garage/catalog.ts`):

- **Front width:** grows with weight and power. A 1,060 kg / 112 hp compact rides on 190 mm, a 2,350 kg pickup on 295 mm, and the Kestrel on 275 mm front and 315 mm rear.
- **Wider rears:** rear-drive cars with a lot of power per tonne run a wider rear, and AWD cars a little wider.
- **Dual rears:** commercial vehicles over 3.5 t run dual rear wheels.
- **How width becomes grip:** each axle's nominal load follows its width (16 N per mm), and load sensitivity does the rest. A heavy car on narrow tyres loses grip, and a light car on wide tyres keeps it. A staggered rear also adds up to 10% rear grip.

**The garage card is measured on the driving model you picked** (`measurePerformance(spec, model)`, with `currentDriveModel()` reading Settings or `?physics=`):

- Classic is measured by driving the Classic step flat out.
- Arcade and Simulation are measured on the tyre model with that preset's aids.
- The card adds a "Measured on: Classic / Arcade / Simulation handling" row.

On Classic, the card now matches what you drive exactly: the Kestrel shows 4.07 s and 253 km/h, the same as this test track. Measuring every Classic card takes about 1 s the first time.

**Test-track clock:** step-steer time to 90% is interpolated between frames, so cars are no longer lumped into 1/60 s bins. Classic's handling results are unchanged: only its card numbers (`claimed0100`) moved, and they now equal the measured times.

| Whole fleet (min / median / max, distinct values) | Arcade | Simulation | No aids |
|---|---|---|---|
| Lateral g at 100 km/h | 0.65 / 0.95 / 1.43 (33) | 0.49 / 0.82 / 1.25 (35) | 0.40 / 0.76 / 1.05 (32) |
| 100–0 km/h, m | 23.2 / 37.4 / 53.0 (74) | 25.5 / 39.3 / 58.6 (77) | 30.7 / 47.3 / 70.6 (81) |
| Step steer, time to 90% yaw rate, s | 0.165 / 0.193 / 0.217 (34) | 0.178 / 0.216 / 0.247 (36) | 0.110 / 0.126 / 0.157 |
| Steady-corner tests that spun | 0 | 0 | 10 |

Selected cars in Simulation:

| Car | Lateral g | 100–0 m | Step t90 s |
|---|---|---|---|
| Kestrel | 1.04 | 31.4 | 0.212 |
| Aurelia | 1.22 | 25.6 | 0.244 |
| Corsair | 0.98 | 33.8 | 0.226 |
| Compact | 0.82 | 41.1 | 0.194 |
| Kodiak pickup | 0.75 | 42.2 | 0.190 |
| City bus and semi | 0.49 | 58 | — |

Heavy vehicles (4–6.4 t) corner at 0.49–0.54 g and stop in 51–59 m in Simulation, and at 0.65 g and 46–53 m in Arcade. Those are real bus and truck numbers.

Still open: suspension loads into the tyres (kerbs, bumps and jumps), tyre temperature and wear, water depth per tyre in the wet, and AI and traffic on the tyre model.

## Step 6: the suspension carries the tyres (2026-12-01)

Tyre loads no longer come from a formula with a 60 ms lag. In the tyre model, the sprung body (88% of the mass) heaves, pitches and rolls on four corners. Each corner has:

- the car's spring (wheel rate) and damper;
- an anti-roll bar per axle, sized so the front axle takes 60% of the roll stiffness (66% on FWD), so the car understeers at the limit;
- a bump stop at the end of its travel.

What each tyre carries:

- **Road input:** each wheel follows the ground under it through a 12 ms tyre and unsprung-mass lag, sampled from the game's terrain every frame.
- **Body motion:** acceleration and cornering pitch and roll the body through the CG height. The linkage carries part straight to the tyres: a roll centre at 30% of CG height and 25% anti-dive/squat.
- **Downforce** loads the body by its aero balance.
- **The load itself:** each tyre carries its corner's spring, damper and bar force, plus its unsprung weight and that direct share.

The body's pitch, roll and wheel compression drive what you see. Ride height, collisions and airborne detection are still the shared chassis step.

The test track gains road tests: a 4 cm sawtooth kerb under the left wheels at 100 km/h, a 6 cm bump under the outside wheels in an 80 km/h corner, and a 0.8 m crest 60 m long at 130 km/h (about 0.6 g up and down, so ideal tyre loads are 0.4–1.6× static).

| Whole fleet | Classic | Arcade | Simulation | No aids |
|---|---|---|---|---|
| Kerb: left-tyre load swing (max / min), fleet min and median | 1.02× and 1.03× | 1.6× and 2.9× | 1.6× and 2.9× | 1.6× and 2.9× |
| Crest: total tyre load, lowest to highest | 1.00–1.40× (aero only) | 0.39–1.52× | 0.39–1.52× | 0.39–1.52× |
| Mid-corner bump: largest slide it causes | 0° | 1.3° | 1.6° | 3.0° |
| Lateral g at 100 km/h | 0.96 / 1.18 / 1.76 | 0.66 / 0.95 / 1.47 (37) | 0.51 / 0.82 / 1.29 (34) | 0.41 / 0.78 / 1.07 |
| 100–0 km/h, m | 18.1 / 23.8 / 24.2 | 23.3 / 37.4 / 53.1 | 25.2 / 39.2 / 58.6 | 30.2 / 47.2 / 70.8 |
| Steady-corner tests that spun | 0 | 0 | 0 | 8 |
| Cost per step | 2.5 µs | 14 µs | 15 µs | 14 µs |

For example, the Kestrel's left tyres swing between 1.5 and 6.1 kN on the kerb. The stiff Aurelia briefly unloads them almost completely (a track car skipping over a kerb), while the semi swings only 12 to 19 kN. In the mid-corner bump, yaw swings 18–41% and the car recovers. The Kestrel now corners at 1.05 g, inside its 1.05–1.15 g band.

Still open:

- springs and dampers come from the shared "sport" set, so suspension feel differs by archetype, not yet by car;
- tyre temperature and wear;
- water depth per tyre in the wet;
- AI and traffic on the tyre model.

## Step 7: each car's own springs and dampers

Before this step, every car's suspension came from its kind's shared spring set (68 kN/m on the Sovereign, 54 kN/m on an SUV and so on). It did not follow the car's weight, so a 2.4 t SUV and a 1.2 t touring car sat on very different bounce frequencies for no reason. Now each car has its own ride (`DynIdentity.ride`, from `rideFor` in `garage/catalog.ts`):

- **Bounce frequency, front and rear.** For example, a classic cruiser rides at about 1.0 Hz, a GT at 1.8 Hz and a touring car at 2.4 Hz. The rear runs 4–25% higher so the car pitches less over bumps. Spring rates come from each corner's own sprung weight, so heavy cars get stiffer springs at the same frequency.
- **Damping ratio and bump/rebound split.** Soft and floaty is 0.23; track-tight is 0.58. Rebound is 1.3–1.7 times stronger than bump, so the wheel soaks up a kerb and the body settles back slowly.
- **Roll per g and the front's share of roll stiffness.** The anti-roll bars top the springs up to the target roll. If one axle's springs alone already exceed that axle's share, the total rises so the front/rear balance still holds. The balance decides understeer against oversteer, so it wins over the roll angle. Every car keeps at least a light front bar. Front-drive cars get at least 66% of roll stiffness at the front; powerful rear-drive cars get 3% more at the front.
- **Within a kind, how hard the car is built moves the numbers.** Performance index and power per tonne stiffen it, by −10% to +14%.
- **Garage parts still work.** Springs, dampers and bars scale from the stock values the identity recorded (`springRef`, `damperRef` and `arbRef`).
- **Classic handling is unchanged.** It never reads `dyn`.

| Car | Weight | Ride Hz F/R | Damping | Springs kN/m F/R | Actual roll °/g | Front roll share |
|---|---|---|---|---|---|---|
| Kestrel Sovereign | 1480 kg | 1.80 / 1.95 | 0.40 | 43 / 47 | 1.45 | 0.62 |
| Aurelia (track) | 1260 kg | 2.70 / 2.80 | 0.58 | 69 / 98 | 0.62 | 0.56 |
| Continental 67 | 1640 kg | 1.03 / 1.14 | 0.23 | 16 / 17 | 5.54 | 0.60 |
| Apex TCR (FWD) | 1210 kg | 2.36 / 2.48 | 0.51 | 74 / 48 | 1.12 | 0.66 |
| Overland 4x4 | 2410 kg | 1.21 / 1.35 | 0.29 | 34 / 35 | 4.57 | 0.62 |
| DuneRunner buggy | 1390 kg | 1.20 / 1.25 | 0.35 | 17 / 20 | 4.33 | 0.55 |
| Zephyr E-Motion | 1860 kg | 1.68 / 1.81 | 0.36 | 46 / 53 | 1.70 | 0.60 |

Fleet results, before → after (Simulation preset: min / median / max, with the number of distinct values in brackets):

| Test | Step 6 | Step 7 |
|---|---|---|
| Kerb load swing, max/min tyre load | 1.62 / 2.92 / 5781 (68) | 1.40 / 1.66 / 4.52 (46) |
| Mid-corner bump, yaw swing % | 8.2 / 18.0 / 32.4 | 5.6 / 7.9 / 24.5 |
| Crest, lightest load (share of static) | 0.39 / 0.52 / 0.71 | 0.24 / 0.39 / 0.67 |
| Lateral g at 100 km/h | 0.51 / 0.82 / 1.29 | 0.51 / 0.82 / 1.30 |
| Spins (Simulation / no assists) | 0 / 8 | 0 / 9 (Badlands XT added) |

- **No tyre leaves the road on the kerb any more.** Before, the stiff shared springs let the TCR and Aurelia fully unload a tyre; that is the 5,781 swing.
- **A soft car now floats more over a crest.** The Continental and the SUVs drop to about a quarter of their load, and a track car stays planted.
- **Bumps upset the car about half as much.**
- **Steady-state grip and step-steer time barely move.** Those are set by the tyres, as they should be. Where the suspension shows is in how each car rides kerbs, bumps and crests, and in its balance.

Still open:

- On most cars the springs alone carry the rear's roll share, so the garage anti-roll part mainly stiffens the front bar (more understeer). A separate rear-bar part would let the player push the balance the other way.
- Tyre temperature and wear.
- Water depth per tyre in the wet.
- AI and traffic on the tyre model.

## Step 8: AI drivers on the tyre model

Race rivals and the pursuit cars (police and the getaway car) now drive the model the player picked: Classic, Arcade or Simulation. The model is read when the grid forms or the chase starts, so a race is fair on every model.

- **The AI drives with aids on.** It uses the model's preset plus stability management and a driver's catch when the tail steps out (`aiAssists`). One step goes through `stepAiCar`.
- **The AI plans on measured numbers, not guessed ones.** `aiLimits` measures each car's peak cornering at 90 km/h and its full stop from 100 km/h on the tyre model, once per car before the lights. The AI then plans corners at 80% of that grip and braking at 80% of that stopping power. These match the test track within 2–5%:

  | Car | Cornering, AI / test track | Braking, AI / test track |
  |---|---|---|
  | Kestrel | 1.04 / 1.05 g | 1.28 / 1.32 g |
  | Continental | 0.86 / 0.86 g | 1.04 / 1.08 g |

- **On the tyre model the AI driver steers more firmly and brakes as soon as it is over its plan.** The car takes a beat to build slip, so the AI also looks 0.08 s further ahead.
- **Traffic is unchanged.** Traffic cars follow their lanes kinematically and never ran car physics.

New headless test: `games/apex/tools/aiRace.ts` runs 8 rivals for 2 laps of a 2.3 km test circuit (straights, sweeper, 90° corner, chicane, hairpin) on each model.

| Model | Finished | Slides past 25° | Barrier hits | Best laps (Aurelia … Continental) | Cost per car per frame |
|---|---|---|---|---|---|
| Classic | 8/8 | 0 | 0 | 50.6 … 67.7 s (unchanged) | 17 µs |
| Arcade | 8/8 | 0 | 0 | 51.3 … 65.7 s | 38 µs |
| Simulation | 8/8 | 0 | 0 | 54.2 … 69.9 s | 27 µs |

Simulation laps are about 6% slower than Classic, because the cars carry real grip limits. The order of the field stays the same. Before the tuning, Simulation rivals touched the chicane wall 7–11 times per race. Half of that was a bug: the braking measurement ended on its first step, so the AI fell back to a fixed 13 m/s² and over-braked heavy cars in its plans.

Still open:

- Tyre temperature and wear.
- Water depth per tyre in the wet.
- A rear anti-roll-bar part in the garage.
- Rivals don't yet adapt their pace to the wet on the tyre model. Their measured limits are taken on dry asphalt; the tyre model itself still lowers grip in the rain.

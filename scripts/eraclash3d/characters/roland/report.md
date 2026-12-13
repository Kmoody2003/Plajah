# Roland: Forge report

2026-12-13 08:35 · spec `scripts/eraclash3d/characters/roland/forge.json` · character `public/games/era-clash/3d/assets/characters/roland.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/roland/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 72.6% | **22 short** |
| Head (outline overlap, mean of views) | 85% | 73.0% | **12 short** |
| Every part (overlap with the art's own part) | 80% | weakest hakama 37.8% | **42 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 69.4% | 74.2% | 0.728 | 0.921 | 0.884 |
| side | 60.5% | 80.1% | 0.762 | 0.75 | 0.696 |
| back | 60.4% | 90.6% | 0.7 | 0.89 | 0.671 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| hakama | 37.8% | 46 / 30 / 27 | 3.4 | **42 short** |
| do | 39.3% | 35 / 19 / 45 | 5.4 | **41 short** |
| arms | 47.3% | 49 / 44 / 49 | 11.8 | **33 short** |
| feet | 53.0% | 54 / 54 / 20 | 4.7 | **27 short** |
| shins | 63.2% | 68 / 50 / 66 | 3.4 | **17 short** |
| head | 75.9% | 77 / 73 / 79 | 11.8 | **4 short** |

## Who the Forge built

- **Warrior / fighter** (100%, from spec context); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Western European, Late Middle Ages (1350–1500)** (100%, from spec context).
- longsword: longsword belongs to eu-late-medieval but the codex has no entry for it yet
- Worn: The sword hangs in its scabbard from a sword belt at the left hip, slung so the hilt sits forward of the hip and the chape trails behind.
- Anchored to 24 museum objects (materials recorded: wood 8, paper 5, steel 5, gold 3, leather 2, copper 2, silver 2, ray skin 1) and the Combat Atlas: Armizare (EUR-002), Kunst des Fechtens (EUR-003).

Images: `D:\Plajah Runtime\eraclash3d\forge\roland\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

# Chen: Forge report

2026-12-13 08:11 · spec `scripts/eraclash3d/characters/chen/forge.json` · character `public/games/era-clash/3d/assets/characters/chen.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/chen/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 71.8% | **23 short** |
| Head (outline overlap, mean of views) | 85% | 59.3% | **26 short** |
| Every part (overlap with the art's own part) | 80% | weakest feet 45.1% | **35 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 55.5% | 88.2% | 0.552 | 0.875 | 0.746 |
| side | 66.5% | 74.7% | 0.696 | 0.825 | 0.757 |
| back | 54.0% | 92.0% | 0.53 | 0.873 | 0.749 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| feet | 45.1% | 50 / 35 / ? | 5.7 | **35 short** |
| do | 46.0% | 49 / 35 / 48 | 6.0 | **34 short** |
| arms | 53.4% | 54 / 45 / 57 | 11.7 | **27 short** |
| shins | 61.7% | 68 / 48 / 67 | 8.2 | **18 short** |
| hakama | 67.4% | 64 / 66 / 71 | 6.9 | **13 short** |
| head | 82.0% | 81 / 81 / 84 | 6.0 | pass |

## Who the Forge built

- **Warrior / fighter** (0%, from ); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Fantasy village (Lexicon, Glossa Hollow), Invented; late-medieval European dress (1300–1500)** (0%, from ).
- Worn: Keys, purses and books hang from a girdle or belt at the hip, as medieval householders and scholars carried them.
- Anchored to 22 museum objects (materials recorded: gold 3, silver 3, silk 2, paper 2, wood 1, iron 1, copper 1, steel 1) and the Combat Atlas: .

Images: `D:\Plajah Runtime\eraclash3d\forge\chen\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

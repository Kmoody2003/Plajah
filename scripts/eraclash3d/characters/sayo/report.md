# Lady Sayo: Forge report

2026-12-13 18:42 · spec `scripts/eraclash3d/characters/sayo/forge.json` · character `public/games/era-clash/3d/assets/characters/sayo.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/sayo/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 46.4% | **49 short** |
| Head (outline overlap, mean of views) | 85% | 23.7% | **61 short** |
| Every part (overlap with the art's own part) | 80% | weakest feet 29.2% | **51 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 31.0% | 53.8% | 0.24 | 0.614 | 0.817 |
| side | 36.6% | 37.6% | 0.237 | 0.744 | 0.811 |
| back | 33.0% | 86.4% | 0.233 | 0.621 | 0.828 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| feet | 29.2% | 35 / 19 / ? | 5.0 | **51 short** |
| do | 33.5% | 39 / 14 / 33 | 2.7 | **47 short** |
| head | 39.6% | 47 / 34 / 38 | 17.5 | **40 short** |
| arms | 40.6% | 41 / 41 / 41 | 17.6 | **39 short** |
| obi | 44.1% | 39 / 43 / 50 | 3.3 | **36 short** |
| hakama | 60.6% | 72 / 35 / 57 | 2.7 | **19 short** |
| shins | 65.1% | 68 / 47 / 74 | 2.8 | **15 short** |

## Who the Forge built

- **Civilian** (100%, from spec context); bearing *at ease*; body searched within build 0.85–1–1.08, musculature 0.1–0.45–0.7, weight 0.1–0.3–0.6.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 9, gold 8, steel 7, leather 6, lacquer 5, wood 5, silk 5, copper 5) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\sayo\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

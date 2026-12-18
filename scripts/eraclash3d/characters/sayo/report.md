# Lady Sayo: Forge report

2026-12-18 02:29 · spec `scripts/eraclash3d/characters/sayo/forge.json` · character `public/games/era-clash/3d/assets/characters/sayo.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/sayo/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 82.3% | **13 short** |
| Head (outline overlap, mean of views) | 85% | 86.5% | pass |
| Every part (overlap with the art's own part) | 80% | weakest feet 36.6% | **43 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 84.5% | 82.9% | 0.853 | 0.969 | 0.893 |
| side | 83.5% | 73.0% | 0.881 | 0.942 | 0.812 |
| back | 86.2% | 83.6% | 0.862 | 0.977 | 0.892 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| feet | 36.6% | 47 / 23 / 24 | 5.7 | **43 short** |
| do | 40.8% | 48 / ? / 34 | 3.4 | **39 short** |
| obi | 50.2% | 44 / ? / 56 | 2.2 | **30 short** |
| arms | 52.7% | 58 / 10 / ? | 7.9 | **27 short** |
| hakama | 64.8% | 74 / 42 / 67 | 2.4 | **15 short** |
| shins | 74.3% | 76 / ? / 73 | 2.2 | **6 short** |
| head | 80.2% | 84 / 77 / 81 | 11.1 | pass |

## Who the Forge built

- **Civilian** (100%, from spec context); bearing *at ease*; body searched within build 0.85–1–1.08, musculature 0.1–0.45–0.7, weight 0.1–0.3–0.6.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 9, gold 8, steel 7, leather 6, lacquer 5, wood 5, silk 5, copper 5) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\sayo\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

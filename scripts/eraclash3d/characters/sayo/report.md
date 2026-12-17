# Lady Sayo: Forge report

2026-12-17 20:41 · spec `scripts/eraclash3d/characters/sayo/forge.json` · character `public/games/era-clash/3d/assets/characters/sayo.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/sayo/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 68.4% | **27 short** |
| Head (outline overlap, mean of views) | 85% | 84.7% | **0 short** |
| Every part (overlap with the art's own part) | 80% | weakest feet 36.4% | **44 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 83.0% | 45.5% | 0.836 | 0.955 | 0.878 |
| side | 79.2% | 37.2% | 0.859 | 0.903 | 0.77 |
| back | 83.7% | 82.0% | 0.845 | 0.963 | 0.872 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| feet | 36.4% | 47 / 27 / 22 | 6.1 | **44 short** |
| arms | 40.9% | 46 / 34 / ? | 8.7 | **39 short** |
| do | 45.2% | 55 / 47 / 32 | 4.8 | **35 short** |
| obi | 52.4% | ? / 19 / 56 | 5.5 | **28 short** |
| hakama | 55.6% | 55 / 35 / 66 | 3.2 | **24 short** |
| shins | 72.1% | 76 / 62 / 76 | 3.1 | **8 short** |
| head | 77.1% | 78 / 73 / 80 | 25.2 | **3 short** |

## Who the Forge built

- **Civilian** (100%, from spec context); bearing *at ease*; body searched within build 0.85–1–1.08, musculature 0.1–0.45–0.7, weight 0.1–0.3–0.6.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 9, gold 8, steel 7, leather 6, lacquer 5, wood 5, silk 5, copper 5) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\sayo\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

# Wako deckhand: Forge report

2026-12-13 09:04 · spec `scripts/eraclash3d/characters/wako-deckhand/forge.json` · character `public/games/era-clash/3d/assets/characters/wako_deckhand.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/wako-deckhand/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 63.4% | **32 short** |
| Head (outline overlap, mean of views) | 85% | 57.0% | **28 short** |
| Every part (overlap with the art's own part) | 80% | weakest staff 27.6% | **52 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 55.2% | 80.0% | 0.566 | 0.764 | 0.747 |
| side | 54.2% | 62.6% | 0.581 | 0.778 | 0.744 |
| back | 55.5% | 73.0% | 0.564 | 0.761 | 0.764 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| staff | 27.6% | 28 / – / – | 25.8 | **52 short** |
| arms | 43.4% | 45 / 38 / 46 | 9.8 | **37 short** |
| belt | 43.9% | 34 / 32 / 61 | 5.1 | **36 short** |
| boots | 45.0% | 43 / 56 / 21 | 6.9 | **35 short** |
| jerkin | 52.5% | 44 / 22 / 63 | 4.4 | **27 short** |
| skirt | 56.5% | 46 / 51 / 68 | 5.4 | **23 short** |
| legs | 57.9% | 59 / 48 / 63 | 6.1 | **22 short** |
| head | 59.7% | 72 / 50 / 58 | 14.5 | **20 short** |

## Who the Forge built

- **Warrior / fighter** (100%, from spec context); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 8, gold 8, steel 6, lacquer 5, silk 5, copper 5, leather 5, wood 4) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\wako-deckhand\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

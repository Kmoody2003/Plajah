# Wako swordsman: Forge report

2026-12-13 08:58 · spec `scripts/eraclash3d/characters/wako-ronin/forge.json` · character `public/games/era-clash/3d/assets/characters/wako_ronin.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/wako-ronin/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 63.7% | **31 short** |
| Head (outline overlap, mean of views) | 85% | 62.9% | **22 short** |
| Every part (overlap with the art's own part) | 80% | weakest sword 14.5% | **65 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 59.1% | 63.6% | 0.629 | 0.839 | 0.677 |
| side | 57.0% | 60.8% | 0.652 | 0.782 | 0.62 |
| back | 57.4% | 84.5% | 0.605 | 0.836 | 0.67 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| sword | 14.5% | ? / 14 / 16 | 34.9 | **65 short** |
| feet | 44.3% | 52 / 35 / ? | 36.1 | **36 short** |
| hakama | 52.0% | 37 / 56 / 57 | 5.0 | **28 short** |
| arms | 53.9% | 58 / 39 / 59 | 19.6 | **26 short** |
| do | 59.8% | 60 / 19 / 64 | 3.2 | **20 short** |
| head | 61.1% | 63 / 65 / 53 | 14.6 | **19 short** |
| obi | 67.4% | 58 / 55 / 82 | 5.0 | **13 short** |
| shins | 69.3% | 76 / 52 / 74 | 7.9 | **11 short** |

## Who the Forge built

- **Warrior / fighter** (100%, from spec context); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- **Uchigatana (katana)**, worn (the turnaround wears it): blade 0.7 m, sori 0.016 m, tsuka 0.25 m, saya 0.76 m, notare hamon. no flat-lay of the uchigatana.
- **Wakizashi**, implied (a companion of the uchigatana): blade 0.45 m, sori 0.011 m, tsuka 0.17 m, saya 0.52 m, notare hamon. no flat-lay of the wakizashi.
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 8, gold 8, steel 6, lacquer 5, silk 5, copper 5, leather 5, wood 4) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\wako-ronin\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

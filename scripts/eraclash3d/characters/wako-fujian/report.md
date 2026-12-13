# Fujianese pirate: Forge report

2026-12-13 09:22 · spec `scripts/eraclash3d/characters/wako-fujian/forge.json` · character `public/games/era-clash/3d/assets/characters/wako_fujian.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/wako-fujian/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 68.5% | **26 short** |
| Head (outline overlap, mean of views) | 85% | 64.9% | **20 short** |
| Every part (overlap with the art's own part) | 80% | weakest sword 27.6% | **52 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 59.4% | 80.2% | 0.641 | 0.822 | 0.657 |
| side | 59.5% | 60.8% | 0.663 | 0.798 | 0.649 |
| back | 58.5% | 92.7% | 0.643 | 0.817 | 0.655 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| sword | 27.6% | 31 / 25 / ? | 33.5 | **52 short** |
| hakama | 45.3% | 48 / 39 / 45 | 5.2 | **35 short** |
| feet | 49.0% | 55 / 45 / 13 | 7.0 | **31 short** |
| do | 53.6% | 54 / 43 / 57 | 5.7 | **26 short** |
| arms | 54.1% | 60 / 40 / 56 | 10.4 | **26 short** |
| head | 65.5% | 73 / 58 / 68 | 11.4 | **14 short** |
| shins | 67.5% | 65 / 68 / 69 | 7.7 | **13 short** |

## Who the Forge built

- **Warrior / fighter** (100%, from spec context); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- **Uchigatana (katana)**, worn (the turnaround wears it): blade 0.7 m, sori 0.016 m, tsuka 0.25 m, saya 0.76 m, notare hamon. no flat-lay of the uchigatana.
- **Wakizashi**, implied (a companion of the uchigatana): blade 0.45 m, sori 0.011 m, tsuka 0.17 m, saya 0.52 m, notare hamon. no flat-lay of the wakizashi.
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 8, gold 8, steel 6, lacquer 5, silk 5, copper 5, leather 5, wood 4) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\wako-fujian\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

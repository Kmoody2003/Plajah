# Wako veteran: Forge report

2026-12-13 09:56 · spec `scripts/eraclash3d/characters/wako-veteran/forge.json` · character `public/games/era-clash/3d/assets/characters/wako_veteran.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/wako-veteran/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 69.8% | **25 short** |
| Head (outline overlap, mean of views) | 85% | 58.0% | **27 short** |
| Every part (overlap with the art's own part) | 80% | weakest sword 28.4% | **52 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 61.8% | 81.8% | 0.585 | 0.848 | 0.809 |
| side | 56.0% | 66.1% | 0.57 | 0.832 | 0.753 |
| back | 62.0% | 91.1% | 0.586 | 0.843 | 0.82 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| sword | 28.4% | 13 / 18 / 52 | 21.0 | **52 short** |
| arms | 50.5% | 52 / 48 / 49 | 7.2 | **30 short** |
| obi | 52.8% | 62 / 39 / 51 | 5.3 | **27 short** |
| feet | 57.1% | 58 / 56 / ? | 10.1 | **23 short** |
| do | 58.1% | 58 / 47 / 61 | 8.7 | **22 short** |
| head | 63.2% | 65 / 60 / 65 | 11.5 | **17 short** |
| hakama | 65.0% | 67 / 60 / 66 | 4.5 | **15 short** |
| sode | 65.7% | 38 / 77 / 39 | 11.7 | **14 short** |
| shins | 74.0% | 79 / 63 / 77 | 6.0 | **6 short** |

## Who the Forge built

- **Warrior / fighter** (100%, from spec context); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Japanese (samurai), Sengoku to early Edo (1467–1615)** (100%, from spec context).
- **Uchigatana (katana)**, worn (the turnaround wears it): blade 0.7 m, sori 0.016 m, tsuka 0.25 m, saya 0.76 m, notare hamon. no flat-lay of the uchigatana.
- **Wakizashi**, implied (a companion of the uchigatana): blade 0.45 m, sori 0.011 m, tsuka 0.17 m, saya 0.52 m, notare hamon. no flat-lay of the wakizashi.
- Worn: Over armour the swords are thrust through the uwa-obi, an outer sash tied over the dō (tosei-gusoku); without armour, through the obi over the kosode.
- Anchored to 33 museum objects (materials recorded: iron 8, gold 8, steel 6, lacquer 5, silk 5, copper 5, leather 5, wood 4) and the Combat Atlas: Kendo (ASI-007), Judo (ASI-004), Sumo (ASI-006).

Images: `D:\Plajah Runtime\eraclash3d\forge\wako-veteran\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

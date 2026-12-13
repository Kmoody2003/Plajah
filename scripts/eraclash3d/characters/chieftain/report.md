# Invader Chieftain: Forge report

2026-12-13 09:24 · spec `scripts/eraclash3d/characters/chieftain/forge.json` · character `public/games/era-clash/3d/assets/characters/chieftain_v3.glb` · kit `D:/Plajah Runtime/eraclash3d/forge/chieftain/kit`

## Against the gates

| Gate | Target | Now | |
|---|---|---|---|
| Overall (shape and colour, every view) | 95% | 63.2% | **32 short** |
| Head (outline overlap, mean of views) | 85% | 38.8% | **46 short** |
| Every part (overlap with the art's own part) | 80% | weakest head 0.0% | **80 short** |

## By view

| View | Shape | Colour | Head IoU | Torso IoU | Legs IoU |
|---|---|---|---|---|---|
| front | 34.5% | 80.4% | 0.353 | 0.81 | 0.757 |
| side | 42.4% | 90.5% | 0.486 | 0.809 | 0.715 |
| back | 31.6% | 100.0% | 0.326 | 0.771 | 0.747 |

## By part (weakest first)

| Part | IoU | Front / side / back | Colour ΔE | Gate |
|---|---|---|---|---|
| head | 0.0% | ? / ? / – | 0.0 | **80 short** |
| do | 41.7% | 30 / 27 / 49 | 3.5 | **38 short** |
| arms | 41.9% | 44 / 40 / 41 | 10.3 | **38 short** |
| feet | 55.2% | 64 / 42 / 13 | 3.0 | **25 short** |
| hakama | 55.2% | 56 / 41 / 62 | 3.1 | **25 short** |
| shins | 73.5% | 73 / 77 / 72 | 3.3 | **7 short** |

## Who the Forge built

- **Warrior / fighter** (0%, from ); bearing *commanding*; body searched within build 1–1.06–1.18, musculature 0.62–0.8–0.96, weight 0.04–0.14–0.32.
- **Norse (Scandinavian), Viking Age (793–1066)** (74%, from raider-chieftain, axe).
- Worn: The round shield (linden boards, an iron boss) is carried on the left arm or slung on the back by its strap on the march.
- Anchored to 22 museum objects (materials recorded: steel 9, iron 4, silver 4, copper 4, gold 1, paper 1, leather 1, brass 1) and the Combat Atlas: .

Images: `D:\Plajah Runtime\eraclash3d\forge\chieftain\fidelity` (fidelity_<view>.png: art, model, overlay; delta_<view>.png: where colour is lost, green to red by ΔE, shape misses in red (art only) and blue (model only); parts_<view>.png: each art part tinted, the model's outlined).

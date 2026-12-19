# Great Lakes Cliff Raceway surface sets

Used by `games/apex/src/cliffSurfaces.ts` (terrain ground variant, race asphalt, barriers, portals, tunnel cover). `?cliffsurf=0` turns them off.

Each set is `<set>_diff` (albedo, sRGB), `<set>_nrm` (OpenGL normal), `<set>_arm` (R ambient occlusion, G roughness, B metal).
`.ktx2` = block-compressed with a full mip chain (diff/arm ETC1S, nrm UASTC + zstd), stored flipped to sample like the `.jpg` twin (the fallback).
The terrain shader reads two packed maps instead of the grass/dirt normal and ARM files (WebGPU allows 16 textures a shader stage):
`ground_nrm` = grass normal XY in RG, dirt normal XY in BA; `rock_nrma` = rock normal XY in RG, roughness in B, occlusion in A (PNG fallback, since JPG has no alpha).
Made by `D:/plajah-tmp/cliffsurf/tools/convert.py` with KTX-Software `ktx create` (2026-12-18).

| set | source | licence | sizes used |
|---|---|---|---|
| asphalt | Poly Haven "Asphalt Track" - https://polyhaven.com/a/asphalt_track | CC0 1.0 | diff 2048, nrm 1024, arm 1024 |
| grass | ambientCG "Grass004" - https://ambientcg.com/view?id=Grass004 | CC0 1.0 | diff 1024; normal in `ground_nrm` |
| dirt | Poly Haven "Forest Ground 04" - https://polyhaven.com/a/forest_ground_04 | CC0 1.0 | diff 1024; normal in `ground_nrm` |
| rock | Poly Haven "Cliff Side" - https://polyhaven.com/a/cliff_side | CC0 1.0 | diff 1024, nrm 1024, arm 512 (tunnel cover); terrain reads `rock_nrma` 1024 |
| concrete | Poly Haven "Concrete Wall 008" - https://polyhaven.com/a/concrete_wall_008 | CC0 1.0 | diff 1024, nrm 1024, arm 512 |

Poly Haven licence: https://polyhaven.com/license . ambientCG licence: https://docs.ambientcg.com/license/ . No attribution required; credited here anyway.

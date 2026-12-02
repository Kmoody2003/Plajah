---
name: plajah-character-rig-polish
description: >-
  Priority 2 character model, PBR material separation, skeleton rigging, and
  animation deformation polish workflow for Era Clash 3D (games/era-clash-3d),
  Vesselbound / Rift Realm (games/rift-realm), and Ravencrest (games/ravencrest).
  Use when upgrading Character Forge models, forge58 rigs, non-forge cast
  materials, armor/cloth/skin shading, weapon sockets, or extreme-pose
  deformation and mobile/iGPU character performance.
---

# Plajah Character Rig & Model Polish (Era Clash 3D & Vesselbound)

Elevate character models and rigs to current-gen fidelity **in place** by building
on Plajah's existing **Character Forge** (`docs/character-forge.md`,
`scripts/eraclash3d/forge.ts`), `forge58` 58-joint skeleton,
`playkit/character/forgeRig.ts`, `services/argilla/creature/wardrobe.ts`, and
`koshirae.ts`—keeping all working combat animations, timing, and gameplay code.

Always pair this skill with `plajah-lookdev-loop` and its
[gpu-budgets.md](../plajah-lookdev-loop/references/gpu-budgets.md).

## 1. Character Inspection Harnesses

Never judge a character purely from silhouette scores (`report.md`) or distant
gameplay views. Inspect every hero, ally, enemy, vessel, and boss in:
- **Era Clash 3D:** `games/era-clash-3d/forge.html`, `games/era-clash-3d/kit.html`,
  and live golden-hour + blue-hour Raid gameplay cameras (`games/era-clash-3d/src/main.ts`).
- **Vesselbound / Rift Realm:** `games/rift-realm/rig-viewer.html`,
  `games/rift-realm/creature-lab.html`, and live canopy/shrine gameplay cameras
  (`games/rift-realm/src/characters.ts`, `games/rift-realm/src/creatures.ts`).

Capture a **6-pose contact sheet** (front/3/4/back close-up at 1.5 m + gameplay
camera at 4–5 m) covering: `idle`, `run`, `attack_1/2/3`, `block`, `dodge`/`crouch`.

## 2. Gate 1 — PBR Material Separation (Highest Immediate Payoff)

A sculpted model still reads as clay or plastic if every surface shares one flat
roughness/metalness.

- **Never globally wipe PBR maps:** Catch and remove blanket matte overrides such
  as `games/era-clash-3d/src/main.ts` stripping `roughnessMap = null; roughness = 0.8; metalness = 0;`
  on non-forge character meshes. Instead, preserve or synthesize per-zone PBR bands:

| Surface Zone | Target Metalness | Target Roughness | Key Lookdev Cue |
|---|---|---|---|
| **Woven Cloth / Kosode / Robes** | `0.00` | `0.80–0.92` | Soft grazing sheen, crisp fold normal/AO, never shiny |
| **Worn Leather / Straps / Boots** | `0.00–0.05` | `0.45–0.65` | Subtle broad edge specular along creases |
| **Lacquered Armor (Urushi / Painted Plate)** | `0.08–0.22` | `0.22–0.38` | Sharp golden-hour rim glint; optional subtle clearcoat on hero |
| **Forged Steel / Blades / Cyber Plating** | `0.85–0.95` | `0.16–0.32` | Reflects sky/HDRI; hamon frost (`0.42`) vs. polished ji (`0.18`) |
| **Skin / Face** | `0.00` | `0.48–0.62` | Warm soft diffuse + subtle backlit/rim lift; zero waxy gloss |
| **Emissive Runes / Cyber Trim (Vesselbound)** | `0.10–0.40` | `0.20–0.35` | HDR emissive `1.4–2.5` so bloom halos cleanly without washing albedo |

- **Lighting readability:** Verify character silhouettes under **both** golden-hour
  sun and deep shade/night (add subtle hemisphere rim/SH9 GI response via
  `playkit/render/liveLighting.ts` so dark armor never crushes into a featureless blob).

## 3. Gate 2 — Rig Deformation, Sockets & Grounding

Check `playkit/character/forgeRig.ts`, `playkit/character/morphDrivers.ts`,
`playkit/character/springBones.ts`, `playkit/character/clothSim.ts`, and
`playkit/character/dqSkinning.ts`:

1. **Joint Volume & Twist Integrity:**
   - Verify `Left/Right ArmTwist` and `ForeArmTwist` distribute wrist/shoulder
     rotation cleanly (zero candy-wrapper wrist collapse during sword flourishes).
   - Check shoulder deltoid, elbow, hip, and knee bends in `attack`, `block`, and
     `crouch` poses; tune corrective `MorphDrivers` where joints pinch.
   - **Known repo guard (`forgeRig.ts`):** Do **not** blindly force `?dqs=1`
     (`enableDualQuaternionSkinning`) until its root-translation offset bug away
     from world origin is fixed and verified in live movement!
2. **Spring Bones & Cloth Collision:**
   - Verify every spring chain (`SayaPivot`, sageo cords, capes, hakama, hair)
     collides cleanly against `extras.capsules` with zero armor-through-cloth
     clipping during sprints, rolls, and high-velocity strikes.
   - Respect physical swing limits from the Heritage Codex (e.g., `7°` scabbard
     swing for uchigatana).
3. **Weapon Sockets & Hand Grips:**
   - Verify `hand_r_weapon` / `hand_l_weapon` sockets and `rig.grip('Right', ...)`
     align hilt-to-palm with zero floating handles or fingers piercing blades.
4. **Foot Plant & Grounding:**
   - Confirm soles meet `y = 0` accurately (no ankle sink or hovering) and pair
     every character with grounded shadows (CSM/shadow map on discrete, crisp
     contact shadow quad on iGPU/mobile).

## 4. Gate 3 — Roster Parity & Multi-Chip Character Budgets

- **Incremental Forge Graduation:** Upgrade the weakest legacy fused single-shell
  meshes (which tear/smear during wide combat motion) through `scripts/eraclash3d/forge.ts`
  one archetype at a time (`FORGE_SPEC=scripts/eraclash3d/characters/<id>/forge.json npx tsx scripts/eraclash3d/forge.ts`)
  while keeping existing clip bindings and gameplay AI untouched.
- **60 fps Mobile & iGPU Discipline (Qualcomm / MediaTek / Exynos / Intel Arc):**
  - Keep micro-trim, silk cords, and small stitches `castShadow = false` (matching
    `forgeRig.ts`).
  - Use 1K KTX2/packed ORM textures on web/mobile (`2K` on discrete/native-pc
    packages).
  - Cap per-character draw calls (`≤ 4–8` merged material buckets per hero,
    `≤ 2–4` per enemy/villager) and throttle distant spring/cloth physics updates
    beyond 18–25 m so crowd fights stay at 60 fps on mobile and 35–60 fps on
    Intel Arc.

## 5. Verification Checklist

Before closing any character/rig pass:
- [ ] 6-pose close-up + gameplay PNGs inspected in `forge.html` / `rig-viewer.html`
  AND live in-game lighting.
- [ ] Distinct roughness/metalness contrast verified between cloth, leather,
  armor/lacquer, metal weapons, and skin.
- [ ] Zero wrist candy-wrapper pinch, zero severe cloth/armor poke-through, clean
  weapon grip alignment, soles planted flush on ground.
- [ ] Character draw calls, `forgeRig.costMs` (`< 0.6 ms` per hero), and overall
  FPS meet [gpu-budgets.md](../plajah-lookdev-loop/references/gpu-budgets.md).

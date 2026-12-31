# Tutto — the Canvas & Creation Kith Kaiju

**Approved design: `tutto-concept-4.jpg`.** The turnaround and expression sheets are built from it.

- `tutto-concept-1..4.jpg` — first concepts (Magnific), generated from the canonical Reello/Chora
  reference sheets in `docs/kaiju-fidelity/reference_*`.
- `tutto-turnaround.jpg` — front, three-quarter, side and back, head to feet (for rigging / 3D).
- `tutto-expressions.jpg` — head turnaround plus smile, anger and surprise.

Design notes: friendly baby phoenix + dragon in the same designer-vinyl chibi build as Reello and
Chora. Red/magenta with warm gold; flame-feather frill; small phoenix wings; rounded plates on the
tail; black ribbed turtleneck with a small gold growth-chart badge; drawing tablet (palette icon)
and stylus. Default expression is a soft, happy smile. No nickname.

The procedural rig in `services/anima/plajahMascots.ts` is a placeholder that does not match this
design and is hidden from the Anima picker until it is redrawn.

## 3D model

`public/models/mascots/v2/tutto.glb`, next to `chora.glb` and `reello.glb`.

- Built in Magnific with Tripo H3.1 (detailed texture) from four straight views
  (`tutto-3d-source-views.jpg`: front, right, back, left) generated from concept 4.
- Optimised to match the other mascots: about 32k triangles, a 2048 px JPEG base-colour texture and
  Draco compression (0.66 MB, down from 57 MB). Scaled to 1.175 units tall with its feet on y = 0,
  centred, and facing +Z like `chora.glb`.
- Checks: `tutto-3d-four-sides.png` (back, sides, front) and `tutto-3d-vs-chora.png`.
- Not yet rigged: unlike Chora and Reello it has no skeleton or animation clips. It is a static,
  seated pose, so it needs rigging before it can dance or emote.

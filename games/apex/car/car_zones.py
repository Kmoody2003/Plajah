"""Material zones for a game-ready textured shell (car pipeline, after game_ready.py).

  python -I car_zones.py <car folder> [--preview <dir>]

The generated shell carries paint, glass, trim and lamps in one base-colour atlas, so every edge between them is only as sharp
as a 2048 texel (or, after game_ready's paint split, a whole triangle). Here each LOD is cut along smooth iso-lines into real
material zones, so the game draws every edge as geometry, crisp at any distance:

  paint   pure shader paint (no albedo): the copper-hue texels (split_paint's test)
  glass   the non-paint greenhouse (windscreen, side and rear windows; spec zones.glass box)
  tail    the non-paint or lamp-red texels in the lamp band on the tail (spec zones.tail box)
  head    the non-paint lamp band on the nose (spec zones.head box)
  chrome  the exhaust tip rings (zones.chrome.tips, mirrored in x) (zones.chrome.badges: bright emblem texels there are kept out of the paint and stay textured trim)
  trim    everything else (grille, intakes, diffuser, plate, carbon): keeps the base / normal / metal-rough maps

Zone fields are texel masks (blurred) sampled at the vertices, averaged over UV-seam twins, gated by position in the car frame
(x across, y up, z nose; never the atlas layout), lightly smoothed over the mesh and cut at 0.5 (new vertices shared per edge, so
the cut is watertight and the twins at UV seams stay together). Panels are cut first with game_ready's cut_panels.

Surface: image-to-3D shells carry ~5-10 cm wide facet noise that breaks clearcoat reflections into patches. The smooth skin (paint
and glass) is Taubin-smoothed along its normals (zones.smooth: open borders, the paint's own edge and >40 deg creases locked, each
vertex moved at most capM, so the silhouette and the panel fits stay), then paint, glass and chrome get normals from a crease-preserving
bilateral fairing; both reach the same distance in metres on every LOD (so the LODs shade alike). Trim keeps its shape and a light
fairing (vents and grille stay crisp). The game skips its own runtime normal fairing on these files (scancar.ts, textured.zones).
No paid service is used: numpy / scipy / trimesh only.

Writes <public textured dir>/zones/lod*.glb (primitives '<zone>' for the body, '<panel>_<zone>' per opening panel) and zones.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
from game_ready import cut_panels, panel_of  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
ZONES = ['glass', 'tail', 'head', 'chrome', 'paint']          # cut in this order; what is left is trim


def weld(v):
    key = np.round(v * 1e4).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return first, inv.reshape(-1)


def bilinear(img, uv):
    """sample a float image at glTF UVs (v = 0 at the image top, as split_paint samples it)"""
    h, w = img.shape
    x = np.clip(uv[:, 0] * (w - 1), 0, w - 1)
    y = np.clip(uv[:, 1] * (h - 1), 0, h - 1)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    fx, fy = x - x0, y - y0
    return (img[y0, x0] * (1 - fx) * (1 - fy) + img[y0, x1] * fx * (1 - fy) + img[y1, x0] * (1 - fx) * fy + img[y1, x1] * fx * fy)


def texel_masks(base, paint_hex):
    """float masks over the atlas: paint (split_paint's hue window), bright (white / chrome / lit LED)"""
    a = base
    mx, mn = a.max(2), a.min(2)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    hue = (np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) + 360) % 360
    pr, pg, pb = ((paint_hex >> 16) & 255) / 255, ((paint_hex >> 8) & 255) / 255, (paint_hex & 255) / 255
    ph = (np.degrees(np.arctan2(np.sqrt(3) * (pg - pb), 2 * pr - pg - pb)) + 360) % 360
    lo_h, hi_h = (14, 46) if 10 <= ph <= 40 else (ph - 20, ph + 20)
    in_hue = ((hue - lo_h) % 360) < (hi_h - lo_h)
    paint = in_hue & (sat > 0.25) & (mx > 0.10)
    paint = ndimage.binary_closing(ndimage.binary_opening(paint, iterations=1), iterations=2)
    dark = in_hue & (sat > 0.3) & (mx > 0.035)
    paint = ndimage.binary_propagation(paint, mask=paint | dark)
    bright = (mx > 0.55) & (sat < 0.3)
    # lamp red (the tail's lenses also carry orange highlights inside the red: closed over a few texels)
    red = (((hue + 15) % 360) < 32) & (sat > 0.45) & (mx > 0.15)
    red = ndimage.binary_closing(red, iterations=4)
    blur = lambda m: ndimage.gaussian_filter(m.astype(np.float32), 1.2)
    return {'paint': blur(paint), 'bright': blur(bright), 'red': blur(red)}


def box_gate(P, box):
    """1 inside an axis box in the car frame; 'absX' boxes test |x|"""
    x = np.abs(P[:, 0]) if box.get('absX', True) else P[:, 0]
    g = np.ones(len(P), bool)
    for k, col in (('x', x), ('y', P[:, 1]), ('z', P[:, 2])):
        if k in box:
            g &= (col >= box[k][0]) & (col <= box[k][1])
    return g


def cut_iso(A, f, s, sel):
    """split the faces in `sel` that cross s = 0.5 (s per vertex). A: per-vertex attributes (rows), interpolated on new vertices,
    shared per cut edge. Returns A, s, f, parent (source face of each output face), side (face on the >= 0.5 side)."""
    pos = s[f] >= 0.5
    cnt = pos.sum(1)
    cross = sel & (cnt > 0) & (cnt < 3)
    parent = np.arange(len(f))
    if cross.any():
        fc, pc = f[cross], pos[cross]
        lone = np.where(pc.sum(1) == 1, np.argmax(pc, 1), np.argmin(pc, 1))
        rot = np.stack([lone, (lone + 1) % 3, (lone + 2) % 3], 1)
        abc = np.take_along_axis(fc, rot, 1)
        ea = np.concatenate([abc[:, [0, 1]], abc[:, [0, 2]]])
        uk, inv = np.unique(np.sort(ea, 1), axis=0, return_inverse=True)
        inv = inv.reshape(-1)
        s0, s1 = s[uk[:, 0]], s[uk[:, 1]]
        t = np.clip((0.5 - s0) / np.where(np.abs(s1 - s0) < 1e-9, 1e-9, s1 - s0), 0, 1)[:, None]
        nA = A[uk[:, 0]] + t * (A[uk[:, 1]] - A[uk[:, 0]])
        base, k = len(A), len(abc)
        pab, pac = base + inv[:k], base + inv[k:]
        a, b, c = abc[:, 0], abc[:, 1], abc[:, 2]
        new = np.concatenate([np.stack([a, pab, pac], 1), np.stack([pab, b, c], 1), np.stack([pab, c, pac], 1)])
        ci = np.nonzero(cross)[0]
        parent = np.concatenate([np.nonzero(~cross)[0], ci, ci, ci])
        A = np.concatenate([A, nA])
        s = np.concatenate([s, np.full(len(uk), 0.5)])
        f = np.concatenate([f[~cross], new])
    side = s[f].mean(1) >= 0.5
    return A, s, f, parent, side


def edges_of(F):
    return np.unique(np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1), axis=0)


def face_vertex_normals(P, F):
    fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]])
    vn = np.zeros_like(P)
    for k in range(3):
        np.add.at(vn, F[:, k], fn)
    return vn / np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-15)


def smooth_positions(P, F, n0, paint, iters, cap, crease=0.77):
    """Taubin (lambda/mu) smoothing along the normal only, of the smooth skin: paint vertices away from the open borders, the paint's own
    edge (its zone line) and real creases (neighbours' faired normals > ~40 deg apart). Each vertex moves at most `cap` metres, so the
    silhouette, the panel lines and the fit to the wheels stay; the 1-2 cm facet lumps of the image-to-3D surface go."""
    nW = len(P)
    E = edges_of(F)
    I, J = np.concatenate([E[:, 0], E[:, 1]]), np.concatenate([E[:, 1], E[:, 0]])
    deg = np.bincount(I, minlength=nW).astype(float)
    # open borders: edges used by one face
    Es = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1)
    ek, ec = np.unique(Es[:, 0] * nW + Es[:, 1], return_counts=True)
    lock = np.zeros(nW, bool)
    b = ek[ec != 2]
    lock[b // nW] = True; lock[b % nW] = True
    nf = fair_normals(P, F, n0, 6)
    sharp = (nf[E[:, 0]] * nf[E[:, 1]]).sum(1) < crease
    lock[E[sharp, 0]] = True; lock[E[sharp, 1]] = True
    inside = paint >= 0.5
    edge = inside[E[:, 0]] != inside[E[:, 1]]
    lock[E[edge, 0]] = True; lock[E[edge, 1]] = True
    free = (inside & ~lock).astype(float)[:, None]
    P0, Q = P.copy(), P.copy()
    for _ in range(iters):
        for lam in (0.55, -0.58):
            vn = face_vertex_normals(Q, F)
            acc = np.zeros_like(Q); np.add.at(acc, I, Q[J])
            d = acc / np.maximum(deg, 1)[:, None] - Q
            Q = Q + lam * (d * vn).sum(1, keepdims=True) * vn * free
        off = Q - P0
        ln = np.linalg.norm(off, axis=1, keepdims=True)
        Q = P0 + off * np.minimum(1, cap / np.maximum(ln, 1e-12))
    disp = np.linalg.norm(Q - P0, axis=1)
    return Q, {'free': round(float(free.mean()), 3), 'dispMmP50': round(float(np.percentile(disp[free[:, 0] > 0], 50) * 1e3), 2),
               'dispMmP95': round(float(np.percentile(disp[free[:, 0] > 0], 95) * 1e3), 2)}


def fair_normals(P, F, n0, passes, cos_t=0.72):
    """crease-preserving bilateral fairing of vertex normals on a welded mesh (scancar.ts fairShellNormals, more passes)"""
    E = np.unique(np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1), axis=0)
    I, J = np.concatenate([E[:, 0], E[:, 1]]), np.concatenate([E[:, 1], E[:, 0]])
    cur = n0 / np.maximum(np.linalg.norm(n0, axis=1, keepdims=True), 1e-12)
    for _ in range(passes):
        w = np.clip(((cur[I] * cur[J]).sum(1) - cos_t) / (1 - cos_t), 0, 1)
        acc = cur * 1.4
        np.add.at(acc, I, cur[J] * w[:, None])
        cur = acc / np.maximum(np.linalg.norm(acc, axis=1, keepdims=True), 1e-12)
    return cur


def smooth_field(x, F, nW, passes):
    E = np.unique(np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1), axis=0)
    I, J = np.concatenate([E[:, 0], E[:, 1]]), np.concatenate([E[:, 1], E[:, 0]])
    deg = np.bincount(I, minlength=nW).astype(float)
    for _ in range(passes):
        acc = x * 1.0
        np.add.at(acc, I, x[J])
        x = acc / (1 + deg)
    return x


def zone_lod(src, masks, spec, zs, report):
    m = trimesh.load(src, force='mesh', process=False)
    v, f, uv = np.asarray(m.vertices, float), np.asarray(m.faces), np.asarray(m.visual.uv, float)
    n = np.asarray(m.vertex_normals, float)
    panels = (spec.get('textured') or {}).get('panels') or {}
    v, n, uv, f = cut_panels(v, n, uv, f, panels)
    first, inv = weld(v)
    P, F, nW = v[first], inv[f], len(first)
    # welded normals from the shipped (denser-source) normals
    nsum = np.zeros((nW, 3)); np.add.at(nsum, inv, n)
    n0 = nsum / np.maximum(np.linalg.norm(nsum, axis=1, keepdims=True), 1e-12)
    # per-vertex texel fields, averaged over twins at the same position
    cnt = np.bincount(inv, minlength=nW).astype(float)
    fld = {}
    for k, img in masks.items():
        acc = np.zeros(nW); np.add.at(acc, inv, bilinear(img, uv))
        fld[k] = acc / cnt
    paint = smooth_field(fld['paint'], F, nW, zs.get('fieldPasses', 1))
    bright = smooth_field(fld['bright'], F, nW, zs.get('fieldPasses', 1))
    red = smooth_field(fld['red'], F, nW, zs.get('fieldPasses', 1))
    # badges (bright, low-saturation texels in zones.chrome.badges) stay trim: the emblem is the textured map's, too small to cut cleanly
    for bd in zs.get('chrome', {}).get('badges', []):
        paint = paint * (1 - np.clip(bright * 2, 0, 1) * box_gate(P, bd))
    np_ = 1 - paint
    up = n0[:, 1] > -0.4
    glass_gate = box_gate(P, zs['glass']) & up
    fields = {
        'glass': np_ * glass_gate,
        'tail': np.maximum(np_, red) * box_gate(P, zs['tail']),
        'head': np_ * box_gate(P, zs['head']),
        'paint': paint,
    }
    ch = np.zeros(nW)
    for tip in zs.get('chrome', {}).get('tips', []):
        x0, y0, r0, r1 = tip['x'], tip['y'], tip['r'][0], tip['r'][1]
        for sx in (1, -1):
            d = np.hypot(P[:, 0] - sx * x0, P[:, 1] - y0)
            ch = np.maximum(ch, ((d > r0) & (d < r1) & (P[:, 2] < tip['zMax'])).astype(float))
    fields['chrome'] = ch * np_
    for k in ('glass', 'tail', 'head', 'chrome'):
        fields[k] = smooth_field(fields[k].astype(float), F, nW, zs.get('fieldPasses', 1))
    # the smooth skin (paint, and the glass, which has no texture to hide its facets) loses its facet lumps; trim keeps its shape
    sm = zs.get('smooth', {})
    skin = np.maximum(paint, fields['glass'] * (fields['tail'] < 0.5) * (fields['head'] < 0.5))
    moved = np.zeros(nW, bool)
    if sm.get('iters', 0):
        el0 = np.linalg.norm(P[F[:, 0]] - P[F[:, 1]], axis=1).mean()                # iterations scale with 1 / edge^2: the same reach in metres
        P2, info = smooth_positions(P, F, nsum, skin, max(5, int(round(sm['iters'] * (zs.get('fairEdge', 0.026) / el0) ** 2))), sm.get('capM', 0.012))
        moved = np.linalg.norm(P2 - P, axis=1) > 1e-6
        report.setdefault('smooth', {})[Path(src).stem] = info
        P = P2
        v = P[inv]
    # normals: the moved skin takes its new face normals, the rest keeps the shipped ones; then the fairing (radius in metres alike on every LOD)
    nb = np.where(moved[:, None], face_vertex_normals(P, F), n0)
    el = np.linalg.norm(P[F[:, 0]] - P[F[:, 1]], axis=1).mean()
    passes = int(round(zs.get('fairPasses', 14) * (zs.get('fairEdge', 0.026) / el) ** 2))
    heavy = fair_normals(P, F, nb, max(2, passes))
    light = fair_normals(P, F, n0, 2)
    # attributes on the unwelded vertices: position, uv, heavy + light normals, the zone fields
    A = np.concatenate([v, uv, heavy[inv], light[inv]] + [fields[k][inv][:, None] for k in ZONES], 1)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    part = panel_of(v[f].mean(1), fn, panels)
    label = np.array(['trim'] * len(f), dtype=object)
    for zi, z in enumerate(ZONES):
        A, _, f, parent, side = cut_iso(A, f, A[:, 11 + zi], label == 'trim')
        label, part = label[parent], part[parent]
        label[(label == 'trim') & side] = z
    return A, f, label, part


def export(A, f, label, part, panels, path):
    sc = trimesh.Scene()
    counts = {}
    for pn in ['body'] + list(panels):
        for z in ZONES + ['trim']:
            sel = (part == pn) & (label == z)
            if not sel.any():
                continue
            name = z if pn == 'body' else f'{pn}_{z}'
            ff = f[sel]
            used, inv = np.unique(ff, return_inverse=True)
            nrm = A[used, 5:8] if z in ('paint', 'glass', 'chrome') else A[used, 8:11]
            mm = trimesh.Trimesh(vertices=A[used, 0:3], faces=inv.reshape(-1, 3), vertex_normals=nrm, process=False)
            mm.visual = trimesh.visual.TextureVisuals(uv=A[used, 3:5])
            sc.add_geometry(mm, node_name=name, geom_name=name)
            counts[name] = int(sel.sum())
    sc.export(path, include_normals=True)
    return counts


def main():
    folder = Path(sys.argv[1]).resolve()
    spec = json.loads((folder / 'spec.json').read_text())
    zs = spec['zones']
    tdir = ROOT / 'public' / spec['textured']['dir'].strip('/')
    out = tdir / 'zones'
    out.mkdir(exist_ok=True)
    base = np.asarray(Image.open(tdir / 'base_2048.jpg').convert('RGB')).astype(np.float64) / 255.0
    masks = texel_masks(base, int(str(spec['paint']).replace('0x', ''), 16))
    report = {}
    prev = sys.argv[sys.argv.index('--preview') + 1] if '--preview' in sys.argv else None
    panels = (spec.get('textured') or {}).get('panels') or {}
    for lp in sorted((folder / '_lods').glob('lod?.glb')):
        A, f, label, part = zone_lod(lp, masks, spec, zs, report)
        counts = export(A, f, label, part, panels, out / lp.name)
        report[lp.stem] = {'faces': int(len(f)), 'zones': {z: int((label == z).sum()) for z in ZONES + ['trim']}, 'prims': counts}
        print(lp.stem, report[lp.stem]['zones'])
        if prev:
            np.savez_compressed(Path(prev) / f'{lp.stem}_zones.npz', A=A, f=f, label=label.astype(str), part=part.astype(str))
    (out / 'zones.json').write_text(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()

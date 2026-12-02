"""Finish a Hunyuan aircraft shell (air_shell.py) for the game, the aircraft counterpart of car/finish_shell.py and car/game_ready.py.

  python -I games/apex/aircraft/finish_air.py <id>

1. Size: the shell (nose +Z, y up, as the multi-view generator returns it) is scaled per axis: length and span to the sheet's figures, height
   to the side elevation's proportions; wheels or skids put on y = 0, centred on x, the nose tip at the game's noseZ.
2. Paint: each vertex takes the sheet's colour from the views that face it: the side elevation for the flanks (both flanks, the art is drawn
   once), the top view for upper surfaces, the front (and rear, where the sheet has one) for the ends. Each view is lined up with the shell by its
   silhouette's bounds.
3. Moving parts out: the baked propeller disc (planes) or rotor blades (the helicopter) are removed, so the game's spinning ones go in their place.
4. Reduced to ~60k triangles; written as public/games/apex/aircraft/<id>.glb with vertex colours, and <id>.json (dimensions, what was cut).
"""
import json
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage as ndi

HERE = Path(__file__).parent
REPO = HERE.parents[2]
OUT = REPO / 'public' / 'games' / 'apex' / 'aircraft'
R = 'D:/plajah game assets deign from promtps/racer/Small and Light Aircraft/'
SPEC = {   # real length (m), the nose tip's z in the game frame, the top view's crop and turn (as tools/trace_aircraft.py), the moving part to cut
    'skylark': dict(length=7.36, span=10.87, sideAspect=2.73, noseZ=3.45, top=('Light_aircraft_asset_sheet_7efea27c.jpg', (40, 105, 520, 395), None), cut='prop'),
    'pelican': dict(length=12.7, span=15.9, sideAspect=2.87, noseZ=6.35, top=('Light_aircraft_asset_sheet_284ab2fa.jpg', (915, 40, 1300, 350), 'flip'), cut='prop',
                    drop=[((1.3, 9), (-1, 0.75), (-3.8, -0.9))]),   # the sheet's ground shadow under the jump door, read as a plate
    'swift': dict(length=6.7, span=8.4, sideAspect=2.35, noseZ=3.55, top=('Asset_sheet_of_light_aircraft_f207b778.jpg', (735, 70, 1295, 455), None), cut='prop'),
    'heron': dict(length=10.93, span=None, sideAspect=3.17, noseZ=4.7, top=('Light_helicopter_asset_sheet_a7e25859.jpg', (860, 70, 1285, 272), 'cw'), cut='rotor'),
}


def paper_mask(rgb):
    a = ndi.gaussian_filter(rgb.astype(np.float32), (1.2, 1.2, 0))
    border = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3), a[:, :4].reshape(-1, 3), a[:, -4:].reshape(-1, 3)])
    fg = ndi.binary_opening(np.abs(a - np.median(border, 0)).max(-1) > 14, np.ones((5, 5)))
    lab, n = ndi.label(fg)
    if n: s = ndi.sum(fg, lab, range(1, n + 1)); fg = np.isin(lab, [i + 1 for i, v in enumerate(s) if v >= s.max() * 0.12])
    return ndi.binary_fill_holes(fg)


class View:
    """an image of one elevation, lined up with the shell: (u, v) pixel for two shell axes, by silhouette bounds"""
    def __init__(self, rgb, mask, ax_u, ax_v, flip_u, lo, hi):
        self.rgb, self.mask = rgb, mask
        ys, xs = np.where(mask); self.b = (xs.min(), ys.min(), xs.max(), ys.max())
        self.ax_u, self.ax_v, self.flip_u, self.lo, self.hi = ax_u, ax_v, flip_u, lo, hi

    def sample(self, p):
        x0, y0, x1, y1 = self.b
        tu = (p[:, self.ax_u] - self.lo[self.ax_u]) / (self.hi[self.ax_u] - self.lo[self.ax_u])
        if self.flip_u: tu = 1 - tu
        tv = (self.hi[self.ax_v] - p[:, self.ax_v]) / (self.hi[self.ax_v] - self.lo[self.ax_v])
        u = np.clip(np.round(x0 + tu * (x1 - x0)).astype(int), 0, self.rgb.shape[1] - 1)
        v = np.clip(np.round(y0 + tv * (y1 - y0)).astype(int), 0, self.rgb.shape[0] - 1)
        # a pixel just outside the drawn shape (bounds never line up exactly): take the nearest pixel inside it
        inside = self.mask[v, u]
        if not inside.all():
            if not hasattr(self, 'near'):
                _, (iy, ix) = ndi.distance_transform_edt(~self.mask, return_indices=True); self.near = (iy, ix)
            iy, ix = self.near; v2, u2 = iy[v, u], ix[v, u]; v, u = np.where(inside, v, v2), np.where(inside, u, u2)
        return self.rgb[v, u].astype(np.float32), inside


def load_cut(path):
    im = Image.open(path).convert('RGBA'); a = np.asarray(im)
    return a[..., :3], a[..., 3] > 127


def main():
    ac = sys.argv[1]; S = SPEC[ac]; folder = HERE / ac
    mesh = trimesh.load(folder / 'hunyuan_mv.glb', force='mesh')
    mesh.merge_vertices(); mesh.remove_unreferenced_vertices()
    # 1. size and place
    v = mesh.vertices.copy(); lo, hi = v.min(0), v.max(0)
    # each axis on its own (as car/finish_shell.py: generators guess width badly): length and span from the sheet's figures, height from the
    # side elevation's proportions
    kz = S['length'] / (hi[2] - lo[2]); kx = S['span'] / (hi[0] - lo[0]) if S.get('span') else kz; ky = S['length'] / S['sideAspect'] / (hi[1] - lo[1])
    v *= [kx, ky, kz]; lo, hi = v.min(0), v.max(0)
    v -= [(lo[0] + hi[0]) / 2, lo[1], hi[2] - S['noseZ']]; mesh.vertices = v
    lo, hi = v.min(0), v.max(0)
    # 2. reduce first (paint the vertices that ship)
    import fast_simplification
    target = 60000
    if len(mesh.faces) > target:
        pts, fcs = fast_simplification.simplify(mesh.vertices, mesh.faces, 1 - target / len(mesh.faces))
        mesh = trimesh.Trimesh(pts, fcs, process=True)
    v = mesh.vertices; n = mesh.vertex_normals
    # 3. paint from the views
    side_rgb, side_m = load_cut(folder / 'views' / 'cut_side.png')
    front_rgb, front_m = load_cut(folder / 'views' / 'cut_front.png')
    views = [
        (View(side_rgb, side_m, 2, 1, True, lo, hi), np.abs(n[:, 0])),                       # nose to the left: u runs tail-ward
        (View(front_rgb, front_m, 0, 1, False, lo, hi), np.clip(n[:, 2], 0, None)),
    ]
    if (folder / 'views' / 'cut_back.png').exists():
        b_rgb, b_m = load_cut(folder / 'views' / 'cut_back.png'); views.append((View(b_rgb, b_m, 0, 1, True, lo, hi), np.clip(-n[:, 2], 0, None)))
    tf, tbox, turn = S['top']
    top = np.asarray(Image.open(R + tf).convert('RGB').crop(tbox))
    if turn == 'flip': top = top[::-1]
    elif turn == 'cw': top = np.rot90(top, -1)
    top = np.ascontiguousarray(top); tm = paper_mask(top)
    # the top view: image up = nose (+z), image right = the aircraft's right (-x)
    tv = View(top, tm, 0, 2, True, lo, hi)
    views.append((tv, np.clip(n[:, 1], 0, None)))
    acc = np.zeros((len(v), 3)); wsum = np.zeros(len(v))
    for view, w in views:
        c, inside = view.sample(v); w = w ** 2 * np.where(inside, 1.0, 0.25)
        acc += c * w[:, None]; wsum += w
    # the belly (faces looking down) and anything no view faces: the side view's colour
    c, _ = views[0][0].sample(v); w = np.clip(-n[:, 1], 0, None) ** 2 * 0.6 + 1e-3
    acc += c * w[:, None]; wsum += w
    col = np.clip(acc / wsum[:, None], 0, 255).astype(np.uint8)
    # 4. cut the moving part
    f = mesh.faces; cen = v[f].mean(1); keep = np.ones(len(f), bool); cutinfo = {}
    if S['cut'] == 'prop':
        nose = hi[2]; L = S['length']; front = v[:, 2] > nose - 0.04 * L
        ax = v[front][:, :2].mean(0); r = np.hypot(cen[:, 0] - ax[0], cen[:, 1] - ax[1])
        keep = ~((cen[:, 2] > nose - 0.045 * L) & (r > 0.03 * L))
        cutinfo = {'prop': {'axisX': round(float(ax[0]), 3), 'axisY': round(float(ax[1]), 3), 'z': round(float(nose - 0.02 * L), 3)}}
    else:
        # the rotor: the horizontal slices whose spread is far wider than the cabin, above the cabin
        ys = np.linspace(lo[1], hi[1], 80); spread = []
        for a, b in zip(ys[:-1], ys[1:]):
            s = (v[:, 1] >= a) & (v[:, 1] < b)
            spread.append(np.ptp(v[s, 0]) if s.sum() > 3 else 0)
        spread = np.array(spread); body = np.median(spread[spread > 0]) if (spread > 0).any() else 1
        hiY = [ys[i] for i in range(len(spread)) if spread[i] > body * 2.5 and ys[i] > lo[1] + 0.55 * (hi[1] - lo[1])]
        if hiY:
            y0 = min(hiY) - 0.05
            keep = cen[:, 1] < y0
            cutinfo = {'rotor': {'y': round(float(y0), 3), 'hubY': round(float(hi[1]), 3)}}
    for (ax0, ax1), (y0, y1), (z0, z1) in S.get('drop', []):                               # boxes of stray geometry (|x|, y, z) the drawings put there
        keep &= ~((np.abs(cen[:, 0]) > ax0) & (np.abs(cen[:, 0]) < ax1) & (cen[:, 1] > y0) & (cen[:, 1] < y1) & (cen[:, 2] > z0) & (cen[:, 2] < z1))
    mesh.update_faces(keep); mesh.remove_unreferenced_vertices()
    idx = np.unique(mesh.faces) if False else None
    # remap colours to the kept vertices (update_faces keeps vertex order; remove_unreferenced_vertices compacts it)
    used = np.zeros(len(v), bool); used[f[keep].ravel()] = True; col = col[used]
    # glTF vertex colours are linear: convert the sheet's sRGB (written as is, the game showed them washed out)
    c = col.astype(np.float64) / 255; lin = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    col = np.clip(np.round(lin * 255), 0, 255).astype(np.uint8)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, vertex_colors=np.c_[col, np.full(len(col), 255, np.uint8)])
    OUT.mkdir(parents=True, exist_ok=True)
    mesh.export(OUT / f'{ac}.glb')
    lo, hi = mesh.vertices.min(0), mesh.vertices.max(0)
    info = {'id': ac, 'faces': int(len(mesh.faces)), 'bounds': [np.round(lo, 3).tolist(), np.round(hi, 3).tolist()], 'span': round(float(hi[0] - lo[0]), 3),
            'height': round(float(hi[1]), 3), 'length': S['length'], 'noseZ': S['noseZ'], **cutinfo, 'source': 'Hunyuan3D-2mv from the sheet elevations (air_shell.py)'}
    (OUT / f'{ac}.json').write_text(json.dumps(info, indent=1))
    print(json.dumps(info))


if __name__ == '__main__':
    main()

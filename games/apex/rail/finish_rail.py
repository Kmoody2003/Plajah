"""Finish a train shell (rail_shell.py) for the game: games/apex/aircraft/finish_air.py's steps for rolling stock.

  python -I games/apex/rail/finish_rail.py <id>

Sized per axis to the game's slot (length) and the car's real width and height, centred on z, wheels on y = 0 (the rail top), painted from the
sheet's side, end and top views (finish_air.View), reduced to ~40k triangles, written as public/games/apex/rail/<id>.glb (+ .json).
The wheels stay baked in: at a train's size and speed, real spinning wheelsets would not be seen.
"""
import json
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'aircraft'))
from finish_air import View, load_cut, paper_mask  # noqa: E402
sys.path.insert(0, str(HERE))
from rail_shell import RAIL, sheet_path  # noqa: E402

OUT = HERE.parents[2] / 'public' / 'games' / 'apex' / 'rail'
# length = the game's slot (locomotive 22 m, freight 16 m, passenger 24 m); width and height real; top = the sheet's top view (crop, turn to nose-up)
SPEC = {
    'loco': dict(length=22, width=3.1, height=4.6, top=((595, 400, 1320, 550), 'cw')),
    'boxcar': dict(length=16, width=3.2, height=4.6, top=((290, 345, 1100, 515), 'cw')),
    'hopper': dict(length=16, width=3.2, height=4.0, top=((115, 420, 830, 640), 'cw')),
    'tanker': dict(length=16, width=3.2, height=4.6, top=((515, 115, 1300, 295), 'cw')),
    'flatcar': dict(length=16, width=3.1, height=2.0, top=((55, 540, 1090, 730), 'cw')),
    'wellcar': dict(length=16, width=3.1, height=6.0, top=None),
    'autorack': dict(length=16, width=3.2, height=5.9, top=((40, 460, 1115, 672), 'cw')),
    'caboose': dict(length=12, width=3.0, height=4.5, top=((725, 145, 1310, 325), 'cw')),
    'cabcar': dict(length=24, width=3.1, height=4.2, top=((75, 340, 1310, 495), 'cw')),
    'coach': dict(length=24, width=3.1, height=4.2, top=((80, 318, 1115, 462), 'cw')),
}


def main():
    ac = sys.argv[1]; S = SPEC[ac]; folder = HERE / ac
    mesh = trimesh.load(folder / 'hunyuan_mv.glb', force='mesh'); mesh.merge_vertices(); mesh.remove_unreferenced_vertices()
    v = mesh.vertices.copy(); lo, hi = v.min(0), v.max(0)
    v *= [S['width'] / (hi[0] - lo[0]), S['height'] / (hi[1] - lo[1]), S['length'] / (hi[2] - lo[2])]
    lo, hi = v.min(0), v.max(0); v -= [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]; mesh.vertices = v
    import fast_simplification
    if len(mesh.faces) > 40000:
        p, f = fast_simplification.simplify(mesh.vertices, mesh.faces, 1 - 40000 / len(mesh.faces)); mesh = trimesh.Trimesh(p, f, process=True)
    v = mesh.vertices; n = mesh.vertex_normals; lo, hi = v.min(0), v.max(0)
    vw = folder / 'views'
    sr, sm = load_cut(vw / 'cut_side.png')
    views = [(View(sr, sm, 2, 1, True, lo, hi), np.abs(n[:, 0]))]
    if (vw / 'cut_front.png').exists(): fr, fm = load_cut(vw / 'cut_front.png'); views.append((View(fr, fm, 0, 1, False, lo, hi), np.clip(n[:, 2], 0, None)))
    if (vw / 'cut_back.png').exists(): br, bm = load_cut(vw / 'cut_back.png'); views.append((View(br, bm, 0, 1, True, lo, hi), np.clip(-n[:, 2], 0, None)))
    if S['top']:
        box, turn = S['top']; top = np.asarray(Image.open(sheet_path(RAIL[ac]['sheet'])).convert('RGB').crop(box))
        if turn == 'cw': top = np.rot90(top, -1)
        top = np.ascontiguousarray(top); views.append((View(top, paper_mask(top), 0, 2, True, lo, hi), np.clip(n[:, 1], 0, None)))
    acc = np.zeros((len(v), 3)); ws = np.zeros(len(v))
    for view, w in views:
        c, inside = view.sample(v); w = w ** 2 * np.where(inside, 1.0, 0.25); acc += c * w[:, None]; ws += w
    c, _ = views[0][0].sample(v); w = np.clip(-n[:, 1], 0, None) ** 2 * 0.6 + (0.4 if not S['top'] else 0) * np.clip(n[:, 1], 0, None) ** 2 + 1e-3
    acc += c * w[:, None]; ws += w
    col = acc / ws[:, None] / 255; lin = np.where(col <= 0.04045, col / 12.92, ((col + 0.055) / 1.055) ** 2.4)   # glTF vertex colours are linear
    col = np.clip(np.round(lin * 255), 0, 255).astype(np.uint8)
    mesh.visual = trimesh.visual.ColorVisuals(mesh, vertex_colors=np.c_[col, np.full(len(col), 255, np.uint8)])
    OUT.mkdir(parents=True, exist_ok=True); mesh.export(OUT / f'{ac}.glb')
    lo, hi = mesh.vertices.min(0), mesh.vertices.max(0)
    info = {'id': ac, 'faces': int(len(mesh.faces)), 'bounds': [np.round(lo, 3).tolist(), np.round(hi, 3).tolist()], 'source': 'Hunyuan3D-2mv from the sheet elevations (rail_shell.py)'}
    (OUT / f'{ac}.json').write_text(json.dumps(info, indent=1)); print(json.dumps(info))


if __name__ == '__main__':
    main()

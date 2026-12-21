"""Finish a generated car shell automatically (car pipeline, after the bake-off).

  python -I finish_shell.py <car folder> <in.glb> <out.glb> [--dims 4.78,1.98,1.37] [--mirror left|right|auto|off]

1. Long axis and nose: the shell's top profile along each horizontal axis is compared with fit.json's measured
   side profile (nose -> tail); the best axis and direction win.
2. Orient: nose +Z, y up, wheels on y = 0, centred on x/z (the car frame of spec.json).
3. Size: scaled to the design's length, width and height (each axis on its own: generators guess width badly).
4. Mirror: a car is symmetric, so one half (the better-formed one, or the one asked for) is reflected across
   x = 0 and replaces the other. Halves the lumps and removes left/right drift. UVs travel with the geometry,
   so lettering on the mirrored side reads backwards: the build step paints the body anyway.

The input keeps its materials; fal's C2PA chunk is skipped on read (score_shell.load_mesh).
"""
import json
import sys
from pathlib import Path

import numpy as np
import trimesh

sys.path.insert(0, str(Path(__file__).parent))
from score_shell import load_mesh  # noqa: E402


def load_scene(path):
    m = load_mesh(path)
    return m if isinstance(m, trimesh.Trimesh) else trimesh.util.concatenate(list(m.geometry.values()))


def nose_axis(v, fit):
    prof = np.array([[p['z'], p['top']] for p in fit['profile']])
    ref = np.interp(np.linspace(prof[:, 0].max(), prof[:, 0].min(), 60), prof[::-1, 0], prof[::-1, 1])
    y = v[:, 1] - v[:, 1].min()
    best = None
    for ax in (0, 2):
        a = v[:, ax]
        bins = np.linspace(a.min(), a.max(), 61)
        top = np.array([y[(a >= bins[i]) & (a < bins[i + 1])].max() if ((a >= bins[i]) & (a < bins[i + 1])).any() else 0
                        for i in range(60)])
        top = top / max(top.max(), 1e-9) * ref.max()
        for sign, t in ((1, top[::-1]), (-1, top)):
            err = float(np.abs(t - ref).mean())
            if best is None or err < best[0]:
                best = (err, ax, sign)
    return best


def main():
    folder, src, dst = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
    dims = [float(x) for x in (sys.argv[sys.argv.index('--dims') + 1] if '--dims' in sys.argv else '4.78,1.98,1.37').split(',')]
    mirror = sys.argv[sys.argv.index('--mirror') + 1] if '--mirror' in sys.argv else 'auto'
    m = load_scene(src)
    fit = json.loads((folder / 'fit.json').read_text())
    err, ax, sign = nose_axis(np.asarray(m.vertices), fit)
    # rotate so the nose points +Z
    if ax == 0:
        m.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2 * sign, [0, 1, 0]))
    elif sign < 0:
        m.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [0, 1, 0]))
    b = m.bounds
    m.apply_translation([-(b[0][0] + b[1][0]) / 2, -b[0][1], -(b[0][2] + b[1][2]) / 2])
    ext = m.bounds[1] - m.bounds[0]
    L, W, H = dims
    m.apply_scale([W / ext[0], H / ext[1], L / ext[2]])
    report = {'profileErr': round(err, 3), 'axis': 'xz'[ax // 2], 'size': (m.bounds[1] - m.bounds[0]).round(3).tolist()}
    if mirror != 'off':
        v = np.asarray(m.vertices)
        # the better half: the one whose reflection agrees best with the other (fewer lumps/holes), unless one was named
        if mirror == 'auto':
            from scipy.spatial import cKDTree
            pos, neg = v[v[:, 0] > 0.02], v[v[:, 0] < -0.02]
            d_pn = cKDTree(neg * [-1, 1, 1]).query(pos)[0].mean() if len(neg) and len(pos) else 0
            d_np = cKDTree(pos * [-1, 1, 1]).query(neg)[0].mean() if len(neg) and len(pos) else 0
            keep = 1 if len(pos) >= len(neg) and d_pn <= d_np * 1.5 else -1
        else:
            keep = 1 if mirror == 'left' else -1                            # car frame: +x is the car's left
        # one side by face centre (no exact cut: that needs shapely), with the seam's vertices snapped onto x = 0
        half = m.submesh([np.nonzero(m.triangles_center[:, 0] * keep > 0)[0]], append=True)
        hv = np.asarray(half.vertices).copy()
        seam = np.abs(hv[:, 0]) < 0.02
        hv[seam, 0] = 0.0
        half.vertices = hv
        other = half.copy()
        ov = np.asarray(other.vertices).copy()
        ov[:, 0] *= -1.0
        other.vertices = ov
        other.faces = other.faces[:, [0, 2, 1]]                              # single reflection flips winding once
        m = trimesh.util.concatenate([half, other])
        m.merge_vertices()
        report['mirrored'] = 'left' if keep > 0 else 'right'
    m.export(dst)
    report['faces'] = int(len(m.faces))
    print(json.dumps(report))


if __name__ == '__main__':
    main()

"""Silhouette score of a car shell against its turntable cut-outs (car pipeline step 7, for raw shells).

For each reference frame, the mesh is turned through every yaw (1° steps, camera slightly above like the turntable)
and its silhouette is compared with the cut-out mask by IoU after both are cropped to their bounding box and fitted
into the same square. The best yaw per frame is reported, so the shell's own orientation does not matter.

  python -I score_shell.py <car folder> <shell.glb> [frames 3,4,6] [--elev 8]

The gate is 95 on every frame (docs/apex-elohim/car-pipeline.md). Score the old shell with the same tool before
comparing: a number from a different scorer is not comparable.
"""
import json
import math
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage

S = 256


def mask_from_cut(path):
    a = np.asarray(Image.open(path).convert('RGBA'))[:, :, 3] > 40
    return fit(a)


def fit(m):
    ys, xs = np.nonzero(m)
    crop = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape
    k = (S - 8) / max(h, w)
    im = Image.fromarray((crop * 255).astype(np.uint8)).resize((max(1, round(w * k)), max(1, round(h * k))), Image.BILINEAR)
    out = Image.new('L', (S, S), 0)
    out.paste(im, ((S - im.width) // 2, (S - im.height) // 2))
    return np.asarray(out) > 127


def silhouette(v, f, yaw, elev, R=384):
    cy, sy = math.cos(yaw), math.sin(yaw)
    x = v[:, 0] * cy + v[:, 2] * sy
    z = -v[:, 0] * sy + v[:, 2] * cy
    ce, se = math.cos(elev), math.sin(elev)
    y = v[:, 1] * ce - z * se                                            # camera tipped down by elev
    p = np.stack([x, -y], 1)
    p -= p.min(0)
    p *= (R - 1) / p.max()
    g = np.zeros((R, R), bool)
    ij = np.round(p).astype(int)
    g[ij[:, 1], ij[:, 0]] = True
    g = ndimage.binary_fill_holes(ndimage.binary_closing(g, iterations=2, border_value=0))
    return fit(g)


def main():
    folder, glb = Path(sys.argv[1]), Path(sys.argv[2])
    frames = [int(x) for x in (sys.argv[3] if len(sys.argv) > 3 and not sys.argv[3].startswith('--') else '3,4,6').split(',')]
    elev = math.radians(float(sys.argv[sys.argv.index('--elev') + 1]) if '--elev' in sys.argv else 8)
    mesh = trimesh.load(glb, force='mesh')
    # vertices plus points spread over every face: a dense cloud whose splat, closed and hole-filled, is the silhouette
    pts, _ = trimesh.sample.sample_surface_even(mesh, 120000) if len(mesh.faces) else (mesh.vertices, None)
    v = np.vstack([np.asarray(mesh.vertices), np.asarray(pts)]) - mesh.bounds.mean(0)
    # glTF is y-up and both Hunyuan and orient.py write y-up; the flip loop below covers an upside-down shell
    f = np.asarray(mesh.faces)
    refs = {i: mask_from_cut(folder / 'views' / f'cut{i}.png') for i in frames}
    out = {}
    for flip in (1, -1):                                                 # the shell may be upside down
        vv = v * np.array([1, flip, 1])
        for i, ref in refs.items():
            best = (0, 0)
            for deg in range(0, 360, 4):
                sil = silhouette(vv, f, math.radians(deg), elev)
                iou = (sil & ref).sum() / max(1, (sil | ref).sum())
                if iou > best[0]:
                    best = (iou, deg)
            lo, hi = int(best[1]) - 4, int(best[1]) + 4                            # refine to 0.5°
            for d10 in range(lo * 2, hi * 2 + 1):
                sil = silhouette(vv, f, math.radians(d10 / 2), elev)
                iou = (sil & ref).sum() / max(1, (sil | ref).sum())
                if iou > best[0]:
                    best = (iou, d10 / 2)
            key = f'frame{i}'
            if key not in out or best[0] * 100 > out[key]['score']:
                out[key] = {'score': round(best[0] * 100, 1), 'yaw': best[1], 'flip': flip}
    print(json.dumps({'shell': glb.name, 'faces': int(len(mesh.faces)), 'frames': out,
                      'min': min(x['score'] for x in out.values())}, indent=1))


if __name__ == '__main__':
    main()

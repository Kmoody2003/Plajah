"""Silhouette score of a car shell against its turntable cut-outs (car pipeline step 7, for raw shells).

For each reference frame, the mesh is turned through every yaw (1° steps, camera slightly above like the turntable)
and its silhouette is compared with the cut-out mask by IoU after both are cropped to their bounding box and fitted
into the same square. The best yaw per frame is reported, so the shell's own orientation does not matter.

  python -I score_shell.py <car folder> <shell.glb> [frames 3,4,6] [--elev 8]
  python -I score_shell.py <car folder> <shell.glb> --views views/tt [--dims 4.78,1.98,1.37]

--views scores against named exact turntable views (front_*.png, left_*.png, back_*.png, right_*.png) instead of
cut<i>.png. --dims also checks proportions against the design (width/length and height/length): the outline alone
missed a shell 13% too wide.

The gate is 95 on every frame (docs/apex-elohim/car-pipeline.md). Score the old shell with the same tool before
comparing: a number from a different scorer is not comparable.
"""
import json
from functools import lru_cache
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


def load_mesh(path):
    """trimesh refuses GLB chunks it does not know, such as the C2PA content credentials fal appends: read only JSON + BIN."""
    import io, struct
    b = Path(path).read_bytes()
    if b[:4] == b'glTF':
        o, keep = 12, []
        while o + 8 <= len(b):
            ln, ty = struct.unpack('<II', b[o:o + 8])
            if ty in (0x4E4F534A, 0x004E4942):
                keep.append(b[o:o + 8 + ln])
            o += 8 + ln
        body = b''.join(keep)
        b = b[:4] + struct.pack('<II', 2, 12 + len(body)) + body
        return trimesh.load(io.BytesIO(b), file_type='glb', force='mesh')
    return trimesh.load(path, force='mesh')


def main():
    folder, glb = Path(sys.argv[1]), Path(sys.argv[2])
    frames = [int(x) for x in (sys.argv[3] if len(sys.argv) > 3 and not sys.argv[3].startswith('--') else '3,4,6').split(',')]
    elev = math.radians(float(sys.argv[sys.argv.index('--elev') + 1]) if '--elev' in sys.argv else 8)
    mesh = load_mesh(glb)
    # vertices plus points spread over every face: a dense cloud whose splat, closed and hole-filled, is the silhouette
    pts, _ = trimesh.sample.sample_surface_even(mesh, 120000, seed=51) if len(mesh.faces) else (mesh.vertices, None)
    v = np.vstack([np.asarray(mesh.vertices), np.asarray(pts)]) - mesh.bounds.mean(0)
    # glTF is y-up and both Hunyuan and orient.py write y-up; the flip loop below covers an upside-down shell
    f = np.asarray(mesh.faces)
    if '--views' in sys.argv:
        vd = folder / sys.argv[sys.argv.index('--views') + 1]
        refs = {p.stem: mask_from_cut(p) for p in sorted(vd.glob('*.png'))
                if p.stem.split('_f')[0] in ('front', 'left', 'back', 'right')}
    else:
        refs = {f'frame{i}': mask_from_cut(folder / 'views' / f'cut{i}.png') for i in frames}
    out = {}
    # For registered sheets use one orientation for every camera. Nose +Z,
    # right elevation faces left and the top view has the nose down.
    registered = '--sheet-yaw' in sys.argv
    if registered:
        if '--views' not in sys.argv:
            raise ValueError('--sheet-yaw requires --views')
        yaw = float(sys.argv[sys.argv.index('--sheet-yaw') + 1])
        angles = {'front': 0, 'right': -90, 'left': 90, 'back': 180, 'top': 0}
        refs.update({p.stem: mask_from_cut(p) for p in vd.glob('top_f*.png')})
        for key, ref in refs.items():
            view = key.split('_f')[0]
            angle = (yaw + angles[view]) % 360
            sil = silhouette(v, f, math.radians(angle), math.pi/2 if view == 'top' else 0)
            score = 100 * (sil & ref).sum() / max(1, (sil | ref).sum())
            out[key] = {'score': round(float(score), 1), 'yaw': angle, 'flip': 1}
        if not {'front','back','top'} <= {k.split('_f')[0] for k in refs} or not any(k.startswith(('right_', 'left_')) for k in refs):
            raise ValueError('Sheet scoring requires front, back, top and a side')
    for flip in (() if registered else (1, -1)):
        vv = v * np.array([1, flip, 1])
        # Cache only this orientation. A 256-square boolean mask costs 64 KiB.
        @lru_cache(maxsize=0 if '--uncached' in sys.argv else 180)
        def projected(deg):
            return silhouette(vv, f, math.radians(deg), elev)

        for i, ref in refs.items():
            best = (0, 0)
            for deg in range(0, 360, 4):
                sil = projected(deg)
                iou = (sil & ref).sum() / max(1, (sil | ref).sum())
                if iou > best[0]:
                    best = (iou, deg)
            lo, hi = int(best[1]) - 4, int(best[1]) + 4                            # refine to 0.5°
            for d10 in range(lo * 2, hi * 2 + 1):
                sil = projected(d10 / 2)
                iou = (sil & ref).sum() / max(1, (sil | ref).sum())
                if iou > best[0]:
                    best = (iou, d10 / 2)
            key = i
            if key not in out or best[0] * 100 > out[key]['score']:
                out[key] = {'score': round(best[0] * 100, 1), 'yaw': best[1], 'flip': flip}
    report = {'shell': glb.name, 'faces': int(len(mesh.faces)), 'frames': out, 'min': min(x['score'] for x in out.values())}
    if '--dims' in sys.argv:
        L, Wd, H = (float(x) for x in sys.argv[sys.argv.index('--dims') + 1].split(','))
        ext = np.ptp(np.asarray(mesh.vertices), 0)
        h = float(ext[1]); length, width = sorted((float(ext[0]), float(ext[2])), reverse=True)
        w_err = abs(width / length - Wd / L) / (Wd / L) * 100
        h_err = abs(h / length - H / L) / (H / L) * 100
        report['proportions'] = {'width_err_pct': round(w_err, 1), 'height_err_pct': round(h_err, 1),
                                 'score': round(max(0.0, 100 - w_err - h_err), 1)}
        report['min'] = min(report['min'], report['proportions']['score'])
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()

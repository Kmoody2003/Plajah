"""Axle positions and tyre radius from a car's cut-out side view, written into fit.json `wheels` for game_ready.py --wheels-from-fit.
The 3D wheel finder needs the tyre's outer face to stand clear of the body; on SUVs, vans and trucks the arches swallow it and the two
sides disagree by up to a metre. The side photo is cleaner: the tyres are where the silhouette touches the ground, and a tyre is the
tallest run of dark pixels standing on that patch. The generated body is fitted to this same silhouette (make_fit.py), so the image's
frame maps straight onto the car's.
  python -I wheels_from_side.py <car folder>"""
import glob, json, sys
from pathlib import Path
import numpy as np
from PIL import Image

folder = Path(sys.argv[1])
fit = json.loads((folder / 'fit.json').read_text())
L, W, H = fit['length'], fit['width'], fit['height']
side = sorted(x for x in glob.glob(str(folder / 'views/tt/left_*.png')) if 'left_front' not in x)
flip = False
if not side:
    side = sorted(x for x in glob.glob(str(folder / 'views/tt/right_*.png')) if 'right_front' not in x); flip = True
im = np.asarray(Image.open(side[0]).convert('RGBA')).astype(float) / 255
if flip: im = im[:, ::-1]
a = im[..., 3] > 0.5
ys, xs = np.nonzero(a)
im, a = im[ys.min():ys.max() + 1, xs.min():xs.max() + 1], a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
h, w = a.shape
mpp = L / w                                                                          # metres per pixel along the car
lum = im[..., :3] @ np.array([0.299, 0.587, 0.114])
dark = a & (lum < 0.24)

bottom = np.array([np.nonzero(a[:, c])[0].max() if a[:, c].any() else -1 for c in range(w)])
ground = bottom.max()
touch = bottom >= ground - max(2, int(0.012 * h))
runs, c = [], 0
while c < w:                                                                         # contiguous ground-contact patches
    if touch[c]:
        s = c
        while c < w and touch[c]: c += 1
        runs.append((s, c - 1))
    c += 1
runs = [r for r in runs if r[1] - r[0] >= 2]
mid = [((s + e) / 2, e - s) for s, e in runs]
rear = [m for m in mid if m[0] < w * 0.5]; front = [m for m in mid if m[0] >= w * 0.5]
if not rear or not front:
    sys.exit(f'{folder.name}: no tyre contact on both ends ({len(runs)} patches)')
pick = lambda grp, outer: max(grp, key=lambda m: m[1] - 0.02 * abs(m[0] - outer))   # the widest patch (a tyre), not a mud flap
cols = {'rear': pick(rear, 0)[0], 'front': pick(front, w)[0]}


def radius(cx: float) -> float:
    """tallest dark run standing on the ground near the patch: the tyre's sidewall"""
    best = 0
    for cc in range(max(0, int(cx - 0.22 * h)), min(w, int(cx + 0.22 * h))):
        col = dark[:, cc]; y = ground; n = 0
        while y >= 0 and (col[y] or not a[y, cc] and y > ground - 3): y -= 1; n += 1
        best = max(best, n)
    return best * mpp / 2


out = []
for end, cx in cols.items():
    r = float(np.clip(radius(cx), 0.28, 0.5))
    z = L / 2 - (w - 1 - cx) * mpp                                                   # the nose is at the right edge after the flip
    out.append({'end': end, 'z': round(z, 3), 'r': round(r, 3), 'x': round(W / 2 - 0.12, 3)})
fit['wheels'] = out
(folder / 'fit.json').write_text(json.dumps(fit, indent=1))
wb = out[1]['z'] - out[0]['z']
print(folder.name, 'wb', round(-wb if wb < 0 else wb, 2), {o['end']: (o['z'], o['r']) for o in out}, 'from', Path(side[0]).name)

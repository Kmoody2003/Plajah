"""art.mjs's pictures as the game's sheet: prints a little faded and yellowed at the edges, murals laid in glass tesserae.   python tools/subway/art.py <art dir> <out dir>"""
import sys
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]; W, H = 2048, 2560; col = np.zeros((H, W, 3)); nm = np.full((H, W, 3), .5); nm[..., 2] = .07; R = np.random.default_rng(4)
lin = lambda im: (lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4))(np.asarray(im.convert('RGB'), 'f8') / 255)
y, x = np.mgrid[0:690, 0:512]; edge = np.minimum(np.minimum(x, 511 - x), np.minimum(y, 689 - y))
for k, n in enumerate(['lumina', 'scenic', 'circuit', 'skyline', 'lantern', 'opus', 'lake', 'safety']):
    a = lin(Image.open(f'{src}/{n}.png').resize((512, 690), Image.LANCZOS)); g = a.mean(-1, keepdims=True); a = (a * .88 + g * .12) * .86 + .018                       # years under tube light
    a *= 1 - np.exp(-edge / 14)[..., None] * np.array([.05, .10, .20]); a *= 1 + R.normal(0, .012, a.shape[:2])[..., None]; r, c = divmod(k, 4)
    sl = np.s_[r * 690:(r + 1) * 690, c * 512:(c + 1) * 512]; col[sl] = a; nm[sl][..., 0] = .5 + .006 * np.sin(x / 512 * 6.28 + k); nm[sl][..., 2] = .06
s = 9; nx, ny = W // s + 1, 590 // s + 1; Y, X = np.mgrid[0:590, 0:W]
for k, n in enumerate(['river', 'land']):
    a = lin(Image.open(f'{src}/mural-{n}.png')); rng = np.random.default_rng(20 + k); jx, jy = X + np.sin(Y / 47 + k) * 2.2, Y + np.sin(X / 83 + k * 2) * 2.6; ci, cj = np.clip((jx // s).astype(int), 0, nx - 1), np.clip((jy // s).astype(int), 0, ny - 1)
    q = np.zeros((ny, nx, 3)); w = np.zeros((ny, nx)); np.add.at(w, (cj, ci), 1)
    for i in range(3): np.add.at(q[..., i], (cj, ci), a[..., i])
    q /= np.maximum(w, 1)[..., None]; q *= rng.uniform(.80, 1.16, (ny, nx, 1)); q += rng.normal(0, .008, q.shape); fx, fy = jx / s - np.floor(jx / s), jy / s - np.floor(jy / s); d = np.minimum(np.minimum(fx, 1 - fx), np.minimum(fy, 1 - fy)) * s; f = np.clip(d - .55, 0, 1)
    lost = rng.random((ny, nx)) > .9985; f = f * ~lost[cj, ci]; o = np.s_[1380 + k * 590:1970 + k * 590, :]; col[o] = np.clip(q[cj, ci], 0, 1) * f[..., None] * .92 + np.array([.16, .15, .135]) * (1 - f[..., None])
    t = rng.normal(0, .022, (ny, nx, 2)); bev = np.clip(1 - d / 2.4, 0, 1) * f; sx = np.where(fx < .5, -1, 1) * (np.minimum(fx, 1 - fx) <= np.minimum(fy, 1 - fy)); sy = np.where(fy < .5, 1, -1) * (np.minimum(fx, 1 - fx) > np.minimum(fy, 1 - fy))
    nm[o] = np.stack([.5 + t[cj, ci, 0] * f + sx * bev * .16, .5 + t[cj, ci, 1] * f + sy * bev * .16, .10 + .75 * (1 - f)], -1)
c = np.clip(col, 0, 1); Image.fromarray(((np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)) * 255 + .5).astype('u1')).save(out + '/art_a.webp', quality=88, method=6); Image.fromarray((np.clip(nm, 0, 1) * 255 + .5).astype('u1')).save(out + '/art_n.webp', quality=90, method=6)

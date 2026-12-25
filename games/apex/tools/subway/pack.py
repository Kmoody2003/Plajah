"""The baked arrays as the game's textures: light.webp (what each surface receives, up to RANGE) and room.webp (wall, ceiling and floor seen square on, for
reflections). Both are plain sRGB pictures, so the graphics card decodes and filters them in linear light.

  python tools/subway/pack.py <bake dir> <kit dir> <out dir>
"""
import sys, json
import numpy as np, cv2
from PIL import Image
src, kit, out = sys.argv[1:4]; RANGE, ROOM = 2.0, 2.0; R = np.random.default_rng(3); meta = json.load(open(kit + '/meta.json'))
def enc(a, rng, dither=.5):
    c = np.clip(a / rng, 0, 1); s = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055) * 255; return np.clip(s + .5 + (R.random(s.shape) - .5) * dither, 0, 255).astype('u1')
a = np.load(src + '/light.npy').astype('f4'); lit = a.sum(-1) > 0; rows = -(-(meta['rows'] + 4) // 4) * 4
b = cv2.bilateralFilter(np.log(a + .004), 5, .10, 1.4); b = np.exp(b) - .004; b[~lit] = 0                                     # what noise is left, on each surface by itself (edges and shadows keep their step)
Image.fromarray(enc(b[:rows], RANGE)).save(out + '/light.webp', quality=95, method=6)
z = np.load(src + '/room.npz'); H = 512; im = np.zeros((H, 2048, 3), 'f4')
for n, y0, h in (('wall', 0, 160), ('ceil', 176, 160), ('floor', 352, 160)):
    q = cv2.resize(z[n], (2048, 128), interpolation=cv2.INTER_AREA); im[y0:y0 + h] = np.pad(q, ((16, 16), (0, 0), (0, 0)), mode='edge')
Image.fromarray(enc(im, ROOM)).save(out + '/room.webp', quality=92, method=6)
json.dump(dict(hash=meta['hash'], rows=rows, range=RANGE, room=ROOM), open(out + '/station.json', 'w')); print(rows, 'over range', float((a[lit].max(-1) > RANGE).mean()), 'p50', np.percentile(a[lit], 50))

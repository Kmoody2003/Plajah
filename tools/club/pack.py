"""A room's baked arrays as the textures the channel and the game load: light.webp (what each surface receives from the house's own fixtures), stage.webp (the same
from the stage spots), env.webp (the room seen from the middle of the house, for reflections), room.json (the model's hash, the rows used, what white means in each).
All three are plain sRGB pictures, so the graphics card decodes and filters them in linear light.

  python tools/club/pack.py <bake dir>/<room> <kit dir>/<room> <out dir>/<room>
"""
import sys, json, os
import numpy as np, cv2
from PIL import Image
src, kit, out = sys.argv[1:4]; os.makedirs(out, exist_ok=True); R = np.random.default_rng(3); meta = json.load(open(kit + '/meta.json')); rows = min(2048, -(-(meta['rows'] + 4) // 4) * 4)
def enc(a, rng, dither=.5):
    c = np.clip(a / rng, 0, 1); s = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055) * 255; return np.clip(s + .5 + (R.random(s.shape) - .5) * dither, 0, 255).astype('u1')
info = dict(id=meta['id'], hash=meta['hash'], rows=rows, eye=meta['eye'])
for n, key in (('house', 'light'), ('stage', 'stage')):
    a = np.load(f'{src}/{n}.npy').astype('f4'); lit = a.sum(-1) > 0; rng = float(np.clip(np.percentile(a[lit].max(-1), 98.5) * 1.5, .25, 4)) if lit.any() else 1.0   # right beside a lamp the wall may clip: the dim walls need the steps more
    b = cv2.bilateralFilter(np.log(a + .002), 5, .12, 1.4); b = np.exp(b) - .002; b[~lit] = 0                              # what noise is left, on each surface by itself (edges and shadows keep their step)
    # rows run up the picture in the bake (v up); a web picture's first row is its top, and the loaders flip it back
    Image.fromarray(enc(b[:rows][::-1], rng)).save(f'{out}/{key}.webp', quality=95, method=6); info[key + 'Range'] = round(rng, 4)
    print(n, 'range', round(rng, 3), 'p50', round(float(np.percentile(a[lit], 50)), 4), 'over', round(float((a[lit].max(-1) > rng).mean()), 5))
e = np.load(src + '/env.npy').astype('f4'); e = np.roll(e, -e.shape[1] // 4, 1)   # the bake looks at the band in the middle of the picture; the usual panorama has +x there
rng = float(np.clip(np.percentile(e.max(-1), 99.5) * 1.1, 1, 16)); Image.fromarray(enc(e[::-1], rng)).save(out + '/env.webp', quality=92, method=6); info['envRange'] = round(rng, 4)
json.dump(info, open(out + '/room.json', 'w')); print(meta['id'], rows, 'rows', [os.path.getsize(f'{out}/{f}') // 1024 for f in ('light.webp', 'stage.webp', 'env.webp')], 'KB')

"""The observation car's baked arrays as the textures the game loads: lamps.webp and day.webp (what each surface receives), env-lamps.webp and env-day.webp (the coach
from the player's eye, for reflections), coach.json (the model's hash, the rows used, what full white means in each).
  python tools/coach/pack.py <lamps bake dir> <day bake dir> <kit dir> <out dir>
"""
import sys, json, os
import numpy as np, cv2
from PIL import Image
A, B, kit, out = sys.argv[1:5]; os.makedirs(out, exist_ok=True); R = np.random.default_rng(3); meta = json.load(open(kit + '/meta.json')); rows = min(2048, -(-(meta['rows'] + 4) // 4) * 4)
def enc(a, rng):
    c = np.clip(a / rng, 0, 1); s = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055) * 255; return np.clip(s + .5 + (R.random(s.shape) - .5) * .5, 0, 255).astype('u1')
info = dict(hash=meta['hash'], rows=rows, eye=meta['eye'])
for d, n in ((A, 'lamps'), (B, 'day')):
    a = np.load(f'{d}/{n}.npy').astype('f4'); lit = a.sum(-1) > 0; rng = float(np.clip(np.percentile(a[lit].max(-1), 98.5) * 1.5, .25, 4))
    b = cv2.bilateralFilter(np.log(a + .002), 5, .12, 1.4); b = np.exp(b) - .002; b[~lit] = 0
    Image.fromarray(enc(b[:rows][::-1], rng)).save(f'{out}/{n}.webp', quality=94, method=6); info[n + 'Range'] = round(rng, 4)
    e = np.roll(np.load(f'{d}/env-{n}.npy').astype('f4'), -256, 1); rng = float(np.clip(np.percentile(e.max(-1), 99.5) * 1.1, 1, 16)); Image.fromarray(enc(e[::-1], rng)).save(f'{out}/env-{n}.webp', quality=92, method=6); info[f'env{n.capitalize()}Range'] = round(rng, 4)
json.dump(info, open(out + '/coach.json', 'w')); print(info, [(f, os.path.getsize(f'{out}/{f}') // 1024) for f in sorted(os.listdir(out))])

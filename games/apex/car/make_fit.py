"""fit.json for a car from its cut-out side view (views/tt/left_* has the nose to the right, right_* to the left):
length/width/height and the roof profile game_ready.py's nose finder matches against.
  python -I make_fit.py <car folder> --length 4.6 --width 1.96 [--height h]   (height from the side view's aspect when omitted)"""
import glob, json, sys
from pathlib import Path
import numpy as np
from PIL import Image
folder = Path(sys.argv[1])
arg = lambda n, d=None: float(sys.argv[sys.argv.index(n) + 1]) if n in sys.argv else d
L, W = arg('--length'), arg('--width')
side = sorted(x for x in glob.glob(str(folder / 'views/tt/left_*.png')) if 'left_front' not in x)
flip = False
if not side:
    side = sorted(x for x in glob.glob(str(folder / 'views/tt/right_*.png')) if 'right_front' not in x); flip = True     # nose to the left: flip so it points right
a = np.asarray(Image.open(side[0]).convert('RGBA'))[..., 3] > 128
if flip: a = a[:, ::-1]
ys, xs = np.nonzero(a)
a = a[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
h_px, w_px = a.shape
H = arg('--height', round(L * h_px / w_px, 3))
prof = []
for i in range(61):
    c = min(w_px - 1, int((w_px - 1) * (1 - i / 60)))                                # from the nose (right edge) to the tail
    col = np.nonzero(a[:, c])[0]
    top = (h_px - col.min()) / h_px * H if len(col) else 0.0
    bot = (h_px - col.max()) / h_px * H if len(col) else 0.0
    prof.append({'z': round(L / 2 - L * i / 60, 4), 'top': round(top, 4), 'bot': round(bot, 4)})
fit = {'length': L, 'width': W, 'height': H, 'source': Path(side[0]).name, 'profile': prof}
(folder / 'fit.json').write_text(json.dumps(fit, indent=1))
print(folder.name, 'L', L, 'W', W, 'H', H, 'from', Path(side[0]).name)

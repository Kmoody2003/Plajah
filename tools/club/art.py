"""art.mjs's sheet as the rooms' poster picture: prints a little faded, yellowed toward the edges, the paper slightly cockled.   python tools/club/art.py <art dir> <tex dir>"""
import sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
src, out = sys.argv[1:3]; R = np.random.default_rng(4)
a = np.asarray(Image.open(src + '/sheet.png').convert('RGB'), 'f8') / 255; a = np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4); H, W = a.shape[:2]
y, x = np.mgrid[0:H, 0:W]; lx, ly = x % 512, y % 744; edge = np.minimum(np.minimum(lx, 511 - lx), np.minimum(ly, 743 - ly)); g = a.mean(-1, keepdims=True)
a = (a * .86 + g * .14) * .84 + .02; a *= 1 - np.exp(-edge / 16)[..., None] * np.array([.06, .12, .24]); a *= 1 + G(R.normal(0, 1, (H, W)), 1.2)[..., None] * .03
cock = G(R.normal(0, 1, (H, W)), 60); cock /= cock.std(); fold = (np.abs(ly - 372) < 1.2) * 1.0; a *= 1 - fold[..., None] * .12
h = cock * .0008 - G(fold, 1.5) * .0006; dy, dx = np.gradient(h); dx *= 700; dy *= 700; k = 1 / np.sqrt(dx**2 + dy**2 + 1)
nm = np.stack([-dx * k * .5 + .5, dy * k * .5 + .5, np.full((H, W), .62) + fold * .1], -1); c = np.clip(a, 0, 1)
Image.fromarray((np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055) * 255 + .5).astype('u1')).save(out + '/poster_a.webp', quality=90, method=6); Image.fromarray((np.clip(nm, 0, 1) * 255 + .5).astype('u1')).save(out + '/poster_n.webp', quality=90, method=6); print('poster sheet', W, H)

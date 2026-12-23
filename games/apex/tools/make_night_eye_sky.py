"""sky2_night.jpg is a long exposure: thousands of stars and a galaxy no eye sees. This makes sky2_night_eye.jpg from it: a dark sky with the
galaxy as a faint, nearly colourless band and no stars (tsl/nightSkyTsl.ts draws those, so they stay sharp and thin out over a city).
Run from the repo root: python games/apex/tools/make_night_eye_sky.py"""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, median_filter
D = 'public/games/apex/tex/'
im = np.asarray(Image.open(D + 'sky2_night.jpg').convert('RGB')).astype(np.float32) / 255
lin = np.where(im <= .04045, im / 12.92, ((im + .055) / 1.055) ** 2.4)
h, w = lin.shape[:2]
wrap = lambda a: np.concatenate([a[:, -256:], a, a[:, :256]], 1)
lum = wrap(lin @ np.array([.2126, .7152, .0722], np.float32))
rgb = np.stack([gaussian_filter(median_filter(wrap(lin[..., c]), 11), 1.5) for c in range(3)], -1)      # stars out, cloud shapes kept
soft = rgb @ np.array([.2126, .7152, .0722], np.float32)
floor = np.percentile(soft[:, 256:-256], 30, axis=1)[:, None]                                          # each row's plain sky, so only the band is left
floor = gaussian_filter(floor, (12, 0))
band = np.clip(soft - floor * 1.1, 0, None)
band = band / np.percentile(band[: h // 2], 98)
body = band / (1 + band * .30)
wide = gaussian_filter(body, 16)
dust = np.clip(lum - soft, 0, .30) * 7 * np.clip(wide * 1.6, 0, 1)                                   # unresolved stars: the grain that tells it from cloud
band = gaussian_filter(body, 1.6) * .95 + wide * .40 + gaussian_filter(dust, .6)
band = 2.0 * np.tanh(np.clip(band, 0, None) / 2.0)
hue = rgb / np.maximum(soft[..., None], 1e-4)
hue = 1 + (np.clip(hue, .5, 1.6) - 1) * .3                                                             # the eye sees almost no colour in it
up = np.clip(np.sin((.5 - (np.arange(h) + .5) / h) * np.pi), -1, 1)[:, None, None]
u = np.clip(up, 0, 1)
sky = np.array([.018, .025, .038]) * (1 - u ** .45) + np.array([.0055, .0085, .0170]) * u ** .45
rise = np.clip((u - .03) / .25, 0, 1)                                                                  # thick air hides it at the horizon
out = sky + band[:, 256:-256, None] * hue[:, 256:-256] * np.array([.026, .028, .034]) * rise
down = np.clip(-up / .35, 0, 1)
out = np.where(up < 0, out * (1 - .75 * down), out)
s = np.where(out <= .0031308, out * 12.92, 1.055 * np.clip(out, 1e-6, 1) ** (1 / 2.4) - .055) * 255
s += np.random.default_rng(7).uniform(-.5, .5, (h, w, 1))                                              # dither: smooth dark gradients band in 8 bits
Image.fromarray(np.clip(s + .5, 0, 255).astype(np.uint8)).save(D + 'sky2_night_eye.jpg', quality=96, subsampling=0)
print('mean', out[: h // 2].mean((0, 1)).round(4))

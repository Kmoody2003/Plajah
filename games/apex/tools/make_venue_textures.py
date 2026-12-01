"""
Neutral-toned copies of the small ground textures for the venues and trails (public/games/apex/tex/venue_*.jpg). The originals are strongly tinted
(dirt.jpg averages a red-orange, sand.jpg orange, asphalt_plain.jpg near-black), and a material can only darken a texture, so the venues read maroon, orange
and black. Each copy keeps the texture's detail (its luminance pattern) and is recoloured so its average is a believable ground colour.
"""
import os
import numpy as np
from PIL import Image

TEX = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'public', 'games', 'apex', 'tex')
JOBS = [('dirt.jpg', 'venue_dirt.jpg', (128, 110, 90), 0.35), ('sand.jpg', 'venue_sand.jpg', (206, 190, 160), 0.3), ('asphalt_plain.jpg', 'venue_asphalt.jpg', (92, 92, 94), 0.0)]

for src, dst, target, keep in JOBS:
    im = np.asarray(Image.open(os.path.join(TEX, src)).convert('RGB')).astype(np.float32)
    lum = im @ np.array([0.299, 0.587, 0.114], np.float32)
    lum = lum / lum.mean()                                        # the detail, around 1
    tint = np.array(target, np.float32)
    hue = im / np.maximum(1, im.mean(axis=(0, 1)))                # a little of the original colour variation, normalised
    out = tint * lum[..., None] * (1 - keep) + tint * hue * keep
    Image.fromarray(np.clip(out, 0, 255).astype(np.uint8)).save(os.path.join(TEX, dst), quality=88)
    print(dst, tuple(int(v) for v in np.clip(out, 0, 255).mean(axis=(0, 1))))

"""
Re-cut the depressed freeway's hole (the alpha channel) in the existing street mask after plan_trench.py changes trench.json, without rebuilding the rest of the mask
or the tiles (build_city_mask.py does both, and needs the source art). Same rule as build_city_mask.py: A = 0 wherever the trench bed is more than 1 m down.
Run after plan_trench.py:  python games/apex/tools/cut_trench_mask.py
"""
import json, os
import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"))
meta = json.load(open(os.path.join(OUT, "city_mask.json")))
im = np.array(Image.open(os.path.join(OUT, "city_mask.png")).convert("RGBA"))
H, W = im.shape[:2]
MPP, x0, z0 = meta["mpp"], meta["x0"], meta["z0"]
px = lambda p: (int((p[0] - x0) / MPP), int((p[1] - z0) / MPP))
alpha = np.full((H, W), 255, np.uint8)
for l in json.load(open(os.path.join(OUT, "trench.json")))["lines"]:
    pts, dep, half = l["xz"], l["depth"], l["half"]
    for a_, b_, da, db in zip(pts[:-1], pts[1:], dep[:-1], dep[1:]):
        if min(da, db) > 1.0:
            cv2.line(alpha, px(a_), px(b_), 0, max(1, int(2 * (half + 1.2) / MPP)), cv2.LINE_AA)
before = int((im[..., 3] < 128).sum())
im[..., 3] = alpha
Image.fromarray(im).save(os.path.join(OUT, "city_mask.png"), compress_level=3)
print("trench cut px", before, "->", int((alpha < 128).sum()))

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
SUB = 8   # polygons are filled at 1/8 pixel (cv2 shift) so the slopes' edges are smooth
for l in json.load(open(os.path.join(OUT, "trench.json")))["lines"]:
    pts, dep, half = l["xz"], l["depth"], l["half"]
    if "es" not in l:
        for a_, b_, da, db in zip(pts[:-1], pts[1:], dep[:-1], dep[1:]):
            if min(da, db) > 1.0:
                cv2.line(alpha, px(a_), px(b_), 0, max(1, int(2 * (half + 1.2) / MPP)), cv2.LINE_AA)
        continue
    # a line with its own sides (plan_trench.py "es": the top of the cut each side, a wall's or an embankment's): each segment is a quad from the
    # centre line out to each side's top
    xz = np.array(pts, float); n = len(xz); es = np.array(l["es"], float)
    tan = np.gradient(xz, axis=0); tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-6)
    nrm = np.stack([-tan[:, 1], tan[:, 0]], 1)
    sp = lambda q: [int(round((q[0] - x0) / MPP * SUB)), int(round((q[1] - z0) / MPP * SUB))]
    for i in range(n - 1):
        if min(dep[i], dep[i + 1]) <= 1.0: continue
        for si, side in enumerate((1, -1)):
            quad = [xz[i], xz[i + 1], xz[i + 1] + nrm[i + 1] * side * es[i + 1, si], xz[i] + nrm[i] * side * es[i, si]]
            cv2.fillPoly(alpha, [np.array([sp(q) for q in quad], np.int32)], 0, cv2.LINE_AA, 3)
before = int((im[..., 3] < 128).sum())
im[..., 3] = alpha
Image.fromarray(im).save(os.path.join(OUT, "city_mask.png"), compress_level=3)
print("trench cut px", before, "->", int((alpha < 128).sum()))

"""headCrops.py — the front and side heads of a turnaround sheet, cut out and enlarged for image-to-3D.

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/avatar/headCrops.py <sheet.jpg> <outDir> <look>

Finds the figures with rembg (u2net) on the whole sheet, left to right; the first is the front view, the second the
side view (turnaround sheets: front | side | back). Each head = the top of its figure down to the chin (from the
figure's own height), squared, background removed, enlarged to 768 px with a transparent margin.
Writes <look>-front.png and <look>-side.png (when a side view is found) and <look>-heads.json.
"""
import json
import os
import sys

import numpy as np
from PIL import Image

os.environ.setdefault("U2NET_HOME", r"D:\Plajah Models\u2net")
import rembg  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from upscale import upscale4  # noqa: E402

sheet, out_dir, look = sys.argv[1], sys.argv[2], sys.argv[3]
os.makedirs(out_dir, exist_ok=True)
img = Image.open(sheet).convert("RGB")
W, H = img.size
session = rembg.new_session("u2net", providers=["CPUExecutionProvider"])
cut = rembg.remove(img, session=session)
alpha = np.asarray(cut)[:, :, 3] > 128

# figures: runs of columns with a tall foreground
col = alpha.sum(0)
runs, start = [], None
for x in range(W):
    on = col[x] > H * 0.15
    if on and start is None:
        start = x
    if (not on or x == W - 1) and start is not None:
        if x - start > W * 0.03:
            runs.append((start, x))
        start = None
figs = []
for x0, x1 in runs:
    ys = np.where(alpha[:, x0:x1].any(1))[0]
    figs.append({"x0": int(x0), "x1": int(x1), "y0": int(ys.min()), "y1": int(ys.max())})

def head(fig, name):
    h = fig["y1"] - fig["y0"]
    top, bottom = fig["y0"], fig["y0"] + int(h * 0.15)
    rows = alpha[top:bottom, fig["x0"]:fig["x1"]]
    xs = np.where(rows.any(0))[0] + fig["x0"]
    cx = (xs.min() + xs.max()) / 2
    side = max(bottom - top, xs.max() - xs.min()) * 1.12
    box = (int(cx - side / 2), int(top - side * 0.06), int(cx + side / 2), int(top - side * 0.06 + side))
    # 4x more pixels (RealESRGAN, on this PC), then cut out on the sharp copy
    big = upscale4(img.crop(box))
    if name == 'front':
        big.save(os.path.join(out_dir, f"{look}-face.png"))           # the sharp face, with its backdrop, for landmarks
    crop = rembg.remove(big, session=session).resize((640, 640), Image.LANCZOS)
    canvas = Image.new("RGBA", (768, 768), (0, 0, 0, 0))
    canvas.paste(crop, (64, 64), crop)
    canvas.save(os.path.join(out_dir, f"{look}-{name}.png"))
    return {"box": box, "px": int(side)}

info = {"figures": figs, "sheet": os.path.basename(sheet)}
if figs:
    info["front"] = head(figs[0], "front")
if len(figs) > 1:
    # side view: narrower than the front (a profile), and not a back view of the same width
    w0 = figs[0]["x1"] - figs[0]["x0"]
    for f in figs[1:]:
        if (f["x1"] - f["x0"]) < w0 * 0.85:
            info["side"] = head(f, "side")
            info["sideFacing"] = "left"
            break
json.dump(info, open(os.path.join(out_dir, f"{look}-heads.json"), "w"), indent=1)
print(json.dumps({k: v for k, v in info.items() if k != "figures"}))

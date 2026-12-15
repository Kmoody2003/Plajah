"""sheetTurntable.py — DEVELOPMENT: a head "turntable" clip from a look's turnaround sheet + portrait, for a look that has
no turntable video (headFromTurntable.ts then runs on it like any clip).

    python -P scripts/avatar/sheetTurntable.py <sheet.jpg> <portrait.jpg> <out_<hash>.mp4>
    HEAD_CLIPS=<out folder> npx tsx scripts/avatar/headFromTurntable.ts <look>     (LOOK_TURNTABLES[look] = <hash>)

The sheet is a 2x2 turnaround (front, 3/4, profile, back; one camera, one scale). The portrait is warped onto the sheet
front's scale (eye/mouth/chin landmarks) and stands in for the front: it carries the face's detail. The turn runs
portrait -> 3/4 -> profile -> back -> mirrored profile -> mirrored 3/4 (no mirrored portrait: averaged
with the real one it doubles the eyes and mouth). Bake with TT_VIEW_POW=8 so each texel takes the squarest frame. Left half of each frame = the head (the pipeline tracks the
left half). First used for Rhea (docs/apex-elohim/anchor/), 2026-12-14.
"""
import os
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

SHEET, PORTRAIT, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
HEADSHEET = sys.argv[4] if len(sys.argv) > 4 else None   # optional: a 3x2 head sheet, top row front | 3/4 | profile (one camera)
DEV = r"D:\Plajah Models\dev-only"
lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=os.path.join(DEV, "face_landmarker.task")), num_faces=1))


def marks(bgr):
    r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB).copy()))
    if not r.face_landmarks:
        return None
    h, w = bgr.shape[:2]
    return np.array([[q.x * w, q.y * h] for q in r.face_landmarks[0]])


sheet = cv2.imread(SHEET)
H, W = sheet.shape[:2]
mx, my = W // 2, H // 2
panels = {"front": sheet[:my, :mx], "q": sheet[:my, mx:], "prof": sheet[my:, :mx], "back": sheet[my:, mx:]}
BOX = 440                                # crop box (sheet px) around the head

# the head's place in each panel: face landmarks where there is a face; profile/back by the dark (hair+skin) mass
def head_center(p, name):
    m = marks(p)
    if m is not None and name in ("front", "q"):
        c = m[[10, 152]].mean(0)                       # forehead top .. chin
        return float(c[0]), float(c[1]), m
    g = cv2.cvtColor(p, cv2.COLOR_BGR2GRAY).astype(np.float32)
    bg = np.median(g[:40, :])
    top = g[: int(p.shape[0] * 0.2)]
    mask = np.abs(top - bg) > 18
    ys, xs = np.where(mask)
    y0 = ys.min()
    band = mask[y0: y0 + 120]
    xs2 = np.where(band)[1]
    return float(np.median(xs2)), None, None


cf = head_center(panels["front"], "front")
port = cv2.imread(PORTRAIT)
mp_ = marks(port)
span = lambda m: float(np.linalg.norm(m[[33, 133]].mean(0) - m[[362, 263]].mean(0)))
UP = min(5.0, span(mp_) / span(cf[2]))                 # the sheet's crops come up to the portrait's own detail
print("sheet scale-up", round(UP, 2))
cy = cf[1]                                           # same camera, same person: the head sits at the same height in every panel
crops = {}
for k, p in panels.items():
    cx, y, m = head_center(p, k)
    yy = cy if y is None else y
    x0, y0 = int(cx - BOX / 2), int(yy - BOX / 2 - 20)
    p = p.copy(); bgc = np.median(p[40:120, 20:120].reshape(-1, 3), 0)
    dark = p.mean(2) < 40                                 # the sheet's black dividers -> backdrop grey: only lines that run (nearly)
    rows, cols = dark.mean(1) > 0.6, dark.mean(0) > 0.6   # the whole panel, at its edges; dark hair is not a divider
    edge = lambda n: (np.arange(n) < 25) | (np.arange(n) >= n - 25)
    rows &= edge(len(rows)); cols &= edge(len(cols))
    p[np.ix_(rows, np.ones(p.shape[1], bool))] = bgc; p[:, cols] = bgc
    pad = cv2.copyMakeBorder(p, BOX, BOX, BOX, BOX, cv2.BORDER_CONSTANT, value=[int(v) for v in bgc])
    c = pad[y0 + BOX: y0 + 2 * BOX, x0 + BOX: x0 + 2 * BOX]
    crops[k] = cv2.resize(c, None, fx=UP, fy=UP, interpolation=cv2.INTER_LANCZOS4)
    print(k, "head centre", round(cx), round(yy), "face" if m is not None else "outline")

S = crops["front"].shape[0]
# the portrait onto the front crop's scale and place: similarity from eye corners + mouth corners + chin
mf = marks(crops["front"])
ids = [33, 133, 362, 263, 61, 291, 1, 152, 10]
A, _ = cv2.estimateAffinePartial2D(mp_[ids].astype(np.float32), mf[ids].astype(np.float32))
pbg = np.median(port[20:200, 20:200].reshape(-1, 3), 0)
pw = cv2.warpAffine(port, A, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_CONSTANT, borderValue=[int(v) for v in pbg])
print("portrait scale", round(float(np.hypot(A[0, 0], A[0, 1])), 3))
crops["portrait"] = pw

seq = [("portrait", 0, 5), ("q", 0, 5), ("prof", 0, 9), ("back", 0, 9), ("prof", 1, 9), ("q", 1, 5)]
if HEADSHEET:
    # a head-only sheet: its front, 3/4 and profile carry the face at full detail. One similarity (its front's landmarks onto the
    # body sheet's front crop) places all three, so they keep their common scale, and the body sheet's back fits between them.
    hs = cv2.imread(HEADSHEET); hh, hw = hs.shape[:2]; pw3, ph2 = hw // 3, hh // 2
    m_ = 30                                              # inside the panel's border and divider lines
    top = [hs[m_:ph2 - m_, i * pw3 + m_:(i + 1) * pw3 - m_] for i in range(3)]
    mh = marks(top[0])
    B, _ = cv2.estimateAffinePartial2D(mh[ids].astype(np.float32), mf[ids].astype(np.float32))
    hbg = np.median(top[0][20:200, 20:200].reshape(-1, 3), 0)
    for k, im in zip(("hfront", "hq", "hprof"), top):
        crops[k] = cv2.warpAffine(im, B, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
    print("head sheet scale", round(float(np.hypot(B[0, 0], B[0, 1])), 3))
    seq = [("hfront", 0, 5), ("hq", 0, 5), ("hprof", 0, 9), ("back", 0, 9), ("hprof", 1, 9), ("hq", 1, 5)]
    # Also export the bottom row expression panels (smile, frown, surprise) + their 478 landmarks
    # so solveExpressions.ts / learnCorrectives.ts can calibrate per-character expressions from the sheet.
    import json
    bot = [hs[ph2 + m_:hh - m_, i * pw3 + m_:(i + 1) * pw3 - m_] for i in range(3)]
    expr_dir = os.path.splitext(OUT)[0] + "-expressions"
    os.makedirs(expr_dir, exist_ok=True)
    expr_records = []
    for ename, eim in zip(("smile", "frown", "surprise"), bot):
        ew = cv2.warpAffine(eim, B, (S, S), flags=cv2.INTER_AREA, borderMode=cv2.BORDER_REPLICATE)
        epath = os.path.join(expr_dir, f"expr-{ename}.jpg")
        cv2.imwrite(epath, ew)
        em = marks(ew)
        if em is not None:
            expr_records.append({"name": ename, "image": epath, "xy": np.round(em, 1).tolist()})
    if expr_records:
        with open(os.path.splitext(OUT)[0] + "-expressions.json", "w", encoding="utf-8") as ef:
            json.dump({"size": S, "neutral": np.round(marks(crops["hfront"]), 1).tolist() if marks(crops["hfront"]) is not None else None, "expressions": expr_records}, ef)
        print("exported", len(expr_records), "expression calibration panels ->", expr_dir)

# never the mirrored portrait: a face is not symmetric, its mirror ghosts a second set of features onto the front   # no sheet front: blurry, it would smear the portrait's face
vw = cv2.VideoWriter(OUT, cv2.VideoWriter_fourcc(*"mp4v"), 12, (2 * S, S))
os.makedirs(os.path.splitext(OUT)[0] + "-frames", exist_ok=True)
n = 0
for k, flip, reps in seq:
    img = crops[k][:, ::-1] if flip else crops[k]
    fr = np.zeros((S, 2 * S, 3), np.uint8); fr[:, :S] = img
    cv2.imwrite(os.path.join(os.path.splitext(OUT)[0] + "-frames", f"{n:02d}-{k}{'-m' if flip else ''}.jpg"), img)
    for _ in range(reps):
        vw.write(fr); n += 1
vw.release()
print("frames", n, "size", 2 * S, S, "->", OUT)

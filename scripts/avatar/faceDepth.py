"""faceDepth.py — DEVELOPMENT: the face's fine shape from the turntable's frames, as depth, on top of the landmark fit.

    python -P scripts/avatar/faceDepth.py <clip.mp4> <look>          (system Python: onnxruntime, mediapipe, cv2)

The head fit (fitHead.ts) moves the cage through ~400 tracked landmarks and the outlines; between them the surface
is only smoothed. Here a monocular depth model (Depth Anything V2, D:/Plajah Models/depth-anything-v2-small) reads
each near-frontal frame (front, the 3/4s). Its depth is relative: per frame it is matched to the fitted head's own
depth over the face (a robust affine fit), and what is left — cheekbones, the nose bridge, lip volume, the sockets —
is the face's shape the landmarks missed. The frames are combined, weighted by how squarely each sees a point,
taken along the surface normal, smoothed over the mesh, faded out at the face's edge and capped.

Reads heads/<look>-lm3d.json, <look>-plajah.json, <look>-plajah.L1.glb (the level games wear).
Writes heads/<look>-detail.json {level: 1, disp: per L1 vertex, metres along the normal, report} and
<look>-detail.jpg (the depth read, the fitted head's depth and the detail, front view).
"""
import json
import os
import struct
import sys

import cv2
import mediapipe as mp
import numpy as np
import onnxruntime as ort
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
DEV = r"D:\Plajah Models\dev-only"
DEPTH = r"D:\Plajah Models\depth-anything-v2-small\model.onnx"
CAP_MM = float(os.environ.get("DETAIL_CAP_MM", "4"))
clip, look = sys.argv[1], sys.argv[2]

lm = json.load(open(os.path.join(HEADS, f"{look}-lm3d.json"), encoding="utf-8"))
fit = json.load(open(os.path.join(HEADS, f"{look}-plajah.json"), encoding="utf-8"))
sf, Rf, tf = fit["sim"]["s"], np.array(fit["sim"]["R"]), np.array(fit["sim"]["t"])


def load(path):
    b = open(path, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    def acc(i, dt, n):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(b, dt, a["count"] * (n if a["type"] != "SCALAR" else 1), o + v.get("byteOffset", 0)).reshape(-1, n)
    return acc(0, np.float32, 3).astype(np.float64), acc(1, np.float32, 3).astype(np.float64), acc(3, np.uint32, 3).astype(np.int64)


P, N, T = load(os.path.join(HEADS, f"{look}-plajah.L1.glb"))
nV = len(P)
# neighbours (for smoothing)
nb = [[] for _ in range(nV)]
for a, b, c in T:
    nb[a] += [b, c]; nb[b] += [a, c]; nb[c] += [a, b]
nb = [np.unique(x) for x in nb]
deg = max(len(x) for x in nb)
NB = np.full((nV, deg), -1, np.int64)
for i, x in enumerate(nb):
    NB[i, :len(x)] = x
NBm = NB >= 0; NBc = np.maximum(NBm.sum(1), 1); NB0 = np.where(NBm, NB, 0)


def nmean(f):
    return (f[NB0] * NBm).sum(1) / NBc


# the tracked landmarks on the fitted head: there the fit is right (sub-millimetre), so what the depth model says
# there is its own error; that error, spread smoothly between the landmarks, is taken off before anything is kept
pts = np.array(lm["points"], np.float64)
LP = sf * pts @ Rf.T + tf
lmv = np.unique([int(np.argmin(((P - q) ** 2).sum(1))) for q in LP])

sess = ort.InferenceSession(DEPTH, providers=["CPUExecutionProvider"])
lmk = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=os.path.join(DEV, "face_landmarker.task")), num_faces=1))
OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
        172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]
EYE_L = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246]
EYE_R = [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398]


def depth_of(rgb):
    x = cv2.resize(rgb, (518, 518), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    x = (x - [0.485, 0.456, 0.406]) / [0.229, 0.224, 0.225]
    out = sess.run(None, {"pixel_values": x.transpose(2, 0, 1)[None].astype(np.float32)})[0][0]
    return cv2.resize(out, (rgb.shape[1], rgb.shape[0]), interpolation=cv2.INTER_CUBIC)


def face_mask(rgb):
    r = lmk.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb.copy()))
    if not r.face_landmarks:
        return None
    h, w = rgb.shape[:2]
    q = np.array([[p.x * w, p.y * h] for p in r.face_landmarks[0]], np.float32)
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [q[OVAL].astype(np.int32)], 255)
    span = np.linalg.norm(q[33] - q[263])
    m = cv2.erode(m, np.ones((3, 3), np.uint8), iterations=max(1, int(span * 0.06)))
    for eye in (EYE_L, EYE_R):                              # the eyeballs are their own meshes: not skin depth
        e = np.zeros_like(m); cv2.fillPoly(e, [q[eye].astype(np.int32)], 255)
        m[cv2.dilate(e, np.ones((3, 3), np.uint8), iterations=max(1, int(span * 0.03))) > 0] = 0
    return m > 0


cap = cv2.VideoCapture(clip)
W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) // 2, int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
views = []
for cm in sorted(lm["cameras"], key=lambda c: c["frame"]):
    if cm["w"] > 0.2 and abs(cm["theta"]) < 40 and all(abs(cm["theta"] - v["theta"]) > 8 for v in views):
        R = np.array(cm["R"]); M = (cm["s"] / sf) * R[:2] @ Rf.T
        views.append({"frame": cm["frame"], "theta": cm["theta"], "M": M, "t": np.array(cm["b"]) - M @ tf, "view": Rf @ R[2]})

acc, wsum = np.zeros((nV, 3)), np.zeros(nV)
report, check = [], None
for v in views:
    cap.set(cv2.CAP_PROP_POS_FRAMES, v["frame"]); ok, bgr = cap.read()
    rgb = cv2.cvtColor(bgr[:, :W], cv2.COLOR_BGR2RGB)
    xy = P @ v["M"].T + v["t"]; d = -(P @ v["view"]); facing = -(N @ v["view"])
    # visibility: the fitted head's own depth, nearest wins
    zb = np.full((H, W), -1e9, np.float32); q = np.round(xy[T] * 8).astype(np.int32); dm = d[T].max(1)
    for k in np.argsort(d[T].mean(1)):
        cv2.fillConvexPoly(zb, q[k], float(dm[k]), cv2.LINE_8, 3)
    # the head's square around the face, for the depth model
    x0, y0 = xy.min(0); x1, y1 = xy.max(0); c = ((x0 + x1) / 2, (y0 + y1) / 2); half = max(x1 - x0, y1 - y0) * 0.6
    X0, Y0 = int(max(0, c[0] - half)), int(max(0, c[1] - half)); X1, Y1 = int(min(W, c[0] + half)), int(min(H, c[1] + half))
    crop = rgb[Y0:Y1, X0:X1]
    D = np.zeros((H, W), np.float32); D[Y0:Y1, X0:X1] = depth_of(crop)
    fm = face_mask(rgb)
    if fm is None:
        continue
    xi, yi = np.clip(np.round(xy[:, 0]).astype(int), 0, W - 1), np.clip(np.round(xy[:, 1]).astype(int), 0, H - 1)
    vis = (facing > 0.3) & (d > zb[yi, xi] - 0.004) & fm[yi, xi]
    if vis.sum() < 300:
        continue
    y = D[yi, xi]
    # robust affine match of the model's depth to the head's: y ≈ a·d + b
    wgt = np.ones(vis.sum()); dv, yv = d[vis], y[vis]
    for _ in range(8):
        A = np.stack([dv, np.ones_like(dv)], 1) * wgt[:, None]
        a, b = np.linalg.lstsq(A, yv * wgt, rcond=None)[0]
        res = (yv - (a * dv + b)) / max(a, 1e-9)
        s = 1.4826 * np.median(np.abs(res)) + 1e-6
        wgt = 1 / np.maximum(1, np.abs(res) / (1.5 * s))
    if a <= 0:
        continue
    r = np.zeros(nV); r[vis] = (yv - b) / a - dv                 # metres toward the camera the face really is
    anchors = lmv[vis[lmv]]
    f = np.zeros(nV); f[anchors] = r[anchors]; fixed = np.zeros(nV, bool); fixed[anchors] = True
    for _ in range(300):                                          # harmonic spread of the model's error at the landmarks
        f = np.where(fixed, f, nmean(f))
    raw = float(np.sqrt(np.mean(r[vis] ** 2)))
    r = np.where(vis, r - f, 0)
    r = np.clip(r, -0.008, 0.008)
    w = np.where(vis, (facing - 0.3) ** 2, 0)
    acc += (-v["view"])[None, :] * (r * w)[:, None]; wsum += w
    corr = float(np.corrcoef(dv, yv)[0, 1])
    report.append({"frame": v["frame"], "theta": round(v["theta"], 1), "vertices": int(vis.sum()), "corr": round(corr, 3),
                   "rawMm": round(raw * 1000, 2), "anchors": int(len(anchors)),
                   "residualMm": round(float(np.sqrt(np.mean(r[vis] ** 2))) * 1000, 2)})
    if check is None:
        Dn = cv2.normalize(D[Y0:Y1, X0:X1], None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        zbn = zb[Y0:Y1, X0:X1].copy(); zbn[zbn < -1e8] = np.nan
        zbn = np.nan_to_num((zbn - np.nanmin(zbn)) / (np.nanmax(zbn) - np.nanmin(zbn) + 1e-9) * 255).astype(np.uint8)
        check = [cv2.cvtColor(crop, cv2.COLOR_RGB2BGR), cv2.cvtColor(Dn, cv2.COLOR_GRAY2BGR), cv2.cvtColor(zbn, cv2.COLOR_GRAY2BGR), (xy, vis, X0, Y0, crop.shape)]

seen = wsum > 1e-6
vec = np.zeros((nV, 3)); vec[seen] = acc[seen] / wsum[seen][:, None]
disp = (vec * N).sum(1)
# smooth over the mesh (the model's depth is noisy per pixel), and fade to nothing at the face's edge
conf = np.clip(wsum / (np.percentile(wsum[seen], 60) + 1e-9), 0, 1) if seen.any() else wsum
for _ in range(2):                                            # confidence spreads inward only: the border stays soft
    conf = np.minimum(conf, nmean(conf))
disp *= conf
for _ in range(int(os.environ.get("DETAIL_SMOOTH", "3"))):
    disp = 0.5 * disp + 0.5 * nmean(disp)
disp = np.clip(disp, -CAP_MM / 1000, CAP_MM / 1000)
rep = {"look": look, "views": report, "vertices": int((np.abs(disp) > 1e-4).sum()), "rmsMm": round(float(np.sqrt(np.mean(disp[seen] ** 2))) * 1000, 2) if seen.any() else 0,
       "maxMm": round(float(np.abs(disp).max()) * 1000, 2)}
json.dump({"level": 1, "disp": [round(float(x), 6) for x in disp], "report": rep}, open(os.path.join(HEADS, f"{look}-detail.json"), "w", encoding="utf-8"))
if check is not None:
    img, Dn, zbn, (xy, vis, X0, Y0, shp) = check
    det = np.full(shp[:2], 128, np.float32)
    for i in np.nonzero(np.abs(disp) > 1e-5)[0]:
        x, y = int(xy[i, 0] - X0), int(xy[i, 1] - Y0)
        if 0 <= x < shp[1] and 0 <= y < shp[0]:
            cv2.circle(det, (x, y), 2, float(128 + disp[i] / (CAP_MM / 1000) * 127), -1)
    det = cv2.applyColorMap(det.astype(np.uint8), cv2.COLORMAP_TWILIGHT_SHIFTED)
    cv2.imwrite(os.path.join(HEADS, f"{look}-detail.jpg"), cv2.resize(np.hstack([img, Dn, zbn, det]), None, fx=0.5, fy=0.5))
print(json.dumps(rep))

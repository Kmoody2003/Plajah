"""headLandmarkBinding.py — DEVELOPMENT: which vertex of the Plajah head sits under each face landmark.

    python -P scripts/avatar/headLandmarkBinding.py

Draws the neutral head (D:\Plajah Runtime\avatar\head\head.L2.glb, from buildHead.ts) straight on, finds the 478
landmarks on that picture, and takes the nearest-to-camera vertex under each one. Writes
playkit/head/landmarkBinding.json {level, vertex[478] (−1: none — the irises, which the head mesh doesn't have),
front: check picture path}. Rebuild after the head cage changes.
"""
import json
import os
import struct
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

HEAD = r"D:\Plajah Runtime\avatar\head"
LEVEL = 2
S = 1024


def load(path):
    b = open(path, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    def acc(i, dt, n):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(b, dt, a["count"] * (n if a["type"] != "SCALAR" else 1), o + v.get("byteOffset", 0)).reshape(-1, n)
    return acc(0, np.float32, 3), acc(1, np.float32, 3), acc(3, np.uint32, 3)


P, N, T = load(os.path.join(HEAD, f"head.L{LEVEL}.glb"))
face = P[:, 1] > P[:, 1].max() - 0.26                       # the head, not the neck: frame on it
lo, hi = P[face].min(0), P[face].max(0); ctr = (lo + hi) / 2; ext = (hi - lo)[:2].max() * 1.25
xy = np.stack([(P[:, 0] - ctr[0]) / ext + 0.5, 0.5 - (P[:, 1] - ctr[1]) / ext], 1) * S
L = np.array([0.3, 0.35, 0.89]); tn = N[T].mean(1); tn /= np.linalg.norm(tn, axis=1, keepdims=True) + 1e-9
order = np.argsort(P[T][:, :, 2].mean(1)); order = order[tn[order, 2] > 0]
img = np.full((S, S, 3), 235, np.uint8); pts = np.round(xy[T] * 16).astype(np.int32)
for t in order:
    v = float(np.clip(tn[t] @ L, 0, 1)) * 0.8 + 0.15
    cv2.fillConvexPoly(img, pts[t], (int(140 * v), int(165 * v), int(215 * v)), cv2.LINE_AA, 4)     # a skin-ish tone
lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=os.path.join(r"D:\Plajah Models\dev-only", "face_landmarker.task")), num_faces=1))
r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(img, cv2.COLOR_BGR2RGB)))
if not r.face_landmarks:
    sys.exit("no face found on the neutral head")
lmk = np.array([[q.x * S, q.y * S] for q in r.face_landmarks[0]])
front = N[:, 2] > 0.05
cand = np.where(front)[0]
vertex = []
for k, (x, y) in enumerate(lmk):
    if k >= 468:
        vertex.append(-1); continue
    d = np.hypot(xy[cand, 0] - x, xy[cand, 1] - y)
    near = cand[d < 3.0]
    if not len(near):
        near = cand[np.argsort(d)[:4]]
    zmax = P[near, 2].max()
    near = near[P[near, 2] > zmax - 0.004]                   # the front surface only (not the mouth or socket behind)
    vertex.append(int(near[np.argmin(np.hypot(xy[near, 0] - x, xy[near, 1] - y))]))
for k, v in enumerate(vertex):
    if v >= 0:
        cv2.circle(img, (int(xy[v, 0]), int(xy[v, 1])), 2, (0, 90, 0), -1)
    cv2.circle(img, (int(lmk[k, 0]), int(lmk[k, 1])), 1, (0, 0, 255), -1)
cv2.imwrite(os.path.join(HEAD, "binding-front.jpg"), img)
here = os.path.dirname(os.path.abspath(__file__))
json.dump({"level": LEVEL, "vertices": int(len(P)), "vertex": vertex}, open(os.path.join(here, "..", "..", "playkit", "head", "landmarkBinding.json"), "w"))
print("bound", sum(v >= 0 for v in vertex), "of", len(vertex), "distinct", len(set(vertex)) - 1)

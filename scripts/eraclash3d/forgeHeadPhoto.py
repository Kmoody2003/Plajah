"""forgeHeadPhoto.py — DEVELOPMENT: hand a Forge character's head to the avatar head pipeline's turntable texture step.

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/eraclash3d/forgeHeadPhoto.py <character.glb> <look> [material=face_painted]

The Forge head keeps its own topology (skin weights, ARKit shapes, the face rig): only its picture is remade. This
writes, into the head pipeline's folder (D:\\Plajah Runtime\\avatar\\bases\\heads):
  <look>-plajah.L1.glb / .L2.glb  the head primitive in bind pose: POSITION, NORMAL, the painted atlas UV, indices
                                  (accessors 0-3, the layout turntableTexture.py reads)
  <look>-plajah.json              sim {s, R, t}: the turntable's solved landmarks (<look>-lm3d.json, eye-span units)
                                  onto the Forge head's own 468 landmarks (node extras.face.landmarks), Umeyama
  <look>-outline.json             {frames: []} when none is there (the tracked frames alone colour the head)
Run turntableShape.py on the clip first; then turntableTexture.py <clip> <look> 4096 with TT_SEEN_ALPHA=1.
"""
import json
import os
import struct
import sys

import numpy as np

HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
src, look = sys.argv[1], sys.argv[2]
MAT = sys.argv[3] if len(sys.argv) > 3 else "face_painted"

b = open(src, "rb").read()
jl = struct.unpack_from("<I", b, 12)[0]
j = json.loads(b[20:20 + jl])
o = 20 + jl + 8


def acc(i):
    a = j["accessors"][i]
    v = j["bufferViews"][a["bufferView"]]
    n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}[a["componentType"]]
    arr = np.frombuffer(b, dt, a["count"] * n, o + v.get("byteOffset", 0) + a.get("byteOffset", 0))
    return arr.reshape(-1, n) if n > 1 else arr


def face_extras(n):
    return (n.get("extras") or {}).get("face") or (j["meshes"][n["mesh"]].get("extras") or {}).get("face")


node = next(n for n in j["nodes"] if n.get("mesh") is not None and face_extras(n))
mesh = j["meshes"][node["mesh"]]
prim = next(p for p in mesh["primitives"] if j["materials"][p["material"]]["name"] == MAT)
uv_key = "TEXCOORD_1" if "TEXCOORD_1" in prim["attributes"] else "TEXCOORD_0"
P = acc(prim["attributes"]["POSITION"]).astype(np.float32)
N = acc(prim["attributes"]["NORMAL"]).astype(np.float32)
UV = acc(prim["attributes"][uv_key]).astype(np.float32)
I = acc(prim["indices"]).astype(np.uint32).reshape(-1, 3)
marks = np.array(face_extras(node)["landmarks"], np.float64).reshape(-1, 3)[:468]


def static_glb(path):
    blobs, views, accs, off = [], [], [], 0
    for arr, typ, ct, tgt in ((P, "VEC3", 5126, 34962), (N, "VEC3", 5126, 34962), (UV, "VEC2", 5126, 34962), (I.ravel(), "SCALAR", 5125, 34963)):
        raw = np.ascontiguousarray(arr).tobytes()
        views.append({"buffer": 0, "byteOffset": off, "byteLength": len(raw), "target": tgt})
        a = {"bufferView": len(views) - 1, "componentType": ct, "count": int(arr.shape[0]), "type": typ}
        if typ == "VEC3" and len(accs) == 0:
            a["min"] = P.min(0).tolist(); a["max"] = P.max(0).tolist()
        accs.append(a)
        blobs.append(raw + b"\0" * ((4 - len(raw) % 4) % 4)); off += len(blobs[-1])
    gj = {"asset": {"version": "2.0"}, "buffers": [{"byteLength": off}], "bufferViews": views, "accessors": accs,
          "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3}]}],
          "nodes": [{"mesh": 0}], "scenes": [{"nodes": [0]}], "scene": 0}
    js = json.dumps(gj).encode(); js += b" " * ((4 - len(js) % 4) % 4)
    bin_ = b"".join(blobs)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(bin_), 0x004E4942) + bin_
    open(path, "wb").write(out)


for lv in (1, 2):
    static_glb(os.path.join(HEADS, f"{look}-plajah.L{lv}.glb"))

# the turntable's landmarks onto the head's: similarity (Umeyama), only the points the solve trusts
lm = json.load(open(os.path.join(HEADS, f"{look}-lm3d.json")))
X = np.array(lm["points"], np.float64)[:468]
w = np.array(lm.get("weights", [1] * 478), np.float64)[:468]
use = w > 0.3
for _ in range(3):
    A, B, ww = X[use], marks[use], w[use][:, None]
    ma, mb = (A * ww).sum(0) / ww.sum(), (B * ww).sum(0) / ww.sum()
    C = ((B - mb) * ww).T @ (A - ma)
    U, S, Vt = np.linalg.svd(C)
    D = np.eye(3); D[2, 2] = np.sign(np.linalg.det(U @ Vt))
    R = U @ D @ Vt
    s = float((S * np.diag(D)).sum() / ((((A - ma) ** 2) * ww).sum()))
    t = mb - s * R @ ma
    err = np.linalg.norm((s * (R @ X.T)).T + t - marks, axis=1)
    use = (w > 0.3) & (err < max(0.004, 2.5 * np.median(err[w > 0.3])))
print(json.dumps({"look": look, "material": MAT, "uv": uv_key, "verts": len(P), "tris": len(I), "landmarksUsed": int(use.sum()),
                  "medianMm": round(float(np.median(err[use])) * 1000, 2), "maxMm": round(float(err[use].max()) * 1000, 2), "scale": round(s, 5)}))
json.dump({"look": look, "forge": os.path.basename(src), "material": MAT, "sim": {"s": s, "R": R.tolist(), "t": t.tolist()}},
          open(os.path.join(HEADS, f"{look}-plajah.json"), "w"))
ol = os.path.join(HEADS, f"{look}-outline.json")
if not os.path.exists(ol):
    json.dump({"frames": []}, open(ol, "w"))

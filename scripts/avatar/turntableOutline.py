"""turntableOutline.py — DEVELOPMENT: the head's outline through a turntable, as measurements for the head fit.

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/avatar/turntableOutline.py <clip.mp4> <look>

Needs heads/<look>-lm3d.json (turntableShape.py: the cameras of the frames where the face was tracked) and
heads/<look>-plajah.json + <look>-plajah.L1.glb (fitHead.ts: the head as fitted so far, and how the landmarks sit in
head space).

For frames past the tracker's reach (toward the profile) the pose is found by turning the fitted head about the
turntable's axis until its outline covers the cut-out head best. Each chosen frame then gives, row by row, where the
head's left and right edges are, and whether that edge is bare skin (the surface is there) or hair (the surface is
somewhere inside). Writes heads/<look>-outline.json and <look>-outline.jpg (the fitted head's outline over the frames).
"""
import json
import os
import struct
import sys

import cv2
import numpy as np
from PIL import Image

os.environ.setdefault("U2NET_HOME", r"D:\Plajah Models\u2net")
import rembg  # noqa: E402

HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
clip, look = sys.argv[1], sys.argv[2]
lm = json.load(open(os.path.join(HEADS, f"{look}-lm3d.json")))
fit = json.load(open(os.path.join(HEADS, f"{look}-plajah.json")))
sf, Rf, tf = fit["sim"]["s"], np.array(fit["sim"]["R"]), np.array(fit["sim"]["t"])


def load(path):
    b = open(path, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    def acc(i, dt, n):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(b, dt, a["count"] * (n if a["type"] != "SCALAR" else 1), o + v.get("byteOffset", 0)).reshape(-1, n)
    return acc(0, np.float32, 3).astype(np.float64), acc(3, np.uint32, 3)


P, T = load(os.path.join(HEADS, f"{look}-plajah.L1.glb"))
Pn = (P - tf) @ Rf / sf                                   # the head in the landmarks' frame: Rfᵀ (P − t) / s
cams = lm["cameras"]
front = next(c for c in cams if c["frame"] == lm["frontal"])
R0 = np.array(front["R"]); S = float(np.median([c["s"] for c in cams]))
# the turntable's pivot c and where its axis sits in the picture u: b = u − s · R2 · c for every tracked frame
A, rhs = [], []
for c in cams:
    R2 = np.array(c["R"])[:2]
    for r in range(2):
        A.append(np.concatenate([np.eye(2)[r], -c["s"] * R2[r]])); rhs.append(c["b"][r])
sol = np.linalg.lstsq(np.array(A), np.array(rhs), rcond=None)[0]
u, piv = sol[:2], sol[2:]


def Ry(deg):
    a = np.radians(deg); return np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])


def project(theta, cam=None):
    R = np.array(cam["R"]) if cam else Ry(theta) @ R0
    s = cam["s"] if cam else S
    b = np.array(cam["b"]) if cam else u - s * R[:2] @ piv
    return (Pn @ R[:2].T) * s + b, R, s, b


cap = cv2.VideoCapture(clip)
W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) // 2, int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
session = rembg.new_session("u2net", providers=["CPUExecutionProvider"])


def frame(i):
    cap.set(cv2.CAP_PROP_POS_FRAMES, i); ok, bgr = cap.read()
    return bgr[:, :W] if ok else None


def mask_of(bgr):
    a = np.asarray(rembg.remove(Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)), session=session))[:, :, 3] > 128
    n, lab, st, _ = cv2.connectedComponentsWithStats(a.astype(np.uint8))
    return (lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))) if n > 1 else a


def mesh_mask(xy):
    m = np.zeros((H, W), np.uint8); pts = np.round(xy[T] * 8).astype(np.int32)
    for t in pts:
        cv2.fillConvexPoly(m, t, 1, cv2.LINE_8, 3)
    return m > 0


# rows used: the head above the neck (the fitted head's chin, a little below), in the frontal frame's picture
xy0, _, _, _ = project(0, front)
chin_y = float(np.percentile(xy0[P[:, 1] < np.percentile(P[:, 1], 30), 1], 5))     # where the neck starts in the picture
chin_y = float(((np.array(lm["points"])[152] @ R0[:2].T) * front["s"] + np.array(front["b"]))[1]) + 0.04 * H
skin_ref = None


def edges(bgr, m, y0, y1):
    """per row: left and right edge of the cut-out, and whether each edge is bare skin"""
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    rows = []
    for y in range(int(y0), int(min(y1, H - 1)), 2):
        xs = np.where(m[y])[0]
        if len(xs) < 8:
            continue
        out = [y, int(xs[0]), int(xs[-1])]
        for x, step in ((xs[0], 1), (xs[-1], -1)):
            px = lab[y, x + step * 4: x + step * 12: step] if step > 0 else lab[y, x - 11: x - 3]
            d = np.abs(px[:, 1:] - skin_ref[1:]).sum(1).mean() if len(px) else 99
            dl = (px[:, 0].mean() - skin_ref[0]) if len(px) else -99
            out.append(bool(d < 22 and px[:, 0].mean() > 0.4 * skin_ref[0]) if len(px) else False)
        rows.append(out)
    return rows


# the reference skin colour: the cheeks in the frontal frame
bgr0 = frame(front["frame"])
ck = (np.array(lm["points"])[[205, 425]] @ R0[:2].T) * front["s"] + np.array(front["b"])
lab0 = cv2.cvtColor(bgr0, cv2.COLOR_BGR2LAB).astype(np.float32)
skin_ref = np.mean([lab0[int(y) - 4:int(y) + 5, int(x) - 4:int(x) + 5].reshape(-1, 3).mean(0) for x, y in ck], 0)

out_frames, tiles = [], []
def take(i, theta, cam=None):
    bgr = frame(i); m = mask_of(bgr)
    xy, R, s, b = project(theta, cam)
    top = float(xy[:, 1].min()) - 0.05 * H
    Mm = (s / sf) * R[:2] @ Rf.T                           # head space (metres) → pixels
    tm = b - Mm @ tf
    out_frames.append({"frame": int(i), "theta": round(float(theta), 2), "tracked": cam is not None, "M": np.round(Mm, 4).tolist(), "t": np.round(tm, 3).tolist(),
                       "view": np.round(Rf @ R[2], 5).tolist(), "rows": edges(bgr, m, max(0, top), chin_y)})
    vis = bgr.copy(); vis[m] = (vis[m] * 0.6 + np.array([0, 90, 0]) * 0.4).astype(np.uint8)
    mm = mesh_mask(xy); cs, _ = cv2.findContours(mm.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    cv2.drawContours(vis, cs, -1, (0, 0, 255), 2)
    for r in out_frames[-1]["rows"][::4]:
        cv2.circle(vis, (r[1], r[0]), 3, (0, 255, 255) if r[3] else (255, 0, 0), -1); cv2.circle(vis, (r[2], r[0]), 3, (0, 255, 255) if r[4] else (255, 0, 0), -1)
    cv2.putText(vis, f"frame {i}  turn {theta:.0f}", (8, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
    tiles.append(cv2.resize(vis, (W // 2, H // 2)))


# tracked frames: one about every 12° of turn, on the way out
picked = []
for c in sorted(cams, key=lambda c: c["frame"]):
    if c["w"] < 0.2:
        continue
    if all(abs(c["theta"] - p["theta"]) > 12 for p in picked):
        picked.append(c)
for c in picked:
    take(c["frame"], c["theta"], c)
# the profile. Following the turn by outline alone is not reliable (a head is a blob, and nose length and turn trade
# off), so the profile frame is found by what only a profile has: the nose stands furthest out from the line between
# the top of the nose and the chin. There the turn is a quarter turn by definition; the picture shift is then set by
# sliding the fitted head's profile onto the frame's.
order = sorted(cams, key=lambda c: c["frame"])
gaps = [(order[k + 1]["frame"] - order[k]["frame"], k) for k in range(len(order) - 1)]
n_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
if gaps and max(gaps)[0] > 6:
    gk = max(gaps)[1]; edge, after = order[gk], order[gk + 1]
elif order[-1]["frame"] < n_frames - 8:                     # the face never comes back: the clip ends turned away
    edge, after = order[-1], None
else:
    edge = after = None
Lp = np.array(lm["points"])
y_of = lambda k: float(((Lp[k] @ R0[:2].T) * front["s"] + np.array(front["b"]))[1])
y_nas, y_chin, y_brow = y_of(168), y_of(152), y_of(10)


def face_edge(m, sign):
    """per row: the cut-out's edge on the face's side (θ < 0: the face swings to the picture's right)"""
    e = np.full(H, np.nan)
    for y in range(H):
        xs = np.where(m[y])[0]
        if len(xs) > 8:
            e[y] = xs[-1] if sign < 0 else xs[0]
    return e


def protrusion(e, sign):
    a, b2 = int(y_nas), int(y_chin)
    if np.isnan(e[a]) or np.isnan(e[b2]):
        return -1, a
    ys = np.arange(a, b2); line = e[a] + (e[b2] - e[a]) * (ys - a) / (b2 - a)
    d = ((e[a:b2] - line) * (-sign))[: int((b2 - a) * 0.55)]   # the nose: the upper part of nasion → chin
    if np.all(np.isnan(d)):
        return -1, a
    k = int(np.nanargmax(d)); return float(d[k]), a + k


def profile(f0, f1, sign):
    scan = []
    for i in range(f0, f1, 2):
        scan.append((protrusion(face_edge(mask_of(frame(i)), sign), sign)[0], i))
    if len(scan) < 3:
        return
    vals = np.array([v for v, _ in scan]); sm = np.convolve(vals, np.ones(3) / 3, mode="same")
    if sm.max() < 0.04 * (y_chin - y_nas):
        return
    pi = scan[int(np.argmax(sm))][1]
    bgr = frame(pi); m = mask_of(bgr); e = face_edge(m, sign)
    theta = sign * 90.0
    xy, R, s_, b_ = project(theta)
    em = face_edge(mesh_mask(xy), sign)
    dy = protrusion(e, sign)[1] - protrusion(em, sign)[1]
    em = face_edge(mesh_mask(xy + [0, dy]), sign)
    rows_p = [r for r in edges(bgr, m, y_brow, y_chin) if (r[4] if sign < 0 else r[3])]
    dx = float(np.nanmedian([e[r[0]] - em[r[0]] for r in rows_p])) if rows_p else 0.0
    if not np.isfinite(dx): dx = 0.0
    take(pi, theta, {"R": R.tolist(), "s": s_, "b": (b_ + [dx, dy]).tolist()})
    out_frames[-1]["tracked"] = False; out_frames[-1]["profile"] = True
    # a real profile shows about the nose the fitted head has, at about the height it sits. When it doesn't (a scarf,
    # a wireframe pass, hair across the face), the frame still gives texture but must not shape the head.
    want = protrusion(face_edge(mesh_mask(xy), sign), sign)[0]
    if not (0.55 * want < float(sm.max()) < 1.8 * want) or abs(dy) > 0.12 * (y_chin - y_brow):
        out_frames[-1]["approx"] = True
        print("  (profile not trusted for shape: nose", round(float(sm.max()), 1), "px against", round(float(want), 1), ", shift", round(dy, 1), ")")
    print("profile frame", pi, "turn", theta, "nose stands out", round(float(sm.max()), 1), "px; shift", round(dx, 1), round(dy, 1))


if edge is not None:
    sign = 1 if edge["theta"] > 0 else -1
    end = after["frame"] if after else n_frames - 1
    mid = (edge["frame"] + end) // 2 if after else end
    profile(edge["frame"] + 1, mid, sign)
    # the furthest turn: the middle of the stretch with no face (or the clip's last frame). A full turn shows the
    # back there (half a turn). A swing that comes back the same way stops short of it: its angle is first guessed
    # from the turn slowing evenly to a stop after the profile, then searched nearby for the turn whose bare-skin
    # edges (ear, cheek, neck) line up best once the head is slid sideways onto them.
    full = after is not None and np.sign(after["theta"]) == -sign and abs(after["theta"]) > 8
    prof = next((f for f in out_frames if f.get("profile")), None)
    bi = mid
    # a full turn comes round the other side: its own profile there. Generated clips do not turn at an even speed, so
    # the back is taken midway between the two profiles, not midway through the stretch with no face.
    if full:
        n0 = len(out_frames)
        profile(mid + 1, after["frame"], -sign)
        if prof is not None and len(out_frames) > n0 and out_frames[-1]["frame"] > prof["frame"] + 4:
            bi = (prof["frame"] + out_frames[-1]["frame"]) // 2
    bgr = frame(bi); m = mask_of(bgr)
    if full or prof is None:
        guess, span = 180.0, 24
    else:
        v = (90 - abs(edge["theta"])) / max(1, prof["frame"] - edge["frame"])          # degrees per frame up to the profile
        guess, span = min(180.0, 90 + v * (bi - prof["frame"]) / 2 + 10), 30
    rows_b = edges(bgr, m, max(0, y_brow - 0.2 * H), chin_y)
    best = None
    for th in np.arange(guess - span, 180.1, 3.0):
        xy, R, s_, b_ = project(sign * th)
        mm = mesh_mask(xy); ds, cs = [], []
        for y, x0, x1, s0, s1 in rows_b:
            xs = np.where(mm[y])[0]
            if len(xs) > 8:
                if s0: ds.append(x0 - xs[0])
                if s1: ds.append(x1 - xs[-1])
                cs.append((x0 + x1) / 2 - (xs[0] + xs[-1]) / 2)
        if len(cs) < 10:
            continue
        if len(ds) >= 12:
            dx = float(np.median(ds)); cost = float(np.mean(np.abs(np.array(ds) - dx)))
        else:
            dx = float(np.median(cs)); cost = float(np.mean(np.abs(np.array(cs) - dx))) + 5
        if best is None or cost < best[0]:
            best = (cost, th, R, s_, b_ + [dx, 0])
    if best is not None:
        take(bi, sign * best[1], {"R": best[2].tolist(), "s": best[3], "b": best[4].tolist()})
        out_frames[-1]["tracked"] = False; out_frames[-1]["back"] = True; out_frames[-1]["approx"] = True   # the turn here is searched, not measured: texture only
        print("furthest frame", bi, "turn", round(sign * best[1], 1), "(guess", round(guess, 1), ") edge mismatch", round(best[0], 2), "px")
json.dump({"clip": os.path.basename(clip), "width": W, "height": H, "pxPerMetre": S / sf, "frames": out_frames}, open(os.path.join(HEADS, f"{look}-outline.json"), "w"))
cols = 4
while len(tiles) % cols:
    tiles.append(np.zeros_like(tiles[0]))
cv2.imwrite(os.path.join(HEADS, f"{look}-outline.jpg"), np.vstack([np.hstack(tiles[k:k + cols]) for k in range(0, len(tiles), cols)]), [cv2.IMWRITE_JPEG_QUALITY, 85])
print(json.dumps({"frames": [(f["frame"], f["theta"], f["tracked"], len(f["rows"])) for f in out_frames], "pxPerMm": round(S / sf / 1000, 3)}))

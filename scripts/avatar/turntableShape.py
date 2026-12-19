"""turntableShape.py — DEVELOPMENT: a person's 3D face landmarks from a head turntable, by our own structure-from-motion.

    python -P scripts/avatar/turntableShape.py <clip.mp4> <look> [maxYaw=0.55]

The textured head (left half of the frame) is tracked with the face landmarker on every frame. Only the 2D tracks
are used: the 478 points' depth comes from how they move as the head turns (rigid factorisation under a
scaled-orthographic camera, Tomasi–Kanade, then a few rounds that drop the frames and points that don't move
rigidly — these are generated videos). The landmarker's own depth guess is not used; it is only printed as a check.

Writes heads/<look>-lm3d.json: {points: [[x, y, z] × 478] in units of the eye spacing (outer corners), x to the
image right, y up, z toward the camera at the most frontal frame, origin between the eyes; frames, rmsPx, weights}.
"""
import json
import os
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

DEV = r"D:\Plajah Models\dev-only"
HEADS = r"D:\Plajah Runtime\avatar\bases\heads"


def tracks(clip, max_yaw):
    lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=mp_python.BaseOptions(model_asset_path=os.path.join(DEV, "face_landmarker.task")), num_faces=1))
    cap = cv2.VideoCapture(clip)
    w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    xy, zs, yaws, idx, i = [], [], [], [], 0
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        half = cv2.cvtColor(bgr[:, : w // 2], cv2.COLOR_BGR2RGB)
        r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=half.copy()))
        if r.face_landmarks:
            p = r.face_landmarks[0]
            a = np.array([[q.x * (w // 2), q.y * h, q.z * (w // 2)] for q in p])
            ex = (a[33, 0] + a[133, 0] + a[362, 0] + a[263, 0]) / 4
            span = abs((a[362, 0] + a[263, 0]) / 2 - (a[33, 0] + a[133, 0]) / 2)
            if span > 8 and abs((a[1, 0] - ex) / span) < max_yaw:
                xy.append(a[:, :2]); zs.append(a[:, 2]); yaws.append((a[1, 0] - ex) / span); idx.append(i)
        i += 1
    return np.array(xy), np.array(zs), np.array(yaws), idx


def factorise(xy, wf, wp):
    """weighted rigid factorisation: xy [F, P, 2] → shape S [P, 3], per-frame 2×3 M and 2D t; residual [F, P]"""
    F, P, _ = xy.shape
    t = (xy * wp[None, :, None]).sum(1) / wp.sum()
    W = (xy - t[:, None]).transpose(0, 2, 1).reshape(2 * F, P)          # rows: x of frame 0, y of frame 0, …
    Ww = W * np.repeat(np.sqrt(wf), 2)[:, None] * np.sqrt(wp)[None]
    U, s, Vt = np.linalg.svd(Ww, full_matrices=False)
    Mh = (U[:, :3] * np.sqrt(s[:3])) / np.repeat(np.sqrt(wf), 2)[:, None]
    Sh = (np.sqrt(s[:3])[:, None] * Vt[:3]) / np.sqrt(wp)[None]
    # metric upgrade: find symmetric L = Q Qᵀ with each frame's two rows equal in length and at right angles
    def row(a, b):
        return [a[0] * b[0], a[0] * b[1] + a[1] * b[0], a[0] * b[2] + a[2] * b[0], a[1] * b[1], a[1] * b[2] + a[2] * b[1], a[2] * b[2]]
    A, rhs = [], []
    for f in range(F):
        m1, m2 = Mh[2 * f], Mh[2 * f + 1]
        A.append(np.subtract(row(m1, m1), row(m2, m2))); rhs.append(0)
        A.append(row(m1, m2)); rhs.append(0)
    A.append(row(Mh[0], Mh[0])); rhs.append(1)                            # fix the scale on the first frame
    l = np.linalg.lstsq(np.array(A), np.array(rhs), rcond=None)[0]
    L = np.array([[l[0], l[1], l[2]], [l[1], l[3], l[4]], [l[2], l[4], l[5]]])
    ev, evec = np.linalg.eigh(L)
    Q = evec @ np.diag(np.sqrt(np.clip(ev, 1e-9, None)))
    M, S = Mh @ Q, (np.linalg.inv(Q) @ Sh).T
    res = np.linalg.norm((M @ S.T).reshape(F, 2, P).transpose(0, 2, 1) - (xy - t[:, None]), axis=2)
    return S, M.reshape(F, 2, 3), t, res


def main():
    clip, look = sys.argv[1], sys.argv[2]
    max_yaw = float(sys.argv[3]) if len(sys.argv) > 3 else 0.55
    xy, mz, yaws, idx = tracks(clip, max_yaw)
    F, P, _ = xy.shape
    # TT_MIN_TURN: a sheet-made clip (sheetTurntable.py) from small art can turn less; default keeps the 0.4 rad rule
    if F < 10 or np.ptp(yaws) < float(os.environ.get('TT_MIN_TURN', '0.4')):
        sys.exit(f"not enough turn to measure depth ({F} frames, yaw range {np.ptp(yaws):.2f})")
    wf, wp = np.ones(F), np.ones(P)
    for _ in range(4):                                                   # drop what doesn't move rigidly
        S, M, t, res = factorise(xy, wf, wp)
        fr, pr = np.sqrt((res ** 2 * wp).sum(1) / wp.sum()), np.sqrt((res ** 2 * wf[:, None]).sum(0) / wf.sum())
        wf = 1 / (1 + (fr / (np.median(fr) * 2)) ** 4); wp = 1 / (1 + (pr / (np.median(pr) * 2.5)) ** 4)
    S, M, t, res = factorise(xy, wf, wp)
    # the head frame: the most frontal frame's camera. Rows of its M are the image x and y axes; z = x × y.
    f0 = int(np.argmin(np.abs(yaws)))
    x = M[f0, 0] / np.linalg.norm(M[f0, 0]); y = M[f0, 1] - x * (M[f0, 1] @ x); y /= np.linalg.norm(y)
    R = np.stack([x, y, np.cross(x, y)])
    X = S @ R.T
    # depth's sign is not fixed by the maths: the nose tip is nearer the camera than the outer eye corners
    if X[1, 2] < (X[33, 2] + X[263, 2]) / 2:
        X[:, 2] *= -1
    X[:, 1] *= -1                                                        # image y is down; ours is up
    X -= (X[33] + X[263]) / 2
    eye = np.linalg.norm(X[263] - X[33]); X /= eye
    # Check the factorisation against what is known: the nose cannot stand several times further out than the
    # tracker's guess, and the eye corners must lie across the picture. When a clip's motion lets the free solve slide
    # into a stretched answer (depth traded against turn), solve again with every frame held to a true rotation:
    # start from the frontal frame and the tracker's depth, then take turns solving each frame's camera and each
    # point's place until they agree.
    span0 = np.linalg.norm(xy[f0, 263] - xy[f0, 33])
    g0 = -(mz[f0] - (mz[f0, 33] + mz[f0, 263]) / 2) / span0
    ratio = X[1, 2] / max(1e-6, g0[1])
    flat_eyes = abs(X[263, 0] - X[33, 0]) < 0.9
    refit = bool(ratio > 1.5 or ratio < 0.6 or flat_eyes)
    if refit:
        c0 = (xy[f0, 33] + xy[f0, 263]) / 2
        X = np.column_stack([(xy[f0, :, 0] - c0[0]) / span0, -(xy[f0, :, 1] - c0[1]) / span0, g0])
        wp = np.ones(P); wf = np.ones(F)
        for it in range(40):
            Xh = np.hstack([X, np.ones((P, 1))]); sw = np.sqrt(wp)[:, None]
            rows, rhs, res = [], [], np.zeros((F, P))
            for f in range(F):
                sol = np.linalg.lstsq(Xh * sw, xy[f] * sw, rcond=None)[0]
                U, sv, Vt = np.linalg.svd(sol[:3].T, full_matrices=False)
                A = (U @ Vt) * sv.mean()
                res[f] = np.linalg.norm(X @ A.T + sol[3] - xy[f], axis=1)
                rows.append(A * np.sqrt(wf[f])); rhs.append((xy[f] - sol[3]) * np.sqrt(wf[f]))
            G = np.vstack(rows)                                           # [2F, 3]
            B = np.concatenate(rhs, axis=1) if False else np.stack(rhs)   # [F, P, 2]
            Bm = B.transpose(0, 2, 1).reshape(2 * F, P)
            X = np.linalg.lstsq(G, Bm, rcond=None)[0].T
            X -= (X[33] + X[263]) / 2; X /= np.linalg.norm(X[263] - X[33])
            if it >= 10:
                fr, pr = np.sqrt((res ** 2).mean(1)), np.sqrt((res ** 2).mean(0))
                wf = 1 / (1 + (fr / (np.median(fr) * 2)) ** 4); wp = 1 / (1 + (pr / (np.median(pr) * 2.5)) ** 4)
        # level the eyes and face the frontal frame again
        ex = X[263] - X[33]; ex /= np.linalg.norm(ex)
        up = np.array([0, 1.0, 0]); up -= ex * (up @ ex); up /= np.linalg.norm(up)
        X = X @ np.stack([ex, up, np.cross(ex, up)]).T
        if X[1, 2] < 0: X[:, 2] *= -1
    # a turntable that only swings one way never shows the far cheek: its points there are the tracker's guess.
    # Each point is averaged with its mirror twin (found by position), weighted by how rigidly each one moved and by
    # which side faced the camera, so the seen side shapes both. True left/right differences are lost for now.
    sym = bool(abs(yaws.min() + yaws.max()) > 0.25 * np.ptp(yaws))
    if sym:
        seen = np.sign(-(yaws.min() + yaws.max()))                       # turned to image right → the x < 0 side was seen
        mir = X * np.array([-1, 1, 1])
        twin = np.array([int(np.argmin(np.linalg.norm(X - m, axis=1))) for m in mir])
        ws = wp * (1 + 2 * np.clip(seen * X[:, 0] / 0.5, -0.45, 1))       # weight of each point's own position
        wt = ws[twin]
        X = (X * ws[:, None] + (X[twin] * np.array([-1, 1, 1])) * wt[:, None]) / (ws + wt)[:, None]
        wp = np.maximum(wp, wp[twin])
    span_px = np.linalg.norm(xy[f0, 263] - xy[f0, 33])
    rms = float(np.sqrt((res ** 2 * wf[:, None] * wp[None]).sum() / (wf.sum() * wp.sum())))
    # check only: the landmarker's depth guess at the frontal frame, against the measured depth
    g = -(mz[f0] - (mz[f0, 33] + mz[f0, 263]) / 2) / span_px
    corr = float(np.corrcoef(g, X[:, 2])[0, 1])
    out = {"clip": os.path.basename(clip), "frames": int(F), "yawRange": [round(float(yaws.min()), 3), round(float(yaws.max()), 3)],
           "rmsPx": round(rms, 3), "rmsOfEyeSpan": round(rms / span_px, 4), "eyeSpanPx": round(float(span_px), 1),
           "guessDepthCorrelation": round(corr, 3), "noseDepth": round(float(X[1, 2]), 3), "guessNoseDepth": round(float(g[1]), 3),
           "mirrored": sym, "refit": refit, "framesKept": int((wf > 0.5).sum()), "pointsKept": int((wp > 0.5).sum())}
    print(json.dumps(out))
    # each tracked frame's camera in the landmarks' own frame: image xy = s · R2 · X + b (scaled orthographic), and the
    # turn angle about the vertical since the frontal frame. Silhouette fitting (turntableOutline.py) uses these.
    cams = []
    Xh = np.hstack([X, np.ones((P, 1))]); sw = np.sqrt(wp)[:, None]
    R0 = None
    for f in range(F):
        sol = np.linalg.lstsq(Xh * sw, xy[f] * sw, rcond=None)[0]          # [4, 2]
        A, bb = sol[:3].T, sol[3]
        U, sv, Vt = np.linalg.svd(A, full_matrices=False)
        R2 = U @ Vt; sc = float(sv.mean())
        R3 = np.vstack([R2, np.cross(R2[0], R2[1])])
        if f == f0: R0 = R3
        cams.append({"frame": int(idx[f]), "s": sc, "R": R3, "b": bb, "w": float(wf[f])})
    for c in cams:
        rel = c["R"] @ R0.T                                              # turn since the frontal frame
        c["theta"] = round(float(np.degrees(np.arctan2(rel[0, 2], rel[0, 0]))), 2)
        c["R"] = np.round(c["R"], 5).tolist(); c["b"] = np.round(c["b"], 2).tolist(); c["s"] = round(c["s"], 3)
    out["cameras"] = cams; out["frontal"] = int(idx[f0])
    th = [c["theta"] for c in cams]
    print("theta", th[0], "…", min(th), max(th), "frames", cams[0]["frame"], cams[-1]["frame"], "scale", round(float(np.median([c["s"] for c in cams])), 2), "±", round(float(np.std([c["s"] for c in cams])), 2))
    out["points"] = np.round(X, 5).tolist(); out["weights"] = np.round(wp, 3).tolist()
    json.dump(out, open(os.path.join(HEADS, f"{look}-lm3d.json"), "w"))


main()

"""delight.py — DEVELOPMENT: take the photographed lighting out of a look's skin picture.

    python -P scripts/avatar/delight.py [look …]              (default: every look with a skin picture)

The skin picture comes off turntable frames, so the light of that room is in it: one cheek brighter than the other,
shade under the brow, the nose and the chin, a shine on the forehead. Drawn in a game the head is then lit twice.
Here the light is measured against the fitted head's own shape and divided out:

  1. broad light — skin is taken to be one colour over the face, so what changes with the direction the surface faces
     is light. A second-order spherical-harmonic light (9 numbers per colour channel) is fitted to the skin texels
     against their normals, robustly (hair, brows, lips and shine do not steer it).
  2. hollows — the light that does not reach into the eye sockets, beside the nose and under the lip is fitted against
     how far each point sits below the smoothed surface.
  3. shine — where skin is brighter and greyer than its surroundings in a soft patch, the grey part is taken off.

The gain is limited (deep shade is not blown up into noise) and the well-lit skin keeps its colour. Reads
heads/<look>-albedo-lit.png (the picture as photographed; made on the first run), writes <look>-albedo-prelid.png,
runs lidSkin.py's lid repaint on it (→ <look>-albedo.png and the Character Designer's webp), and puts the neck's new
colour in <look>-albedo.json and playkit/avatar/wardrobe/lookHeads.json. Check picture: <look>-delight.jpg.
"""
import glob
import json
import os
import shutil
import struct
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lidSkin  # noqa: E402

HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
LOOKS = os.path.join(os.getcwd(), "playkit", "avatar", "wardrobe", "lookHeads.json")


def load(path):
    b = open(path, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    def acc(i, dt, n):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(b, dt, a["count"] * (n if a["type"] != "SCALAR" else 1), o + v.get("byteOffset", 0)).reshape(-1, n)
    return acc(0, np.float32, 3).astype(np.float64), acc(1, np.float32, 3).astype(np.float64), acc(2, np.float32, 2).astype(np.float64), acc(3, np.uint32, 3)


def sh9(n):
    x, y, z = n[:, 0], n[:, 1], n[:, 2]
    return np.stack([np.ones_like(x), x, y, z, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y], 1)


def to_linear(c):
    c = c / 255.0
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055) * 255.0


def hollow(P, T):
    """how far each vertex sits below the smoothed surface, in metres (positive = in a hollow), at two widths"""
    n = len(P); key = np.round(P * 1e5).astype(np.int64); _, pt = np.unique(key, axis=0, return_inverse=True); pt = pt.ravel()
    m = pt.max() + 1; Q = np.zeros((m, 3)); Q[pt] = P
    e = np.concatenate([pt[T[:, [0, 1]]], pt[T[:, [1, 2]]], pt[T[:, [2, 0]]]]); e = np.concatenate([e, e[:, ::-1]])
    deg = np.bincount(e[:, 0], minlength=m).astype(np.float64); deg[deg == 0] = 1
    # normals of the welded surface
    fn = np.cross(Q[pt[T[:, 1]]] - Q[pt[T[:, 0]]], Q[pt[T[:, 2]]] - Q[pt[T[:, 0]]])
    vn = np.zeros((m, 3))
    for k in range(3):
        np.add.at(vn, pt[T[:, k]], fn)
    vn /= np.linalg.norm(vn, axis=1, keepdims=True) + 1e-12
    out, S = [], Q.copy()
    for rounds in (12, 60):
        for _ in range(rounds):
            acc = np.zeros((m, 3)); np.add.at(acc, e[:, 0], S[e[:, 1]]); S = 0.5 * S + 0.5 * acc / deg[:, None]
        out.append((((S - Q) * vn).sum(1))[pt])
    return out[0], out[1], n


def raster_setup(size, tex_xy, T):
    idmap = np.zeros((size, size, 3), np.uint8)
    tp = np.round(tex_xy[T] * 8).astype(np.int32)
    for k in range(len(T)):
        c = k + 1
        cv2.fillConvexPoly(idmap, tp[k], (c & 255, (c >> 8) & 255, (c >> 16) & 255), cv2.LINE_8, 3)
    tid = idmap[:, :, 0].astype(np.int64) | (idmap[:, :, 1].astype(np.int64) << 8) | (idmap[:, :, 2].astype(np.int64) << 16)
    ys, xs = np.nonzero(tid)
    tri = T[tid[ys, xs] - 1]
    a, b, c = tex_xy[tri[:, 0]], tex_xy[tri[:, 1]], tex_xy[tri[:, 2]]
    p = np.stack([xs + 0.5, ys + 0.5], 1)
    den = (b[:, 1] - c[:, 1]) * (a[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (a[:, 1] - c[:, 1])
    den[np.abs(den) < 1e-9] = 1e-9
    wa = ((b[:, 1] - c[:, 1]) * (p[:, 0] - c[:, 0]) + (c[:, 0] - b[:, 0]) * (p[:, 1] - c[:, 1])) / den
    wb = ((c[:, 1] - a[:, 1]) * (p[:, 0] - c[:, 0]) + (a[:, 0] - c[:, 0]) * (p[:, 1] - c[:, 1])) / den
    wa, wb = np.clip(wa, 0, 1), np.clip(wb, 0, 1); wc = np.clip(1 - wa - wb, 0, 1); ws = wa + wb + wc
    return ys, xs, tri, np.stack([wa / ws, wb / ws, wc / ws], 1)


def delight(look):
    src = os.path.join(HEADS, f"{look}-albedo.png"); lit = os.path.join(HEADS, f"{look}-albedo-lit.png"); pre = os.path.join(HEADS, f"{look}-albedo-prelid.png")
    if not os.path.exists(lit):
        shutil.copyfile(pre if os.path.exists(pre) else src, lit)
    rgba = cv2.imread(lit, cv2.IMREAD_UNCHANGED); size = rgba.shape[0]
    P, N, UV, T = load(os.path.join(HEADS, f"{look}-plajah.L2.glb"))
    info_meta = json.load(open(os.path.join(HEADS, f"{look}-albedo.json")))
    if "uvRect" in info_meta and len(info_meta["uvRect"]) == 4:
        u0, v0, u1, v1 = [float(x) for x in info_meta["uvRect"]]
        tex_xy = np.stack([(UV[:, 0] - u0) / max(1e-6, u1 - u0), (UV[:, 1] - v0) / max(1e-6, v1 - v0)], 1) * size
        in_uv = (UV[:, 0] >= u0) & (UV[:, 0] <= u1) & (UV[:, 1] >= v0) & (UV[:, 1] <= v1)
        T_ras = T[in_uv[T].all(1)]
    else:
        u0, v0 = UV.min(0); u1, v1 = UV.max(0); pad = 0.004
        tex_xy = np.stack([(UV[:, 0] - u0 + pad) / (u1 - u0 + 2 * pad), (UV[:, 1] - v0 + pad) / (v1 - v0 + 2 * pad)], 1) * size
        T_ras = T
    ys, xs, tri, w = raster_setup(size, tex_xy, T_ras)
    at = lambda v: (v[tri[:, 0]].T * w[:, 0] + v[tri[:, 1]].T * w[:, 1] + v[tri[:, 2]].T * w[:, 2]).T
    X, Nn = at(P), at(N); Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
    h1v, h2v, _ = hollow(P, T); h1, h2 = at(h1v), at(h2v)
    bgr = rgba[:, :, :3].astype(np.float64); lin = to_linear(bgr[ys, xs]); alpha = rgba[ys, xs, 3]
    # the skin: on the picture's own part of the head, near the cheeks' colour (not hair, brows, lips, eyes)
    lab = cv2.cvtColor(rgba[:, :, :3], cv2.COLOR_BGR2LAB)[ys, xs].astype(np.float32)
    ybase = X[alpha > 0, 1].min()
    cheek = (alpha > 200) & (X[:, 1] > ybase + 0.15) & (X[:, 1] < ybase + 0.19) & (Nn[:, 2] > 0.6)
    ref = np.median(lab[cheek], 0) if cheek.sum() > 500 else np.median(lab[alpha > 200], 0)
    skin = (alpha > 60) & (np.hypot(lab[:, 1] - ref[1], lab[:, 2] - ref[2]) < 9) & (lab[:, 0] > ref[0] - 70) & (lab[:, 0] < ref[0] + 60)
    # only skin whose neighbourhood is skin too (a beard's or hairline's edge is half hair)
    sm = np.zeros((size, size), np.float32); sm[ys[skin], xs[skin]] = 1
    skin &= cv2.erode(sm, np.ones((9, 9), np.uint8))[ys, xs] > 0
    idx = np.nonzero(skin)[0]
    if len(idx) < 5000:
        print(f"{look}: too little skin found ({len(idx)} texels), left as photographed"); return
    rng = np.random.default_rng(3); pick = rng.choice(idx, min(len(idx), 150000), replace=False)
    Y = sh9(Nn[pick])
    lum_w = np.array([0.0722, 0.7152, 0.2126])
    I = lin[pick]; L = I @ lum_w
    # 1 + 2: the light, per channel, as SH(normal) × exp(hollow terms); fitted in log light, robustly
    good = L > 0.004; wt = good.astype(np.float64)
    A = np.hstack([Y, h1[pick, None] * 100, h2[pick, None] * 100])
    coef = np.zeros((3, A.shape[1]))
    Yl = np.log(np.maximum(I, 1e-4))
    for _ in range(6):
        Aw = A * wt[:, None]
        reg = np.diag([0] + [2e-3 * len(pick)] * 3 + [8e-3 * len(pick)] * 5 + [1e-3 * len(pick)] * 2)
        M = np.linalg.inv(Aw.T @ A + reg)
        for c in range(3):
            coef[c] = M @ (Aw.T @ Yl[:, c])
        r = (Yl - A @ coef.T) @ lum_w; s = 1.4826 * np.median(np.abs(r[good] - np.median(r[good]))) + 1e-6
        wt = good / (1 + (r / (2 * s)) ** 2)
    Aall = np.hstack([sh9(Nn), h1[:, None] * 100, h2[:, None] * 100])
    # the hollow terms only darken, and only inside hollows
    Aall[:, 9] = np.clip(Aall[:, 9], 0, 0.6); Aall[:, 10] = np.clip(Aall[:, 10], 0, 1.5)
    logS = Aall @ coef.T
    for c in range(3):
        for k in (9, 10):
            if coef[c, k] > 0:
                logS[:, c] -= coef[c, k] * Aall[:, k]
    # a base colour is the skin in full light: the light is measured against its well-lit level (what four fifths of
    # the skin sit under), so the lit face keeps its tone and the shaded parts come up to it
    ls = logS[pick][wt > 0.5] @ lum_w
    logS -= (logS[pick][wt > 0.5][np.argsort(ls)[int(0.8 * (len(ls) - 1))]] if len(ls) else 0)[None]
    gain = np.exp(-np.clip(logS, np.log(0.55), np.log(1.15)))
    # the gain as a picture, softened a little so the mesh's facets do not print into the skin
    G = np.ones((size, size, 3), np.float32); G[ys, xs] = gain
    isl = np.zeros((size, size), np.float32); isl[ys, xs] = 1
    Gs = cv2.GaussianBlur(G * isl[:, :, None], (0, 0), 4) / np.maximum(cv2.GaussianBlur(isl, (0, 0), 4), 1e-3)[:, :, None]
    # only the head's outer skin (the picture's biggest island): the mouth's inside and the socket cups keep theirs
    _, cc, st, _ = cv2.connectedComponentsWithStats((rgba[:, :, 3] > 0).astype(np.uint8))
    big = 1 + int(np.argmax(st[1:, 4])); am = (cc == big)[:, :, None]
    G = np.where(am, Gs, 1)
    out_lin = to_linear(bgr) * G
    # 3: shine. Against the skin's broad colour (a 2.5 cm blur over skin only), what is brighter AND greyer in a soft
    # patch is light bouncing off the surface: its grey part is taken off
    smf = np.zeros((size, size), np.float32); smf[ys[skin], xs[skin]] = 1
    k = 45
    broad = cv2.GaussianBlur((out_lin * smf[:, :, None]).astype(np.float32), (0, 0), k) / np.maximum(cv2.GaussianBlur(smf, (0, 0), k), 1e-3)[:, :, None]
    mid = cv2.GaussianBlur(out_lin.astype(np.float32), (0, 0), 5)
    extra = mid - broad                                               # a shine adds nearly equal light to all channels
    grey = np.clip(extra.min(2), 0, None)                             # the part every channel has more of
    near = cv2.GaussianBlur(smf, (0, 0), 6)
    lb = broad @ lum_w.astype(np.float32)
    shine = np.clip(grey - 0.06 * lb, 0, None) * np.clip(near * 1.5 - 0.5, 0, 1)
    out_lin = np.maximum(out_lin - 0.8 * shine[:, :, None], out_lin * 0.45)
    out = to_srgb(out_lin)
    res = rgba.copy(); res[:, :, :3] = np.clip(out, 0, 255).astype(np.uint8)
    cv2.imwrite(pre, res)
    # the neck's colour again (skin 1–5 cm above where the picture fades out), for the body's skin
    a_t = alpha / 255.0
    nk = skin & (a_t > 0.5) & (X[:, 1] < ybase + 0.075)
    info_p = os.path.join(HEADS, f"{look}-albedo.json"); info = json.load(open(info_p))
    before = info.get("neckToneLit", info["neckTone"])
    if nk.sum() > 2000:
        old = np.array([int(before[5:7], 16), int(before[3:5], 16), int(before[1:3], 16)], np.float64)
        # the same texels before and after: the body's tone moves by what the neck moved
        ratio = np.median(to_linear(out[ys[nk], xs[nk]]), 0) / np.maximum(np.median(lin[nk], 0), 1e-4)
        new = to_srgb(to_linear(old) * np.clip(ratio, 0.75, 1.3))
        tone = "#%02x%02x%02x" % (int(new[2]), int(new[1]), int(new[0]))
    else:
        tone = before
    info["neckToneLit"] = before; info["neckTone"] = tone; info["delit"] = True
    json.dump(info, open(info_p, "w"))
    looks = json.load(open(LOOKS))
    if look in looks and looks[look].get("skin") != tone:
        looks[look]["skin"] = tone
        with open(LOOKS, "w", newline="\n") as f:
            json.dump(looks, f, indent=1); f.write("\n")
    # check picture: as photographed | light taken out | the gain
    fx = (X[:, 2] > X[:, 2].max() - 0.1) & (cc[ys, xs] == big)
    x0, x1, y0, y1 = xs[fx].min(), xs[fx].max(), ys[fx].min(), ys[fx].max()
    def face(img):
        c = cv2.rotate(img[y0:y1, x0:x1], cv2.ROTATE_90_CLOCKWISE)
        return cv2.resize(c, (512, int(512 * c.shape[0] / max(1, c.shape[1]))))
    gv = np.clip(G.mean(2) * 110, 0, 255).astype(np.uint8)
    cv2.imwrite(os.path.join(HEADS, f"{look}-delight.jpg"), np.hstack([face(rgba[:, :, :3]), face(res[:, :, :3]), face(cv2.cvtColor(gv, cv2.COLOR_GRAY2BGR))]), [cv2.IMWRITE_JPEG_QUALITY, 90])
    g = gain[pick]
    print(f"{look}: {len(idx)} skin texels, gain {g.min():.2f}–{g.max():.2f} (spread {g.std():.3f}), shine {float((shine > 0.01).mean()) * 100:.1f}% of the picture, skin {before} -> {tone}")
    lidSkin.lids(look)


if __name__ == "__main__":
    looks = sys.argv[1:] or sorted(os.path.basename(f)[:-len("-albedo.json")] for f in glob.glob(os.path.join(HEADS, "*-albedo.json")))
    for look in looks:
        delight(look)

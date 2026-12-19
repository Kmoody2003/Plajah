"""turntableTexture.py — DEVELOPMENT: the person's skin, taken off the turntable frames onto the fitted Plajah head.

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/avatar/turntableTexture.py <clip.mp4> <look> [size=2048]

Needs heads/<look>-lm3d.json (cameras), <look>-plajah.json + .L1/.L2.glb (the fitted head) and <look>-outline.json
(the profile frame's camera). Every texel of the head's own UV space is a point on the fitted surface; each frame
that sees that point squarely, unhidden and inside the cut-out gives it a colour, weighted by how squarely. A side
the turntable never showed is filled from its mirror point. What no frame saw is filled in from its neighbours.

The frames' lighting is still in the colour here; scripts/avatar/delight.py takes it out afterwards (and repaints the
lids). Writes heads/<look>-albedo.png, with
<look>-albedo.json {uvRect: [u0, v0, u1, v1] — the part of the body's UV square the picture covers, coverage} and
<look>-albedo-check.jpg (the head drawn with it from three sides).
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
SIZE = int(sys.argv[3]) if len(sys.argv) > 3 else 2048
lm = json.load(open(os.path.join(HEADS, f"{look}-lm3d.json")))
fit = json.load(open(os.path.join(HEADS, f"{look}-plajah.json")))
outline = json.load(open(os.path.join(HEADS, f"{look}-outline.json")))
sf, Rf, tf = fit["sim"]["s"], np.array(fit["sim"]["R"]), np.array(fit["sim"]["t"])


def load(path):
    b = open(path, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    def acc(i, dt, n):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(b, dt, a["count"] * (n if a["type"] != "SCALAR" else 1), o + v.get("byteOffset", 0)).reshape(-1, n)
    return acc(0, np.float32, 3).astype(np.float64), acc(1, np.float32, 3).astype(np.float64), acc(2, np.float32, 2).astype(np.float64), acc(3, np.uint32, 3)


P, N, UV, T = load(os.path.join(HEADS, f"{look}-plajah.L2.glb"))
P1, _, _, T1 = load(os.path.join(HEADS, f"{look}-plajah.L1.glb"))


# where the picture applies: the skin (the mesh's biggest connected piece — not the teeth, tongue or inner socket cups),
# computed BEFORE UV bounds so stray inner-mouth/socket UV islands at u≈0.01 do not waste 85% of the texture atlas!
def pieces(Pm, Tm):
    key = np.round(Pm * 1e5).astype(np.int64); _, pt = np.unique(key, axis=0, return_inverse=True); pt = pt.ravel()
    parent = np.arange(pt.max() + 1)
    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]; x = parent[x]
        return x
    for t3 in pt[Tm]:
        r0, r1, r2 = find(t3[0]), find(t3[1]), find(t3[2]); parent[r1] = r0; parent[r2] = r0
    root = np.array([find(x) for x in range(len(parent))])[pt]
    vals, cnt = np.unique(root, return_counts=True)
    return root == vals[np.argmax(cnt)], pt


main, pt = pieces(P, T)
# Keep only the outer face+scalp UV islands (exclude tiny <2% internal eye-socket / inner-mouth UV islands
# sitting off to the far left at u≈0.01 that otherwise force uvRect to span 0..1 and waste ~85% of the atlas!)
if os.environ.get("TT_TIGHT_FACE_UV", "1") == "1" and main.any():
    main_uv = UV[main]
    # Find dominant UV islands via coarse 32x32 grid connected components so topology-agnostic packing always
    # captures the full head/face+scalp islands while dropping detached tiny internal cups.
    grid = np.zeros((32, 32), np.uint8)
    gu = np.clip((main_uv[:, 0] * 31).astype(int), 0, 31)
    gv = np.clip((main_uv[:, 1] * 31).astype(int), 0, 31)
    grid[gv, gu] = 1
    n_cc, cc_map = cv2.connectedComponents(cv2.dilate(grid, np.ones((3, 3), np.uint8)))
    cc_ids = cc_map[gv, gu]
    vals_cc, cnts_cc = np.unique(cc_ids[cc_ids > 0], return_counts=True)
    keep_cc = set(vals_cc[cnts_cc >= len(main_uv) * 0.04].tolist())
    keep_uv_mask = np.isin(cc_ids, list(keep_cc)) if keep_cc else np.ones(len(main_uv), bool)
    uv_src = main_uv[keep_uv_mask] if keep_uv_mask.any() else main_uv
else:
    uv_src = UV
u0, v0 = uv_src.min(0); u1, v1 = uv_src.max(0)
pad = 0.004; u0 = max(0.0, float(u0) - pad); v0 = max(0.0, float(v0) - pad); u1 = min(1.0, float(u1) + pad); v1 = min(1.0, float(v1) + pad)
tex_xy = np.stack([(UV[:, 0] - u0) / (u1 - u0), (UV[:, 1] - v0) / (v1 - v0)], 1) * SIZE     # glTF UV: v down the picture

# which triangle each texel belongs to (the triangle's number drawn as a colour); rasterize main skin triangles inside uvRect
idmap = np.zeros((SIZE, SIZE, 3), np.uint8)
tp = np.round(tex_xy[T] * 8).astype(np.int32)
in_uv = (UV[:, 0] >= u0) & (UV[:, 0] <= u1) & (UV[:, 1] >= v0) & (UV[:, 1] <= v1)
main_tri = main[T].all(1) & in_uv[T].all(1)
for k in np.nonzero(main_tri)[0]:
    c = int(k) + 1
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
wa, wb = np.clip(wa, 0, 1), np.clip(wb, 0, 1); wc = np.clip(1 - wa - wb, 0, 1)
ws = (wa + wb + wc)[:, None]
X = (P[tri[:, 0]] * wa[:, None] + P[tri[:, 1]] * wb[:, None] + P[tri[:, 2]] * wc[:, None]) / ws
Nn = N[tri[:, 0]] * wa[:, None] + N[tri[:, 1]] * wb[:, None] + N[tri[:, 2]] * wc[:, None]
Nn /= np.linalg.norm(Nn, axis=1, keepdims=True) + 1e-9
# the cut: open-border vertices of the main piece low on the neck
ek = {}
for t3 in pt[T]:
    for i2, j2 in ((t3[0], t3[1]), (t3[1], t3[2]), (t3[2], t3[0])):
        k2 = (min(i2, j2), max(i2, j2)); ek[k2] = ek.get(k2, 0) + 1
border = np.zeros(pt.max() + 1, bool)
for (i2, j2), n2 in ek.items():
    if n2 == 1: border[i2] = border[j2] = True
vb = border[pt] & main
low = P[:, 1] < P[main, 1].min() + 0.06
cutv = P[vb & low]
dcut = np.full(len(P), 1.0)
for k2 in range(0, len(P), 20000):
    dcut[k2:k2 + 20000] = np.sqrt(((P[k2:k2 + 20000, None, :] - cutv[None, ::2, :]) ** 2).sum(2)).min(1)
va = np.clip((dcut - 0.004) / 0.03, 0, 1); va = va * va * (3 - 2 * va) * main
alpha_t = (va[tri[:, 0]] * wa + va[tri[:, 1]] * wb + va[tri[:, 2]] * wc) / ws[:, 0]
dcut_t = (dcut[tri[:, 0]] * wa + dcut[tri[:, 1]] * wb + dcut[tri[:, 2]] * wc) / ws[:, 0]

cap = cv2.VideoCapture(clip)
W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) // 2, int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
session = rembg.new_session("u2net", providers=["CPUExecutionProvider"])

# the frames: tracked ones about every 8° of turn, and the profile
views = []
picked = []
for cm in sorted(lm["cameras"], key=lambda c: c["frame"]):
    if cm["w"] > 0.2 and all(abs(cm["theta"] - q) > 8 for q in picked):
        picked.append(cm["theta"])
        R = np.array(cm["R"]); M = (cm["s"] / sf) * R[:2] @ Rf.T
        views.append({"frame": cm["frame"], "M": M, "t": np.array(cm["b"]) - M @ tf, "view": Rf @ R[2]})
for f in outline["frames"]:
    if f.get("profile") or f.get("back"):
        views.append({"frame": f["frame"], "M": np.array(f["M"]), "t": np.array(f["t"]), "view": np.array(f["view"])})


def sample(points, normals, weight_scale, acc, wsum):
    for v in views:
        cap.set(cv2.CAP_PROP_POS_FRAMES, v["frame"]); ok, bgr = cap.read()
        bgr = bgr[:, :W]
        if "mask" not in v:
            al = np.asarray(rembg.remove(Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)), session=session))[:, :, 3] > 128
            v["mask"] = cv2.erode(al.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
            # how near the camera the fitted head's surface is at each pixel (nearest wins): hidden texels are behind it
            d1 = -(P1 @ v["view"]); xy1 = P1 @ v["M"].T + v["t"]
            order = np.argsort(d1[T1].mean(1)); depth = np.full((H, W), -1e9, np.float32); q = np.round(xy1[T1] * 8).astype(np.int32)
            dm = d1[T1].max(1)
            for k in order:
                cv2.fillConvexPoly(depth, q[k], float(dm[k]), cv2.LINE_8, 3)
            v["depth"] = depth
        xy = points @ v["M"].T + v["t"]
        facing = -(normals @ v["view"])
        d = -(points @ v["view"])
        xi, yi = np.round(xy[:, 0]).astype(int), np.round(xy[:, 1]).astype(int)
        ok = (xi >= 1) & (xi < W - 1) & (yi >= 1) & (yi < H - 1) & (facing > 0.25)
        xi, yi = np.clip(xi, 0, W - 1), np.clip(yi, 0, H - 1)
        ok &= v["mask"][yi, xi] & (d > v["depth"][yi, xi] - 0.006)
        w = np.where(ok, (facing - 0.25) ** 2, 0) * weight_scale
        # bilinear sample
        fx, fy = np.clip(xy[:, 0], 0, W - 1.001), np.clip(xy[:, 1], 0, H - 1.001)
        x0, y0 = fx.astype(int), fy.astype(int); ax, ay = (fx - x0)[:, None], (fy - y0)[:, None]
        im = bgr.astype(np.float64)
        col = (im[y0, x0] * (1 - ax) + im[y0, x0 + 1] * ax) * (1 - ay) + (im[y0 + 1, x0] * (1 - ax) + im[y0 + 1, x0 + 1] * ax) * ay
        acc += col * w[:, None]; wsum += w
        if sharp is not None:                                # the squarest view all but wins: no ghosted eyes
            wp = w ** VIEW_POW; sharp[0][:] += col * wp[:, None]; sharp[1][:] += wp


# TT_VIEW_POW > 1: each texel's colour comes (almost) from the frame that saw it most squarely, instead of an average
# of every frame that saw it. Generated turntables don't register to the pixel, and averaging them ghosts the eyes and
# softens the stubble; coverage still follows the plain weights.
VIEW_POW = float(os.environ.get("TT_VIEW_POW", "1"))
acc, wsum = np.zeros((len(X), 3)), np.zeros(len(X))
sharp = (np.zeros((len(X), 3)), np.zeros(len(X))) if VIEW_POW > 1 else None
sample(X, Nn, 1.0, acc, wsum)
if sharp is not None:
    keep = sharp[1] > 1e-12
    acc[keep] = sharp[0][keep] / sharp[1][keep][:, None] * wsum[keep][:, None]
sharp = None
seen = wsum > 0.02
# the side never shown: its mirror point's colour (the head stands on x = 0)
acc2, wsum2 = np.zeros((len(X), 3)), np.zeros(len(X))
sample(X * [-1, 1, 1], Nn * [-1, 1, 1], 1.0, acc2, wsum2)
mirrored = ~seen & (wsum2 > 0.02)
colour = np.zeros((len(X), 3))
colour[seen] = acc[seen] / wsum[seen][:, None]
colour[mirrored] = acc2[mirrored] / wsum2[mirrored][:, None]
known = seen | mirrored
# clothes on the neck (a collar, a scarf) are not skin: below the chin and within 8 cm of the cut, what is far from the cheeks' colour is
# dropped and filled from the skin around it, so the body's neck is not painted with a shirt
def lab(c):
    return cv2.cvtColor(np.clip(c, 0, 255).astype(np.uint8).reshape(-1, 1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
ybase = P[main, 1].min()
cheek = seen & (X[:, 1] > ybase + 0.15) & (X[:, 1] < ybase + 0.19) & (Nn[:, 2] > 0.6)
skin_ref = np.median(colour[cheek], 0) if cheek.sum() > 500 else np.median(colour[seen], 0)
sl = lab(skin_ref[None])[0]; cl = lab(colour)
chin_y = float((sf * Rf @ np.array(lm["points"][152]) + tf)[1])           # the chin's height on the fitted head
cloth = known & (dcut_t < 0.08) & (X[:, 1] < chin_y - 0.02) & ((np.hypot(cl[:, 1] - sl[1], cl[:, 2] - sl[2]) > 10) | (cl[:, 0] > sl[0] + 38) | (cl[:, 0] < sl[0] - 45))
# a scarf or high collar reaches further up: there only plainly dyed cloth (redder than the skin, or blue) is dropped,
# so a grey beard under the chin stays
cloth |= known & (dcut_t < 0.14) & (X[:, 1] < chin_y - 0.008) & ((cl[:, 1] > sl[1] + 10) | (cl[:, 2] < 124))
seen_skin = seen & ~cloth
colour[cloth] = skin_ref * 0.88                              # painted with the person's own skin tone, a little shaded
# clean bright teeth/specular bleed along the inner lip seam: near the midline between lips (landmarks 13 & 14),
# texels much brighter and less saturated than the outer lip colour are softened toward the lip's median shade.
lip_up = sf * Rf @ np.array(lm["points"][13]) + tf
lip_dn = sf * Rf @ np.array(lm["points"][14]) + tf
lip_mid = (lip_up + lip_dn) * 0.5
# the box stops inside the mouth's own corners (landmarks 61, 291): a fixed 2.8 cm half-width ran past a small mouth's
# corners onto the cheeks, whose skin is brighter and less saturated than lips, and painted it lip-dark (Sayo, 2026-12-17)
lip_l61 = sf * Rf @ np.array(lm["points"][61]) + tf
lip_r291 = sf * Rf @ np.array(lm["points"][291]) + tf
lip_half = min(0.028, 0.85 * abs(lip_r291[0] - lip_l61[0]) / 2)
near_lip = known & (np.abs(X[:, 0] - lip_mid[0]) < lip_half) & (np.abs(X[:, 1] - lip_mid[1]) < 0.008) & (X[:, 2] > lip_mid[2] - 0.015)
if near_lip.sum() > 80:
    lip_med = np.median(colour[near_lip], 0)
    lip_l = cl[near_lip, 0]
    lip_c = np.hypot(cl[near_lip, 1] - 128.0, cl[near_lip, 2] - 128.0)
    bright_seam = (lip_l > np.percentile(lip_l, 72)) & (lip_c < np.percentile(lip_c, 45))
    idx_nl = np.nonzero(near_lip)[0][bright_seam]
    if len(idx_nl):
        colour[idx_nl] = colour[idx_nl] * 0.25 + (lip_med * 0.85) * 0.75

# the mirrored side was lit differently from the side that was seen, and they meet at a hard edge: along that edge the
# two sides' broad colour is compared, and the mirrored side is shifted by the difference, fading out away from the edge
S_img = np.zeros((SIZE, SIZE), np.float32); S_img[ys[seen], xs[seen]] = 1
M_img = np.zeros((SIZE, SIZE), np.float32); M_img[ys[mirrored], xs[mirrored]] = 1
if M_img.any() and S_img.any():
    C = np.zeros((SIZE, SIZE, 3), np.float32); C[ys[known], xs[known]] = colour[known]
    bs, bm = cv2.GaussianBlur(S_img, (0, 0), 9), cv2.GaussianBlur(M_img, (0, 0), 9)
    A = cv2.GaussianBlur(C * S_img[:, :, None], (0, 0), 9) / np.maximum(bs, 1e-3)[:, :, None]
    B = cv2.GaussianBlur(C * M_img[:, :, None], (0, 0), 9) / np.maximum(bm, 1e-3)[:, :, None]
    band = ((bs > 0.15) & (bm > 0.15)).astype(np.float32)
    diff = np.clip(A - B, -45, 45) * band[:, :, None]
    bb = cv2.GaussianBlur(band, (0, 0), 45)
    D = cv2.GaussianBlur(diff, (0, 0), 45) / np.maximum(bb, 1e-3)[:, :, None]
    away = cv2.distanceTransform((S_img < 0.5).astype(np.uint8), cv2.DIST_L2, 3)
    k = (np.exp(-away / 70.0) * (bb > 0.02))[:, :, None]
    shift = (D * k)[ys[mirrored], xs[mirrored]]
    colour[mirrored] = np.clip(colour[mirrored] + shift, 0, 255)
    level_px = float(np.abs(shift).mean())
else:
    level_px = 0.0
tex = np.zeros((SIZE, SIZE, 3), np.float32); have = np.zeros((SIZE, SIZE), np.uint8)
tex[ys[known], xs[known]] = colour[known]; have[ys[known], xs[known]] = 1
# what nothing saw (and the gutters between UV islands): spread the known colours outward
filled, hv = tex.copy(), have.copy()
for _ in range(400):
    if hv.all():
        break
    blur = cv2.blur(filled * hv[:, :, None], (5, 5)); cnt = cv2.blur(hv.astype(np.float32), (5, 5))
    grow = (hv == 0) & (cnt > 0.01)
    filled[grow] = blur[grow] / cnt[grow][:, None]; hv[grow] = 1
# what was filled is flat and meets the photographed skin at a hard edge (beside the nose, under the jaw, on the neck):
# the filled patches are smoothed, and the photographed skin fades into them over about a centimetre
isl = np.zeros((SIZE, SIZE), np.uint8); isl[ys, xs] = 1
unk = cv2.morphologyEx(((isl == 1) & (have == 0)).astype(np.uint8), cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
# not around the eyes: the socket behind the eyeball is never seen, and softening from it would wash out the lids and lashes
eye_c = [sf * Rf @ np.array(lm["points"][k]) + tf for k in (468, 473)]
near_eye = np.minimum(np.linalg.norm(X - eye_c[0], axis=1), np.linalg.norm(X - eye_c[1], axis=1)) < 0.026
ne = np.zeros((SIZE, SIZE), np.uint8); ne[ys[near_eye], xs[near_eye]] = 1
unk[cv2.dilate(ne, np.ones((5, 5), np.uint8)) > 0] = 0
if unk.any():
    islf = isl.astype(np.float32)
    soft = cv2.GaussianBlur(filled * islf[:, :, None], (0, 0), 7) / np.maximum(1e-3, cv2.GaussianBlur(islf, (0, 0), 7))[:, :, None]
    wf = np.clip(1 - cv2.distanceTransform(1 - unk, cv2.DIST_L2, 3) / 16.0, 0, 1) * islf
    wf = (wf * wf * (3 - 2 * wf))[:, :, None]
    filled = filled * (1 - wf) + soft * wf
alpha = np.zeros((SIZE, SIZE), np.float32); alpha[ys, xs] = alpha_t
if os.environ.get("TT_SEEN_ALPHA") == "1":
    # for a head that already has a picture (a Forge character): alpha = how well the frames saw each texel, so the
    # caller lays the photograph over its own paint only where it was seen (mirrored side at 0.8, filled texels 0)
    sw = np.where(seen_skin, np.clip(wsum / 0.15, 0, 1), np.where(mirrored, 0.8 * np.clip(wsum2 / 0.15, 0, 1), 0))
    # loose hair hanging past the temples in the clip is not skin: hair-dark texels on the head's sides keep the
    # character's own paint (its hair cards cover them anyway); brows, beard and stubble face forward and stay
    side_hair = (np.abs(Nn[:, 0]) > 0.5) & (cl[:, 0] < sl[0] - 35)
    sw = np.where(side_hair, 0, sw)
    alpha[:] = 0; alpha[ys, xs] = sw
alpha = np.maximum(alpha, cv2.dilate(alpha, np.ones((5, 5), np.uint8)) * (tid == 0))       # a little past each island's edge
rgba = np.dstack([np.clip(filled, 0, 255).astype(np.uint8), np.clip(alpha * 255, 0, 255).astype(np.uint8)])
cv2.imwrite(os.path.join(HEADS, f"{look}-albedo.png"), rgba)
for stale in ("lit", "prelid"):                              # copies the later steps keep of an older picture
    if os.path.exists(os.path.join(HEADS, f"{look}-albedo-{stale}.png")):
        os.remove(os.path.join(HEADS, f"{look}-albedo-{stale}.png"))
# the neck's colour (seen skin 1–5 cm above the cut): the tone the body's skin is set to, so the join doesn't show
nk = seen_skin & (dcut_t > 0.01) & (dcut_t < 0.05) & (alpha_t > 0)
neck = np.median(colour[nk], 0) if nk.sum() > 2000 else skin_ref * 0.9
if lab(neck[None])[0, 0] < sl[0] - 22:                     # a neck in deep shade is not the body's colour
    neck = skin_ref * 0.85
neck_hex = "#%02x%02x%02x" % (int(neck[2]), int(neck[1]), int(neck[0]))
# the eyes' own colours, from the frontal frame: the iris ring (highlights and lashes left out) and the white beside it,
# as lit in the picture, so the eyeballs sit in the photographed face
def eye_colours():
    cm = next(c for c in lm["cameras"] if c["frame"] == lm["frontal"])
    cap.set(cv2.CAP_PROP_POS_FRAMES, lm["frontal"]); ok, bgr = cap.read(); bgr = bgr[:, :W]
    Rc = np.array(cm["R"]); pts = np.array(lm["points"]); xy = cm["s"] * pts @ Rc[:2].T + np.array(cm["b"])
    yy, xx = np.mgrid[0:H, 0:W]
    iris_px, white_px = [], []
    R_LIDS = (33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246)
    L_LIDS = (362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398)
    for centre, ring, lids in ((468, (469, 470, 471, 472), R_LIDS), (473, (474, 475, 476, 477), L_LIDS)):
        c = xy[centre]; r = float(np.mean([np.linalg.norm(xy[k] - c) for k in ring]))
        if not (2 < r < 80):
            continue
        d = np.hypot(xx - c[0], yy - c[1])
        ring_m = (d > 0.5 * r) & (d < 0.88 * r) & (np.abs(yy - c[1]) < 0.55 * r)       # the sides of the ring: lids cover top and bottom
        px = bgr[ring_m].astype(np.float32)
        if len(px) > 8:
            l = px.mean(1); iris_px.append(px[(l > np.percentile(l, 25)) & (l < np.percentile(l, 80))])
        # the white: inside the lids' outline, outside the iris
        poly = np.round(xy[list(lids)]).astype(np.int32)
        ap = np.zeros((H, W), np.uint8); cv2.fillPoly(ap, [poly], 1)
        wm = (ap > 0) & (d > 1.1 * r)
        if wm.sum() > 4:
            white_px.append(bgr[wm].astype(np.float32))
    out = {}
    if iris_px:
        c = np.median(np.concatenate(iris_px), 0); out["iris"] = "#%02x%02x%02x" % (int(c[2]), int(c[1]), int(c[0]))
    if white_px:
        # its brightest fifth (lashes, lid shade and the iris' rim left out); then kept in the range an eye-white can
        # be: nearly grey, and not darker than six tenths of the cheeks
        w = np.concatenate(white_px); l = w.mean(1); c = np.median(w[l >= np.percentile(l, 80)], 0)
        g = float(c.mean()); c = g + (c - g) * min(1.0, 22.0 / max(1e-6, float(c.max() - c.min())))
        c = c * max(1.0, 0.6 * float(skin_ref.mean()) / max(1.0, float(c.mean())))
        c = np.clip(c, 0, 255); out["sclera"] = "#%02x%02x%02x" % (int(c[2]), int(c[1]), int(c[0]))
    return out
eyes = eye_colours()
# the hair's colour: what was seen on the top 5 cm of the head (a bun or ponytail added to the head is made in it)
top = seen & (X[:, 1] > X[:, 1].max() - 0.05)
hc = np.median(colour[top], 0) if top.sum() > 500 else skin_ref
hair_hex = "#%02x%02x%02x" % (int(hc[2]), int(hc[1]), int(hc[0]))
if len(sys.argv) > 4:                                       # the copy the Character Designer loads
    Image.fromarray(cv2.cvtColor(rgba, cv2.COLOR_BGRA2RGBA)).save(sys.argv[4], "WEBP", quality=88, method=4)
inside = len(X)
info = {"size": SIZE, "neckTone": neck_hex, "eyes": eyes, "hair": hair_hex, "levelled": round(level_px, 2), "uvRect": [round(float(u0), 5), round(float(v0), 5), round(float(u1), 5), round(float(v1), 5)], "frames": [int(v["frame"]) for v in views],
        "seen": round(float(seen.mean()), 3), "mirrored": round(float(mirrored.mean()), 3), "filled": round(float(1 - known.mean()), 3), "cloth": round(float(cloth.mean()), 3),
        "texelMm": round(float(np.sqrt(np.median(np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1) / 2) / max(1e-9, np.median(np.abs(np.cross(tex_xy[T[:, 1]] - tex_xy[T[:, 0]], tex_xy[T[:, 2]] - tex_xy[T[:, 0]])) / 2))) * 1000), 3)}
json.dump(info, open(os.path.join(HEADS, f"{look}-albedo.json"), "w"))
print(json.dumps(info))

# check picture: the head drawn with the texture (no lighting added), three sides
tc = tex_xy[T].mean(1); tcol = filled[np.clip(tc[:, 1].astype(int), 0, SIZE - 1), np.clip(tc[:, 0].astype(int), 0, SIZE - 1)]
tiles = []
for yaw in (0.0, -0.7, -1.5708, 0.7):
    cs, sn = np.cos(yaw), np.sin(yaw); R = np.array([[cs, 0, sn], [0, 1, 0], [-sn, 0, cs]])
    q = P @ R.T; n = N @ R.T
    lo, hi = q.min(0), q.max(0); ctr = (lo + hi) / 2; ext = (hi - lo)[:2].max() * 1.08; S = 640
    xy = np.stack([(q[:, 0] - ctr[0]) / ext + 0.5, 0.5 - (q[:, 1] - ctr[1]) / ext], 1) * S
    front = n[T].mean(1)[:, 2] > -0.05
    order = np.argsort(q[T][:, :, 2].mean(1)); order = order[front[order]]
    img = np.full((S, S, 3), 30, np.uint8); pts = np.round(xy[T] * 16).astype(np.int32)
    for k in order:
        cv2.fillConvexPoly(img, pts[k], tuple(float(x) for x in tcol[k]), cv2.LINE_AA, 4)
    tiles.append(img)
cap.set(cv2.CAP_PROP_POS_FRAMES, lm["frontal"]); ok, bgr = cap.read()
ref = cv2.resize(bgr[:, :W], (int(640 * W / H), 640))[:, :640]; refp = np.full((640, 640, 3), 30, np.uint8); x0 = (640 - ref.shape[1]) // 2; refp[:, x0:x0 + ref.shape[1]] = ref
cv2.imwrite(os.path.join(HEADS, f"{look}-albedo-check.jpg"), np.vstack([np.hstack([refp, tiles[0], tiles[1]]), np.hstack([cv2.resize(np.clip(filled, 0, 255).astype(np.uint8), (640, 640)), tiles[2], tiles[3]])]), [cv2.IMWRITE_JPEG_QUALITY, 90])

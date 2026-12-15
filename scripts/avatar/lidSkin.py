"""lidSkin.py — DEVELOPMENT: give a look's skin picture real eyelids.

    python -P scripts/avatar/lidSkin.py [look …]              (default: every look with a skin picture)

The skin picture is taken from frames where the eyes are open, so the skin that covers the eye in a blink was either
never seen or lies where the photograph shows the eye itself: a closing lid came down painted with iris, white and
lashes. Here the lid skin — every texel whose vertices travel in a blink (heads/lid-travel.L2.f32, lidWeights.ts) or
sit inside the photographed eye opening — is repainted from the skin around it, with a little of the skin's grain,
and a lash line is drawn along the upper lid's edge (it rides the lid: under the brow fold when open, on the closed
eye when shut). Rewrites heads/<look>-albedo.png (the first run keeps <look>-albedo-prelid.png) and the Character
Designer's public/games/apex/avatar/heads/<look>.webp.
"""
import glob
import json
import os
import shutil
import struct
import sys

import cv2
import numpy as np

HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
WEB = os.path.join(os.getcwd(), "public", "games", "apex", "avatar", "heads")
RINGS = ([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246],
         [362, 382, 381, 380, 374, 373, 390, 249, 263, 466, 388, 387, 386, 385, 384, 398])


def load(path):
    b = open(path, "rb").read(); jl = struct.unpack_from("<I", b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    def acc(i, dt, n):
        a = j["accessors"][i]; v = j["bufferViews"][a["bufferView"]]
        return np.frombuffer(b, dt, a["count"] * (n if a["type"] != "SCALAR" else 1), o + v.get("byteOffset", 0)).reshape(-1, n)
    return acc(0, np.float32, 3).astype(np.float64), acc(2, np.float32, 2).astype(np.float64), acc(3, np.uint32, 3)


def raster(size, tex_xy, T, value):
    """a per-vertex number painted into the picture (each triangle its corners' mean, then softened a texel or two)"""
    img = np.zeros((size, size), np.float32)
    tv = value[T].mean(1)
    for k in np.nonzero(value[T].max(1) > 0)[0]:
        cv2.fillConvexPoly(img, np.round(tex_xy[T[k]] * 8).astype(np.int32), float(tv[k]), cv2.LINE_8, 3)
    return img


def lids(look):
    src = os.path.join(HEADS, f"{look}-albedo.png"); keep = os.path.join(HEADS, f"{look}-albedo-prelid.png")
    if not os.path.exists(keep):
        shutil.copyfile(src, keep)
    rgba = cv2.imread(keep, cv2.IMREAD_UNCHANGED); size = rgba.shape[0]
    P, UV, T = load(os.path.join(HEADS, f"{look}-plajah.L2.glb"))
    travel = np.fromfile(os.path.join(HEADS, "lid-travel.L2.f32"), np.float32)
    info_path = os.path.join(HEADS, f"{look}-albedo.json")
    info_meta = json.load(open(info_path)) if os.path.exists(info_path) else {}
    if "uvRect" in info_meta and len(info_meta["uvRect"]) == 4:
        u0, v0, u1, v1 = [float(x) for x in info_meta["uvRect"]]
        tex_xy = np.stack([(UV[:, 0] - u0) / max(1e-6, u1 - u0), (UV[:, 1] - v0) / max(1e-6, v1 - v0)], 1) * size
        in_uv = (UV[:, 0] >= u0) & (UV[:, 0] <= u1) & (UV[:, 1] >= v0) & (UV[:, 1] <= v1)
        T = T[in_uv[T].all(1)]
    else:
        u0, v0 = UV.min(0); u1, v1 = UV.max(0); pad = 0.004
        tex_xy = np.stack([(UV[:, 0] - u0 + pad) / (u1 - u0 + 2 * pad), (UV[:, 1] - v0 + pad) / (v1 - v0 + 2 * pad)], 1) * size
    lm = json.load(open(os.path.join(HEADS, f"{look}-lm3d.json"))); fit = json.load(open(os.path.join(HEADS, f"{look}-plajah.json")))
    sf, Rf, tf = fit["sim"]["s"], np.array(fit["sim"]["R"]), np.array(fit["sim"]["t"])
    L = (sf * (Rf @ np.array(lm["points"]).T)).T + tf                      # the landmarks on the head
    # inside the photographed opening (seen from the front, grown 3 mm), on the face's front
    inside = np.zeros(len(P), np.float32)
    for ring in RINGS:
        poly = L[ring][:, :2]; c = poly.mean(0); grown = c + (poly - c) * (1 + 0.003 / np.maximum(1e-4, np.linalg.norm(poly - c, axis=1)))[:, None]
        near = np.nonzero((np.abs(P[:, 0] - c[0]) < 0.03) & (np.abs(P[:, 1] - c[1]) < 0.02) & (P[:, 2] > L[ring][:, 2].mean() - 0.012))[0]
        g = (grown * 1e5).astype(np.float32)
        for i in near:
            if cv2.pointPolygonTest(g, (float(P[i, 0] * 1e5), float(P[i, 1] * 1e5)), False) >= 0:
                inside[i] = 1
    lid = np.maximum(np.clip((travel - 0.0005) / 0.0008, 0, 1), inside).astype(np.float32)
    m = cv2.GaussianBlur(raster(size, tex_xy, T, lid), (0, 0), 1.5)
    hard = (m > 0.5).astype(np.uint8)
    isl = (rgba[:, :, 3] > 0).astype(np.uint8)
    # the skin around the lids, spread inward
    col = rgba[:, :, :3].astype(np.float32); have = ((hard == 0) & (isl == 1)).astype(np.uint8)
    box = cv2.dilate(hard, np.ones((61, 61), np.uint8)) > 0
    # …the SKIN around them: brow hair, lashes and the socket's deep shade are left out, or a heavy brow fills the lid
    ring = (cv2.dilate(hard, np.ones((81, 81), np.uint8)) > 0) & (have == 1)
    lum = col @ np.array([0.114, 0.587, 0.299], np.float32)
    if ring.sum() > 500:
        have[(lum < 0.72 * np.median(lum[ring])) & ring] = 0
    filled = col.copy(); hv = have.copy()
    for _ in range(300):
        todo = box & (hv == 0)
        if not todo.any():
            break
        blur = cv2.blur(filled * hv[:, :, None], (5, 5)); cnt = cv2.blur(hv.astype(np.float32), (5, 5))
        grow = todo & (cnt > 0.01)
        if not grow.any():
            break
        filled[grow] = blur[grow] / cnt[grow][:, None]; hv[grow] = 1
    filled = np.where(hard[:, :, None] > 0, cv2.GaussianBlur(filled, (0, 0), 2.5), filled)
    # the skin's own grain, taken from the cheek below each eye, so the lid is not a smooth patch
    grain = col - cv2.GaussianBlur(col, (0, 0), 3)
    rng = np.random.default_rng(5); ys, xs = np.nonzero(hard)
    if len(ys):
        donor = np.nonzero((cv2.dilate(hard, np.ones((121, 121), np.uint8)) > 0) & (cv2.dilate(hard, np.ones((41, 41), np.uint8)) == 0) & (isl == 1))
        if len(donor[0]) > 500:
            pick = rng.integers(0, len(donor[0]), len(ys))
            filled[ys, xs] += 0.7 * grain[donor[0][pick], donor[1][pick]]
    # a closed lid is thin skin over the eye: a touch darker and redder than the brow bone
    filled[hard > 0] *= np.array([0.93, 0.93, 0.97], np.float32)
    soft = np.clip(m, 0, 1)[:, :, None]; soft = soft * soft * (3 - 2 * soft)
    out = col * (1 - soft) + filled * soft
    # lashes: along the edge of the lid that travels furthest (the upper lid's margin)
    top = float(travel.max()); lash = cv2.GaussianBlur(raster(size, tex_xy, T, np.clip((travel - 0.8 * top) / (0.1 * top), 0, 1).astype(np.float32)), (0, 0), 1.2)
    out *= (1 - 0.8 * np.clip(lash * 1.5, 0, 1))[:, :, None]
    rgba[:, :, :3] = np.clip(out, 0, 255).astype(np.uint8)
    cv2.imwrite(src, rgba)
    cv2.imwrite(os.path.join(WEB, f"{look}.webp"), rgba, [cv2.IMWRITE_WEBP_QUALITY, 88])
    print(f"{look}: {int(hard.sum())} lid texels repainted, {int((lash > 0.3).sum())} lash texels")


if __name__ == "__main__":
    looks = sys.argv[1:] or sorted(os.path.basename(f)[:-len("-albedo.json")] for f in glob.glob(os.path.join(HEADS, "*-albedo.json")))
    for look in looks:
        lids(look)

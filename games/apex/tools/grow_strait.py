"""
Grow the map 2.76 km south (2026-12-25, Kenne: "add an island, the replica of Detroit's Belle Isle", and dedicated circuits near Lumina).
Runs after grow_south.py; always starts from its own backups (outside public/, see BACKUP), so it can be run again. Existing coordinates never move.

New land, z 8208 .. 10968:
  the Strait        a deep channel 450-900 m wide under Mont Lumen, open to the lake in the west and south
  Belle Isle        the real island at true scale (tools/data/belle_isle.json): its shore, its lakes, canals and lagoon; 4 m over the lake
  Strait shore      Mont Lumen's back slope down to a shore terrace, where Strait Boulevard and the MacArthur-style bridge start
  Strait Point      the lakeshore bluffs east of the strait (the Strait Point circuit): 18-24 m bluffs, a ridge and two valleys behind them
Outputs with --apply: height2.u16/.json, albedo(_hi).jpg, landclass.png, water_flow.png grown south, strait_trees.json. Then run
    node scripts/games/packApexHeight.mjs
"""
import json, math, os, shutil, sys
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter, distance_transform_edt

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = os.path.join(REPO, "public", "games", "apex", "region")
BACKUP = "D:/plajah-backups/apex-before-strait"
sys.path.insert(0, HERE)
from grow_north import fbm, ss, poly_dist  # noqa: E402
from grow_south import HILLS, RIVER  # noqa: E402

GROW_M, SOUTH_Z = 2760.0, 8208.0
FILES = ("height2.u16", "height2.json", "height2.u16.dsgz", "albedo_hi.jpg", "albedo.jpg", "landclass.png", "water_flow.png")
SHORE = [(-7560, 8150), (-7500, 8380), (-7150, 8620), (-6550, 8790), (-5950, 8890), (-5350, 8900), (-4650, 8840), (-3850, 8750), (-3050, 8690), (-2350, 8730),
         (-1750, 8890), (-1300, 9210), (-1080, 9640), (-1160, 10080), (-1020, 10480), (-760, 11020)]
ISLE_Y = 4.2
# the flatwoods: the old wet forest over the island's eastern middle (mapped as a relation, not in the extract's ways)
FLATWOODS = [(-3936, 9978), (-3456, 9540), (-2640, 9630), (-2480, 9940), (-2700, 10260), (-3150, 10350), (-3460, 10210)]


def orig(n):
    b = os.path.join(BACKUP, n); return b if os.path.exists(b) else os.path.join(R, n)


def main():
    apply = "--apply" in sys.argv
    hm = json.load(open(orig("height2.json"))); W, H, mpp = hm["w"], hm["h"], hm["mpp"]; OX, OZ = hm.get("ox", 0), hm.get("oz", 0)
    assert abs(OZ + H * mpp / 2 - SOUTH_Z) < 1e-3, "start from the grid grow_south.py left (south edge at z 8208)"
    h0 = np.fromfile(orig("height2.u16"), dtype="<u2").reshape(H, W).astype(np.float32) * (hm["max"] - hm["min"]) / 65535.0 + hm["min"]
    N = int(round(GROW_M / mpp)); jj, ii = np.mgrid[0:N, 0:W].astype(np.float32)
    px, pz = (ii - W / 2) * mpp + OX, SOUTH_Z + jj * mpp; depth = pz - SOUTH_Z
    P = lambda x, z: [int(round((x - OX) / mpp + W / 2)), int(round((z - SOUTH_Z) / mpp))]
    S8 = 8
    def fill(poly):                                                       # antialiased mask of a polygon (its shore keeps its shape on the 6 m grid)
        m = np.zeros((N * 4, W * 4), np.uint8); cv2.fillPoly(m, [np.array([[(p[0] - OX) / mpp * 4 + W * 2, (p[1] - SOUTH_Z) / mpp * 4] for p in poly], np.float32).round().astype(np.int32)], 255)
        return cv2.resize(m, (W, N), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
    sdist = lambda m: (distance_transform_edt(m > 0.5) - distance_transform_edt(m <= 0.5)) * mpp

    main_m = fill(SHORE + [(8600, 11020), (8600, 8100)]); sd = sdist(main_m) + 16 * fbm(px.shape, 201, 3, 12) * ss(0, 200, depth)
    K = 100; last = h0[H - 1]
    pr = np.clip(2 * last - h0[H - 1 - np.arange(K)], last - 25, last + 25); refl = np.vstack([pr, np.repeat(pr[-1:], N - K, 0)])
    # the old edge's column-to-column noise must not run south as ribs: smoothed along the seam, more with distance from it
    rs = gaussian_filter(refl, (0, 14)); k = ss(0, 90, depth); refl = refl * (1 - k) + rs * k
    cont = 1 - ss(0, 520, depth)

    # ---- the mainland ----
    rolling = 24 + 12 * fbm(px.shape, 202, 5, 70) + 4 * fbm(px.shape, 203, 3, 15)
    hill = np.zeros(px.shape, np.float32)
    for hx, hz, hh, hr in HILLS: hill = np.maximum(hill, hh * np.exp(-(np.hypot(px - hx, pz - hz) / hr) ** 1.7))
    back = np.maximum(hill, 7 + 3 * fbm(px.shape, 204, 3, 30))            # Mont Lumen's back slope and the shore terrace
    west = 1 - ss(-3000, -2100, px)
    # Strait Point: a ridge running south-east with two valleys to the shore, bluffs over the lake
    ridge = np.zeros(px.shape, np.float32)
    # (one moraine, not a row of cones: the summits run into each other with no creases, the outline is warped and the flanks are gullied)
    wx, wz = 170 * fbm(px.shape, 311, 3, 80), 170 * fbm(px.shape, 312, 3, 80)
    for x, z, a, r in [(-150, 9050, 34, 420), (450, 9700, 46, 460), (900, 10350, 34, 420), (1500, 9200, 22, 480)]: ridge += (a * np.exp(-(np.hypot(px + wx - x, pz + wz - z) / r) ** 2)) ** 2
    ridge = np.sqrt(ridge); ridge *= 1 + 0.3 * fbm(px.shape, 313, 4, 45) * ss(4, 25, ridge)
    point = 20 + ridge + 3.5 * fbm(px.shape, 205, 4, 30)
    pw = ss(-2100, -1500, px) * (1 - ss(1900, 2500, px)) * ss(300, 700, depth)
    land = back * west + rolling * (1 - west); land = land * (1 - pw) + point * pw
    h = land * (1 - cont) + refl * cont
    bluff = ss(-1900, -1300, px) * ss(200, 500, depth)
    shore_t = ss(-40, 60, sd) * (1 - bluff) + ss(-10, 26, sd) * bluff
    floor = -4 - 16 * ss(0, 260, -sd)
    # ---- the shipping river runs on to the new edge ----
    rd, _ = poly_dist(px, pz, RIVER[-1:] + [(2960, 9200), (3060, 10200), (3000, 11100)]); ru = np.clip(1 - (rd / 320) ** 2, 0, 1); rb = ss(0, 0.3, ru)
    h = np.minimum(h, h * (1 - rb) - 10 * ru * rb)
    h = h * shore_t + floor * (1 - shore_t)
    # ---- Belle Isle ----
    plan = json.load(open(os.path.join(HERE, "data", "belle_isle.json")))
    im = fill(plan["shore"]); isd = sdist(im)
    isle = ISLE_Y + 0.5 * fbm(px.shape, 206, 3, 25) * ss(30, 120, isd)
    it = ss(-14, 14, isd); h = np.where(isd > -16, isle * it + np.minimum(h, -3) * (1 - it), np.where(isd > -120, np.minimum(h, -3 - 10 * ss(0, 120, -isd)), h))
    lakes = np.zeros(px.shape, np.float32)
    for w in plan["water"]: lakes = np.maximum(lakes, fill(w["pts"]))
    lk = ss(0.25, 0.8, lakes) * (isd > 0); h = h * (1 - lk) + (-2.4) * lk
    wet = h < 0.3; isl = (isd > 0) & ~wet

    # ---- land use ----
    gy, gx = np.gradient(h, mpp); slope = np.hypot(gx, gy)
    iw = np.zeros(px.shape, np.float32)
    for w in plan["woods"] + [FLATWOODS]: iw = np.maximum(iw, fill(w))
    sand = np.zeros(px.shape, np.float32)
    for w in plan["beach"]: sand = np.maximum(sand, fill(w))
    forest = ~wet & np.where(isl, iw > 0.5, (sd > 30) & (fbm(px.shape, 207, 4, 45) > np.where(pw > 0.5, 0.35, 0.2)))
    beach = ~wet & np.where(isl, sand > 0.4, (sd < 45) & (bluff < 0.4) & (h < 4))
    meadow = ~wet & ~forest & ~beach
    col = np.zeros(px.shape + (3,), np.float32)
    for m, c in ((meadow, (112, 136, 72)), (meadow & isl, (104, 142, 70)), (forest, (44, 72, 40)), (beach, (214, 198, 160)), (wet, (30, 60, 80))): col[m] = np.array(c, np.float32)
    farm = meadow & ~isl & (px > 1500); fq = np.floor((px + 9000) / 230).astype(np.int64) * 100003 + np.floor((pz + 9000) / 340).astype(np.int64); fid = ((fq * 2654435761) % 4294967291 // 7) % 4
    for k, c in enumerate([(124, 134, 72), (138, 136, 82), (108, 126, 66), (116, 136, 76)]): col[farm & (fid == k)] = c
    col *= (0.9 + 0.2 * (fbm(px.shape, 208, 4, 8) * 0.5 + 0.5))[..., None]
    alb = np.clip(col * np.clip(0.75 + (gx - gy) * 1.2, 0.45, 1.15)[..., None], 0, 255).astype(np.uint8)
    cls = np.zeros(px.shape + (3,), np.uint8); cls[..., 0] = beach * 255; cls[..., 1] = forest * 255; cls[..., 2] = meadow * 160
    # trees: the woods; on the island also the park's own (kept off roads, buildings and pitches by the game's clearance tests)
    rng = np.random.default_rng(92); trees = []
    def scatter(mask, spacing, keep, con, lo, hi):
        st = max(1, int(round(spacing / mpp))); js, is_ = np.mgrid[0:N:st, 0:W:st]
        js = (js + rng.integers(0, st, js.shape)).clip(0, N - 1); is_ = (is_ + rng.integers(0, st, is_.shape)).clip(0, W - 1); k = mask[js, is_] & (rng.random(js.shape) < keep)
        for j, i in zip(js[k], is_[k]): trees.append([round(float(px[j, i] + rng.uniform(-2.5, 2.5)), 1), round(float(pz[j, i] + rng.uniform(-2.5, 2.5)), 1), int(rng.random() < con), round(float(rng.uniform(lo, hi)), 2)])
    scatter(forest & ~isl & (slope < 0.8), 24, 0.75, 0.3, 0.7, 1.3); scatter(forest & isl, 15, 0.8, 0.04, 0.8, 1.35)
    print("rows", N, "peak", round(float(h.max())), "trees", len(trees), "island land km2", round(float(isl.sum()) * mpp * mpp / 1e6, 2))
    prev = np.vstack([cv2.cvtColor(alb, cv2.COLOR_RGB2BGR)]).copy()
    for lv in range(5, 160, 5):
        cs, _ = cv2.findContours((h >= lv).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE); cv2.drawContours(prev, cs, -1, (40, 40, 40), 1)
    for r in plan["roads"]:
        if r["cls"] != "service": cv2.polylines(prev, [np.array([P(*p) for p in r["pts"]], np.int32)], False, (0, 0, 0) if not r["bridge"] else (0, 0, 255), 1)
    cv2.imwrite(os.path.join(REPO, "docs", "apex-elohim", "strait-preview.png"), prev[:, :1800])
    if not apply: return
    os.makedirs(BACKUP, exist_ok=True)
    for f in FILES:
        if not os.path.exists(os.path.join(BACKUP, f)): shutil.copy2(os.path.join(R, f), os.path.join(BACKUP, f))
    full = np.vstack([h0, h]); lo, hi_ = float(hm["min"]), float(hm["max"])                      # the old range covers the new land: old heights stay bit for bit
    assert h.min() >= lo and h.max() <= hi_
    old = np.fromfile(orig("height2.u16"), dtype="<u2").reshape(H, W); new = np.round((h - lo) / (hi_ - lo) * 65535).astype("<u2")
    T = lambda n: os.path.join(R, "tmp-strait-" + n); done = lambda n: os.replace(T(n), os.path.join(R, n))      # a running dev server can hold a file open: write beside it, swap it in
    np.vstack([old, new]).astype("<u2").tofile(T("height2.u16")); done("height2.u16")
    hm2 = dict(hm); hm2.update({"h": H + N, "oz": OZ + N * mpp / 2})
    with open(T("height2.json"), "w") as f: json.dump(hm2, f)
    done("height2.json")
    def grow(name, rgb):
        im0 = cv2.imread(orig(name), cv2.IMREAD_COLOR); s = im0.shape[0] / H; add = cv2.resize(cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR), (im0.shape[1], int(round(N * s))), interpolation=cv2.INTER_AREA)
        cv2.imwrite(T(name), np.vstack([im0, add]), [cv2.IMWRITE_JPEG_QUALITY, 90] if name.endswith("jpg") else []); done(name); print(name, im0.shape[0] + add.shape[0], im0.shape[1])
    grow("albedo_hi.jpg", alb); grow("albedo.jpg", alb); grow("landclass.png", cls)
    wf = cv2.imread(orig("water_flow.png"), cv2.IMREAD_UNCHANGED); add = np.repeat(wf[-1:], int(round(N * wf.shape[0] / H)), 0); add[...] = 128
    if wf.ndim == 3 and wf.shape[2] == 4: add[..., 3] = 0
    cv2.imwrite(T("water_flow.png"), np.vstack([wf, add])); done("water_flow.png")
    
    with open(T("strait_trees.json"), "w") as f: json.dump(trees, f, separators=(",", ":"))
    done("strait_trees.json")
    print("applied", W, "x", H + N, "oz", hm2["oz"])


if __name__ == "__main__": main()

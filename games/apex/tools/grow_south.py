"""
Grow the map 3.6 km south (2026-12-12, Kenne: a new city on the western lakefront south of Halcyon airport, "a mix of Singapore and Monaco, very lit up
at night, architectural lighting like the big modern Chinese cities", reached over a curving double-deck suspension bridge).

Uses the movable grid origin (GRID.ox/oz): existing coordinates never move; height2.json's oz grows by half the new rows. Runs AFTER grow_north.py and
is idempotent: it always starts from the *.before_south backups (the grid as grow_north left it). If grow_north.py is ever re-run, re-run this after it.

New land, z 4608 .. 8208 (world m, x east, z south):
  Lumina Bay      a 2.8 km inlet off the lake between two headlands; the Lumina Bay Bridge sweeps across it (src/lumina/)
  Halcyon Point   the north headland: a 30 m plateau with cliffs to the bay, the bridge's north landing; the Bayfront beach east of it
  Lumina CBD      a flat 6-10 m platform behind a seawall at the head of the bay (the Marina-Bay-like downtown)
  Mont Lumen      the south headland: Monaco-style terraced hills to 150 m, Port Lumen (the yacht harbour) cut into its north shore,
                  the bridge's south landing on a 30 m bench
  east of x -3000 rolling farmland and woods; the shipping river runs on to the new south edge, the two small lakes close
Outputs (with --apply): height2.u16/.json, albedo_hi.jpg, albedo.jpg, landclass.png, water_flow.png grown south; region/south_trees.json;
region/lumina.json (shore, pads, CBD, marina, places). --preview writes docs/apex-elohim/south-lands-preview.png only.
    python games/apex/tools/grow_south.py --preview
    python games/apex/tools/grow_south.py --apply
"""
import json, math, os, shutil, sys
import numpy as np
import cv2
from scipy.ndimage import gaussian_filter, distance_transform_edt

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = os.path.join(REPO, "public", "games", "apex", "region")
sys.path.insert(0, HERE)
from grow_north import fbm, ss, poly_dist  # noqa: E402

GROW_M = 3600.0
SOUTH_Z = 4608.0
FILES = ("height2.u16", "height2.json", "albedo_hi.jpg", "albedo.jpg", "landclass.png", "water_flow.png")

# ---- the plan (world metres); src/lumina/plan.ts reads lumina.json, never these literals ----
# the west shore and Lumina Bay, north to south (land is east of this line)
SHORE = [(-7640, 4560), (-7660, 4760), (-7720, 4920), (-7690, 5060), (-7560, 5190), (-7320, 5270), (-6900, 5320), (-6400, 5370), (-5900, 5450),
         (-5450, 5600), (-5100, 5840), (-4900, 6150), (-4860, 6450), (-4940, 6760), (-5180, 7010), (-5600, 7190), (-6100, 7290), (-6600, 7350),
         (-7000, 7410), (-7330, 7480), (-7470, 7660), (-7520, 7950), (-7560, 8300)]
PAD_N = (-7250, 5130)          # bridge landings (flat benches at PAD_Y)
PAD_S = (-6350, 7440)
PAD_Y = 30.0
CBD = {"x0": -4840, "x1": -3300, "z0": 5520, "z1": 7060, "y": 6.0}            # the downtown platform behind the seawall
MARINA = {"x0": -5720, "x1": -5330, "z0": 7150, "z1": 7400, "y": -6.0}       # Port Lumen basin (cut into the south shore)
BEACH = (-6950, -5480)                                                         # Bayfront beach: x span along the north shore
HILLS = [(-6450, 7950, 150, 650), (-5550, 7930, 115, 520), (-7050, 8150, 95, 450), (-4700, 7900, 70, 600)]   # x, z, height, radius
RIVER = [(2958, 4608), (2900, 5400), (3080, 6300), (2960, 7300), (3020, 8208)]                              # the shipping river runs on south
# the Lumina Bay Bridge centreline (src/lumina/plan.ts BRIDGE.cp): its approaches run in a cutting below the decks, never through a knoll
BRIDGE_CP = [(-7250, 5130), (-7330, 5290), (-7385, 5560), (-7321, 5865), (-7230, 6130), (-7020, 6740), (-6929, 7005), (-6760, 7230), (-6350, 7440)]


def catmull(cp, step=4.0):
    """centripetal Catmull-Rom, the same curve as geo.ts catmullXZ"""
    P = [(2 * cp[0][0] - cp[1][0], 2 * cp[0][1] - cp[1][1])] + list(cp) + [(2 * cp[-1][0] - cp[-2][0], 2 * cp[-1][1] - cp[-2][1])]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        d = lambda a, b: max(1e-6, math.hypot(b[0] - a[0], b[1] - a[1]))
        t0 = 0.0; t1 = t0 + math.sqrt(d(p0, p1)); t2 = t1 + math.sqrt(d(p1, p2)); t3 = t2 + math.sqrt(d(p2, p3))
        n = max(2, math.ceil(d(p1, p2) / step))
        for k in range(n):
            t = t1 + (t2 - t1) * k / n
            L = lambda a, b, ta, tb: ((tb - t) / (tb - ta) * a[0] + (t - ta) / (tb - ta) * b[0], (tb - t) / (tb - ta) * a[1] + (t - ta) / (tb - ta) * b[1])
            a1, a2, a3 = L(p0, p1, t0, t1), L(p1, p2, t1, t2), L(p2, p3, t2, t3)
            out.append(L(L(a1, a2, t0, t2), L(a2, a3, t1, t3), t1, t2))
    out.append(cp[-1])
    return out


LAKES_CLOSE = [(-912, 336, 520), (606, 492, 640)]                               # small lakes at the old edge: centre x, half width, how far south they run


def orig(name):
    b = os.path.join(R, name.replace(".", ".before_south.", 1))
    return b if os.path.exists(b) else os.path.join(R, name)


def main():
    apply = "--apply" in sys.argv
    hm = json.load(open(orig("height2.json"))); W, H, mpp = hm["w"], hm["h"], hm["mpp"]; OX, OZ = hm.get("ox", 0), hm.get("oz", 0)
    assert abs(OZ + H * mpp / 2 - SOUTH_Z) < 1e-3, "start from the grid grow_north.py left (south edge at z 4608)"
    h0 = np.fromfile(orig("height2.u16"), dtype="<u2").reshape(H, W).astype(np.float32) * (hm["max"] - hm["min"]) / 65535.0 + hm["min"]
    N = int(round(GROW_M / mpp))
    jj, ii = np.mgrid[0:N, 0:W].astype(np.float32)
    px = (ii - W / 2) * mpp + OX
    pz = SOUTH_Z + jj * mpp                                            # row 0 sits just south of the old last row
    depth = pz - SOUTH_Z
    # continue the old land by reflecting its last 300 m (same detail, no crease at the seam), fading into the new design
    K = min(N, 120)
    last = h0[H - 1]
    pr = np.clip(2 * last - h0[H - 1 - np.arange(K)], last - 25, last + 25)          # point reflection: height and slope both carry over the seam
    refl = np.vstack([pr, np.repeat(pr[-1:], N - K, 0)])

    # ---- shore: signed distance (+ inland) from the shore polygon, the marina cut in ----
    land_poly = SHORE + [(8400, 8300), (8400, 4560)]
    P = lambda x, z: [int(round((x - OX) / mpp + W / 2)), int(round((z - SOUTH_Z) / mpp))]
    m = np.zeros((N, W), np.uint8); cv2.fillPoly(m, [np.array([P(x, z) for x, z in land_poly], np.int32)], 1)
    mar = (px > MARINA["x0"]) & (px < MARINA["x1"]) & (pz > MARINA["z0"]) & (pz < MARINA["z1"])
    m[mar] = 0
    landm = m.astype(bool)
    sd = (distance_transform_edt(landm) - distance_transform_edt(~landm)) * mpp   # metres; + on land
    wob = 18 * fbm(px.shape, 101, 3, 12)
    sdw = sd + np.where((px > CBD["x0"] - 120) & (pz > CBD["z0"] - 80) & (pz < CBD["z1"] + 80) | mar, 0, wob)   # natural shore wobble, none on the seawalls

    # ---- base land: continue the old edge, then rolling farmland ----
    rolling = 26 + 13 * fbm(px.shape, 102, 5, 70) + 5 * fbm(px.shape, 103, 3, 15)
    cont = 1 - ss(0, 500, depth)
    cont = 1 - ss(0, 650, depth)
    h = rolling * (1 - cont) + refl * cont
    # old-edge lakes close in rounded ends; the shipping river runs on to the new edge
    for cx, hw, run in LAKES_CLOSE:
        u = np.clip(1 - ((px - cx) / hw) ** 2 - (depth / run) ** 2, 0, 1)
        h = h * (1 - ss(0, 0.25, u)) + (-18 * u) * ss(0, 0.25, u)
    rd, rt = poly_dist(px, pz, RIVER)
    rhw = 380 - 60 * rt
    ru = np.clip(1 - (rd / rhw) ** 2, 0, 1)
    rb = ss(0, 0.3, ru)
    h = np.minimum(h, h * (1 - rb) - 10 * ru * rb)
    river_wet = rd < rhw * 0.92

    # ---- west: the lakefront city land ----
    west = 1 - ss(-3300, -2500, px)                                     # weight of the city design (fades into the farmland east of x -3000)
    # north headland (Halcyon Point): 30 m plateau west of x -6700, falling to the beach / promenade level (5 m) by x -6300
    plateau_w = (1 - ss(-6750, -6300, px)) * (1 - ss(5350, 5600, pz))
    lowland = 5.0 + 1.5 * fbm(px.shape, 104, 3, 40)
    nh = PAD_Y * plateau_w + lowland * (1 - plateau_w)
    # rise from the airport's edge (old rows) to the headland / lowland over the first 500 m
    nh = nh * (1 - cont) + refl * cont
    # the CBD platform
    cbd_w = ss(CBD["x0"] - 60, CBD["x0"], px) * (1 - ss(CBD["x1"], CBD["x1"] + 300, px)) * ss(CBD["z0"] - 250, CBD["z0"], pz) * (1 - ss(CBD["z1"], CBD["z1"] + 250, pz))
    cbd_y = CBD["y"] + 4.0 * ss(CBD["x0"], CBD["x1"], px)
    # the south headland: Monaco-style hills, terraced, a cliff-and-bench rise from the bay
    hill = np.zeros(px.shape, np.float32)
    for hx, hz, hh, hr in HILLS: hill = np.maximum(hill, hh * np.exp(-(np.hypot(px - hx, pz - hz) / hr) ** 1.7))
    hill = hill + 10 * fbm(px.shape, 105, 4, 25) * ss(20, 60, hill)
    terr = np.round(hill / 9.0) * 9.0
    hill = 0.65 * hill + 0.35 * terr                                     # Monaco's terraces (half-stepped, so the slopes still read as hills)
    south_w = ss(7150, 7350, pz) * (1 - ss(-4600, -4100, px))
    rise = 34.0 * ss(15, 170, sdw)                                       # from the shore up the cliff to the corniche bench
    sh = np.maximum(rise, hill + 6 * ss(15, 170, sdw))
    city = nh * (1 - south_w) + sh * south_w
    city = city * (1 - cbd_w) + cbd_y * cbd_w
    # beach along the north shore: sand from the water line up to the 5 m promenade over 70 m
    beach_w = ss(BEACH[0] - 150, BEACH[0], px) * (1 - ss(BEACH[1], BEACH[1] + 150, px)) * (1 - ss(5250, 5550, pz))
    city = np.where(beach_w > 0, city * (1 - beach_w) + np.minimum(city, 0.4 + 4.6 * ss(0, 90, sdw)) * beach_w, city)
    # bridge landing benches (flat at PAD_Y, radius 150 m, eased out over 120 m)
    for cx, cz in (PAD_N, PAD_S):
        pw = 1 - ss(150, 270, np.hypot(px - cx, pz - cz))
        city = city * (1 - pw) + PAD_Y * pw
    h = h * (1 - west) + city * west
    # the bridge corridor: land within 28 m of the bridge line (both decks and their parapets) is cut to just under the landing level, eased out
    # by 70 m; the last 40 m at each landing stay on the bench where the decks meet the shore roads
    bl = catmull(BRIDGE_CP); bl = bl[10:-10]
    bd, _ = poly_dist(px, pz, bl)
    cw = 1 - ss(28, 70, bd)
    h = np.where(cw > 0, h * (1 - cw) + np.minimum(h, PAD_Y - 0.6) * cw, h)

    # ---- water: lake, bay, marina, seawalls ----
    seawall = (cbd_w > 0.5) | mar | ((south_w > 0.5) & (rise > 2))
    lake_floor = -4.0 - 18.0 * ss(0, 600, -sdw)
    lake_floor = np.where(mar, MARINA["y"], lake_floor)
    shore_t = np.where(seawall, ss(-6, 6, sdw), ss(-40, 40, sdw))       # a seawall drops sheer, a natural shore shelves
    h = h * shore_t + lake_floor * (1 - shore_t)
    h = np.where(river_wet, np.minimum(h, -6.0), h)
    wet = h < 0.3

    # ---- land use ----
    gy, gx = np.gradient(h, mpp); slope = np.hypot(gx, gy)
    urban = (~wet) & (((cbd_w > 0.3) | ((west > 0.6) & (pz < 5700) & (px > -6500) & (px < -4000))) | ((south_w > 0.5) & (west > 0.5) & (hill < 95) & (sdw < 900)))
    beach = (~wet) & (beach_w > 0.3) & (h < 4.0) & (sdw < 110)
    forest = (~wet) & (~urban) & (~beach) & (fbm(px.shape, 106, 4, 45) > np.where(west > 0.5, 0.15, 0.45))
    maquis = (~wet) & (~urban) & (~beach) & (west > 0.5) & (south_w > 0.5)   # Mediterranean scrub on the hills
    meadow = (~wet) & ~(urban | beach | forest | maquis)
    col = np.zeros(px.shape + (3,), np.float32)
    def paint(mask, rgb): col[mask] = np.array(rgb, np.float32)
    paint(meadow, (116, 134, 74)); paint(forest, (44, 72, 40)); paint(maquis, (88, 104, 60)); paint(urban, (128, 126, 122)); paint(beach, (214, 198, 160)); paint(wet, (30, 60, 80))
    farm = meadow & (west < 0.4)
    FW, FL = 220.0, 340.0
    fq = np.floor((qx := px + 90 * fbm(px.shape, 108, 2, 40) + 9000) / FW).astype(np.int64) * 100003 + np.floor((pz + 9000) / FL).astype(np.int64)
    fid = ((fq * 2654435761) % 4294967291 // 7) % 5
    for k, c in enumerate([(124, 134, 72), (138, 136, 82), (108, 126, 66), (130, 124, 84), (116, 136, 76)]): paint(farm & (fid == k), c)
    col *= (0.88 + 0.24 * (fbm(px.shape, 107, 4, 8) * 0.5 + 0.5))[..., None]
    shade = np.clip(0.75 + (gx - gy) * 1.2, 0.45, 1.15)
    albedo_new = np.clip(col * shade[..., None], 0, 255).astype(np.uint8)
    cls = np.zeros(px.shape + (3,), np.uint8)
    cls[..., 0] = (beach * 255).astype(np.uint8); cls[..., 1] = (forest * 255).astype(np.uint8); cls[..., 2] = ((meadow | maquis) * 160).astype(np.uint8)
    # ---- trees ([x, z, conifer, size]) ----
    rngt = np.random.default_rng(91); trees = []
    def scatter(mask, spacing, keep, conifer_p, lo, hi):
        step = max(1, int(round(spacing / mpp)))
        js, is_ = np.mgrid[0:N:step, 0:W:step]
        js = (js + rngt.integers(0, step, js.shape)).clip(0, N - 1); is_ = (is_ + rngt.integers(0, step, is_.shape)).clip(0, W - 1)
        k = mask[js, is_] & (rngt.random(js.shape) < keep)
        for j, i in zip(js[k], is_[k]):
            trees.append([round(float(px[j, i] + rngt.uniform(-2, 2)), 1), round(float(pz[j, i] + rngt.uniform(-2, 2)), 1), int(rngt.random() < conifer_p), round(float(rngt.uniform(lo, hi)), 2)])
    # no trees under the bridge: a tree's collider has no height, so one on the shore below would stop a car on the deck
    clear = poly_dist(px, pz, catmull(BRIDGE_CP))[0] > 45
    scatter(forest & (slope < 0.8) & clear, 24, 0.75, 0.3, 0.7, 1.3)
    scatter(maquis & (slope < 1.0) & clear, 34, 0.45, 0.65, 0.5, 0.9)           # umbrella-pine and cypress-like clumps on the headland
    print("grow rows", N, "peak", round(float(h.max())), "water km2", round(float(wet.sum() * mpp * mpp / 1e6), 1), "urban km2", round(float(urban.sum() * mpp * mpp / 1e6), 2),
          "trees", len(trees), "pads", [round(float(h[int((z - SOUTH_Z) / mpp), int((x - OX) / mpp + W / 2)]), 1) for x, z in (PAD_N, PAD_S)])

    # ---- preview ----
    os.makedirs(os.path.join(REPO, "docs", "apex-elohim"), exist_ok=True)
    tail = h0[-300:]
    t = np.clip(np.vstack([tail, h]) / 160, 0, 1); gy2, gx2 = np.gradient(np.vstack([tail, h]), mpp)
    hs = np.clip(0.5 + (gx2 * -0.7 + gy2 * -0.7) * 2.2, 0, 1)
    rel = np.dstack([0.35 + 0.5 * t, 0.45 + 0.4 * t, 0.3 + 0.55 * t]) * hs[..., None]; rel[np.vstack([tail, h]) < 0.3] = (0.2, 0.35, 0.55)
    rel = (rel * 255).astype(np.uint8)
    prev = np.vstack([cv2.cvtColor(rel, cv2.COLOR_RGB2BGR), cv2.cvtColor(np.vstack([np.zeros_like(tail[..., None].repeat(3, 2), np.uint8), albedo_new]), cv2.COLOR_RGB2BGR)])
    for lv in range(10, 200, 10):
        cs, _ = cv2.findContours(np.pad((h >= lv).astype(np.uint8), 1, mode='edge'), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE, offset=(-1, -1)); cv2.drawContours(prev[300:300 + N], cs, -1, (40, 40, 40), 1)
    for x in range(-8000, 8001, 1000): cv2.putText(prev, str(x), (int((x - OX) / mpp + W / 2), 20), 0, 0.6, (255, 255, 255), 2)
    for (x, z) in (PAD_N, PAD_S): cv2.circle(prev, (int((x - OX) / mpp + W / 2), int((z - SOUTH_Z) / mpp) + 300), 8, (0, 0, 255), 2)
    cv2.imwrite(os.path.join(REPO, "docs", "apex-elohim", "south-lands-preview.png"), cv2.resize(prev, (W // 2, prev.shape[0] // 2), interpolation=cv2.INTER_AREA))
    if "--slope" in sys.argv:
        sl = ((slope > 0.35) & ~wet & (sdw > 40)).astype(np.uint8) * 255
        cv2.imwrite("D:/plajah-tmp/temp/claude/s/806502870226/scratchpad/slope.png", cv2.resize(np.dstack([sl, (h > 0.3) * 90, (h < 0.3) * 160]).astype(np.uint8)[:, :1300], (1300, 600)))
    if not apply: return

    # ---- apply ----
    for f in FILES:
        src = os.path.join(R, f); bk = os.path.join(R, f.replace(".", ".before_south.", 1))
        if not os.path.exists(bk): shutil.copy2(src, bk)
    full = np.vstack([h0, h])
    lo, hi_ = float(full.min()), float(full.max())
    ((np.clip((full - lo) / (hi_ - lo), 0, 1) * 65535).astype("<u2")).tofile(os.path.join(R, "height2.u16"))
    hm2 = dict(hm); hm2.update({"h": H + N, "min": lo, "max": hi_, "ox": OX, "oz": OZ + N * mpp / 2}); json.dump(hm2, open(os.path.join(R, "height2.json"), "w"))
    def grow_img(name, new_rgb, flags):
        im = cv2.imread(orig(name), flags); ih, iw = im.shape[:2]; s = ih / H
        add = cv2.resize(new_rgb, (iw, int(round(N * s))), interpolation=cv2.INTER_AREA)
        if im.ndim == 3 and im.shape[2] == 4 and add.shape[2] == 3: add = np.dstack([add, np.full(add.shape[:2], 255, np.uint8)])
        out = np.vstack([im, add]); cv2.imwrite(os.path.join(R, name), out, [cv2.IMWRITE_JPEG_QUALITY, 90]); print(name, out.shape)
    grow_img("albedo_hi.jpg", cv2.cvtColor(albedo_new, cv2.COLOR_RGB2BGR), cv2.IMREAD_COLOR)
    grow_img("albedo.jpg", cv2.cvtColor(albedo_new, cv2.COLOR_RGB2BGR), cv2.IMREAD_COLOR)
    grow_img("landclass.png", cv2.cvtColor(cls, cv2.COLOR_RGB2BGR), cv2.IMREAD_COLOR)
    wf = cv2.imread(orig("water_flow.png"), cv2.IMREAD_UNCHANGED)
    still = np.full((N // 2, W // 2, wf.shape[2] if wf.ndim == 3 else 1), 128, np.uint8)
    if wf.ndim == 3 and wf.shape[2] == 4: still[..., 3] = 0
    add = cv2.resize(still, (wf.shape[1], int(round(N * wf.shape[0] / H))), interpolation=cv2.INTER_NEAREST)
    if add.ndim == 2 and wf.ndim == 3: add = add[..., None]
    cv2.imwrite(os.path.join(R, "water_flow.png"), np.vstack([wf, add.reshape(add.shape[0], add.shape[1], *wf.shape[2:])])); print("water_flow.png grown")
    json.dump(trees, open(os.path.join(R, "south_trees.json"), "w"), separators=(",", ":")); print("south trees", len(trees))
    lum = {"shore": SHORE, "padN": PAD_N, "padS": PAD_S, "padY": PAD_Y, "cbd": CBD, "marina": MARINA, "beach": BEACH, "hills": HILLS, "river": RIVER,
           "places": [["Lumina", -4300, 6250], ["Lumina Bay", -6200, 6300], ["Halcyon Point", -7250, 5050], ["Mont Lumen", -6450, 7950], ["Port Lumen", -5520, 7280], ["Bayfront Beach", -6200, 5330]]}
    json.dump(lum, open(os.path.join(R, "lumina.json"), "w"))
    print("applied: height2", W, "x", H + N, "oz", OZ + N * mpp / 2)


if __name__ == "__main__":
    main()

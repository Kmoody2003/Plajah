"""
The city's edges as exact lines: street edges with true corner radii, American sidewalks, and the depressed freeways as one wide cut.

city_mask.png used to hold anti-aliased strokes snapped to whole 1.5 m pixels, so every edge read off it wobbled: the painted street, the curbs traced from it and the rim of
the freeway's cut. Now each pixel holds the DISTANCE to the edge, computed from the street lines themselves. The graphics card interpolates a distance exactly, so the
same picture at the same size gives straight edges and round corners, and the curbs and walls traced from it lie on the edge that is drawn.

  R  carriageway   0.5 at the edge, inside brighter (+-R_M metres over the full range)
  G  sidewalk      downtown: paved from the curb to the buildings, the same way. Neighbourhoods: VERGE (under the shader's threshold, over the game's "keep grass and
                   props off" one): there the walk is a 1.5 m slab behind a grass strip, too narrow for the picture, and drawn as geometry only
  B  as it was
  A  the freeway's cut: under 0.5 there is no ground (+-A_M metres)

Writes city_mask.png, city_edges.json { curbs: [{ z: 0 downtown | 1 neighbourhood, p: [x, z, nx, nz, ramp, ...] }], walls: [[x, z, nx, nz, ...]] } (normals point to the
sidewalk / to the freeway) and, in trench.json, per line `cut` (how far the cut reaches on the + and - normal side of each point) and `med` (the side its median is on).
Run after plan_trench.py:  python games/apex/tools/bake_city_edges.py [region dir]
"""
import json, math, os, sys, time
import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree
from skimage.measure import find_contours

HERE = os.path.dirname(os.path.abspath(__file__))
R = sys.argv[1] if len(sys.argv) > 1 else os.path.abspath(os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"))
ROAD = {"street": 8.5, "arterial": 14.0, "freeway": 12.5, "ramp": 5.5}
R_M, A_M, VERGE = 4.0, 4.0, 100          # metres over the full 0..1 range
CORNER = {0: 6.0, 1: 5.5}                # curb radius downtown / in the neighbourhoods
FULL = 3.81                              # downtown: curb (0.15) and two 1.83 m (6 ft) slabs
SHOULDER = {"freeway": 2.4, "ramp": 1.4} # past the lanes' edge to the wall
GAP = 17.0                               # half the widest ground between two carriageways that is dug out to join them
FINE = 0.5
T0 = time.time()
log = lambda *a: print(f"{time.time() - T0:5.1f}s", *a, flush=True)
edt = lambda m: cv2.distanceTransform((np.asarray(m) != 0).astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)      # distance to the nearest zero, in pixels
load = lambda f: json.load(open(os.path.join(R, f)))

streets, trench, meta = load("city_streets.json"), load("trench.json"), load("city_mask.json")
items = load("city.json")["items"]
old = np.array(Image.open(os.path.join(R, "city_mask.png")).convert("RGBA"))
H, W = old.shape[:2]; M, X0, Z0 = meta["mpp"], meta["x0"], meta["z0"]
gx = lambda x: (np.asarray(x) - X0) / M - 0.5                      # the texture's pixel centres
gz = lambda z: (np.asarray(z) - Z0) / M - 0.5
wx = lambda c: X0 + (np.asarray(c) + 0.5) * M
wz = lambda r: Z0 + (np.asarray(r) + 0.5) * M

# ---- streets: distance to the nearest carriageway edge, and to the nearest one that runs another way, for the corner fillets
segs = [(a[0], a[1], b[0], b[1], ROAD[s["c"]] / 2, s["c"] in ("street", "arterial")) for s in streets for a, b in zip(s["p"][:-1], s["p"][1:]) if math.hypot(b[0] - a[0], b[1] - a[1]) > 0.05]
FAR = 12.0
def windows():
    for ax, az, bx, bz, half, city in segs:
        pad = half + FAR
        c0, c1 = max(0, int(gx(min(ax, bx) - pad))), min(W, int(gx(max(ax, bx) + pad)) + 2)
        r0, r1 = max(0, int(gz(min(az, bz) - pad))), min(H, int(gz(max(az, bz) + pad)) + 2)
        if c0 >= c1 or r0 >= r1: continue
        X, Z = np.meshgrid(wx(np.arange(c0, c1)), wz(np.arange(r0, r1)))
        dx, dz = bx - ax, bz - az; L = math.hypot(dx, dz)
        t = np.clip(((X - ax) * dx + (Z - az) * dz) / (L * L), 0, 1)
        yield slice(r0, r1), slice(c0, c1), (np.hypot(X - ax - dx * t, Z - az - dz * t) - half).astype(np.float32), dx / L, dz / L, city
A = np.full((H, W), FAR, np.float32); TX = np.zeros((H, W), np.float32); TZ = TX.copy(); CITY = np.zeros((H, W), bool)
for r, c, d, tx, tz, city in windows():
    m = d < A[r, c]; A[r, c][m] = d[m]; TX[r, c][m] = tx; TZ[r, c][m] = tz; CITY[r, c][m] = city
B = np.full((H, W), FAR, np.float32)
for r, c, d, tx, tz, city in windows():
    if not city: continue
    m = (np.abs(TX[r, c] * tz - TZ[r, c] * tx) > 0.55) & (d < B[r, c]) & CITY[r, c]; B[r, c][m] = d[m]
log("streets", len(segs), "segments")

# ---- downtown or neighbourhood: where the tall buildings stand close together
tall = np.zeros((H // 8 + 1, W // 8 + 1), np.float32)
for i in items:
    c, r = int(gx(i["x"]) // 8), int(gz(i["z"]) // 8)
    if i.get("h", 0) >= 25 and 0 <= r < tall.shape[0] and 0 <= c < tall.shape[1]: tall[r, c] += 1
dense = gaussian_filter(tall, 90 / (8 * M)); dense = cv2.resize(dense, (W, H), interpolation=cv2.INTER_LINEAR) > 9.0 / (2 * math.pi * (90 / (8 * M)) ** 2)
cr = np.where(dense, CORNER[0], CORNER[1]).astype(np.float32)
D = np.where((A < cr) & (B < cr), np.maximum(cr, np.minimum(A, B)) - np.hypot(np.maximum(cr - A, 0), np.maximum(cr - B, 0)), np.minimum(A, B)) # a round union: the curb return
# a sliver of ground between two carriageways that all but touch is road, not an island with a curb round it
n0, lab0, st0, _ = cv2.connectedComponentsWithStats((D > 0).astype(np.uint8), connectivity=4)
tiny = np.nonzero(st0[:, cv2.CC_STAT_AREA] * M * M < 45)[0]; D[np.isin(lab0, tiny[tiny > 0]) & (D > 0)] = -0.4
CORNERK = ((A < cr) & (B < cr)).astype(np.float32)
log("downtown share of streets", round(float(dense[(D < 0)].mean()), 2))

# ---- the freeways' cut
lines = trench["lines"]
xs = [p[0] for l in lines for p, d in zip(l["xz"], l["depth"]) if d > 1]; zs = [p[1] for l in lines for p, d in zip(l["xz"], l["depth"]) if d > 1]
fx0, fz0 = max(X0, min(xs) - 60), max(Z0, min(zs) - 60); fw, fh = int((min(X0 + W * M, max(xs) + 60) - fx0) / FINE), int((min(Z0 + H * M, max(zs) + 60) - fz0) / FINE)
SUB = 16; fp = lambda q: [int(round(((q[0] - fx0) / FINE - 0.5) * SUB)), int(round(((q[1] - fz0) / FINE - 0.5) * SUB))]
base = np.zeros((fh, fw), np.uint8); slope = np.zeros((fh, fw), np.uint8); fdir = np.full((fh // 16 + 1, fw // 16 + 1), np.nan)
def norms(xz):
    t = np.gradient(xz, axis=0); t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-6); return t, np.stack([-t[:, 1], t[:, 0]], 1)
deep_pts, deep_dir = [], []
for l in lines:
    xz = np.array(l["xz"], float)
    if len(xz) < 2: continue
    t, n = norms(xz); e = np.array(l["es"], float) if "es" in l else np.full((len(xz), 2), l["half"] + SHOULDER[l["c"]])
    if "es" in l: e = np.maximum(e, l["half"] + SHOULDER["freeway"])
    for i in range(len(xz) - 1):
        if min(l["depth"][i], l["depth"][i + 1]) <= 1.0: continue
        deep_pts.append(xz[i]); deep_dir.append(t[i])
        q = [xz[i] + n[i] * e[i, 0], xz[i + 1] + n[i + 1] * e[i + 1, 0], xz[i + 1] - n[i + 1] * e[i + 1, 1], xz[i] - n[i] * e[i, 1]]
        cv2.fillPoly(base, [np.array([fp(v) for v in q], np.int32)], 1, cv2.LINE_8, 4)
        if "es" in l and e[i].max() > l["half"] + 4: cv2.fillPoly(slope, [np.array([fp(v) for v in q], np.int32)], 1, cv2.LINE_8, 4)
        r = e[i, 0]                                                     # the cut ends square at a tunnel's portal (plan_jefferson_tunnel.py): no round joint past it
        if (l.get("port") == "start" and np.hypot(*(xz[i] - xz[0])) < r) or (l.get("port") == "end" and np.hypot(*(xz[i] - xz[-1])) < r): continue
        if i and "es" not in l: cv2.circle(base, tuple(fp(xz[i])), int(e[i, 0] / FINE * SUB), 1, -1, cv2.LINE_8, 4)
deep_pts, deep_dir = np.array(deep_pts), np.array(deep_dir); dtree = cKDTree(deep_pts)
# joined: dig out the ground between carriageways (a morphological closing), never under a building or a street that runs alongside
out = edt(base == 0) * FINE; joined = edt(out <= GAP) * FINE > GAP
keep = np.zeros_like(base)
for i in items:
    if not (fx0 - 60 < i["x"] < fx0 + fw * FINE + 60 and fz0 - 60 < i["z"] < fz0 + fh * FINE + 60): continue
    c, s = math.cos(i["rotY"]), math.sin(i["rotY"]); hw, hd = i["w"] / 2 + 2.0, i["d"] / 2 + 2.0
    cv2.fillPoly(keep, [np.array([fp((i["x"] + a * c + b * s, i["z"] - a * s + b * c)) for a, b in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))], np.int32)], 1, cv2.LINE_8, 4)
for s in streets:
    if s["c"] not in ("street", "arterial"): continue
    for a, b in zip(s["p"][:-1], s["p"][1:]):
        L = math.hypot(b[0] - a[0], b[1] - a[1])
        if L < 0.1: continue
        k = max(1, int(L // 8))
        for j in range(k):
            p = [a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]; q = [a[0] + (b[0] - a[0]) * (j + 1) / k, a[1] + (b[1] - a[1]) * (j + 1) / k]
            d, m = dtree.query(p)
            if d < 70 and abs(deep_dir[m] @ [(b[0] - a[0]) / L, (b[1] - a[1]) / L]) > 0.82: cv2.line(keep, tuple(fp(p)), tuple(fp(q)), 1, int((ROAD[s["c"]] + 5) / FINE), cv2.LINE_8, 4)
cut = (base > 0) | (joined & (keep == 0))
# a leftover island or notch narrower than a lane is nothing anyone builds
cut = ((edt(edt(cut == 0) * FINE <= 6.0) * FINE > 6.0) & (keep == 0)) | (edt(edt(cut == 0) * FINE <= 1.5) * FINE > 1.5) | (base > 0)
n_, lab, stat, _ = cv2.connectedComponentsWithStats((~cut).astype(np.uint8), connectivity=4)
for k in range(1, n_):
    if stat[k, cv2.CC_STAT_AREA] * FINE * FINE < 250 and not (keep[lab == k] > 0).any(): cut[lab == k] = True
C = gaussian_filter(((edt(~cut) - edt(cut)) * FINE).astype(np.float32), 1.6, truncate=3)                       # + outside, in metres
log("cut", round(float((base > 0).sum()) * FINE ** 2 / 1e4, 1), "ha ->", round(float(cut.sum()) * FINE ** 2 / 1e4, 1), "ha")
cc, rr = np.meshgrid((wx(np.arange(W)) - fx0) / FINE - 0.5, (wz(np.arange(H)) - fz0) / FINE - 0.5)
AL = map_coordinates(C, [rr, cc], order=1, mode="constant", cval=50.0).astype(np.float32)
SL = map_coordinates((edt(slope == 0) * FINE).astype(np.float32), [rr, cc], order=1, mode="constant", cval=50.0) if slope.any() else np.full((H, W), 50.0)

# ---- the picture
u8 = lambda v: np.clip(np.round(v * 255), 0, 255).astype(np.uint8)
im = old.copy(); im[..., 0] = u8(0.5 - D / R_M)
city = (D < FULL + 0.3) & CITY & (AL > 0.5)
im[..., 1] = np.where(~city, np.where(CITY & (D < 8), u8(0.5 + (FULL - D) / R_M) * dense, 0), np.where(dense, u8(0.5 + (FULL - D) / R_M), VERGE))
im[..., 3] = u8(0.5 + AL / A_M)
Image.fromarray(im).save(os.path.join(R, "city_mask.png"), compress_level=6)

# ---- lines traced on it
def grad(F):
    g = np.gradient(gaussian_filter(F, 0.6)); return g[1], g[0]
smp = lambda F, p: map_coordinates(F, [p[:, 0], p[:, 1]], order=1, mode="nearest")
def simplify(p, tol):
    return cv2.approxPolyDP(p[:, None, :].astype(np.float32), tol, False)[:, 0, :].astype(float)
curbs, ramps, metres = [], 0, 0.0
Dq, Aq = im[..., 0].astype(np.float32) / 255, im[..., 3].astype(np.float32) / 255
Dx, Dz = grad(D); SOFT = gaussian_filter(dense.astype(np.float32), 3)
for c in find_contours(np.pad(D, 1, constant_values=FAR), 0.0):
    c = c - 1.0
    if len(c) < 6: continue
    mid = np.round(c).astype(int); mid[:, 0] = mid[:, 0].clip(0, H - 1); mid[:, 1] = mid[:, 1].clip(0, W - 1)
    ok = CITY[mid[:, 0], mid[:, 1]] & (smp(AL, c) > 0.6); zone = np.where(smp(SOFT, c) > 0.5, 0, 1); corner = smp(CORNERK, c) > 0.5
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))]) * M
    # the curb ramp: in the middle of each corner's return
    mids = []; i = 0
    while i < len(c):
        if not corner[i]: i += 1; continue
        j = i
        while j + 1 < len(c) and corner[j + 1]: j += 1
        if 5.0 < s[j] - s[i] < 22 and ok[i:j + 1].all():
            mids.append((s[i] + s[j]) / 2); ramps += 1
        i = j + 1
    # its foot and its flares get points of their own: the trace's are a metre and a half apart
    ramp = np.zeros(len(c))
    if mids:
        s2 = np.unique(np.round(np.concatenate([s, *[[m - 2.2, m - 0.8, m, m + 0.8, m + 2.2] for m in mids]]).clip(0, s[-1]), 4)); near = np.abs(s2[:, None] - s[None, :]).argmin(1) if len(s) * len(s2) < 4e6 else np.searchsorted(s, s2).clip(0, len(s) - 1)
        c = np.stack([np.interp(s2, s, c[:, 0]), np.interp(s2, s, c[:, 1])], 1); ok, zone = ok[near], zone[near]; s = s2; ramp = np.zeros(len(s))
        for m in mids: ramp = np.maximum(ramp, np.clip((2.2 - np.abs(s - m)) / 1.4, 0, 1))
    i = 0
    while i < len(c):
        if not ok[i]: i += 1; continue
        j = i
        while j + 1 < len(c) and ok[j + 1] and zone[j + 1] == zone[i]: j += 1
        seg = c[i:j + 1]
        if s[j] - s[i] > 3:
            keepi = sorted({0, len(seg) - 1, *np.nonzero(ramp[i:j + 1] > 0)[0].tolist(), *(np.nonzero(ramp[i:j + 1] > 0)[0] - 1).clip(0).tolist(), *(np.nonzero(ramp[i:j + 1] > 0)[0] + 1).clip(None, j - i).tolist(), *[int(k) for k in cKDTree(seg).query(simplify(seg, 0.022))[1]]})
            q = seg[keepi]; nx, nz = smp(Dx, q), smp(Dz, q); L = np.maximum(np.hypot(nx, nz), 1e-6); metres += s[j] - s[i]
            row = np.stack([wx(q[:, 1]), wz(q[:, 0]), nx / L, nz / L, ramp[i:j + 1][keepi]], 1); row = np.round(row, 2)
            curbs.append({"z": int(zone[i]), "p": [float(v) for v in row.ravel()]})
        i = j if j > i and j + 1 < len(c) and ok[j + 1] else j + 1
log("curbs", len(curbs), "lines", round(metres / 1000), "km", sum(len(c["p"]) // 5 for c in curbs), "points", ramps, "corner ramps")
walls, wm = [], 0.0; Ax, Az = grad(AL)
for c in find_contours(np.pad(Aq, 1, constant_values=1.0), 0.5):
    c = c - 1.0
    if len(c) < 10: continue
    ok = smp(SL, c) > 1.0; i = 0                                  # a grass embankment has no wall
    while i < len(c):
        if not ok[i]: i += 1; continue
        j = i
        while j + 1 < len(c) and ok[j + 1]: j += 1
        if j - i > 3:
            q = simplify(c[i:j + 1], 0.09); nx, nz = -smp(Ax, q), -smp(Az, q); L = np.maximum(np.hypot(nx, nz), 1e-6); wm += float(np.hypot(*np.diff(q, axis=0).T).sum()) * M
            walls.append([float(v) for v in np.round(np.stack([wx(q[:, 1]), wz(q[:, 0]), nx / L, nz / L], 1), 2).ravel()])
        i = j + 1
log("walls", len(walls), round(wm / 1000, 1), "km")
json.dump({"curbs": curbs, "walls": walls}, open(os.path.join(R, "city_edges.json"), "w"), separators=(",", ":"))

# ---- each line's own reach of the cut, and which side its median is on
fwl = [l for l in lines if l["c"] == "freeway" and max(l["depth"]) > 1]
FP = np.concatenate([np.array(l["xz"], float) for l in fwl]); FI = np.concatenate([[i] * len(l["xz"]) for i, l in enumerate(fwl)]); FT = np.concatenate([norms(np.array(l["xz"], float))[0] for l in fwl]); ft = cKDTree(FP)
steps = np.arange(0, 40, 0.5)
for l in lines:
    l.pop("cut", None); l.pop("med", None); xz = np.array(l["xz"], float)
    if max(l["depth"]) <= 1 or len(xz) < 2: continue
    t, n = norms(xz); cu = np.zeros((len(xz), 2))
    for si, sd in enumerate((1, -1)):
        P = xz[:, None, :] + n[:, None, :] * sd * steps[None, :, None]
        v = map_coordinates(AL, [gz(P[..., 1]).ravel(), gx(P[..., 0]).ravel()], order=1, mode="nearest").reshape(len(xz), -1) > 0
        cu[:, si] = np.where(v.any(1), steps[v.argmax(1)], 40)
    l["cut"] = [[round(float(a), 1), round(float(b), 1)] for a, b in cu]
    if l["c"] == "freeway" and not l.get("regional"):
        vote = 0.0; me = next(i for i, q in enumerate(fwl) if q is l)
        for i in range(0, len(xz), 2):
            for j in ft.query_ball_point(xz[i], 48):
                if FI[j] == me or abs(FT[j] @ t[i]) < 0.93: continue
                v = FP[j] - xz[i]
                if abs(v @ t[i]) < 4 and abs(v @ n[i]) > 9: vote += math.copysign(1 / abs(v @ n[i]), v @ n[i])
        l["med"] = 1 if vote > 0 else -1 if vote < 0 else 0
json.dump(trench, open(os.path.join(R, "trench.json"), "w"), separators=(",", ":"))
log("medians", {k: sum(l.get("med") == k for l in lines) for k in (1, -1, 0)})

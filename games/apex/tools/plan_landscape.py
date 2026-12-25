"""
What grows and who lives between the street courses, on Belle Isle and round the three permanent tracks. Every piece has a reason:
  Civic riverfront  homes and corner shops on Crown Avenue, Canal Street and Civic Boulevard's hill side; parks between them and the river with footpaths that
                    lead from street to street; a promenade round each basin; trees along the paths and in groves on the lawns
  Belle Isle        the park's avenues of trees along its drives, groves on its lawns, clear of the lakes, courts and buildings
  Vintner's Vale    the vineyard the track is named for: blocks of rows on the slopes, headland lanes between them, the estate on Vineyard Road
  Strait Point      a working headland: the light and its keepers' cottages down a lane of their own, pines on the ridges as a windbreak, gorse on the heath
Writes region/landscape.json {homes: city items, drives, trees: [x, z, conifer, h, scale], paths: [{xz, w, kind}], vines: [[x, z, angle, length]], posts, gorse: [[x, z, scale]],
farm: [{kind, x, z, w, d, rot}], benches, lamps} and repaints the civic lawns and the vine blocks in albedo(_hi).jpg / landclass.png (from the copies kept in D:/plajah-backups/apex-before-landscape).
    python tools/plan_landscape.py [preview_dir]
"""
import json, math, os, shutil, subprocess, sys, time
import cv2, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"); BACKUP = "D:/plajah-backups/apex-before-landscape"
J = lambda f: json.load(open(os.path.join(R, f), encoding="utf8"))
hm = J("height2.json"); H = np.fromfile(os.path.join(R, "height2.u16"), "<u2").reshape(hm["h"], hm["w"]) * ((hm["max"] - hm["min"]) / 65535) + hm["min"]
rng = np.random.default_rng(1225); C = 2.0
def swap(t, dst):
    """a dev server reading the file holds it for a moment: wait for it, then swap"""
    for k in range(12):
        try: return os.replace(t, dst)
        except PermissionError:
            if shutil.which("mv") and subprocess.run(["mv", "-f", t, dst], capture_output=True).returncode == 0: return      # (its rename works on a file another program has mapped)
            time.sleep(0.5)
    raise SystemExit("still held open: " + dst)
def ij(x, z): return ((np.asarray(z) - hm["oz"]) / 6 + hm["h"] / 2), ((np.asarray(x) - hm["ox"]) / 6 + hm["w"] / 2)
class Area:
    """a 2 m raster of one place: height, slope, and how far each spot is from anything built (roads, buildings, lots, water)"""
    def __init__(s, x0, z0, x1, z1):
        s.x0, s.z0 = x0, z0; s.h, s.w = int((z1 - z0) / C), int((x1 - x0) / C); zz, xx = np.mgrid[0:s.h, 0:s.w]; s.X, s.Z = (xx * C + x0).astype(np.float32), (zz * C + z0).astype(np.float32)
        i, j = ij(s.X, s.Z); s.g = cv2.remap(H.astype(np.float32), j.astype(np.float32), i.astype(np.float32), cv2.INTER_LINEAR); gz, gx = np.gradient(cv2.GaussianBlur(s.g, (0, 0), 6), C); s.gx, s.gz = gx, gz; s.slope = np.hypot(gx, gz)
        s.water = (s.g < 1.0); s.road = np.zeros((s.h, s.w), np.uint8); s.built = np.zeros((s.h, s.w), np.uint8); s.path = np.zeros((s.h, s.w), np.uint8)
    def P(s, q): return [int(round((q[0] - s.x0) / C * 16)), int(round((q[1] - s.z0) / C * 16))]
    def line(s, im, xz, half): cv2.polylines(im, [np.array([s.P(q) for q in xz], np.int32)], False, 255, max(1, int(round(2 * half / C))), cv2.LINE_8, 4)
    def box(s, im, x, z, w, d, rot, pad=0):
        c, n = math.cos(rot), math.sin(rot); w, d = w / 2 + pad, d / 2 + pad
        cv2.fillPoly(im, [np.array([s.P((x + u * w * c + v * d * n, z - u * w * n + v * d * c)) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))], np.int32)], 255, cv2.LINE_8, 4)
    def dist(s, *ims): m = np.ones((s.h, s.w), np.uint8); [m.__setitem__(np.asarray(k) > 0, 0) for k in ims]; return cv2.distanceTransform(m, cv2.DIST_L2, 5) * C
    def at(s, a, x, z): return a[np.clip(((np.asarray(z) - s.z0) / C).astype(int), 0, s.h - 1), np.clip(((np.asarray(x) - s.x0) / C).astype(int), 0, s.w - 1)]
def noise(a, cell, seed):
    r = np.random.default_rng(seed); n = r.random((int(a.h * C / cell) + 4, int(a.w * C / cell) + 4)).astype(np.float32); return cv2.resize(n, (a.w, a.h), interpolation=cv2.INTER_CUBIC)
def scatter(a, mask, step, con, lo=0.7, hi=1.2, keep=1.0):
    out = []; n = max(1, int(round(step / C)))
    for i in range(0, a.h, n):
        for j in range(0, a.w, n):
            q, p = min(a.h - 1, i + int(rng.integers(0, n))), min(a.w - 1, j + int(rng.integers(0, n)))
            if mask[q, p] and rng.random() < keep: out.append([round(float(a.X[q, p]), 1), round(float(a.Z[q, p]), 1), int(rng.random() < con), round(float(rng.random()), 2), round(float(rng.uniform(lo, hi)), 2)])
    return out
def walk(xz, step):
    out, acc = [], 0.0
    for a, b in zip(xz, xz[1:]):
        L = math.dist(a[:2], b[:2])
        if L < 1e-6: continue
        while acc <= L: t = acc / L; out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, (b[0] - a[0]) / L, (b[1] - a[1]) / L)); acc += step
        acc -= L
    return out
def smooth(pts, n=5):
    p = np.asarray(pts, float)
    for _ in range(n): q = np.empty((2 * len(p) - 2, 2)); q[0::2] = p[:-1] * .75 + p[1:] * .25; q[1::2] = p[:-1] * .25 + p[1:] * .75; p = np.vstack([p[:1], q, p[-1:]]) if n and len(p) < 160 else p
    return [[round(float(a), 1), round(float(b), 1)] for a, b in p]
dj, tj, lum = J("district_roads.json"), J("track_roads.json"), J("lumina_roads.json"); sites = J("district_sites.json"); cul = J("cultural_architecture_plan.json")["buildings"]; city = J("city.json")["items"]; streets = J("city_streets.json"); scen = J("scenic_roads.json")["roads"]
def base(box):
    a = Area(*box); inb = lambda x, z: box[0] - 80 < x < box[2] + 80 and box[1] - 80 < z < box[3] + 80
    for r in dj["roads"] + tj["roads"] + lum["roads"] + scen:
        if any(inb(*q[:2]) for q in r["xz"][::4]): a.line(a.road, r["xz"], r["half"])
    for r in streets:
        if any(inb(*q[:2]) for q in r["p"]): a.line(a.road, r["p"], 4.5 if r["c"] == "street" else 8)
    for r in sites["drives"]:
        if inb(*r["xz"][0]): a.line(a.built, r["xz"], r["half"])
    for l in sites["lots"]:
        if inb(l[0], l[1]): a.box(a.built, *l)
    for b in city + cul:
        x, z = b.get("bx", b["x"]), b.get("bz", b["z"])
        if inb(x, z): a.box(a.built, x, z, b["w"], b["d"], b["rotY"])
    return a
out = {"homes": [], "drives": [], "trees": [], "paths": [], "vines": [], "gorse": [], "farm": [], "benches": [], "lamps": []}; paint = []; rep = {}
tmpl = {}
for b in city:
    if b.get("kind") == "generic" and 0.95 < b.get("sx", 1) < 1.06 and b["slug"] not in tmpl: tmpl[b["slug"]] = b
def home(slug, x, z, rot):
    t = tmpl[slug]; out["homes"].append({"kind": "generic", "slug": slug, "x": round(x, 1), "z": round(z, 1), "rotY": round(rot, 4), "w": t["w"], "d": t["d"], "h": t["h"], "sx": t["sx"], "sy": t["sy"], "sz": t["sz"], "bx": round(x, 1), "bz": round(z, 1), "infill": True})

# ---------- the civic riverfront ----------
a = base((5050, -2600, 7000, 900)); by = {r["name"]: r for r in dj["roads"]}
HOUSES = ["craftsman-bungalow", "glass-gable-house", "tudor-house", "colonial-house", "townhouse-row", "townhouse-row"]; FLATS = ["rose-garden-apartments", "brush-park-lofts", "sibley-apartments"]; SHOPS = ["corner-crust-bakery", "coffee-shop"]
occ = cv2.dilate(a.built, np.ones((5, 5), np.uint8)); near = np.zeros_like(occ)
for r in dj["roads"]: a.line(occ, r["xz"], r["half"] + 5.5)
for r in streets: a.line(occ, r["p"], 9)
occ[a.g < 3.2] = 255; nh = 0
for name, sides, kinds in (("Crown Avenue", (-1, 1), HOUSES), ("Canal Street", (-1, 1), FLATS + HOUSES[4:]), ("Civic Boulevard", (-1, 1), FLATS), ("Beach Street", (-1, 1), HOUSES[4:] + FLATS[:1]), ("Amphitheatre Way", (-1, 1), HOUSES[4:] + FLATS[:1])):
    r = by[name]; xz = r["xz"]; mid = lambda q: q[0] > 5560 or name == "Crown Avenue"
    for sd in sides:
        s_next = 26.0; total = sum(math.dist(p, q) for p, q in zip(xz, xz[1:])); stations = walk(xz, 1.0); k = 0
        while s_next < total - 26:
            slug = kinds[k % len(kinds)] if k % 9 != 4 or name == "Crown Avenue" else SHOPS[(k // 9) % 2]; t = tmpl[slug]; W = t["w"] + (7.5 if slug in HOUSES else 10.0)
            i = int(s_next + W / 2)
            if i >= len(stations): break
            x, z, tx, tz = stations[i]; nx, nz = -tz * sd, tx * sd; face = r["half"] + 4 + (6.5 if slug in HOUSES else 5); cx, cz = x + nx * (face + t["d"] / 2), z + nz * (face + t["d"] / 2); rot = math.atan2(-nx, -nz)
            back = 9.0 if slug in HOUSES or slug in SHOPS else 19.0; m = np.zeros_like(occ); mx, mz = x + nx * (r["half"] + 5.9 + (face - r["half"] - 5.9 + t["d"] + back) / 2), z + nz * (r["half"] + 5.9 + (face - r["half"] - 5.9 + t["d"] + back) / 2); a.box(m, mx, mz, W, face - r["half"] - 5.9 + t["d"] + back, rot, -0.6)
            q = m > 0; good = mid((cx, cz)) and q.any() and not (occ[q] > 0).any() and np.ptp(a.g[q]) < 7.5 and not (name == "Civic Boulevard" and cx < x)
            if not good: s_next += 6; continue
            home(slug, cx, cz, rot); a.box(occ, mx, mz, W, face + t["d"] + back - r["half"] - 5.9, rot, 0.5); a.box(a.built, cx, cz, t["w"], t["d"], rot)
            ux, uz = math.cos(rot), -math.sin(rot); o = t["w"] / 2 + 2.6; p0 = (x + ux * o, z + uz * o); dep = face + (t["d"] * 0.6 if slug in HOUSES else t["d"] + 2); p1 = (p0[0] + nx * dep, p0[1] + nz * dep); dr = [[round(v, 1) for v in p0], [round(v, 1) for v in p1]]
            if slug not in HOUSES:                                                     # flats and shops park their cars behind
                lx, lz = cx + nx * (t["d"] / 2 + 10.5), cz + nz * (t["d"] / 2 + 10.5); out.setdefault("lots", []).append([round(lx, 1), round(lz, 1), round(max(16, t["w"]), 1), 15.0, round(rot, 4)]); a.box(a.built, *out["lots"][-1]); dr.append([round(p1[0] + nx * 8.5, 1), round(p1[1] + nz * 8.5, 1)]); dr.append([round(lx + ux * 3, 1), round(lz + uz * 3, 1)])
            out["drives"].append({"kind": "drive", "driveway": True, "half": 1.7 if slug in HOUSES else 2.8, "xz": dr}); a.line(a.built, dr, 2); nh += 1; k += 1; s_next += W
rep["homes"] = nh
M = lambda px, py: (5000 + px * 2.4, -2600 + py * 2.4)
WALKS = [[(82, 915), (130, 905), (175, 900), (215, 915), (246, 925)], [(160, 838), (172, 870), (175, 900), (160, 950), (158, 998)], [(78, 1045), (120, 1056), (155, 1050), (195, 1040), (228, 1048)], [(158, 1002), (150, 1025), (155, 1050), (170, 1080), (175, 1104)],
         [(84, 1180), (130, 1200), (175, 1185), (205, 1160), (238, 1145)], [(175, 1185), (165, 1230), (185, 1280), (175, 1345)], [(290, 846), (320, 870), (330, 910), (300, 960), (292, 997)], [(238, 955), (270, 950), (300, 960), (352, 965)],
         [(425, 715), (450, 745), (440, 790), (418, 842)], [(300, 830), (350, 812), (395, 800), (440, 790), (462, 798)], [(560, 632), (548, 590), (560, 540), (566, 480), (568, 412)], [(527, 560), (560, 540), (592, 548)], [(575, 405), (580, 360), (600, 310), (640, 250), (660, 225)], [(555, 330), (580, 345), (612, 330)]]
paths = [[M(*p) for p in w] for w in WALKS]
# the promenade round each basin: 9 m back from the water's edge
sea = cv2.distanceTransform((~a.water).astype(np.uint8), cv2.DIST_L2, 5) * C
for bx, bz, rad in ((6020, -1190, 330), (5760, -830, 260), (6210, -1690, 260)):
    m = ((sea > 9) & (np.hypot(a.X - bx, a.Z - bz) < rad)).astype(np.uint8); edge = (np.abs(sea - 9) < 2.2)
    for c in cv2.findContours(m, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0]:
        pts = c[:, 0, ::]; run = []; runs = []
        for j, i in list(map(tuple, pts)) + [tuple(pts[0])]:
            x, z = float(a.X[i, j]), float(a.Z[i, j]); good = edge[i, j] and a.at(a.road, x, z) == 0 and a.slope[i, j] < 0.45 and a.X[i, j] < 6320
            if good: run.append((x, z))
            else:
                if len(run) > 30: runs.append(run)
                run = []
        if len(run) > 30: runs.append(run)
        for q in runs:
            q = np.array(q); k = np.ones(9) / 9; q = np.c_[np.convolve(np.pad(q[:, 0], 4, "edge"), k, "valid"), np.convolve(np.pad(q[:, 1], 4, "edge"), k, "valid")][::4]; paths.append(("basin", [tuple(v) for v in q]))
bd = a.dist(a.built)
for w in paths:
    kind, w = w if w[0] == "basin" else ("walk", w); xz = smooth(w) if kind == "walk" else [[round(float(p[0]), 1), round(float(p[1]), 1)] for p in w]; run, half = [], 2.2 if kind == "basin" else 1.5
    for p in [q[:2] for q in walk(xz, 3.0)] + [None]:                                 # broken where it would cross a building, a street or the water
        if p is not None and a.at(bd, *p) > half + 0.6 and a.at(a.road, *p) == 0 and a.at(a.g, *p) > 1.6: run.append([round(p[0], 1), round(p[1], 1)]); continue
        if len(run) > 7: out["paths"].append({"kind": kind, "w": half * 2, "xz": run}); a.line(a.path, run, half)
        run = []
free = np.minimum(a.dist(a.built, a.water), a.dist(a.road) - 5.5); pd = a.dist(a.path); g1 = noise(a, 70, 5)
district = np.zeros((a.h, a.w), np.uint8); cv2.fillPoly(district, [np.array([a.P(q) for q in ([p[:2] for p in by["Riverwalk Drive"]["xz"]] + [p[:2] for p in by["Crown Avenue"]["xz"]][:: (1 if math.dist(by["Crown Avenue"]["xz"][0], by["Riverwalk Drive"]["xz"][-1]) < math.dist(by["Crown Avenue"]["xz"][-1], by["Riverwalk Drive"]["xz"][-1]) else -1)])], np.int32)], 255, cv2.LINE_8, 4)
hill = (cv2.dilate(district, np.ones((61, 61), np.uint8)) > 0) | ((cv2.dilate(district, np.ones((241, 241), np.uint8)) > 0) & (a.X > 5750) & (a.Z > -2150))      # and the open slope behind Crown Avenue, up to the city's own streets
for p in out["paths"]:
    for n, (x, z, tx, tz) in enumerate(walk(p["xz"], 13.0)):
        for sd in (-1, 1):
            o = p["w"] / 2 + 2.6; X, Z = x - tz * sd * o, z + tx * sd * o
            if a.at(free, X, Z) > 3.5 and a.at(a.path, X, Z) == 0: out["trees"].append([round(X, 1), round(Z, 1), int(p["kind"] == "basin" and n % 3 == 0), 0.4, 0.62])
    for n, (x, z, tx, tz) in enumerate(walk(p["xz"], 26.0)):
        o = p["w"] / 2 + 0.7; out["benches" if n % 2 else "lamps"].append([round(x - tz * o, 1), round(z + tx * o, 1), round(math.atan2(tz, -tx), 3)])
out["trees"] += scatter(a, hill & (free > 7) & (pd > 7) & (g1 > 0.52) & (a.g > 3), 13, 0.22, 0.65, 1.05, 0.85); rep["civic trees"] = len(out["trees"])
quay = J("civic_riverfront.json")["quays"][0]; bank = np.zeros((a.h, a.w), np.uint8); cv2.fillPoly(bank, [np.array([a.P(q) for q in quay if q[1] < 780] + [a.P((q[0] + q[2] * 90, q[1] + q[3] * 90)) for q in reversed(quay) if q[1] < 780], np.int32)], 255, cv2.LINE_8, 4)      # the park's bank, from the river wall to the Drive
lawn = (hill | (bank > 0)) & (a.g > 1.4) & (a.dist(a.built) > 1.5); paint.append((a, lawn, "lawn")); civic = a

# ---------- Belle Isle ----------
isle = json.load(open(os.path.join(HERE, "data", "belle_isle.json"))); bi = J("belle_isle.json"); a = base((-6300, 9050, -1600, 10760)); n0 = len(out["trees"])
for b in bi["buildings"]: a.box(a.built, b["x"], b["z"], b["w"], b["d"], b["rotY"], 5)
a.box(a.built, -4632, 10434, 90, 34, 0, 4)
for c in bi["courts"]: cv2.fillPoly(a.built, [np.array([a.P(q) for q in c["pts"]], np.int32)], 255, cv2.LINE_8, 4)
for w in bi["beach"]: cv2.fillPoly(a.built, [np.array([a.P(q) for q in w], np.int32)], 255, cv2.LINE_8, 4)
sol = a.dist(a.built); wat = a.dist(a.water); rd = a.dist(a.road)
for r in dj["roads"]:
    if min(q[1] for q in r["xz"]) < 9300: continue
    for x, z, tx, tz in walk(r["xz"], 17.0):
        for sd in (-1, 1):
            o = r["half"] + 6.5; X, Z = x - tz * sd * o + rng.uniform(-1, 1), z + tx * sd * o + rng.uniform(-1, 1)
            if a.at(sol, X, Z) > 4 and a.at(wat, X, Z) > 7 and a.at(rd, X, Z) > 5 and rng.random() < 0.86: out["trees"].append([round(X, 1), round(Z, 1), 0, round(float(rng.random()), 2), round(float(rng.uniform(0.75, 1.05)), 2)])
g1, g2 = noise(a, 85, 7), noise(a, 32, 8); out["trees"] += scatter(a, (sol > 7) & (wat > 9) & (rd > 13) & (g1 * 0.7 + g2 * 0.3 > 0.53), 15, 0.07, 0.75, 1.2, 0.8); rep["isle trees"] = len(out["trees"]) - n0
isl = a

# ---------- Vintner's Vale ----------
a = base((-3300, 5700, -900, 7900)); n0 = len(out["trees"]); rd = a.dist(a.road); tk = np.zeros((a.h, a.w), np.uint8); a.line(tk, tj["roads"][0]["xz"], 6.5); td = a.dist(tk); woods = cv2.imread(os.path.join(R, "landclass.png"))      # B G R: G = forest
i, j = ij(a.X, a.Z); fr = cv2.remap(woods[..., 1], (j * woods.shape[1] / hm["w"]).astype(np.float32), (i * woods.shape[0] / hm["h"]).astype(np.float32), cv2.INTER_LINEAR) > 90
vroad = tj["roads"][[r["name"] for r in tj["roads"]].index("Vineyard Road")]; vr = np.zeros((a.h, a.w), np.uint8); a.line(vr, vroad["xz"], 4)
# the estate: on Vineyard Road, on the flattest dry ground on the track's side of it
best = None; vd = a.dist(vr)
for x, z, tx, tz in walk(vroad["xz"], 12.0):
    if not (a.x0 + 150 < x < a.x0 + a.w * C - 150 and a.z0 + 150 < z < a.z0 + a.h * C - 150): continue
    for sd in (-1, 1):
        nx, nz = -tz * sd, tx * sd; cx, cz = x + nx * 62, z + nz * 62; m = np.hypot(a.X - cx, a.Z - cz) < 46
        if m.any() and a.g[m].min() > 4 and td[m].min() > 60 and vd[m].min() > 9: v = np.ptp(a.g[m]) + 0.012 * a.at(td, cx, cz); best = min(best, (v, x, z, nx, nz, tx, tz), key=lambda q: q[0]) if best else (v, x, z, nx, nz, tx, tz)
_, x, z, nx, nz, tx, tz = best; rot = math.atan2(-nx, -nz); ux, uz = math.cos(rot), -math.sin(rot); L = lambda u, v: (round(x + nx * v + ux * u, 1), round(z + nz * v + uz * u, 1))
for kind, u, v, w, d, r_ in (("house", 0, 72, 34, 14, 0), ("winery", -34, 58, 15, 40, 0), ("barn", 34, 58, 14, 30, 0), ("cellar", 62, 34, 24, 12, 0)): px, pz = L(u, v); out["farm"].append({"kind": kind, "x": px, "z": pz, "w": w, "d": d, "rot": round(rot + r_, 4)}); a.box(a.built, px, pz, w, d, rot + r_, 6)
out["drives"].append({"kind": "drive", "driveway": True, "half": 2.8, "xz": [list(L(0, 0)), list(L(0, 24)), list(L(0, 50))]}); a.line(a.built, out["drives"][-1]["xz"], 6); out.setdefault("lots", []).append([*L(26, 24), 34.0, 17.0, round(rot, 4)]); a.box(a.built, *out["lots"][-1], 5); out["drives"].append({"kind": "drive", "driveway": True, "half": 2.6, "xz": [list(L(0, 24)), list(L(24, 24))]})
for v in range(8, 48, 8): out["trees"] += [[*L(e * 7, v), 1, 0.2, 0.42] for e in (-1, 1)]                                              # cypresses up the estate drive
rep["estate"] = L(0, 60)
# rows of vines: blocks of about 110 x 70 m, each running up and down its own slope, 7 m lanes between
sol = a.dist(a.built); okv = (td > 21) & (td < 420) & (rd > 10) & (sol > 8) & (a.g > 5) & (a.slope < 0.34) & ~cv2.dilate(fr.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool); vm = np.zeros((a.h, a.w), np.uint8); nb = 0
order = [(bi_, bj) for bi_ in range(0, a.h, 39) for bj in range(0, a.w, 59)]; plan = noise(a, 260, 11)
for bi_, bj in order:
    s = np.s_[bi_:bi_ + 36, bj:bj + 55]; o = okv[s]
    if o.mean() < 0.45 or plan[s].mean() < 0.36: continue
    ang = 0.5 * math.atan2(float((2 * a.gx[s] * a.gz[s])[o].mean()), float((a.gx[s] ** 2 - a.gz[s] ** 2)[o].mean())); ca, sa = math.cos(ang), math.sin(ang); cx, cz = float(a.X[s].mean()), float(a.Z[s].mean()); nb += 1
    lo_x, hi_x, lo_z, hi_z = float(a.X[s].min()), float(a.X[s].max()), float(a.Z[s].min()), float(a.Z[s].max())
    for q in np.arange(-66, 66, 3.4):
        run = None
        for t in np.arange(-66, 68, 6.0):
            px, pz = cx + ca * t - sa * q, cz + sa * t + ca * q; good = lo_x < px < hi_x and lo_z < pz < hi_z and bool(a.at(okv, px, pz)) and bool(a.at(okv, px + ca * 3, pz + sa * 3)) and bool(a.at(okv, px - ca * 3, pz - sa * 3))
            if good: out["vines"].append([round(px, 1), round(pz, 1), round(-ang, 3)]); a.line(vm, [[px - ca * 3, pz - sa * 3], [px + ca * 3, pz + sa * 3]], 2.4)
rep["vine pieces"], rep["blocks"] = len(out["vines"]), nb; vdst = a.dist(vm); paint.append((a, cv2.dilate(vm, np.ones((5, 5), np.uint8)) > 0, "vines"))
# a hedgerow oak here and there on the lanes, and a belt of trees on the skyline side
out["trees"] += scatter(a, (vdst > 5) & (td > 17) & (td < 600) & (rd > 8) & (sol > 6) & ~fr & (a.g > 3) & (noise(a, 60, 12) > 0.66), 17, 0.15, 0.7, 1.15, 0.7); rep["vale trees"] = len(out["trees"]) - n0; vale = a

# ---------- Strait Point ----------
a = base((-1500, 8800, 1500, 11000)); n0 = len(out["trees"]); tk = np.zeros((a.h, a.w), np.uint8); a.line(tk, tj["roads"][1]["xz"], 6.5); td = a.dist(tk); wat = a.dist(a.water); LX, LZ = -1150.0, 9560.0
k = np.argmin(np.where((wat > 26) & (wat < 44) & (td > 45), np.hypot(a.X - LX, a.Z - LZ), 1e9)); LX, LZ = float(a.X.flat[k]), float(a.Z.flat[k]); vx = np.array(vroad["xz"])[:, :2]; k0 = int(np.argmin(np.abs(vx[:, 0] + 1330) + (vx[:, 1] < 8900) * 9999))
lane = [vx[k0].tolist()]; tz_ = np.linspace(lane[0][1], LZ - 12, 12)[1:]
for zz in tz_:                                                                       # down the shore, 45 m back from the water
    row = int((zz - a.z0) / C); good = np.where((wat[row] > 42) & (td[row] > 24) & (a.X[row] < -700))[0]
    if len(good): lane.append([float(a.X[row, good[0]]), float(zz)])
lane.append([LX + 16, LZ]); lane = smooth(lane, 3); out["drives"].append({"kind": "drive", "driveway": True, "half": 2.6, "xz": lane}); a.line(a.built, lane, 4)
out["farm"] += [{"kind": "light", "x": round(LX, 1), "z": round(LZ, 1), "w": 9, "d": 9, "rot": 0.0}, {"kind": "cottage", "x": round(LX + 26, 1), "z": round(LZ + 20, 1), "w": 13, "d": 8, "rot": 0.1}, {"kind": "cottage", "x": round(LX + 8, 1), "z": round(LZ + 25, 1), "w": 13, "d": 8, "rot": 0.1}]; out["lots"].append([round(LX + 30, 1), round(LZ - 12, 1), 20.0, 15.0, 0.0])
for f in out["farm"][-3:]: a.box(a.built, f["x"], f["z"], f["w"], f["d"], f["rot"], 6)
a.box(a.built, *out["lots"][-1], 5); sol = a.dist(a.built); rd = a.dist(a.road); n1, n2 = noise(a, 120, 21), noise(a, 26, 22); dry = (a.g > 3.5) & (rd > 9) & (sol > 6)
ridge = a.g - cv2.GaussianBlur(a.g, (0, 0), 70)
out["trees"] += scatter(a, dry & (td > 26) & (td < 900) & (wat > 45) & (ridge > 2.5) & (n1 > 0.5), 13, 0.82, 0.7, 1.15, 0.8) + scatter(a, dry & (td > 24) & (td < 700) & (wat > 60) & (n1 * .6 + n2 * .4 > 0.62), 14, 0.55, 0.6, 1.05, 0.7); rep["strait trees"] = len(out["trees"]) - n0
sh = dry & (td > 13) & (td < 260) & (n2 > 0.56)
for q in scatter(a, sh, 7, 0, 0.6, 1.5, 0.75): out["gorse"].append([q[0], q[1], q[4]])
rep["gorse"], rep["light"] = len(out["gorse"]), (LX, LZ); strait = a

# ---------- the painted ground ----------
os.makedirs(BACKUP, exist_ok=True)
for f in ("albedo.jpg", "albedo_hi.jpg", "landclass.png"):
    if not os.path.exists(os.path.join(BACKUP, f)): shutil.copy2(os.path.join(R, f), os.path.join(BACKUP, f))
    im = cv2.imread(os.path.join(BACKUP, f)); sy, sx = im.shape[0] / hm["h"], im.shape[1] / hm["w"]
    for a, m, kind in paint:
        i0, j0 = ij(a.x0, a.z0); i1, j1 = ij(a.x0 + a.w * C, a.z0 + a.h * C); r0, r1, c0, c1 = int(i0 * sy), int(i1 * sy), int(j0 * sx), int(j1 * sx)
        k = cv2.GaussianBlur(cv2.resize(m.astype(np.float32), (c1 - c0, r1 - r0), interpolation=cv2.INTER_AREA), (0, 0), 0.7)[..., None]; s = im[r0:r1, c0:c1].astype(np.float32)
        if f == "landclass.png": tgt = s.copy(); tgt[..., 0] = 0; tgt[..., 1] = np.minimum(tgt[..., 1], 60) if kind == "vines" else tgt[..., 1]; tgt[..., 2] = 0
        else: tgt = np.empty_like(s); tgt[:] = (62, 132, 78) if kind == "lawn" else (70, 128, 104); tgt *= (0.92 + 0.16 * np.random.default_rng(3).random(s.shape[:2]))[..., None]
        im[r0:r1, c0:c1] = np.clip(s * (1 - k) + tgt * k, 0, 255).astype(np.uint8)
    t = os.path.join(R, "tmp-land-" + f); cv2.imwrite(t, im, [cv2.IMWRITE_JPEG_QUALITY, 92] if f.endswith("jpg") else []); swap(t, os.path.join(R, f))
json.dump(out, open(os.path.join(R, "landscape.json"), "w"), separators=(",", ":")); print({k: len(v) for k, v in out.items()}); print(rep)
if len(sys.argv) > 1:
    for nme, a in (("civic", civic), ("isle", isl), ("vale", vale), ("strait", strait)):
        im = np.full((a.h, a.w, 3), (190, 215, 195), np.uint8); im[a.water] = (200, 160, 110); im[a.built > 0] = (150, 170, 190); im[a.road > 0] = (90, 90, 90); im[a.path > 0] = (120, 200, 240); P = lambda q: tuple(v // 16 for v in a.P(q))
        for v in out["vines"]: q = P(v); cv2.circle(im, q, 1, (60, 90, 120), -1) if 0 <= q[0] < a.w and 0 <= q[1] < a.h else 0
        for v in out["gorse"]: q = P(v); cv2.circle(im, q, 1, (0, 200, 230), -1)
        for t in out["trees"]: cv2.circle(im, P(t), 2, (40, 110, 40) if not t[2] else (30, 70, 20), -1)
        for b in out["homes"]: a.box(m2 := np.zeros((a.h, a.w), np.uint8), b["x"], b["z"], b["w"], b["d"], b["rotY"]) if nme == "civic" else None; nme == "civic" and im.__setitem__(m2 > 0, (60, 60, 200))
        for b in out["farm"]: m3 = np.zeros((a.h, a.w), np.uint8); a.box(m3, b["x"], b["z"], b["w"], b["d"], b["rot"]); im[m3 > 0] = (40, 40, 220)
        cv2.imwrite(os.path.join(sys.argv[1], "land_" + nme + ".jpg"), im)

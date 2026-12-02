"""
Route the newer railway lines over the hi-res height map (height2.u16, the north lands included) and merge them into tools/data/rail_routes.json, leaving the
older routes (main, port, coast) as they are. A* on a 30 m grid with direction in the state, so curves stay wide (a train cannot turn on a sixpence); the
grade is priced against a per-line ruling grade and anything steeper than about 1.6x it is effectively forbidden, so long climbs wind up the hillsides
(horseshoes) instead of going straight up. Lines are chained through waypoints; a scenic bonus pulls them along shores and canyon rims.
Usage: python tools/route_rail_v2.py [line ...]      (lines: scenic, crosstown)
"""
import heapq, json, math, os, sys
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d, map_coordinates, distance_transform_edt

HERE = os.path.dirname(os.path.abspath(__file__))
REG = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region")
m = json.load(open(os.path.join(REG, "height2.json")))
W, H, MPP, OX, OZ = m["w"], m["h"], m["mpp"], m.get("ox", 0), m.get("oz", 0)
h = m["min"] + np.fromfile(os.path.join(REG, "height2.u16"), dtype="<u2").reshape(H, W).astype("f4") * ((m["max"] - m["min"]) / 65535)
X0, Z0 = OX - W * MPP / 2, OZ - H * MPP / 2
CELL = 30.0
GW, GH = int(W * MPP / CELL), int(H * MPP / CELL)
xs = X0 + (np.arange(GW) + 0.5) * CELL
zs = Z0 + (np.arange(GH) + 0.5) * CELL
XX, ZZ = np.meshgrid(xs, zs)
g = map_coordinates(h, [(ZZ - Z0) / MPP, (XX - X0) / MPP], order=1, mode="nearest")
gs = gaussian_filter(g, 4.0)                    # small bumps are cut and filled; the grade that matters is the hillside
water = g < 0.8
dwater = distance_transform_edt(~water) * CELL
um = json.load(open(os.path.join(REG, "user_map.json")))

def cell(p): return (int((p[0] - X0) / CELL), int((p[1] - Z0) / CELL))

# 16 headings; a step may turn by at most one heading (22.5 deg) -> radius >= ~ CELL / (2 sin(11.25)) ~ 77 m per step, smoothed to ~200 m+ later
DIRS = [(1, 0), (2, 1), (1, 1), (1, 2), (0, 1), (-1, 2), (-1, 1), (-2, 1), (-1, 0), (-2, -1), (-1, -1), (-1, -2), (0, -1), (1, -2), (1, -1), (2, -1)]
ND = len(DIRS)

def make_extra(kind):
    extra = np.ones_like(g)
    extra += np.where(water, 60.0, 0.0)                                            # bridges over water are priced in (wide water is avoided)
    if kind == "scenic":
        extra *= np.where((dwater > 40) & (dwater < 260), 0.85, 1.0)               # along the shores
        steep = np.hypot(*np.gradient(gs, CELL))
        rim = gaussian_filter((steep > 0.25).astype("f4"), 4) > 0.15               # near cliffs and canyon walls: the views
        extra *= np.where(rim & ~(steep > 0.12), 0.75, 1.0)
    if kind == "city":
        # an elevated (or cut-and-cover) city line keeps to the streets: arterials cheapest, any street fine, through the blocks dear
        st = json.load(open(os.path.join(REG, "city_streets.json")))
        cost = np.full_like(g, 5.0)
        rank = {"arterial": 0.35, "street": 0.7, "freeway": 0.9, "ramp": 2.0}
        for r in st:
            c = rank.get(r["c"], 1.0)
            for p0, p1 in zip(r["p"][:-1], r["p"][1:]):
                n = max(2, int(math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 10))
                for k in range(n + 1):
                    x = p0[0] + (p1[0] - p0[0]) * k / n; z = p0[1] + (p1[1] - p0[1]) * k / n
                    i, j = int((x - X0) / CELL), int((z - Z0) / CELL)
                    if 0 <= i < GW and 0 <= j < GH: cost[j, i] = min(cost[j, i], c)
        extra = extra - 1 + cost
    # the map edge
    extra += np.where((XX < X0 + 300) | (XX > X0 + W * MPP - 300) | (ZZ < Z0 + 300), 50.0, 0.0)
    return extra

def route(a, b, extra, ruling, start_dir=None, turn_pen=6.0):
    ia, ib = cell(a), cell(b)
    INF = 1e18
    best = {}; prev = {}; pq = []
    for d in range(ND) if start_dir is None else [start_dir]:
        best[(ia, d)] = 0.0; heapq.heappush(pq, (0.0, 0.0, ia, d))
    goal = None
    while pq:
        _, c, n, d = heapq.heappop(pq)
        if n == ib: goal = (n, d); break
        if c > best.get((n, d), INF): continue
        for dd in (-1, 0, 1):
            nd = (d + dd) % ND; dx, dz = DIRS[nd]
            mm = (n[0] + dx, n[1] + dz)
            if not (0 <= mm[0] < GW and 0 <= mm[1] < GH): continue
            l = math.hypot(dx, dz) * CELL
            gr = abs(gs[mm[1], mm[0]] - gs[n[1], n[0]]) / l
            r = gr / ruling
            gcost = 1 + (r * r * 2 if r < 1 else 2 + (r - 1) * 40)                # steeper than the ruling grade costs a lot (cuttings, tunnels)
            cost = l * (extra[n[1], n[0]] + extra[mm[1], mm[0]]) / 2 * gcost + (turn_pen * CELL if dd else 0)
            nc = c + cost
            if nc < best.get((mm, nd), INF):
                best[(mm, nd)] = nc; prev[(mm, nd)] = (n, d)
                heapq.heappush(pq, (nc + math.hypot(mm[0] - ib[0], mm[1] - ib[1]) * CELL * 0.9, nc, mm, nd))
    if goal is None: raise RuntimeError(f"no route {a} -> {b}")
    path = [goal]
    while path[-1] in prev: path.append(prev[path[-1]])
    path.reverse()
    return [[float(xs[n[0]]), float(zs[n[1]])] for n, _ in path], path[-1][1]

def simplify(pts, sigma=2.5, every=120.0):
    pts = np.array(pts)
    sm = np.c_[gaussian_filter1d(pts[:, 0], sigma, mode="nearest"), gaussian_filter1d(pts[:, 1], sigma, mode="nearest")]
    sm[0], sm[-1] = pts[0], pts[-1]
    out = [sm[0]]; acc = 0.0
    for p, q in zip(sm[:-1], sm[1:]):
        acc += math.hypot(*(q - p))
        if acc >= every: out.append(q); acc = 0.0
    if math.hypot(*(out[-1] - sm[-1])) > 50: out.append(sm[-1])
    else: out[-1] = sm[-1]
    return [[round(float(x)), round(float(z))] for x, z in out]

def chain(points, kind, ruling, fixed=()):
    """route through the waypoints; a waypoint that is a list of points is a fixed polyline (A* to its first point, then followed as drawn);
    legs listed in `fixed` (index of the leg) are taken as drawn (straight), e.g. a designed viaduct"""
    extra = make_extra(kind)
    path, d = [], None
    def add(seg):
        path.extend(seg if not path else seg[1:])
    cur = None
    for i, w in enumerate(points):
        poly = w if isinstance(w, list) else [w]
        if cur is None:
            add([list(map(float, poly[0]))])
        elif fixed == "all" or i - 1 in fixed:
            a, b = cur, poly[0]
            n = max(2, int(math.hypot(b[0] - a[0], b[1] - a[1]) / CELL))
            add([[a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n] for k in range(n + 1)])
            ang = math.atan2(b[1] - a[1], b[0] - a[0]); d = min(range(ND), key=lambda j: abs(math.atan2(math.sin(math.atan2(DIRS[j][1], DIRS[j][0]) - ang), math.cos(math.atan2(DIRS[j][1], DIRS[j][0]) - ang))))
        else:
            seg, d = route(cur, poly[0], extra, ruling, d)
            add(seg)
        if len(poly) > 1:
            for q in poly[1:]: path.append([float(q[0]), float(q[1])])
            ang = math.atan2(poly[-1][1] - poly[-2][1], poly[-1][0] - poly[-2][0]); d = min(range(ND), key=lambda j: abs(math.atan2(math.sin(math.atan2(DIRS[j][1], DIRS[j][0]) - ang), math.cos(math.atan2(DIRS[j][1], DIRS[j][0]) - ang))))
        cur = poly[-1]
    return simplify(path)

def road_offset(name, z_from, z_to, off):
    """a stretch of a scenic road, offset `off` metres to its right (positive) — a railway laid beside it on its graded shelf"""
    sr = json.load(open(os.path.join(REG, "scenic_roads.json")))
    R = sr if isinstance(sr, list) else sr["roads"]
    r = next(x for x in R if x["name"] == name)
    pts = [p for p in r["xz"] if min(z_from, z_to) <= p[1] <= max(z_from, z_to)]
    if (pts[0][1] - pts[-1][1]) * (z_from - z_to) < 0: pts.reverse()
    out, last = [], None
    for i, p in enumerate(pts):
        q = pts[min(i + 1, len(pts) - 1)] if i + 1 < len(pts) else p; o = pts[max(i - 1, 0)]
        tx, tz = q[0] - o[0], q[1] - o[1]; l = math.hypot(tx, tz) or 1
        nx, nz = -tz / l, tx / l
        c = [p[0] + nx * off, p[1] + nz * off]
        if last is None or math.hypot(c[0] - last[0], c[1] - last[1]) > 40: out.append(c); last = c
    return out

LINES = {
    # Kettle Hills on the main line, north over the river, along Finger Lake's west shore, up past the ridge, over the canyon on a tall viaduct, and up the massif
    # to Summit Village. Ruling grade 4.5 % (a mountain adhesion line).
    "scenic": dict(kind="scenic", ruling=0.04, fixed=(), pts=[
        (-1400, 1250), (-1300, -2450), (-1150, -3300), (-500, -4300), (800, -5600), (850, -6600), (-300, -7300), (-1500, -8100), (-2250, -8900),
        (-3500, -9050), (-4550, -9000), (-5500, -8850), "COAST"]),
    # Finger Lake & Canyon Railway: from Finger Lake station across the lake on a long low viaduct, up the east shore, through the notch in the escarpment,
    # and over the Great Canyon on a tall viaduct (~100 m over the floor) to Canyon Rim. Designed by hand from the height grid; A* only fills the gaps.
    "canyon": dict(kind="scenic", ruling=0.04, fixed="all", pts=[
        (875, -5650), (885, -5900), (1100, -6030), (1950, -6250), (2050, -6900), (1980, -7500), (2000, -8100), (2150, -8600), (2600, -8800), (3000, -8850),
        (3350, -9050), (3480, -9300), (3500, -9700), (3400, -10050), (3000, -10300), (2400, -10450), (2050, -10600), (2000, -11350), (1850, -11750), (1500, -12050), (1000, -12280), (600, -12350)]),
    # Ironport Central, then north-east across downtown (forced subway, then viaduct by the profile constraints) to Northgate
    "crosstown": dict(kind="city", ruling=0.035, fixed=(), pts=[(5020, 2800), (5500, 2050), (5900, 1050), (6650, 300), (7400, -650)]),
}

sel = sys.argv[1:] or list(LINES)
outp = os.path.join(HERE, "data", "rail_routes.json")
routes = json.load(open(outp)) if os.path.exists(outp) else {}
for name in sel:
    L = LINES[name]
    # the coast: beside the Superior Coast Highway on its shelf above the lake (inland side), past the fjord mouths, to the ski lift base
    L["pts"] = [road_offset("Superior Coast Highway", -8960, -12080, 26) if p == "COAST" else p for p in L["pts"]]
    r = chain(L["pts"], L["kind"], L["ruling"], L["fixed"])
    routes[name] = r
    d = sum(math.hypot(a[0] - b[0], a[1] - b[1]) for a, b in zip(r[:-1], r[1:]))
    print(name, len(r), "points", round(d / 1000, 1), "km")
json.dump(routes, open(outp, "w"))

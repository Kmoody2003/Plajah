"""
Lumina's hill roads: the lines a road engineer would find up Vista Alta, Monte Serena and Mont Lumen (the three hills south of Port Lumen).
A search over (cell, heading): climbs no steeper than the limit, turns no tighter than a street hairpin, stays off the water and clear of itself.
Writes tools/data/lumina_hills.json {name: {cp, startOn, endOn}}; tools/plan_lumina_roads.py designs them with the rest of the city's streets.
    python tools/plan_lumina_hills.py [out.png]
"""
import heapq, json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region")
hm = json.load(open(os.path.join(R, "height2.json"))); H = np.fromfile(os.path.join(R, "height2.u16"), "<u2").reshape(hm["h"], hm["w"]) * ((hm["max"] - hm["min"]) / 65535) + hm["min"]
from scipy.ndimage import gaussian_filter
X0, X1, Z0, Z1, C = -7560, -3940, 7080, 8560, 14.0
def gnd(x, z):
    fx = (np.asarray(x, float) - hm["ox"]) / 6 + hm["w"] / 2; fz = (np.asarray(z, float) - hm["oz"]) / 6 + hm["h"] / 2; i, j = fx.astype(int), fz.astype(int); u, v = fx - i, fz - j
    return H[j, i] * (1 - u) * (1 - v) + H[j, i + 1] * u * (1 - v) + H[j + 1, i] * (1 - u) * v + H[j + 1, i + 1] * u * v
NX, NZ = int((X1 - X0) / C), int((Z1 - Z0) / C); zz, xx = np.mgrid[0:NZ, 0:NX]; RAW = gnd(xx * C + X0, zz * C + Z0); G = gaussian_filter(RAW, 1.0)
DIRS = sorted({(a, b) for a in range(-2, 3) for b in range(-2, 3) if math.gcd(a, b) == 1}, key=lambda d: math.atan2(d[1], d[0])); ND = len(DIRS)   # 16 headings
taken = np.zeros((NZ, NX))                                                                 # cost of running along a road already laid
def cell(p): return int(round((p[0] - X0) / C)), int(round((p[1] - Z0) / C))
def route(a, b, grade):
    s, t = cell(a), cell(b); best = {}; q = [(0.0, 0.0, s[0], s[1], -1, None)]; came = {}
    while q:
        f, g, i, j, d, par = heapq.heappop(q)
        k = (i, j, d)
        if k in came: continue
        came[k] = par
        if (i, j) == t:
            P = []
            while k: P.append((X0 + k[0] * C, Z0 + k[1] * C)); k = came[k]
            return P[::-1]
        for e, (dx, dz) in enumerate(DIRS):
            turn = 0 if d < 0 else min((e - d) % ND, (d - e) % ND)
            if turn > 2: continue
            u, v = i + dx, j + dz
            if not (2 <= u < NX - 2 and 2 <= v < NZ - 2) or RAW[v, u] < 2.5: continue
            L = C * math.hypot(dx, dz); gr = abs(G[v, u] - G[j, i]) / L
            near = min(math.hypot(u - s[0], v - s[1]), math.hypot(u - t[0], v - t[1])) < 4
            c = L * (1 + (gr / grade) ** 2 * 0.6 + (max(0, gr - grade) * 45) ** 2 + (0 if near else taken[v, u])) + turn * turn * 7
            n = (u, v, e)
            if n not in came and g + c < best.get(n, 1e18): best[n] = g + c; heapq.heappush(q, (g + c + C * math.hypot(u - t[0], v - t[1]), g + c, u, v, e, k))
    raise SystemExit(f"no way from {a} to {b}")
def lay(P):
    for x, z in P:
        i, j = cell((x, z)); r = 4
        for v in range(max(0, j - r), min(NZ, j + r + 1)):
            for u in range(max(0, i - r), min(NX, i + r + 1)): taken[v, u] = max(taken[v, u], 6 * max(0, 1 - math.hypot(u - i, v - j) / 4.5))
# (name, half width, grade, road it leaves, places it serves, road it ends on)
PLAN = [
    ("Vista Alta Road", 5.0, .085, "Strait Boulevard", [(-4000, 7430), (-4330, 7560), (-4700, 7480), (-5060, 7640), (-5290, 7468)], "Corniche Lumen"),
    ("Belvedere Road", 4.5, .10, "Vista Alta Road", [None, (-4870, 7800), (-4660, 7930), (-4400, 7860), (-4060, 7985)], "Strait Boulevard", (-4700, 7480)),
    ("Monte Serena Road", 4.5, .10, "Corniche Lumen", [(-5560, 7480), (-5760, 7680), (-5600, 7950), (-5330, 7900), None], "Vista Alta Road", (-5060, 7640)),
    ("Mont Lumen Drive", 5.0, .10, "Corniche Lumen", [(-6000, 7455), (-6060, 7700), (-6250, 7830), (-6430, 8010)], None),
    ("Cap Lumen Road", 4.5, .10, "Mont Lumen Drive", [None, (-6480, 8230), (-6900, 8130), (-7180, 7880)], None, (-6430, 8010)),
]
def main():
    out, lines = {}, {}
    cor = [r for r in json.load(open(os.path.join(R, "lumina_roads.json")))["roads"] if r["name"] == "Corniche Lumen"][0]["xz"]; lay([q[:2] for q in cor])
    for row in PLAN:
        name, half, grade, a, pts, b = row[:6]; hint = row[6] if len(row) > 6 else None
        def join(road): L = np.array(lines[road]); return tuple(L[int(np.hypot(*(L - hint).T).argmin())])
        pts = [join(a) if (p is None and k == 0) else join(b) if p is None else p for k, p in enumerate(pts)]
        P = [pts[0]]
        for p, q in zip(pts, pts[1:]): P += route(p, q, grade)[1:]
        P[0], P[-1] = pts[0], pts[-1]; lay(P); lines[name] = P
        A = np.array(P); 
        for _ in range(3): A[1:-1] = A[1:-1] * .5 + (A[:-2] + A[2:]) * .25                      # the grid's zigzag eased out
        s = np.r_[0, np.cumsum(np.hypot(*np.diff(A, axis=0).T))]; k = np.linspace(0, s[-1], max(4, int(s[-1] / 42))); cp = np.c_[np.interp(k, s, A[:, 0]), np.interp(k, s, A[:, 1])]
        g = gnd(cp[:, 0], cp[:, 1]); print(f"{name}: {s[-1]:.0f} m, {g.min():.0f} to {g.max():.0f} m, mean grade {np.abs(np.diff(g)).sum() / s[-1] * 100:.1f} %")
        out[name] = {"half": half, "startOn": a, "endOn": b, "cp": [[round(float(v), 1) for v in p] for p in cp]}
    json.dump(out, open(os.path.join(HERE, "data", "lumina_hills.json"), "w"), indent=0)
    if len(sys.argv) > 1:
        import cv2
        im = np.dstack([np.clip(60 + RAW * .7, 0, 255)] * 3).astype(np.uint8); im = cv2.resize(im, None, fx=6, fy=6); im = np.ascontiguousarray(im)
        big = cv2.resize(RAW.astype(np.float32), None, fx=6, fy=6)
        for L in range(10, 220, 10): cv2.drawContours(im, cv2.findContours((big > L).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)[0], -1, (70, 100, 70), 1)
        for n, r in out.items(): cv2.polylines(im, [np.array([((p[0] - X0) / C * 6, (p[1] - Z0) / C * 6) for p in r["cp"]], np.int32)], False, (0, 80, 255), 3)
        cv2.polylines(im, [np.array([((p[0] - X0) / C * 6, (p[1] - Z0) / C * 6) for p in cor], np.int32)], False, (255, 255, 255), 3); cv2.imwrite(sys.argv[1], im)
main()

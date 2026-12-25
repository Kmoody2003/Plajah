"""
The Lodge (M-10) used to stop dead at Griswold Street, in front of the race circuit's hill. In Detroit it comes out on Jefferson Avenue beside Hart Plaza, and Jefferson runs
on to I-375 at Beaubien. The game has the circuit on a hill over that stretch, so the freeway carries on under it: twin bores along Jefferson's right of way (no parcel lies
in it, checked against Terra's Detroit parcels), and I-375's first 250 m becomes the climb from the south portals up to its own streets.

Here: the two I-375 runs that start at Beaubien are taken off the surface streets and become the climb (trench.json lines + city_streets.json freeway runs), and the four ends
that meet a bore are marked `port` ('start' | 'end') for bake_city_edges.py and src/civil/jeffersonTunnel.ts, which draws the bores between them.
Run after plan_trench.py, before bake_city_edges.py:  python games/apex/tools/plan_jefferson_tunnel.py [region dir]
"""
import json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
LIVE = os.path.abspath(os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"))
R = sys.argv[1] if len(sys.argv) > 1 else LIVE
PORTAL = np.array([5256.0, 1514.0])          # the south portals' middle: from here on Jefferson's own lanes leave room for the cut
GAP, STEP, DEPTH = 8.6, 5.0, 7.4             # half the distance between the two directions at the portals
load = lambda d, f: json.load(open(os.path.join(d, f)))
streets, trench = load(R, "city_streets.json"), load(R, "trench.json")
hm = load(LIVE, "height2.json")
hi = np.fromfile(os.path.join(LIVE, "height2.u16"), "<u2").reshape(hm["h"], hm["w"]) * (hm["max"] - hm["min"]) / 65535 + hm["min"]
def ground(x, z):
    a, b = (x - hm.get("ox", 0)) / hm["mpp"] + hm["w"] / 2, (z - hm.get("oz", 0)) / hm["mpp"] + hm["h"] / 2; i, j = int(a), int(b); f, g = a - i, b - j
    return float((hi[j, i] * (1 - f) + hi[j, i + 1] * f) * (1 - g) + (hi[j + 1, i] * (1 - f) + hi[j + 1, i + 1] * f) * g)

find = lambda n, p: next((k for k, s in enumerate(streets) if s.get("n") == n and math.dist(s["p"][0][:2], p) < 2 and s["c"] == "street"), None)
kn, ks = find("N I 375", (5280.8, 1427.1)), find("S I 375", (5307.6, 1447.7))
if kn is None or ks is None: sys.exit("the climb is already planned (or I-375 is not where it was)")
def dense(p):
    p = np.array(p, float)[:, :2]; o = [p[0]]
    for a, b in zip(p[:-1], p[1:]):
        k = max(1, int(np.hypot(*(b - a)))); o += [a + (b - a) * (i + 1) / k for i in range(k)]
    return np.array(o)
N, S = dense(streets[kn]["p"]), dense(streets[ks]["p"])
near = lambda P, q: P[np.argmin(np.hypot(*(P - q).T))]
mid = np.array([(p + near(S, p)) / 2 for p in N]); mid = mid[np.argmin(np.hypot(*(mid - PORTAL).T)):]
s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(mid, axis=0).T))]); n = int(round(s[-1] / STEP)); at = np.linspace(0, s[-1], n + 1)
mid = np.stack([np.interp(at, s, mid[:, 0]), np.interp(at, s, mid[:, 1])], 1)
for _ in range(6): mid[1:-1] = mid[1:-1] * 0.5 + (mid[:-2] + mid[2:]) * 0.25
t = np.gradient(mid, axis=0); t /= np.hypot(*t.T)[:, None]; nrm = np.stack([-t[:, 1], t[:, 0]], 1)
g = np.array([ground(*p) for p in mid]); g = np.array([g[max(0, i - 6):i + 7].mean() for i in range(len(g))])
f = at / at[-1]; ease = np.clip(f / 0.92, 0, 1); ease = ease * ease * (3 - 2 * ease) * 0.35 + ease * 0.65        # rounded at the foot and the head of the climb
depth = DEPTH * (1 - ease); y = g - depth
for name, k, run in (("N I 375", kn, N), ("S I 375", ks, S)):
    side = math.copysign(1, float((near(run, mid[0]) - mid[0]) @ nrm[0])); end = run[-1]
    off = np.array([side * GAP + (float((near(run, m) - m) @ q) - side * GAP) * np.clip(v / 0.7, 0, 1) for m, q, v in zip(mid, nrm, f)])
    P = mid + nrm * off[:, None]; w = np.clip((f - 0.8) / 0.2, 0, 1)[:, None]; P = P + (end - P[-1]) * w * w
    streets[k] = {**streets[k], "c": "freeway", "p": [[round(float(a), 1), round(float(b), 1)] for a, b in P]}
    trench["lines"].append({"c": "freeway", "half": 6.25, "xz": [[round(float(a), 2), round(float(b), 2)] for a, b in P], "y": [round(float(v), 2) for v in y], "depth": [round(float(v), 2) for v in depth], "port": "start"})
    print(name, "climb", round(at[-1]), "m, bed", round(y[0], 2), "->", round(y[-1], 2), "steepest", round(100 * float(np.max(np.abs(np.diff(y)) / np.diff(at))), 1), "%")
# the Lodge's own end: short of Griswold Street, which then crosses on solid ground instead of over the last of the cut
GRISWOLD, CLEAR = np.array([[5512.6, 871.1], [5544.4, 883.9]]), 8.2
gd = GRISWOLD[1] - GRISWOLD[0]; gd /= np.hypot(*gd); gn = np.array([-gd[1], gd[0]])
for q in ((5512.6, 871.1), (5534.8, 879.9)):
    l = min(trench["lines"], key=lambda l: math.dist(l["xz"][-1], q)); assert math.dist(l["xz"][-1], q) < 1
    d = [abs(float((np.array(p) - GRISWOLD[0]) @ gn)) for p in l["xz"]]; k = max(i for i in range(len(d)) if d[i] >= CLEAR); f = (d[k] - CLEAR) / (d[k] - d[k + 1])
    cut = lambda v: v[:k + 1] + [[round(x + (y - x) * f, 2) for x, y in zip(v[k], v[k + 1])] if isinstance(v[k], list) else round(v[k] + (v[k + 1] - v[k]) * f, 2)]
    for key in ("xz", "y", "depth", "cut"):
        if key in l: l[key] = cut(l[key])
    l["port"] = "end"
    r = next(s for s in streets if s["c"] == "freeway" and math.dist(s["p"][-1][:2], q) < 1.5); i = next(i for i, v in enumerate(r["p"]) if math.dist(v[:2], l["xz"][-1]) + math.dist(l["xz"][-1], r["p"][i + 1][:2]) < math.dist(v[:2], r["p"][i + 1][:2]) + 0.4); r["p"] = r["p"][:i + 1] + [[round(v, 1) for v in l["xz"][-1]]]
    print("the Lodge ends at", l["xz"][-1], "bed", l["y"][-1])
json.dump(streets, open(os.path.join(R, "city_streets.json"), "w"), separators=(",", ":")); json.dump(trench, open(os.path.join(R, "trench.json"), "w"), separators=(",", ":"))

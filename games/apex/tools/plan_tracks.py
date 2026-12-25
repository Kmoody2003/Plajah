"""
The three dedicated circuits (docs/apex-elohim/dedicated-tracks.md): permanent race tracks, each with a reason to be where it is, its own paddock and a
public road to it.
  Vintner's Vale     4.4 km  the estate roads of the hill vineyards east of Lumina; a club circuit since 1958
  Strait Point       4.7 km  the lake bluff, over the old coast-guard ridge road
  Fjordgate Ring     ~12 km  the mine's haul road: from the canyon mouth over the range to the head of the fjord and back along the gorge rim
A track is one closed ScenicRoad with track: true. Writes region/track_roads.json {roads, courses}.
    python tools/plan_tracks.py
"""
import json, math, os, sys
import numpy as np
from scipy.ndimage import gaussian_filter1d
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import design_scenic_roads as D
from track_eval import evaluate, resample
R = D.R; ST = 4.0
hm = json.load(open(os.path.join(R, "height2.json"))); W, H = hm["w"], hm["h"]
HI = np.fromfile(os.path.join(R, "height2.u16"), "<u2").reshape(H, W).astype(np.float32) * ((hm["max"] - hm["min"]) / 65535) + hm["min"]
def gnd(P):
    fx = np.clip((P[:, 0] - hm["ox"]) / 6 + W / 2, 0, W - 2); fz = np.clip((P[:, 1] - hm["oz"]) / 6 + H / 2, 0, H - 2); i, j = fx.astype(int), fz.astype(int); u, v = fx - i, fz - j
    return HI[j, i] * (1 - u) * (1 - v) + HI[j, i + 1] * u * (1 - v) + HI[j + 1, i] * (1 - u) * v + HI[j + 1, i + 1] * u * v
def closed(cp, minR, step=ST):
    c = [tuple(map(float, p)) for p in cp]; P = D.catmull(c * 3 + c[:1], step); s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]
    a = int(np.argmin(np.hypot(*(P[len(P) // 6:len(P) // 2] - c[0]).T))) + len(P) // 6; w = len(P) // 3; b = a + w - 60 + int(np.argmin(np.hypot(*(P[a + w - 60:a + w + 60] - P[a]).T))); Q = P[a:b]     # exactly one lap of the three
    Q, st = resample(Q, step)
    m = 4                                                                                     # open any bend tighter than minR (a local relaxation, closed)
    for _ in range(4000):
        A, C = np.roll(Q, m, 0), np.roll(Q, -m, 0); ab = np.hypot(*(Q - A).T); bc = np.hypot(*(C - Q).T); ac = np.hypot(*(C - A).T); cr = np.abs((Q - A)[:, 0] * (C - A)[:, 1] - (Q - A)[:, 1] * (C - A)[:, 0])
        bad = gaussian_filter1d((2 * cr / np.maximum(1e-6, ab * bc * ac) > 1 / minR).astype(float), 2, mode="wrap") > .01
        if not bad.any(): break
        Q[bad] += .2 * ((A + C) / 2 - Q)[bad]
    for _ in range(30): Q += .3 * ((np.roll(Q, 1, 0) + np.roll(Q, -1, 0)) / 2 - Q)
    return resample(Q, step)[0]
def profile(P, grade, smooth, over=()):
    n = len(P); g = np.tile(gaussian_filter1d(gnd(P), smooth, mode="wrap"), 3); s = grade * ST; lo, up = g.copy(), g.copy()
    for i in range(1, 3 * n): lo[i] = min(lo[i], lo[i - 1] + s); up[i] = max(up[i], up[i - 1] - s)
    for i in range(3 * n - 2, -1, -1): lo[i] = min(lo[i], lo[i + 1] + s); up[i] = max(up[i], up[i + 1] - s)
    y = gaussian_filter1d((lo + up) / 2, 9)[n:2 * n]                                           # halfway between the cut-only and the fill-only line: earthworks balance
    for oxz, oy, clear in over:                                                                # over a public road: a bridge, eased in and out
        d = np.hypot(P[:, None, 0] - oxz[None, :, 0], P[:, None, 1] - oxz[None, :, 1]); k = d.min(1); j = d.argmin(1); i = 0
        hits = [i for i in range(n) if k[i] < 6 and k[i] <= k[(i - 1) % n] and k[i] <= k[(i + 1) % n]]
        for i in hits:
            need = oy[j[i]] + clear - y[i]
            if need <= 0: continue
            L = max(150, need / .022); t = np.minimum(np.abs(np.arange(n) - i), n - np.abs(np.arange(n) - i)) * ST; y += need * np.where(t < L, .5 + .5 * np.cos(math.pi * t / L), 0); print(f"   bridge over a public road at {P[i].round()} raised {need:.1f} m")
    return y
# located by a grade-limited search over the contours (haul roads are laid that way): the canyon mouth, the pass, the fjord head, the summit, the gorge rim
ROUTE = json.load(open(os.path.join(HERE, "data", "fjordgate_route.json")))
TRACKS = [
    {"id": "vintners_vale_circuit", "name": "Vintner's Vale Circuit", "road": "Vintner's Vale Circuit", "half": 6.5, "minR": 21, "grade": .085, "smooth": 7, "face": 15.0,
     "cp": [(-2530, 6900), (-2530, 6720), (-2520, 6520), (-2495, 6360), (-2400, 6215), (-2240, 6215), (-2110, 6300), (-1990, 6400), (-1890, 6360), (-1840, 6230), (-1730, 6160), (-1610, 6230), (-1590, 6390), (-1660, 6540), (-1610, 6680), (-1480, 6760), (-1410, 6900),
            (-1440, 7060), (-1470, 7230), (-1520, 7330), (-1590, 7350), (-1640, 7290), (-1680, 7140), (-1800, 7010), (-1920, 7010), (-2010, 7120), (-2070, 7270), (-2180, 7370), (-2330, 7395), (-2400, 7330), (-2400, 7220), (-2470, 7130), (-2525, 7030)],
     "corners": [("Gatehouse", -2440, 6240), ("Press House", -1950, 6400), ("Chapel Row", -1700, 6160), ("Trellis Esses", -1640, 6560), ("Cellar Drop", -1410, 6900), ("The Cellar", -1590, 7325), ("Oak Barrel", -1860, 7000), ("Harvest", -2280, 7360)]},
    {"id": "strait_point_circuit", "name": "Strait Point Circuit", "road": "Strait Point Circuit", "half": 6.8, "minR": 21, "grade": .09, "smooth": 7, "face": 15.0,
     "cp": [(-935, 9560), (-965, 9760), (-985, 9950), (-990, 10130), (-965, 10270), (-890, 10325), (-815, 10280), (-740, 10190), (-600, 10160), (-450, 10190), (-300, 10250), (-130, 10290), (50, 10340), (210, 10370), (300, 10320), (285, 10240), (195, 10180), (150, 10060), (190, 9910),
            (310, 9790), (430, 9660), (440, 9540), (360, 9470), (240, 9480), (110, 9440), (20, 9320), (-70, 9200), (-190, 9150), (-290, 9210), (-310, 9340), (-370, 9480), (-480, 9540), (-570, 9470), (-610, 9330), (-660, 9150), (-700, 9010), (-765, 8950), (-835, 8995), (-870, 9150), (-905, 9350)],
     "corners": [("Lantern", -890, 10325), ("Keeper's Kink", -600, 10160), ("Foghorn", 295, 10310), ("Signal Hill", 435, 9600), ("Saddle", 110, 9440), ("Lookout", -190, 9150), ("Plunge", -390, 9490), ("Breaker", -560, 9490), ("Bluff Hairpin", -765, 8950)]},
    {"id": "fjordgate_ring", "name": "Fjordgate Ring", "road": "Fjordgate Ring", "half": 6.0, "minR": 24, "grade": .11, "smooth": 9, "face": 9.5, "over": ["Glacier Pass"],
     "cp": ROUTE["ring"],
     "corners": [("Pass Bridge", -3431, -10242), ("Timberline", -4201, -10802), ("Powder House", -4343, -10642), ("Fjord Head", -5172, -10757), ("Skywall", -5199, -11127), ("Cairn", -4457, -11462), ("Summit", -4116, -11421), ("Avalanche", -3749, -11801), ("Second Bridge", -3195, -11642), ("Gorge Rim", -2261, -12021), ("Eagle's Drop", -1887, -11662), ("Haul Road", -1488, -11707), ("Mine Gate", -1657, -10964), ("Valley Right", -2190, -10809)]},
]
S = lambda name, half, cp, **k: {"name": name, "surface": "paved", "half": half, "speed": k.pop("speed", 70), "minR": k.pop("minR", 40.0), "grade": k.pop("grade", 0.075), "bank": 0.03, "cut": k.pop("cut", 9.0), "cp": cp, **k}
ACCESS = [
    S("Vineyard Road", 4.6, [(-3380, 6430), (-3150, 6440), (-2960, 6540), (-2820, 6700), (-2700, 6830), (-2640, 6990), (-2700, 7250), (-2760, 7550), (-2640, 7850), (-2350, 8120), (-2000, 8380), (-1700, 8610), (-1450, 8760), (-1200, 8830), (-1000, 8850), (-780, 8850), (-560, 8840)], startOn="Lumen Street"),
    S("Point Service Bridge", 4.0, [(-768, 8850), (-768, 8960), (-772, 9080), (-785, 9240), (-815, 9400), (-850, 9500), (-900, 9560), (-932, 9575)], minR=30, startOn="Vineyard Road", grade=.09, over=["Strait Point Circuit"]),
    S("Vintner's Vale Paddock Road", 4.0, [(-2643, 6985), (-2610, 7010), (-2575, 7040), (-2540, 7062), (-2528, 7066)], minR=18, startOn="Vineyard Road", grade=.08),
    S("Canyon Mine Road", 4.6, ROUTE["access"] + [ROUTE["ring"][2]], startOn="Escarpment Road", grade=.09, minR=30),
]
def main():
    rows = lambda f: json.load(open(os.path.join(R, f)))["roads"]
    known = rows("scenic_roads.json") + rows("lumina_roads.json"); by = {r["name"]: r for r in known}; roads, courses = [], []
    for T in TRACKS:
        P = closed(T["cp"], T["minR"]); y = profile(P, T["grade"], T["smooth"], [(np.array(by[o]["xz"]), np.array(by[o]["y"]), 7.0) for o in T.get("over", ())])
        n = len(P); hd = np.arctan2(*(np.roll(P, -1, 0) - np.roll(P, 1, 0)).T[::-1]); k = gaussian_filter1d(np.angle(np.exp(1j * (np.roll(hd, -1) - np.roll(hd, 1)))) / (2 * ST), 3, mode="wrap")
        bank = gaussian_filter1d(np.arctan(np.clip(2.6 * k, -.055, .055)), 6, mode="wrap")
        ev = evaluate(P, y, half=T["half"]); g = gnd(P); print(T["name"], {a: b for a, b in ev.items() if a != "zones"}, "cut/fill", round(float((g - y).max())), round(float((y - g).max()))); print("    ", " | ".join(f"{a}>{b} @{x},{z}" for a, b, x, z, _ in ev["zones"]))
        d = np.hypot(P[:, None, 0] - P[None, :, 0], P[:, None, 1] - P[None, :, 1]); ix = np.abs(np.arange(n)[:, None] - np.arange(n)); ix = np.minimum(ix, n - ix); d[ix < 25] = 1e9; q = np.unravel_index(d.argmin(), d.shape); print("     nearest two legs", round(float(d.min())), "m at", P[q[0]].round())
        xz = [[round(float(a), 2), round(float(b), 2)] for a, b in P]; ys = [round(float(v), 2) for v in y]
        roads.append({"name": T["road"], "surface": "paved", "half": T["half"], "speed": 120, "civic": "track", "xz": xz + xz[:1], "y": ys + ys[:1], "bank": [round(float(b), 4) for b in np.r_[bank, bank[:1]]]})
        courses.append({"id": T["id"], "name": T["name"], "kind": "track", "radius": T["minR"], "half": T["half"] - .3, "face": T["face"], "xz": [[a, b, c] for (a, b), c in zip(xz, ys)], "start": T["cp"][0], "streets": [T["road"]], "corners": [list(c) for c in T["corners"]], "gates": []})
    acc = D.main(ACCESS, "track_roads.json", known=known + roads, plot=False)
    for c, name, end in ((0, "Vintner's Vale Paddock Road", -1), (1, "Point Service Bridge", -1), (2, "Canyon Mine Road", -1)):         # where the paddock road runs on to the track
        e = next(r for r in acc if r["name"] == name)["xz"][end]; courses[c]["gates"] = [[e[0], e[1], courses[c]["face"] + 9]]
    with open(os.path.join(R, "tmp-tracks.json"), "w") as f: json.dump({"roads": roads + acc, "courses": courses}, f, separators=(",", ":"))
    os.replace(os.path.join(R, "tmp-tracks.json"), os.path.join(R, "track_roads.json"))
if __name__ == "__main__": main()

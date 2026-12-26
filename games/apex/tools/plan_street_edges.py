"""
The kerb lines of the districts' streets (Ironport's riverfront and port, Lumina), as streets are really built: the carriageways joined into one paved
shape, every corner between two streets rounded to a 7 m radius, a dropped kerb at every driveway. Then what stands along them: street lamps at a real
spacing, and street trees or palms where the street has them.
Writes region/district_edges.json {curbs: [{z: 0 paved walk | 1 grass strip and walk, p: [x, z, nx, nz, ramp, ...]}], fills: [[x, z, ...]] (the pavement inside
the rounded corners), lamps: [[x, z, angle]], trees: [[x, z]], palms: [[x, z]]}.
    python tools/plan_street_edges.py [out.png]
"""
import json, math, os, sys
import cv2, numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region")
load = lambda f: json.load(open(os.path.join(R, f)))
PX, RAD, TILE, PAD = 0.25, 7.0, 600.0, 40.0
CITY_HALF = {"street": 4.25, "arterial": 7.0, "freeway": 6.25, "ramp": 2.75}
GREEN = {"Civic Boulevard", "Crown Avenue", "Lantern Avenue", "Jade Avenue", "Skyline Avenue", "Gallery Row", "Museum Street", "Canal Street"}      # a planted strip between kerb and walk
PALMS = {"Riverwalk Drive", "Lumina Esplanade", "Corniche Lumen", "Opera Place", "Marina Street", "Beach Street", "Monument Street", "Amphitheatre Way"}
BARE = {"Terminal Flyover", "MacArthur Bridge", "Strait Boulevard", "Lumina Parkway"}                                     # decks and open highways: no footway

def split_runs(runs, gone):
    """kerb runs with the points for which gone(x, z) cut out of them"""
    for c in runs:
        run = []
        for k in range(0, len(c["p"]), 5):
            q = c["p"][k:k + 5]
            if not gone(q[0], q[1]): run += q; continue
            if len(run) >= 10: yield {"z": c["z"], "p": run}
            run = []
        if len(run) >= 10: yield {"z": c["z"], "p": run}

def main():
    d, lum, sites = load("district_roads.json"), load("lumina_roads.json"), load("district_sites.json")
    if os.path.exists(os.path.join(R, "landscape.json")): sites = dict(sites, drives=sites["drives"] + load("landscape.json")["drives"] + (load("lumina_city.json")["drives"] if os.path.exists(os.path.join(R, "lumina_city.json")) else []))      # the homes' driveways drop the kerb too
    isle = lambda r: min(q[1] for q in r["xz"]) > 9300
    streets = [r for r in d["roads"] if not isle(r) and r["name"] not in BARE] + [r for r in lum["roads"] if r["name"] not in BARE]
    if os.path.exists(os.path.join(R, "course_aprons.json")): streets += [r for r in load("course_aprons.json")["roads"] if r["civic"] == "street"]      # a race course's wider corners
    others = [(r["xz"], r["half"]) for r in d["roads"] + lum["roads"] if r["name"] in BARE and "Flyover" not in r["name"]]
    others += [(r["xz"], r["half"]) for r in load("scenic_roads.json")["roads"]] + [(r["p"], CITY_HALF.get(r["c"], 4.25)) for r in load("city_streets.json") if r["c"] != "freeway"]
    for f in ("user_streets", "port_streets", "utility_streets", "country_roads"): others += [(r["xz"], r.get("half", 3.6)) for r in load(f + ".json")["roads"] if r.get("kind") != "drive"]
    S = np.array([[*a, *b, r["half"], k] for k, r in enumerate(streets) for a, b in zip(r["xz"], r["xz"][1:])], float)
    drives = np.array([q for r in sites["drives"] for q in r["xz"][:2]], float)
    mouths = []                                                                       # where a driveway's centre line leaves a carriageway
    for r in sites["drives"]:
        for a, b in list(zip(r["xz"], r["xz"][1:])):
            n = max(1, int(math.dist(a, b)))
            mouths += [(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, r["half"]) for k in range(n + 1)]
    M = np.array(mouths); MT = cKDTree(M[:, :2])
    def near(P, S=S):                                                                      # distance to the nearest street's centre line, its half width and index
        out = np.zeros((len(P), 3))
        for i in range(0, len(P), 400):
            q = P[i:i + 400]; ex, ez = S[:, 2] - S[:, 0], S[:, 3] - S[:, 1]
            t = np.clip(((q[:, None, 0] - S[:, 0]) * ex + (q[:, None, 1] - S[:, 1]) * ez) / np.maximum(1e-9, ex * ex + ez * ez), 0, 1)
            D = np.hypot(S[:, 0] + ex * t - q[:, None, 0], S[:, 1] + ez * t - q[:, None, 1]) - S[:, 4]; j = D.argmin(1); out[i:i + 400] = np.c_[D[np.arange(len(q)), j], S[j, 4], S[j, 5]]
        return out
    curbs, fills, lamps, trees, palms, km = [], [], [], [], [], 0.0
    tiles = {(int(math.floor(x / TILE)), int(math.floor(z / TILE))) for a in S for x, z in ((a[0] + dx, a[1] + dz) for dx in (-25, 25) for dz in (-25, 25))}
    N = int((TILE + 2 * PAD) / PX)
    def draw(im, xz, half, ox, oz, v):
        P = np.asarray(xz, float)[:, :2]; bb = P.min(0) - half, P.max(0) + half
        if bb[1][0] < ox or bb[1][1] < oz or bb[0][0] > ox + N * PX or bb[0][1] > oz + N * PX: return
        for a, b in zip(P, P[1:]):
            L = math.dist(a, b)
            if L < 1e-6: continue
            nx, nz = -(b[1] - a[1]) / L * half, (b[0] - a[0]) / L * half
            q = np.array([[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]]); cv2.fillConvexPoly(im, np.round((q - [ox, oz]) / PX * 16).astype(np.int32), v, shift=4)
        for p in P[1:-1]: cv2.circle(im, tuple(np.round((p - [ox, oz]) / PX * 16).astype(int).tolist()), int(half / PX * 16), v, -1, shift=4)
    for ti, tj in sorted(tiles):
        ox, oz = ti * TILE - PAD, tj * TILE - PAD; own, oth = np.zeros((N, N), np.uint8), np.zeros((N, N), np.uint8)
        for r in streets: draw(own, r["xz"], r["half"], ox, oz, 255)
        if not own.any(): continue
        c0, c1 = ox + N * PX / 2, oz + N * PX / 2; St = S[(np.abs(S[:, 0] - c0) < 420) & (np.abs(S[:, 1] - c1) < 420)]           # only the streets of this tile
        if not len(St): continue
        for xz, half in others: draw(oth, xz, half, ox, oz, 255)
        u = own | oth; k = int(RAD / PX)
        big = cv2.distanceTransform(255 - u, cv2.DIST_L2, 5) <= k
        cl = (cv2.distanceTransform(big.astype(np.uint8), cv2.DIST_L2, 5) > k) | (u > 0); cl = cl.astype(np.uint8)
        # the pavement inside the rounded corners
        cs, _ = cv2.findContours(((cl > 0) & (u == 0)).astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        for c in cs:
            if cv2.contourArea(c) * PX * PX < 1.5: continue
            P = cv2.approxPolyDP(c, 0.9, True)[:, 0].astype(float) * PX + [ox, oz]; m = P.mean(0)
            if not (ti * TILE <= m[0] < (ti + 1) * TILE and tj * TILE <= m[1] < (tj + 1) * TILE): continue
            m2 = P + (P - m) / np.maximum(1e-6, np.hypot(*(P - m).T))[:, None] * 0.5        # lapped 0.5 m under the streets' edges
            if near(P[:1], St)[0, 0] < 12: fills.append([round(float(v), 2) for v in m2.ravel()])
        cs, _ = cv2.findContours(cl, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
        for c in cs:
            C = c[:, 0].astype(float)
            if len(C) < 60: continue
            P = np.c_[[gaussian_filter1d(C[:, a], 5, mode="wrap") for a in (0, 1)]].T * PX + [ox, oz]
            T = np.roll(P, -3, 0) - np.roll(P, 3, 0); T /= np.maximum(1e-6, np.hypot(*T.T))[:, None]; Nn = np.c_[-T[:, 1], T[:, 0]]
            ij = np.round((P + Nn * 1.2 - [ox, oz]) / PX).astype(int); ins = cl[np.clip(ij[:, 1], 0, N - 1), np.clip(ij[:, 0], 0, N - 1)] > 0; 
            if ins.mean() > .5: Nn = -Nn
            q = near(P, St); snap = np.abs(q[:, 0]) < .3; P[snap] -= Nn[snap] * q[snap, 0][:, None]                   # exactly on the carriageway's edge
            core = (P[:, 0] >= ti * TILE) & (P[:, 0] < (ti + 1) * TILE + 1) & (P[:, 1] >= tj * TILE) & (P[:, 1] < (tj + 1) * TILE + 1)
            ok = core & (q[:, 0] < RAD + 1)
            # not along another road's own edge (its own builder lays that one), only round the corner into it
            io = np.clip(np.round((P - Nn * .8 - [ox, oz]) / PX).astype(int), 0, N - 1); ok &= ~((oth[io[:, 1], io[:, 0]] > 0) & (q[:, 0] > .4))
            dm, jm = MT.query(P); ramp = np.clip((M[jm, 2] + 1.6 - dm) / 1.4, 0, 1)
            if not ok.any(): continue
            i0 = int(np.argmin(ok)) if not ok.all() else 0; O = np.roll(np.arange(len(P)), -i0); run = []
            def flush():
                nonlocal km
                if len(run) < 24: return
                I = np.array(run); L = np.r_[0, np.cumsum(np.hypot(*np.diff(P[I], axis=0).T))]; keep = [0]
                for a in range(1, len(I)):                                         # every 1 m round corners and ramps, up to 5 m on the straight
                    b = I[a]; s = L[a] - L[keep[-1]]; bend = abs(float(np.cross(Nn[I[keep[-1]]], Nn[b]))) if False else abs(Nn[I[keep[-1]]][0] * Nn[b][1] - Nn[I[keep[-1]]][1] * Nn[b][0])
                    if a == len(I) - 1 or s >= 5 or bend > .09 or (s > .5 and abs(ramp[b] - ramp[I[keep[-1]]]) > .2): keep.append(a)
                name = streets[int(np.bincount(q[I, 2].astype(int)).argmax())]["name"]; z = 1 if name in GREEN else 0
                J = I[keep]; curbs.append({"z": z, "p": [round(float(v), 3) for a in J for v in (*P[a], *Nn[a], ramp[a])]}); km += L[-1] / 1000
                for want, gap, back, out in ((True, 34.0, .75, "l"), (name in GREEN, 13.0, 1.05, "t"), (name in PALMS, 16.0, 1.0, "p")):
                    if not want: continue
                    s = gap * .5
                    while s < L[-1]:
                        a = I[int(np.searchsorted(L, s))]; street = streets[int(q[a, 2])]
                        if ramp[a] < .01 and abs(q[a, 0]) < .3 and dm[a] > M[jm[a], 2] + 4 and (out == "l" or int(s / (gap / 2)) % 5 != 3):
                            x, zz = P[a] + Nn[a] * back
                            if out == "l": lamps.append([round(float(x), 2), round(float(zz), 2), round(math.atan2(-Nn[a][0], -Nn[a][1]), 3)])
                            else: (trees if out == "t" else palms).append([round(float(x), 2), round(float(zz), 2)])
                        s += gap
            for a in O:
                if ok[a]: run.append(a)
                else: flush(); run = []
            flush()
    # the bay bridge's decks carry on from the ends of the two shore roads: no kerb, lamp or corner across them
    for name in ("Bayfront Drive", "Corniche Lumen"):
        r = next(q for q in streets if q["name"] == name); P = np.asarray(r["xz"], float)[:, :2]; e = 0 if name == "Bayfront Drive" else -1; end, back = P[e], P[6 if e == 0 else -7]; o = (end - back) / np.hypot(*(end - back))
        open_ = lambda x, z: math.dist((x, z), end) < 26 and (x - end[0]) * o[0] + (z - end[1]) * o[1] > -3.5
        curbs[:] = [c for c in split_runs(curbs, open_)]; lamps[:] = [l for l in lamps if not open_(l[0], l[1])]
    # a tree never within 5 m of a lamp
    LT = cKDTree(np.array(lamps)[:, :2]); trees = [t for t in trees if LT.query(t)[0] > 4.5]; palms = [t for t in palms if LT.query(t)[0] > 4.5]
    if os.path.exists(os.path.join(R, "lumina_city.json")):                              # Lumina's square and gardens; palms among them on the warm south side
        for i, t in enumerate(load("lumina_city.json")["trees"]): (palms if t[1] > 7050 and i % 3 == 0 else trees).append(t)
    with open(os.path.join(R, "tmp-edges.json"), "w") as f: json.dump({"curbs": curbs, "fills": fills, "lamps": lamps, "trees": trees, "palms": palms}, f, separators=(",", ":"))
    os.replace(os.path.join(R, "tmp-edges.json"), os.path.join(R, "district_edges.json"))
    print(f"{len(tiles)} tiles, {km:.1f} km of kerb in {len(curbs)} runs, {len(fills)} corner fills, {len(lamps)} lamps, {len(trees)} trees, {len(palms)} palms, {os.path.getsize(os.path.join(R, 'district_edges.json')) >> 10} KB")
    if len(sys.argv) > 1:
        x0, z0, s = 5100, -720, 1.0; im = np.full((900, 1100, 3), 60, np.uint8)
        X = lambda x, z: (int((x - x0) / s * 1.2), int((z - z0) / s * 1.2))
        for r in streets: cv2.polylines(im, [np.array([X(*q) for q in r["xz"]])], False, (110, 110, 110), int(r["half"] * 2.4))
        for f in fills: cv2.fillPoly(im, [np.array([X(f[i], f[i + 1]) for i in range(0, len(f), 2)])], (140, 90, 90))
        for c in curbs:
            p = c["p"]
            for i in range(0, len(p) - 5, 5): cv2.line(im, X(p[i], p[i + 1]), X(p[i + 5], p[i + 6]), (60, 60, 255) if p[i + 4] > .5 else (255, 255, 255), 1)
        for l in lamps: cv2.circle(im, X(l[0], l[1]), 2, (0, 220, 255), -1)
        for l in trees + palms: cv2.circle(im, X(l[0], l[1]), 3, (60, 200, 60), 1)
        cv2.imwrite(sys.argv[1], im)
if __name__ == "__main__":
    import time; t0 = time.time(); main(); print(f'{time.time() - t0:.0f} s')

"""
Every building of the Civic Riverfront and the Harbor District on a lot of its own along a street (tools/plan_street_districts.py):
the front faces the street behind a sidewalk and a setback, a drive runs in beside it, and its parking (or, at the harbor, its truck court) is behind.
Nothing stands on a road, in the water, on a bank steeper than the pad can take, or on another lot.
Waterfront houses (boathouses, piers, ferry halls) take the river side of Riverwalk Drive; they park across the street.
Rewrites x, z, rotY, circuitDist of those rows in cultural_architecture_plan.json / industrial_architecture_plan.json (their design is untouched)
and writes region/district_sites.json {lots: [x, z, w, d, rot][], drives: [{kind, xz, half, driveway}], isle: {...}}.
    python tools/plan_district_sites.py
"""
import json, math, os
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region")
J = lambda f: json.load(open(os.path.join(R, f), encoding="utf8"))
hm = J("height2.json"); H = np.fromfile(os.path.join(R, "height2.u16"), "<u2").reshape(hm["h"], hm["w"]) * ((hm["max"] - hm["min"]) / 65535) + hm["min"]
def gnd(x, z):
    fx = (np.asarray(x) - hm["ox"]) / 6 + hm["w"] / 2; fz = (np.asarray(z) - hm["oz"]) / 6 + hm["h"] / 2
    return H[np.clip(fz.astype(int), 0, hm["h"] - 1), np.clip(fx.astype(int), 0, hm["w"] - 1)]
C = 1.5
class Site:
    def __init__(s, x0, z0, x1, z1): s.x0, s.z0 = x0, z0; s.n = (int((z1 - z0) / C), int((x1 - x0) / C)); s.occ = np.zeros(s.n, bool); zz, xx = np.mgrid[0:s.n[0], 0:s.n[1]]; s.g = gnd(xx * C + x0, zz * C + z0); s.occ |= s.g < 2.7
    def cells(s, x, z, w, d, rot, step=2.5):
        u = np.linspace(-w / 2, w / 2, max(2, int(w / step) + 1)); v = np.linspace(-d / 2, d / 2, max(2, int(d / step) + 1)); U, V = np.meshgrid(u, v); c, sn = math.cos(rot), math.sin(rot)
        i = ((z - U * sn + V * c - s.z0) / C).astype(int).ravel(); j = ((x + U * c + V * sn - s.x0) / C).astype(int).ravel(); return i, j
    def ok(s, *r, fall=99):
        i, j = s.cells(*r)
        if i.min() < 0 or j.min() < 0 or i.max() >= s.n[0] or j.max() >= s.n[1] or s.occ[i, j].any(): return False
        g = s.g[i, j]; return g.max() - g.min() < fall
    def mark(s, *r):
        i, j = s.cells(*r[:5], 1.2); k = (i >= 0) & (j >= 0) & (i < s.n[0]) & (j < s.n[1]); s.occ[i[k], j[k]] = True
    def road(s, xz, half):
        for a, b in zip(xz, xz[1:]):
            L = math.dist(a, b)
            if L > 0.1: s.mark((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, L + 2, half * 2, math.atan2(-(b[1] - a[1]), b[0] - a[0]), 1.2)
def frontage(roads, step=6.0):
    for r in roads:
        P = r["xz"]; acc = 0
        for i in range(1, len(P) - 1):
            acc += math.dist(P[i - 1], P[i])
            if acc < step: continue
            acc = 0; tx, tz = P[i + 1][0] - P[i - 1][0], P[i + 1][1] - P[i - 1][1]; l = math.hypot(tx, tz)
            for sd in (-1, 1): yield r, P[i], tx / l, tz / l, -tz / l * sd, tx / l * sd, sd
WALK = 4.0
def place(site, rows, roads, names, lots, drives, truck, water_types=(), river=None):
    F = [f for f in frontage(roads) if f[0]["name"] in names]; bad = []; moved = []
    for b in sorted(rows, key=lambda b: -b["w"] * b["d"]):
        wet = b["archetype"] in water_types; done = None
        for (r, p, tx, tz, nx, nz, sd) in sorted(F, key=lambda f: math.dist((f[1][0] + f[4] * 40, f[1][1] + f[5] * 40), (b["x"], b["z"]))):
            isr = river and r["name"] == river[0] and sd == river[1]
            if wet != bool(isr): continue
            set_ = 8.0 if truck else 5.0; pd = 22.0 if truck else 17.0; gap = 4.0
            rot = math.atan2(-nx, -nz)                                                # +z (the front) toward the street
            ux, uz = math.cos(rot), -math.sin(rot)                                    # the building's own right
            face = r["half"] + WALK + set_; cx, cz = p[0] + nx * (face + b["d"] / 2), p[1] + nz * (face + b["d"] / 2)
            if wet:
                if not site.ok(cx, cz, b["w"] + 6, b["d"] + 2, rot, fall=4.5): continue
                site.mark(cx, cz, b["w"] + 8, b["d"] + 4, rot); done = (cx, cz, rot); break
            pw = max(b["w"], 26.0); drv = 7.0; W = max(b["w"], pw) + drv + 3; depth = set_ + b["d"] + gap + pd
            m = r["half"] + WALK + 1.6 + depth / 2; ox, oz = p[0] + nx * m + ux * drv / 2, p[1] + nz * m + uz * drv / 2
            if not site.ok(ox, oz, W - 1, depth - 2, rot, fall=9.0) or not site.ok(cx, cz, b["w"], b["d"], rot, fall=4.5): continue
            site.mark(ox, oz, W + 2, depth + 1, rot)
            q = face + b["d"] + gap + pd / 2; lx, lz = p[0] + nx * q, p[1] + nz * q
            lots.append([round(lx, 1), round(lz, 1), round(pw, 1), pd, round(rot, 4)])
            o = b["w"] / 2 + 1.0 + drv / 2; o2 = max(o, pw / 2 + drv / 2)
            A = (p[0] + ux * o, p[1] + uz * o); B = (A[0] + nx * (face + b["d"] + gap), A[1] + nz * (face + b["d"] + gap)); Cc = (lx + ux * (pw / 2 - 1), lz + uz * (pw / 2 - 1))
            drives.append({"kind": "drive", "driveway": True, "half": 3.4 if truck else 2.8, "xz": [[round(v, 1) for v in A], [round(v, 1) for v in B], [round(B[0] + nx * pd / 2, 1), round(B[1] + nz * pd / 2, 1)], [round(v, 1) for v in Cc]]})
            done = (cx, cz, rot); break
        if not done: bad.append(b["id"] + " " + b["name"]); continue
        moved.append(math.dist(done[:2], (b["x"], b["z"]))); b["x"], b["z"], b["rotY"] = round(done[0], 2), round(done[1], 2), round(done[2], 4)
    return bad, moved
def main():
    dj = J("district_roads.json"); roads = dj["roads"]; city = J("city.json")["items"]; st = J("city_streets.json"); iro = J("ironport_architecture_plan.json")["towers"]
    lots, drives, rep = [], [], {}
    def base(box):
        s = Site(*box); inb = lambda x, z: box[0] - 60 < x < box[2] + 60 and box[1] - 60 < z < box[3] + 60
        for r in roads: s.road(r["xz"], r["half"] + WALK)
        for r in st:
            if any(inb(*p[:2]) for p in r["p"]): s.road([p[:2] for p in r["p"]], 8.5)
        for b in city:
            x, z = b.get("bx", b["x"]), b.get("bz", b["z"])
            if inb(x, z): s.mark(x, z, b["w"] + 6, b["d"] + 6, b["rotY"])
        for b in iro:
            if inb(b["x"], b["z"]): s.mark(b["x"], b["z"], b["w"] + 10, b["d"] + 10, b["rotY"])
        return s
    by = {r["name"]: r for r in roads}
    # ---------- civic ----------
    names = ["Riverwalk Drive", "Civic Boulevard", "Crown Avenue", "Monument Street", "Beach Street", "Amphitheatre Way", "Gallery Row", "Museum Street", "Canal Street", "Opera Place", "Marina Street"]
    cul = J("cultural_architecture_plan.json"); s = base((4900, -2650, 7000, 1000))
    # the river side of Riverwalk Drive: which way its left normal points
    rd = by["Riverwalk Drive"]["xz"]; k = min(range(1, len(rd) - 1), key=lambda i: math.dist(rd[i], (5176, 0))); tx, tz = rd[k + 1][0] - rd[k - 1][0], rd[k + 1][1] - rd[k - 1][1]; side = -1 if (-tz * -1) < 0 else 1
    bad, mv = place(s, cul["buildings"], roads, names, lots, drives, False, ("waterfront_timber_pier", "boathouse_marina_club", "ferry_terminal_arch"), ("Riverwalk Drive", side))
    # public parking for the promenade, the beach and the shell: whole lots at the free frontages, so a visitor can arrive by car
    pub = 0
    for (r, p, tx, tz, nx, nz, sd) in frontage([by[n] for n in ("Civic Boulevard", "Beach Street", "Amphitheatre Way", "Gallery Row", "Canal Street", "Marina Street")], 90):
        rot = math.atan2(-nx, -nz); w, d = 58.0, 36.0; q = r["half"] + WALK + 5 + d / 2; x, z = p[0] + nx * q, p[1] + nz * q
        if pub < 12 and s.ok(x, z, w + 6, d + 6, rot, fall=4.0):
            s.mark(x, z, w + 8, d + 8, rot); lots.append([round(x, 1), round(z, 1), w, d, round(rot, 4)]); drives.append({"kind": "drive", "driveway": True, "half": 3.0, "xz": [[round(p[0], 1), round(p[1], 1)], [round(x - nx * (d / 2 - 2), 1), round(z - nz * (d / 2 - 2), 1)]]}); pub += 1
    rep["civic"] = (len(cul["buildings"]) - len(bad), bad, round(float(np.median(mv))), pub)
    # ---------- harbor ----------
    names = ["Harbor Boulevard", "Breakwater Road", "Wharf Road", "Terminal Road", "Cooper Street", "Depot Road", "Customs Road", "Chandler Street", "Rope Walk"]
    ind = J("industrial_architecture_plan.json"); s = base((6700, -4000, 8300, -1600)); hb = [b for b in ind["buildings"] if b["district"] == "harbor"]
    bad, mv = place(s, hb, roads, names, lots, drives, True)
    rep["harbor"] = (len(hb) - len(bad), bad, round(float(np.median(mv))))
    # every building's distance to its course
    for c, bs in (("civic_riverfront_circuit", cul["buildings"]), ("harbor_district_circuit", hb)):
        P = np.array([p[:2] for p in next(q for q in dj["courses"] if q["id"] == c)["xz"]])
        for b in bs: b["circuitDist"] = int(np.hypot(P[:, 0] - b["x"], P[:, 1] - b["z"]).min())
    # ---------- Belle Isle: the park's real lots, as the rectangle each covers, and its service drives ----------
    isle = J("../../../../games/apex/tools/data/belle_isle.json"); iso = {tuple(p) for c in dj["courses"] if c["id"].startswith("belle") for p in map(lambda q: (round(q[0]), round(q[1])), c["xz"])}
    s = Site(-6300, 9050, -1600, 10700); s.occ[:] = False
    for r in roads: s.road(r["xz"], r["half"] + 1.5)
    n = 0
    for q in isle["parking"]:
        P = np.array(q); e = np.roll(P, -1, 0) - P; k = int(np.hypot(e[:, 0], e[:, 1]).argmax()); a = math.atan2(-e[k, 1], e[k, 0]); c, sn = math.cos(a), math.sin(a)
        u, v = P[:, 0] * c - P[:, 1] * sn, P[:, 0] * sn + P[:, 1] * c; w, d = np.ptp(u), np.ptp(v); mu, mv_ = (u.max() + u.min()) / 2, (v.max() + v.min()) / 2
        x, z = mu * c + mv_ * sn, -mu * sn + mv_ * c
        while d > 6 and w > 6 and not s.ok(x, z, w, d, a): w -= 2; d -= 2 * d / max(w, d)
        if w >= 12 and d >= 6 and w * d > 110: lots.append([round(float(x), 1), round(float(z), 1), round(float(w), 1), round(float(d), 1), round(a, 4)]); s.mark(x, z, w, d, a); n += 1
    m = 0
    for r in isle["roads"]:
        if r["cls"] != "service": continue
        L = sum(math.dist(a, b) for a, b in zip(r["pts"], r["pts"][1:]))
        if L > 45 and sum((round(p[0]), round(p[1])) in iso for p in r["pts"]) < 2: drives.append({"kind": "drive", "driveway": True, "half": 2.6, "xz": [[round(v, 1) for v in p] for p in r["pts"]]}); m += 1
    rep["isle"] = (n, "lots", m, "service drives")
    json.dump(cul, open(os.path.join(R, "cultural_architecture_plan.json"), "w", encoding="utf8"), ensure_ascii=False, indent=INDENT["cul"]); json.dump(ind, open(os.path.join(R, "industrial_architecture_plan.json"), "w", encoding="utf8"), ensure_ascii=False, indent=INDENT["ind"])
    json.dump({"lots": lots, "drives": drives}, open(os.path.join(R, "district_sites.json"), "w"), separators=(",", ":"))
    for k, v in rep.items(): print(k, v)
    print(len(lots), "lots", len(drives), "drives")
def ind_of(f):
    t = open(os.path.join(R, f), encoding="utf8").read(200); return (len(t.split("\n")[1]) - len(t.split("\n")[1].lstrip())) if "\n" in t else None
INDENT = {"cul": ind_of("cultural_architecture_plan.json"), "ind": ind_of("industrial_architecture_plan.json")}
if __name__ == "__main__": main()

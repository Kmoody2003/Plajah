"""
Working street districts for the temporary street courses (docs/apex-elohim/street-districts.md).

A street course is not a road of its own: it is a lap plotted along streets that exist for another reason and are open to traffic the rest of the year.
So this lays the STREETS first (where people arrive, park, deliver and work), and only then plots each lap along them:
  Civic Riverfront   a grid parallel to the shore: Riverwalk Drive (the promenade), Civic Boulevard (the spine), Crown Avenue (the hill), named cross streets,
                     tied into downtown at Rosa Parks Boulevard, the Riverfront Drive stub, the west-side avenue's corner and Promenade Terrace
  Harbor District    Harbor Boulevard (the truck trunk), Wharf Road (the quay), Terminal Road, Cooper Street, Depot Road behind the works (the trucks' way
                     round while the course is closed) and the Terminal Flyover into the yards
  Belle Isle         the island's own roads (tools/data/belle_isle.json, from OpenStreetMap), true scale, with the MacArthur Bridge and Strait Boulevard to Lumina
Writes region/district_roads.json {roads: ScenicRoad[], courses: [{id, name, radius, xz: [x, z, y][], start, corners, streets}]}
    python tools/plan_street_districts.py
"""
import json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import design_scenic_roads as D
R = D.R
ISLE_Y = 4.2

def S(name, half, cp, **k):
    return {"name": name, "surface": "paved", "half": half, "speed": k.pop("speed", 50), "minR": k.pop("minR", 26.0), "grade": k.pop("grade", 0.07), "bank": k.pop("bank", 0.0), "cut": k.pop("cut", 5.0), "cp": cp, **k}

CIVIC = [
    S("Civic Boulevard", 8.0, [(5722, 230), (5640, 212), (5565, 130), (5540, 50), (5546, -60), (5562, -200), (5598, -390), (5680, -580), (5770, -672), (5930, -745), (6000, -870), (6070, -960),
                               (6160, -1030), (6236, -1110), (6262, -1250), (6284, -1420), (6300, -1600), (6338, -1770), (6405, -1890), (6500, -2010), (6640, -2130), (6790, -2215), (6900, -2235)], minR=45.0, grade=0.05, cut=9.0),
    S("Riverwalk Drive", 7.0, [(6830, -2228), (6800, -2330), (6745, -2420), (6660, -2440), (6560, -2360), (6449, -2257), (6345, -2158), (6240, -2058), (6135, -1950), (6052, -1865), (5992, -1775), (5950, -1680), (5918, -1585), (5872, -1460), (5800, -1290), (5742, -1165),
                               (5690, -1060), (5622, -935), (5540, -815), (5445, -700), (5340, -590), (5262, -485), (5206, -370), (5184, -250), (5180, -120), (5176, 0), (5180, 110), (5188, 240), (5192, 380), (5196, 500), (5225, 590), (5300, 636), (5400, 652)], minR=40.0, grade=0.05, startOn="Civic Boulevard"),
    S("Crown Avenue", 7.0, [(5962, -36), (5905, -75), (5850, -150), (5845, -260), (5890, -400), (5985, -540), (6100, -670), (6200, -770), (6290, -852), (6370, -960), (6410, -1080), (6432, -1300), (6440, -1540), (6480, -1740), (6560, -1900), (6630, -2010), (6655, -2140)], minR=45.0, grade=0.07, cut=8.0, endOn="Civic Boulevard"),
    S("Monument Street", 7.0, [(5177, 55), (5360, 55), (5540, 55)], startOn="Riverwalk Drive", endOn="Civic Boulevard"),
    S("Beach Street", 5.5, [(5182, -200), (5370, -200), (5562, -200), (5700, -205), (5847, -210)], startOn="Riverwalk Drive", endOn="Crown Avenue"),
    S("Amphitheatre Way", 7.0, [(5352, -602), (5520, -592), (5680, -580), (5840, -572), (6012, -570)], startOn="Riverwalk Drive", endOn="Crown Avenue"),
    S("Gallery Row", 5.5, [(5682, -1046), (5760, -1012), (5880, -950), (6010, -885)], startOn="Riverwalk Drive", endOn="Civic Boulevard"),
    S("Museum Street", 7.0, [(6236, -1112), (6320, -1092), (6410, -1072)], startOn="Civic Boulevard", endOn="Crown Avenue", grade=0.09),
    S("Canal Street", 5.5, [(5940, -1652), (6060, -1648), (6190, -1640), (6304, -1630), (6450, -1605), (6640, -1530), (6820, -1446)], startOn="Riverwalk Drive", grade=0.1, cut=1.0),
    S("Opera Place", 7.0, [(6170, -1986), (6290, -1935), (6410, -1898)], startOn="Riverwalk Drive", endOn="Civic Boulevard"),
    S("Marina Street", 5.5, [(6449, -2257), (6540, -2170), (6605, -2102)], startOn="Riverwalk Drive", endOn="Civic Boulevard"),
]
HARBOR = [
    S("Harbor Boulevard", 8.0, [(6900, -2235), (7010, -2208), (7130, -2193), (7204, -2190), (7271, -2257), (7355, -2373), (7414, -2443), (7468, -2497), (7579, -2639), (7708, -2811), (7821, -2935), (7915, -3029)], minR=30.0, grade=0.05),
    S("Breakwater Road", 7.5, [(7915, -3029), (7936, -3112), (7889, -3217), (7808, -3352), (7717, -3508), (7620, -3648), (7560, -3730)], minR=30.0, startOn="Harbor Boulevard"),
    S("Wharf Road", 7.5, [(7560, -3730), (7500, -3742), (7462, -3690), (7500, -3600), (7560, -3510), (7640, -3400), (7685, -3290), (7705, -3190), (7716, -3104), (7687, -3034), (7623, -2947), (7541, -2849), (7463, -2750), (7385, -2677), (7296, -2680), (7202, -2720)], minR=24.0, startOn="Breakwater Road"),
    S("Terminal Road", 7.5, [(7202, -2720), (7148, -2774), (7140, -2858), (7195, -2965), (7170, -3035), (7090, -3010), (6995, -2900), (6950, -2850), (6890, -2776), (6890, -2705), (6949, -2661)], minR=24.0, startOn="Wharf Road"),
    S("Cooper Street", 7.5, [(6949, -2661), (7016, -2648), (7041, -2604), (7051, -2510), (7070, -2379), (7096, -2271), (7134, -2193)], minR=24.0, startOn="Terminal Road", endOn="Harbor Boulevard"),
    # the trucks' own way round: behind the works, clear of the course on every race day
    S("Depot Road", 6.5, [(7134, -2193), (7225, -2095), (7330, -2130), (7450, -2310), (7600, -2440), (7740, -2560), (7830, -2700), (7985, -2880), (8035, -3040), (8000, -3220), (7900, -3400), (7800, -3560), (7700, -3720), (7630, -3775), (7565, -3735)], minR=30.0, startOn="Harbor Boulevard", endOn="Breakwater Road"),
    S("Customs Road", 6.5, [(6920, -1649), (6950, -1790), (7040, -1980), (7100, -2100), (7131, -2193)], endOn="Harbor Boulevard", grade=0.075),
    S("Chandler Street", 6.5, [(7385, -2677), (7440, -2590), (7500, -2538)], startOn="Wharf Road", endOn="Harbor Boulevard"),
    S("Rope Walk", 6.5, [(7541, -2849), (7600, -2790), (7665, -2754)], startOn="Wharf Road", endOn="Harbor Boulevard"),
    # over the closed course on race day: from Depot Road across Harbor Boulevard down into the container yard
    S("Terminal Flyover", 5.0, [(7905, -2780), (7870, -2850), (7805, -2920), (7730, -2998), (7690, -3036)], startOn="Depot Road", endOn="Wharf Road", over=["Harbor Boulevard"], grade=0.085),
]
STRAIT = [
    S("Strait Boulevard", 7.5, [(-4050, 6990), (-4010, 7300), (-4000, 7650), (-4060, 7980), (-4180, 8260), (-4300, 8520), (-4600, 8690), (-4950, 8760), (-5300, 8770), (-5480, 8740), (-5610, 8780)], minR=70.0, startOn="Southgate Street", grade=0.05, cut=8.0, speed=80, bank=0.03),
    S("MacArthur Bridge", 8.0, [(-5610, 8780), (-5522, 9131), (-5440, 9470), (-5359, 9808)], minR=200.0, startOn="Strait Boulevard", grade=0.045, arch=7.0, speed=60),
]

# ---------- Belle Isle ----------
LAP_ROADS = {"Sunset Drive", "Casino Way", "Central Avenue", "Central Way", "Loiter Way", "Picnic Way", "Strand Drive", "Fountain Drive", "Riverbank Road", "Lakeside Drive"}
def isle_graph(d):
    G, pos = {}, {}
    for r in d["roads"]:
        nm = r["name"] or r["cls"]
        if nm == "East Grand Boulevard" and r["id"] != 8760835: continue
        for a, b, p, q in zip(r["nodes"], r["nodes"][1:], r["pts"], r["pts"][1:]):
            pos[a], pos[b] = p, q; L = math.dist(p, q)
            G.setdefault(a, []).append((b, L)); G.setdefault(b, []).append((a, L))
    return G, pos
def isle_path(G, pos, way):
    import heapq
    near = lambda q: min(pos, key=lambda k: math.dist(pos[k], q)); ids = [near(q) for q in way]; out = []
    for a, b in zip(ids, ids[1:] + ids[:1]):
        dist, prev, h = {a: 0}, {}, [(0, a)]
        while h:
            c, u = heapq.heappop(h)
            if u == b: break
            if c > dist[u]: continue
            for v, l in G[u]:
                if c + l < dist.get(v, 1e18): dist[v] = c + l; prev[v] = u; heapq.heappush(h, (c + l, v))
        p = [b]
        while p[-1] != a: p.append(prev[p[-1]])
        out += p[::-1][:-1]
    return [[*pos[k], ISLE_Y] for k in out], sum(math.dist(pos[a], pos[b]) for a, b in zip(out, out[1:] + out[:1]))
def isle_roads(d, lap_nodes_xy):
    """the OSM ways, chained end to end by name into whole streets; the dual one-way slivers (splits round a crossing, under 60 m) are left out"""
    lap = {(round(x, 1), round(z, 1)) for x, z in lap_nodes_xy}
    by = {}
    for r in d["roads"]:
        if r["cls"] == "service" or (r["name"] == "East Grand Boulevard"): continue
        on = sum((round(p[0], 1), round(p[1], 1)) in lap for p in r["pts"]) >= 2
        nm = r["name"] or ("Fountain Link" if on else "Riverbank Link")
        if nm == "Central Way": nm = "Central Avenue"
        by.setdefault((nm, ), []).append((r["nodes"], r["pts"], on))
    out = []
    for (nm,), ws in by.items():
        chains = []; seen = set()
        ws = [w for w in ws if not (tuple(sorted((w[0][0], w[0][-1]))) in seen or seen.add(tuple(sorted((w[0][0], w[0][-1])))))]   # one of each split pair
        pool = [([*n], [list(p) for p in q], on) for n, q, on in ws]
        while pool:
            n, q, on = pool.pop(0); grew = True
            while grew and n[0] != n[-1]:
                grew = False
                for i, (m, k, o) in enumerate(pool):
                    if m[0] == m[-1]: continue
                    if m[0] == n[-1]: n, q = n + m[1:], q + k[1:]
                    elif m[-1] == n[-1]: n, q = n + m[::-1][1:], q + k[::-1][1:]
                    elif m[-1] == n[0]: n, q = m[:-1] + n, k[:-1] + q
                    elif m[0] == n[0]: n, q = m[::-1][:-1] + n, k[::-1][:-1] + q
                    else: continue
                    on = on or o; pool.pop(i); grew = True; break
            chains.append((q, on))
        for j, (q, on) in enumerate(chains):
            L = sum(math.dist(a, b) for a, b in zip(q, q[1:]))
            if L < 30 and not on: continue
            # every ~8 m along the surveyed line, so the ribbon follows it
            pts = [q[0]]
            for a, b in zip(q, q[1:]):
                k = max(1, int(math.dist(a, b) / 8)); pts += [[a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k] for t in range(1, k + 1)]
            out.append({"name": nm if j == 0 else f"{nm} {j + 1}", "surface": "paved", "half": 6.5 if (on or nm in LAP_ROADS) else 5.0, "speed": 40,
                        "xz": [[round(p[0], 2), round(p[1], 2)] for p in pts], "y": [ISLE_Y] * len(pts), "bank": [0] * len(pts)})
    return out

# ---------- laps ----------
def part(r, a, b):
    P, Y = r["xz"], r["y"]
    def par(q):
        best = (1e18, 0)
        for i in range(len(P) - 1):
            ax, az = P[i]; ex, ez = P[i + 1][0] - ax, P[i + 1][1] - az; L2 = ex * ex + ez * ez or 1
            t = max(0, min(1, ((q[0] - ax) * ex + (q[1] - az) * ez) / L2)); best = min(best, ((ax + ex * t - q[0]) ** 2 + (az + ez * t - q[1]) ** 2, i + t))
        return best[1]
    at = lambda u: (lambda i, t: [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t, Y[i] + (Y[i + 1] - Y[i]) * t])(min(len(P) - 2, int(u)), u - min(len(P) - 2, int(u)))
    u, v = par(a), par(b); mid = [[*P[i], Y[i]] for i in range(len(P)) if min(u, v) < i < max(u, v)]
    return [at(u)] + (mid if u <= v else mid[::-1]) + [at(v)]
def cross(A, B):
    """where two streets meet (the nearest pair of points on their lines)"""
    a, b = np.array(A["xz"]), np.array(B["xz"]); d = np.hypot(a[:, None, 0] - b[None, :, 0], a[:, None, 1] - b[None, :, 1]); i, j = np.unravel_index(d.argmin(), d.shape); return tuple((a[i] + b[j]) / 2)
def lap(by, streets):
    n = len(streets); X = [cross(by[streets[i - 1]], by[streets[i]]) for i in range(n)]; out = []
    for i, s in enumerate(streets): out += part(by[s], X[i], X[(i + 1) % n])
    return out, X
LAPS = [
    # down the promenade over both harbour bridges, left through the parklands, back up the boulevard, a climb to Crown Avenue and the drop down Museum Street
    ("civic_riverfront_circuit", "Civic Riverfront Street Circuit", 17, ["Riverwalk Drive", "Monument Street", "Civic Boulevard", "Amphitheatre Way", "Crown Avenue", "Museum Street", "Civic Boulevard", "Opera Place"], (5970, -1730),
     ["Promenade Turn", "Monument Corner", "Boulevard Left", "Amphitheatre Right", "Crown Left", "Museum Drop", "Boulevard Right", "Opera Corner"]),
    # the same promenade, Monument and boulevard; it cuts back to the river down Amphitheatre Way instead of climbing the hill
    ("riverwalk_arts_short_course", "Riverwalk Arts Short Course", 17, ["Riverwalk Drive", "Monument Street", "Civic Boulevard", "Amphitheatre Way"], (5186, -270),
     ["Bandshell Corner", "Monument Corner", "Boulevard Left", "Amphitheatre Drop"]),
    ("harbor_district_circuit", "Harbor District Street Circuit", 17, ["Harbor Boulevard", "Breakwater Road", "Wharf Road", "Terminal Road", "Cooper Street"], (7520, -2563), []),
]
ISLE = [(-5532, 10056), (-5443, 10074), (-5368, 10186), (-5131, 10160)]
ISLE_END = [(-4749, 10584), (-5477, 10508), (-5504, 10505), (-5490, 10358), (-5603, 10309), (-5707, 10384), (-5695, 10457), (-6019, 10372), (-5781, 10080)]

def main():
    rows = lambda f: json.load(open(os.path.join(R, f)))["roads"]
    lum = rows("lumina_roads.json")
    d = json.load(open(os.path.join(HERE, "data", "belle_isle.json"), encoding="utf8"))
    G, pos = isle_graph(d)
    # turn 3: the park's service link from Central Avenue down to Loiter Way (the race widened it)
    long_, L1 = isle_path(G, pos, ISLE + [(-4668, 10085), (-4632, 10290), (-4803, 10383)] + ISLE_END)
    short_, L2 = isle_path(G, pos, ISLE + [(-4898, 10387), (-4803, 10383)] + ISLE_END)
    isle = isle_roads(d, [p[:2] for p in long_ + short_])
    for r in d["roads"]:                                                                        # the service links the lap uses are streets too
        if r["cls"] != "service": continue
        q = {(round(p[0], 1), round(p[1], 1)) for p in long_}
        if sum((round(p[0], 1), round(p[1], 1)) in q for p in r["pts"]) >= 2:
            pts = [r["pts"][0]]
            for a, b in zip(r["pts"], r["pts"][1:]):
                k = max(1, int(math.dist(a, b) / 8)); pts += [[a[0] + (b[0] - a[0]) * t / k, a[1] + (b[1] - a[1]) * t / k] for t in range(1, k + 1)]
            isle.append({"name": "Handball Way", "surface": "paved", "half": 6.5, "speed": 40, "xz": [[round(v, 2) for v in p] for p in pts], "y": [ISLE_Y] * len(pts), "bank": [0] * len(pts)})
    out = []
    out += D.main(STRAIT[:1], "district_roads.json", known=lum, plot=False)
    out += D.main(STRAIT[1:], "district_roads.json", known=out, plot=False)
    out += D.main(CIVIC + HARBOR, "district_roads.json", plot=False)
    by = {r["name"]: r for r in out}
    courses = []
    for id_, name, rad, streets, start, corners in LAPS:
        P, X = lap(by, streets)
        courses.append({"id": id_, "name": name, "radius": rad, "xz": [[round(v, 2) for v in p] for p in P], "start": start, "streets": list(dict.fromkeys(streets)),
                        "corners": [[c, round(float(x[0])), round(float(x[1]))] for c, x in zip(corners, X)]})
    T = [["Sunset Turn", -5500, 10046], ["Casino Kink", -5380, 10176], ["Central Avenue", -4668, 10085], ["Loiter Right", -4632, 10290], ["Picnic Left", -4803, 10383], ["Strand Right", -4749, 10584],
         ["Casino Right", -5495, 10507], ["Fountain Left", -5480, 10362], ["Scott Fountain", -5640, 10320], ["Carousel", -5700, 10400], ["Strand Return", -5695, 10457], ["West Tip", -6019, 10372], ["Sunset Right", -6030, 10290], ["Sunset Kink", -5781, 10080]]
    courses.append({"id": "belle_isle_street_circuit", "name": "Belle Isle Street Circuit", "radius": 16, "xz": long_, "start": (-5660, 10056), "streets": ["Sunset Drive", "Casino Way", "Central Avenue", "Handball Way", "Loiter Way", "Picnic Way", "Strand Drive", "Fountain Drive"], "corners": T})
    courses.append({"id": "belle_isle_heritage_course", "name": "Belle Isle Heritage Course", "radius": 16, "xz": short_, "start": (-5660, 10056), "streets": ["Sunset Drive", "Casino Way", "Central Avenue", "Picnic Way", "Loiter Way", "Strand Drive", "Fountain Drive"],
                    "corners": [t for t in T if t[0] not in ("Central Avenue", "Loiter Right")] + [["Picnic Right", -5131, 10160], ["Loiter Left", -4898, 10387]]})
    for r in out:
        if r["name"] not in ("Strait Boulevard", "MacArthur Bridge", "Terminal Flyover"): r["civic"] = "street"
    for r in isle: r["civic"] = "park"
    rnd = lambda r: {**r, "xz": [[round(a, 2) for a in p] for p in r["xz"]]}
    json.dump({"roads": [rnd(r) for r in out + isle], "courses": courses}, open(os.path.join(R, "district_roads.json"), "w"), separators=(",", ":"))
    print(len(out), "streets,", len(isle), "island roads; Belle Isle laps", round(L1), round(L2), "(real: 3798, 3379)")
    # every metre of every lap must lie on a street
    allr = out + isle; seg = np.array([[*a, *b] for r in allr for a, b in zip(r["xz"], r["xz"][1:])])
    for c in courses:
        P = c["xz"]; on = tot = 0
        for a, b in zip(P, P[1:] + P[:1]):
            n = max(1, int(math.dist(a[:2], b[:2]) / 5))
            for k in range(n):
                x, z = a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n
                ex, ez = seg[:, 2] - seg[:, 0], seg[:, 3] - seg[:, 1]; t = np.clip(((x - seg[:, 0]) * ex + (z - seg[:, 1]) * ez) / np.maximum(1e-9, ex * ex + ez * ez), 0, 1)
                on += np.hypot(seg[:, 0] + ex * t - x, seg[:, 1] + ez * t - z).min() < 1.0; tot += 1
        L = sum(math.dist(a[:2], b[:2]) for a, b in zip(P, P[1:] + P[:1])); ys = [p[2] for p in P]
        print(f"{c['id']}: {L:.0f} m, on streets {100 * on / tot:.1f}%, climb {max(ys) - min(ys):.1f} m")
if __name__ == "__main__": main()

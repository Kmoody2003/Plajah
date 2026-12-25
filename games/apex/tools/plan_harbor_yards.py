"""The harbor's working yards: the ground behind the street-front plants that nothing used. For each, the largest near-level rectangle clear of every road, building,
lot and drive, and a gate road to it from the nearest street through a gap between the lots. Adds `yards` [{kind, x, z, w, d, rot, gate: [u, v]}] and the gate roads
(drives named 'yard') to region/district_sites.json. Run after plan_district_sites.py; can be run again."""
import json, math, os, sys, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"); J = lambda f: json.load(open(os.path.join(R, f), encoding="utf8"))
hm = J("height2.json"); H = np.fromfile(os.path.join(R, "height2.u16"), "<u2").reshape(hm["h"], hm["w"]) * ((hm["max"] - hm["min"]) / 65535) + hm["min"]
S = J("district_sites.json"); S["drives"] = [d for d in S["drives"] if d.get("name") != "yard"]; roads = J("district_roads.json")["roads"]; plan = J("industrial_architecture_plan.json")["buildings"]; cs = J("city_streets.json")
C = 2.0; x0, z0, x1, z1 = 6800, -3300, 8000, -2050; n = (int((z1 - z0) / C), int((x1 - x0) / C)); P = lambda q: [int(round((q[0] - x0) / C * 16)), int(round((q[1] - z0) / C * 16))]
zz, xx = np.mgrid[0:n[0], 0:n[1]]; g = cv2.remap(H.astype(np.float32), ((xx * C + x0 - hm["ox"]) / 6 + hm["w"] / 2).astype(np.float32), ((zz * C + z0 - hm["oz"]) / 6 + hm["h"] / 2).astype(np.float32), cv2.INTER_LINEAR)
occ = np.zeros(n, np.uint8)
def line(im, xz, half): cv2.polylines(im, [np.array([P(q) for q in xz], np.int32)], False, 255, max(1, int(round(2 * half / C))), 8, 4)
def corners(x, z, w, d, r): c, s = math.cos(r), math.sin(r); return [(x + u * w / 2 * c + v * d / 2 * s, z - u * w / 2 * s + v * d / 2 * c) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
def box(im, *a): cv2.fillPoly(im, [np.array([P(q) for q in corners(*a)], np.int32)], 255, 8, 4)
for l in S["lots"]: box(occ, l[0], l[1], l[2] + 3, l[3] + 3, l[4])
for b in plan: box(occ, b["x"], b["z"], b["w"] + 6, b["d"] + 6, b["rotY"])
streets = [r for r in roads if any(x0 < q[0] < x1 and z0 < q[1] < z1 for q in r["xz"])]; gate_occ = None
drv = np.zeros(n, np.uint8); [line(drv, d["xz"], d["half"] + 1) for d in S["drives"]]
hard = occ | drv | ((g < 2.2) * 255).astype(np.uint8)
for r in roads: line(occ, r["xz"], r["half"] + 9)
for r in cs: line(occ, r["p"], 12)
occ |= drv | ((g < 2.6) * 255).astype(np.uint8); S["yards"] = []
def best(cx, cz, rad, wmax, dmax, fall):
    top = None
    for rot in np.arange(0, math.pi, math.pi / 24):
        for x in np.arange(cx - rad, cx + rad + 1, 12):
            for z in np.arange(cz - rad, cz + rad + 1, 12):
                for w in range(60, wmax + 1, 20):
                    for d in range(50, dmax + 1, 14):
                        if top and w * d <= top[0]: continue
                        c, s = math.cos(rot), math.sin(rot); U, V = np.meshgrid(np.linspace(-w / 2, w / 2, w // 5 + 1), np.linspace(-d / 2, d / 2, d // 5 + 1)); i = ((z - U * s + V * c - z0) / C).astype(int); j = ((x + U * c + V * s - x0) / C).astype(int)
                        if i.min() < 0 or j.min() < 0 or i.max() >= n[0] or j.max() >= n[1] or occ[i, j].any(): break
                        q = g[i, j]
                        if np.ptp(q) > fall: break
                        top = (w * d, float(x), float(z), w, d, float(rot), float(np.ptp(q)))
    return top
for kind, cx, cz, rad in (("containers", 7215, -2490, 70), ("quay", 7400, -2930, 110), ("breakbulk", 7060, -2560 + 0, 1)) [:2]:
    t = best(cx, cz, rad, 260, 190, 7.0); print(kind, t)
    if not t: continue
    _, x, z, w, d, rot, _ = t; c, s = math.cos(rot), math.sin(rot); L = lambda u, v: (x + u * c + v * s, z - u * s + v * c); opt = []
    for side in range(4):                                                      # the gate: a straight road from a street, square enough to it, through a gap
        for t2 in np.linspace(-0.4, 0.4, 17):
            u, v = [(t2 * w, d / 2), (t2 * w, -d / 2), (w / 2, t2 * d), (-w / 2, t2 * d)][side]; a = np.array(L(u, v))
            for r in streets:
                if r["name"] == "Terminal Flyover": continue
                for k in range(2, len(r["xz"]) - 2, 2):
                    q = np.array(r["xz"][k][:2]); e = q - a; l = np.hypot(*e)
                    if l > 170 or l < 8: continue
                    tn = np.array(r["xz"][k + 2][:2]) - np.array(r["xz"][k - 2][:2]); sq = abs(np.cross(e / l, tn / np.hypot(*tn)))
                    if sq < 0.8 or np.dot(e, a - np.array((x, z))) < 0: continue
                    im = [(a + e * f) for f in np.linspace(0, 1, int(l / 2) + 2)]; o2 = np.array([-e[1], e[0]]) / l
                    if any(hard[int((p[1] + o2[1] * m - z0) / C), int((p[0] + o2[0] * m - x0) / C)] for p in im for m in (-5.5, 0, 5.5)): continue
                    opt.append((l + 60 * (1 - sq), [round(float(v2), 1) for v2 in q], [round(float(v2), 1) for v2 in a], u, v, r["name"]))
    if not opt: print("  no gate"); continue
    o = min(opt); print("  gate on", o[5], round(o[0])); S["yards"].append({"kind": kind, "x": round(x, 1), "z": round(z, 1), "w": w, "d": d, "rot": round(rot, 4), "gate": [round(o[3], 1), round(o[4], 1)]})
    S["drives"].append({"kind": "drive", "name": "yard", "driveway": True, "half": 4.2, "xz": [o[1], [round((o[1][i] + o[2][i]) / 2, 1) for i in (0, 1)], o[2]]}); box(occ, x, z, w + 8, d + 8, rot)
# every car park has a way in: one no drive touches gets the shortest dry straight drive to a road; one too far from any road goes
def pts(xz): xz = [np.array(q[:2], float) for q in xz]; return np.concatenate([p + (q - p) * np.linspace(0, 1, max(2, int(np.hypot(*(q - p)) / 2)))[:, None] for p, q in zip(xz, xz[1:])])
S["drives"] = [d for d in S["drives"] if d.get("name") != "lot link"]; RP = np.concatenate([pts(r["xz"]) for r in roads]); DP = np.concatenate([pts(d["xz"]) for d in S["drives"]]); keep = []; GH = lambda x, z: H[int((z - hm["oz"]) / 6 + hm["h"] / 2), int((x - hm["ox"]) / 6 + hm["w"] / 2)]
for l in S["lots"]:
    x, z, w, d, rot = l; c, s = math.cos(rot), math.sin(rot); u = (DP[:, 0] - x) * c - (DP[:, 1] - z) * s; v = (DP[:, 0] - x) * s + (DP[:, 1] - z) * c
    if np.hypot(np.maximum(0, abs(u) - w / 2), np.maximum(0, abs(v) - d / 2)).min() < 3: keep.append(l); continue
    dist = np.hypot(RP[:, 0] - x, RP[:, 1] - z); ok = False
    for k in np.argsort(dist)[:400:8]:
        if dist[k] > 210: break
        if min(GH(x + (RP[k, 0] - x) * t, z + (RP[k, 1] - z) * t) for t in np.linspace(0, 1, 30)) > 1.4: S["drives"].append({"kind": "drive", "name": "lot link", "driveway": True, "half": 3.0, "xz": [[round(float(RP[k, 0]), 1), round(float(RP[k, 1]), 1)], [round(float((RP[k, 0] + x) / 2), 1), round(float((RP[k, 1] + z) / 2), 1)], [x, z]]}); ok = True; break
    print("lot", round(x), round(z), "linked %d m" % dist[k] if ok else "removed"); ok and keep.append(l)
S["lots"] = keep
json.dump(S, open(os.path.join(R, "district_sites.json"), "w"), separators=(",", ":")); print(len(S["yards"]), "yards")
if len(sys.argv) > 1:
    im = np.stack([255 - occ // 3] * 3, -1).copy(); [cv2.polylines(im, [np.array([P(q) for q in corners(y["x"], y["z"], y["w"], y["d"], y["rot"])], np.int32)], True, (0, 0, 255), 2, 8, 4) for y in S["yards"]]; [cv2.polylines(im, [np.array([P(q) for q in d["xz"]], np.int32)], False, (255, 0, 0), 4, 8, 4) for d in S["drives"] if d.get("name") == "yard"]; cv2.imwrite(sys.argv[1], im)

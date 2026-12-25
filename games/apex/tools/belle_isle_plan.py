"""
Belle Isle for the map: the real island park's shoreline, lakes, canals, roads and landmarks, taken from OpenStreetMap and turned into game coordinates.

Source: OpenStreetMap contributors, ODbL (an Overpass extract, --osm FILE). True scale (1 m = 1 m); the island's long axis is turned 15.5 degrees so it lies
east-west in the strait south of Lumina. Writes tools/data/belle_isle.json, which grow_strait.py (the land) and plan_street_districts.py (the roads) read.
    python games/apex/tools/belle_isle_plan.py --osm extract.json
"""
import json, math, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "data", "belle_isle.json")
LAT0, LON0 = 42.3405, -82.9815
KX, KZ = 111320 * math.cos(math.radians(LAT0)), 111080
PHI = math.radians(15.5)
CX, CZ = -3900.0, 9920.0                                     # where the island's middle stands in the game
MID = (203.0, -210.0)                                        # the middle of the island in local metres


def place(lat, lon):
    x, z = (lon - LON0) * KX - MID[0], -(lat - LAT0) * KZ - MID[1]
    return [round(CX + x * math.cos(PHI) - z * math.sin(PHI), 2), round(CZ + x * math.sin(PHI) + z * math.cos(PHI), 2)]


def inside(P, x, z):
    r = False
    for (a, b), (c, e) in zip(P, P[1:] + P[:1]):
        if (b > z) != (e > z) and x < (c - a) * (z - b) / (e - b) + a: r = not r
    return r


def rings(ms):
    ms = [list(m) for m in ms]; out = []
    while ms:
        r = ms.pop(); go = True
        while r[0] != r[-1] and go:
            go = False
            for i, m in enumerate(ms):
                if m[0] == r[-1]: r += m[1:]
                elif m[-1] == r[-1]: r += m[::-1][1:]
                elif m[-1] == r[0]: r = m[:-1] + r
                elif m[0] == r[0]: r = m[::-1][:-1] + r
                else: continue
                ms.pop(i); go = True; break
        out.append(r)
    return out


def main():
    E = json.load(open(sys.argv[sys.argv.index("--osm") + 1], encoding="utf8"))["elements"]
    P = lambda e: [place(g["lat"], g["lon"]) for g in e["geometry"] if g]
    mid = place(42.3400, -82.9850)
    shore = None; water = []
    for e in E:
        t = e.get("tags", {})
        if e["type"] == "relation" and t.get("natural") == "water":
            for role in ("inner", "outer"):
                for r in rings([[(g["lat"], g["lon"]) for g in m["geometry"]] for m in e["members"] if m.get("geometry") and m["role"] == role]):
                    q = [place(*p) for p in r]
                    if role == "inner" and len(q) > 200 and inside(q, *mid): shore = q
                    if role == "outer" and t.get("water") in ("lake", "canal") or (role == "outer" and e["id"] == 9177263): water.append({"name": t.get("name") or t.get("water"), "pts": q})
    assert shore, "no island ring"
    on = lambda q: sum(inside(shore, *p) for p in q) > 0.6 * len(q)
    roads, marks, lots, woods, courts, beach = [], [], [], [], [], []
    bridge = None
    for e in E:
        if e["type"] != "way" or len(e.get("geometry", [])) < 2: continue
        t = e.get("tags", {}); q = P(e); hw = t.get("highway"); name = t.get("name")
        if t.get("natural") == "water" and on(q): water.append({"name": name or "pond", "pts": q}); continue
        if not on(q) and not (name == "East Grand Boulevard" and hw): continue
        if hw in ("unclassified", "tertiary", "residential", "secondary", "primary", "tertiary_link", "secondary_link"): roads.append({"id": e["id"], "name": name, "cls": hw, "oneway": t.get("oneway"), "bridge": t.get("bridge") == "yes", "nodes": e.get("nodes"), "pts": q})
        elif hw == "service": roads.append({"id": e["id"], "name": name, "cls": "service", "nodes": e.get("nodes"), "pts": q, "bridge": False})
        elif "building" in t:
            xs, zs = [p[0] for p in q], [p[1] for p in q]
            a, best = 0, None                                # smallest box round the footprint: centre, sides, heading
            for k in range(0, 90, 3):
                a = math.radians(k); u = [p[0] * math.cos(a) - p[1] * math.sin(a) for p in q]; v = [p[0] * math.sin(a) + p[1] * math.cos(a) for p in q]
                w, d = max(u) - min(u), max(v) - min(v)
                if best is None or w * d < best[0]:
                    um, vm = (max(u) + min(u)) / 2, (max(v) + min(v)) / 2
                    best = (w * d, um * math.cos(a) + vm * math.sin(a), -um * math.sin(a) + vm * math.cos(a), w, d, a)
            marks.append({"name": name, "kind": t.get("building"), "x": round(best[1], 1), "z": round(best[2], 1), "w": round(best[3], 1), "d": round(best[4], 1), "rotY": round(best[5], 4)})
        elif t.get("amenity") == "parking": lots.append(q)
        elif t.get("amenity") == "fountain": marks.append({"name": name or "fountain", "kind": "fountain", "x": round(sum(p[0] for p in q) / len(q), 1), "z": round(sum(p[1] for p in q) / len(q), 1), "w": round(max(p[0] for p in q) - min(p[0] for p in q), 1), "d": 0, "rotY": 0})
        elif t.get("natural") == "wood": woods.append(q)
        elif t.get("leisure") in ("pitch", "track", "golf_course", "playground"): courts.append({"kind": t["leisure"], "sport": t.get("sport"), "pts": q})
        elif t.get("natural") in ("beach", "sand"): beach.append(q)
    out = {"source": "OpenStreetMap contributors, ODbL", "shore": shore, "water": water, "roads": roads, "buildings": marks, "parking": lots, "woods": woods, "courts": courts, "beach": beach}
    json.dump(out, open(OUT, "w"), separators=(",", ":"))
    X = [p[0] for p in shore]; Z = [p[1] for p in shore]
    print("shore", len(shore), "x", min(X), max(X), "z", min(Z), max(Z), "| water", [w["name"] for w in water], "| roads", len(roads), "buildings", len(marks), "lots", len(lots), "woods", len(woods), "courts", len(courts), "beach", len(beach))


if __name__ == "__main__": main()

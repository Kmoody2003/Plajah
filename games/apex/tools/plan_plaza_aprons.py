"""How far each cultural building's paving may run before a street's footway: writes `apron` [front, side, back] into cultural_architecture_plan.json.
Run after plan_street_districts.py and whenever the plan's buildings move."""
import json, math, os
R = os.path.join(os.path.dirname(__file__), "../../../public/games/apex/region/")
WALK = 4.2
roads = [(r["half"] + WALK, r["xz"]) for r in json.load(open(R + "district_roads.json"))["roads"]]
P = json.load(open(R + "cultural_architecture_plan.json")); L = P if isinstance(P, list) else next(v for v in P.values() if isinstance(v, list)); cut = 0
for e in L:
    c, s = math.cos(e["rotY"]), math.sin(e["rotY"]); near = []
    for reach, xz in roads:
        for x, z in xz:
            dx, dz = x - e["x"], z - e["z"]
            if abs(dx) < 110 and abs(dz) < 110: near.append((dx * c - dz * s, dx * s + dz * c, reach))
    def ok(f, side, b): return all(math.hypot(max(0, abs(u) - e["w"] / 2 - side), max(0, v - e["d"] / 2 - f, -v - e["d"] / 2 - b)) >= r for u, v, r in near)
    f, side, b = 0.4, 0.4, 0.4
    if ok(f, side, b):                      # grow each edge in turn to its full reach or to the footway
        for _ in range(40):
            if f < 8.9 and ok(min(8.9, f + 0.5), side, b): f = min(8.9, f + 0.5)
            if side < 5.5 and ok(f, min(5.5, side + 0.5), b): side = min(5.5, side + 0.5)
            if b < 4.1 and ok(f, side, min(4.1, b + 0.5)): b = min(4.1, b + 0.5)
    else: print("too close", e["id"], e["name"])
    e["apron"] = [round(f, 1), round(side, 1), round(b, 1)]; cut += (f, side, b) != (8.9, 5.5, 4.1)
json.dump(P, open(R + "cultural_architecture_plan.json", "w"), ensure_ascii=False, indent=2); print(len(L), "buildings,", cut, "aprons trimmed")

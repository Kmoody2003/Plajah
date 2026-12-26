"""
Lumina's roads (the new lakefront city south of Halcyon, tools/grow_south.py), designed by tools/design_scenic_roads.py:
    python games/apex/tools/design_scenic_roads.py --lumina        -> region/lumina_roads.json (built in game by src/lumina/)

The Lumina Bay Bridge itself is not here (src/lumina/bridge.ts builds both its decks); Bayfront Drive and Corniche Lumen start on its landing
benches (grow_south.py PAD_N / PAD_S, both 30 m), the full 22 m width of the two decks side by side.
Order matters: a road can only join (startOn / endOn) or cross a road listed before it.
"""

BRIDGE_N = (-7250, 5130)
BRIDGE_S = (-6350, 7440)

ROADS = [
    # the north landing along Halcyon Point, down the cliff road to the Bayfront beach promenade and into the CBD (6 lanes)
    {"name": "Bayfront Drive", "surface": "paved", "half": 11.0, "speed": 70, "minR": 60.0, "grade": 0.06, "bank": 0.03, "cut": 8.0,
     "cp": [BRIDGE_N, (-7150, 5066), (-6950, 5040), (-6700, 5090), (-6450, 5190), (-6100, 5265), (-5700, 5340), (-5300, 5470), (-4980, 5600), (-4700, 5650)]},
    # the city's link to the rest of the map: from the East Terminal Access Road, round the airport's east end and across the farmland
    {"name": "Lumina Parkway", "surface": "paved", "half": 9.0, "speed": 100, "minR": 180.0, "grade": 0.05, "bank": 0.05, "cut": 10.0, "endOn": "Bayfront Drive",
     "cp": [(-1900, 4214), (-1930, 4480), (-2120, 4800), (-2650, 5110), (-3300, 5360), (-3900, 5510), (-4400, 5590), (-4705, 5652)]},
    # the waterfront boulevard along the seawall at the head of the bay (the downtown's front)
    {"name": "Lumina Esplanade", "surface": "paved", "half": 9.0, "speed": 60, "minR": 80.0, "grade": 0.05, "bank": 0.02, "cut": 6.0, "startOn": "Bayfront Drive",
     "cp": [(-4720, 5650), (-4785, 5880), (-4780, 6180), (-4770, 6450), (-4820, 6700), (-4950, 6930), (-5150, 7090), (-5280, 7150)]},
    # round Port Lumen's basin and up the south headland's cliff bench to the bridge's south landing (Monaco's harbour road)
    {"name": "Corniche Lumen", "surface": "paved", "half": 7.5, "speed": 60, "minR": 45.0, "grade": 0.075, "bank": 0.05, "cut": 14.0, "startOn": "Lumina Esplanade",
     "cp": [(-5280, 7150), (-5250, 7300), (-5330, 7460), (-5550, 7480), (-5800, 7450), (-6050, 7455), BRIDGE_S]},
    # the downtown grid: three avenues north-south from the parkway, five streets east from the esplanade
    {"name": "Lantern Avenue", "surface": "paved", "half": 8.0, "speed": 50, "minR": 40.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Parkway",
     "cp": [(-4450, 5598), (-4450, 6000), (-4450, 6500), (-4450, 6990)]},
    {"name": "Jade Avenue", "surface": "paved", "half": 8.0, "speed": 50, "minR": 40.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Parkway",
     "cp": [(-4050, 5545), (-4050, 6000), (-4050, 6500), (-4050, 6990)]},
    {"name": "Skyline Avenue", "surface": "paved", "half": 8.0, "speed": 50, "minR": 40.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Parkway",
     "cp": [(-3650, 5450), (-3650, 6000), (-3650, 6500), (-3650, 6990)]},
    {"name": "Harbour Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4785, 5820), (-4300, 5820), (-3800, 5820), (-3380, 5820)]},
    {"name": "Pearl Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4782, 6130), (-4300, 6130), (-3800, 6130), (-3380, 6130)]},
    {"name": "Lumen Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4776, 6430), (-4300, 6430), (-3800, 6430), (-3380, 6430)]},
    {"name": "Orchid Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4800, 6710), (-4300, 6710), (-3800, 6710), (-3380, 6710)]},
    {"name": "Southgate Street", "surface": "paved", "half": 6.5, "speed": 50, "minR": 30.0, "grade": 0.05, "bank": 0.0, "cut": 4.0, "startOn": "Lumina Esplanade",
     "cp": [(-4990, 6990), (-4450, 6995), (-4050, 6995), (-3650, 6995), (-3380, 6995)]},
    # ---- 2026-12-25: the city filled in. Eastgate ties the five streets' ends together (they stopped in a field) and is the edge of the towers;
    # a mid-block street in every 400 m block gives each building a front, a side and a service entrance
    *[{"name": n, "surface": "paved", "half": h, "speed": 40, "minR": 30.0, "grade": 0.085 if n in ("Halcyon Point Road", "Corniche Lookout") else 0.05, "bank": 0.0, "cut": 4.0, "startOn": a, **({"endOn": b} if b else {}), "cp": cp} for n, h, a, b, cp in [
        ("Eastgate Avenue", 7.0, "Lumina Parkway", None, [(-3380, 5388), (-3380, 5820), (-3380, 6430), (-3380, 6995)]),
        ("Opal Row", 5.0, "Harbour Street", "Southgate Street", [(-4250, 5820), (-4250, 6130), (-4250, 6430), (-4250, 6710), (-4250, 6995)]),
        ("Coral Row", 5.0, "Harbour Street", "Southgate Street", [(-3850, 5820), (-3850, 6130), (-3850, 6430), (-3850, 6710), (-3850, 6995)]),
        ("Iris Row", 5.0, "Harbour Street", "Southgate Street", [(-3515, 5820), (-3515, 6130), (-3515, 6430), (-3515, 6710), (-3515, 6995)]),
        ("Jasmine Row", 5.0, "Harbour Street", "Orchid Street", [(-4615, 5820), (-4615, 6130), (-4615, 6430), (-4615, 6706)]),
        # the Garden Quarter, east of Eastgate: mixed-use streets of four to seven storeys
        ("Magnolia Avenue", 6.0, "Lumina Parkway", None, [(-3060, 5270), (-3060, 5560), (-3060, 5820), (-3060, 6130)]),
        ("Harbour Street East", 5.5, "Eastgate Avenue", "Magnolia Avenue", [(-3380, 5820), (-3220, 5820), (-3060, 5820)]),
        ("Pearl Street East", 5.5, "Eastgate Avenue", "Magnolia Avenue", [(-3380, 6130), (-3220, 6130), (-3060, 6130)]),
        ("Linden Street", 5.0, "Eastgate Avenue", "Magnolia Avenue", [(-3380, 5610), (-3220, 5600), (-3060, 5590)]),
        ("Juniper Avenue", 5.5, "Southgate Street", None, [(-3380, 6995), (-3220, 6995), (-3080, 6985), (-3040, 6900), (-3060, 6780), (-3150, 6715), (-3260, 6710), (-3375, 6710)]),
        # south of Southgate, on the level ground under Vista Alta: the market streets
        ("Market Street", 5.5, "Skyline Avenue", None, [(-3650, 6990), (-3650, 7140), (-3655, 7280), (-3720, 7345), (-3850, 7350), (-3990, 7350)]),
        ("Lantern Street", 5.5, "Southgate Street", "Strait Boulevard", [(-4450, 6995), (-4450, 7080), (-4400, 7135), (-4250, 7145), (-4030, 7145)]),
        # Bayfront's own streets, behind the beach road
        ("Palm Street", 5.0, "Bayfront Drive", "Bayfront Drive", [(-6560, 5143), (-6500, 5050), (-6350, 5010), (-6000, 5080), (-5650, 5160), (-5350, 5260), (-5240, 5400), (-5215, 5505)]),
        ("Coconut Lane", 4.5, "Palm Street", "Bayfront Drive", [(-6000, 5080), (-6015, 5180), (-6030, 5278)]),
        ("Hibiscus Lane", 4.5, "Palm Street", "Bayfront Drive", [(-5650, 5160), (-5665, 5250), (-5680, 5344)]),
        # the last way off before the bridge: right out of the bridge-bound side, round the viewpoint on Halcyon Point and back to a junction where the
        # carriageways have come together again, so nobody turns round on the ramps
        ("Halcyon Point Road", 4.5, "Bayfront Drive", "Bayfront Drive", [(-7130, 5058), (-7165, 4975), (-7130, 4890), (-7040, 4870), (-6965, 4930), (-6945, 5038)]),
        # the same at the south end: the last exit is a lookout over the bridge and the bay, and its way out is past the median
        ("Corniche Lookout", 4.5, "Corniche Lumen", "Corniche Lumen", [(-6245, 7446), (-6240, 7400), (-6200, 7362), (-6145, 7362), (-6112, 7400), (-6108, 7453)]),
    ]],
]
import json, os
# up the hills: the lines tools/plan_lumina_hills.py found on the terrain (corniche streets with hairpins, 8.5-10 %)
for _n, _r in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "lumina_hills.json"))).items():
    ROADS.append({"name": _n, "surface": "paved", "half": _r["half"], "speed": 40, "minR": 14.0, "grade": 0.115, "bank": 0.02, "cut": 7.0, "cp": [tuple(p) for p in _r["cp"]],
                  **{k: _r[k] for k in ("startOn", "endOn") if _r[k]}})

def after(roads):
    """The bridge's south approach: the Corniche carries the bridge's full 22 m (three lanes, a median, three lanes) to the lookout's way out, then narrows to
    its own 15 m over 72 m; and a turning circle where Cap Lumen Road ends. Pavement laid with the streets (patch: no lines or name of its own)."""
    import math
    by = {r["name"]: r for r in roads}; c = by["Corniche Lumen"]; out = []
    P, Y = c["xz"][::-1], c["y"][::-1]; s = [0.0]
    for a, b in zip(P, P[1:]): s.append(s[-1] + math.dist(a, b))
    def piece(a, b, half, n):
        k = [i for i in range(len(P)) if a - 0.01 <= s[i] <= b + 4.01]
        out.append({"name": f"Corniche Approach {n}", "surface": "paved", "half": round(half, 2), "speed": 40, "patch": True, "xz": [P[i] for i in k], "y": [round(Y[i] - 0.012, 3) for i in k], "bank": [0.0] * len(k)})
    piece(0, 262, 11.0, 1)
    for j in range(6): piece(262 + j * 12, 262 + (j + 1) * 12, 11.0 - 3.5 * (j + 0.5) / 6, j + 2)
    e = by["Cap Lumen Road"]; (x0, z0), (x1, z1) = e["xz"][-4], e["xz"][-1]; l = math.dist((x0, z0), (x1, z1)); cx, cz = x1 + (x1 - x0) / l * 7, z1 + (z1 - z0) / l * 7
    out.append({"name": "Cap Lumen Circle", "surface": "paved", "half": 5.5, "speed": 20, "patch": True, "xz": [[round(cx + math.cos(i * math.pi / 12) * 5, 2), round(cz + math.sin(i * math.pi / 12) * 5, 2)] for i in range(25)], "y": [round(e["y"][-1] - 0.012, 3)] * 25, "bank": [0.0] * 25})
    return out

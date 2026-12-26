"""
Lumina as a city (2026-12-25): every building on a lot of its own along a street (tools/plan_lumina_roads.py), its front to the footway, its cars behind or beside it.
  Marina Centre     the grid west of Eastgate: towers, tallest round Lumina Tower, hotels on the Esplanade; an alley through the middle of each block serves
                    the car courts and loading behind the buildings; Lantern Square is the block left open
  Old Lantern       Harbour and Pearl Streets round Lantern Avenue: the six- to nine-storey stone town the towers grew around
  Garden Quarter    east of Eastgate: terraces with shops under flats, a lane behind them
  Juniper           houses with drives; Market Street: shops with their own car parks
  Bayfront          slim apartment towers with balconies behind the beach road, villas on the lanes
  Port Lumen, Vista Alta, Monte Serena, Mont Lumen, Cap Lumen      up the hills: apartment houses on terraces low down, villas higher, a hotel at the summit
Each building also gets a lighting design by one of twelve (invented) studios, no two neighbours the same: what is lit, from where, in which colour.
Writes region/lumina_city.json {towers, lots [x,z,w,d,rot], drives, pads [x,z,w,d,rot,y], trees [x,z], alleys}.
    python tools/plan_lumina_city.py [out.png]
"""
import json, math, os, random, sys, time
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import plan_district_sites as DS
from plan_district_sites import Site, J, R, gnd
WALK = 4.2; rnd = random.Random(20261225)
OLD = lambda x, z: x < -4270 and 5700 < z < 6420 and x > -4760                             # Old Lantern
HERO = (-4085, 6285)

# ---------------------------------------------------------------- what is built where
T_STYLES = {                                                                                # style: (plans, crowns, walls, glass, accents, floors)
    "cn_twisting_supertall": (52, 78), "cn_lattice_megatall": (56, 84), "cn_stepped_tech_campus": (16, 34), "sg_biophilic_sky_garden": (24, 48), "sg_skybridge_twin": (28, 46),
    "ldn_tapered_shard": (44, 72), "ldn_diagrid_gherkin": (30, 44), "ldn_structural_exoskeleton": (26, 48), "nyc_diagrid_tech": (28, 50), "nyc_slender_pencil": (46, 74),
    "nyc_cantilever_mixed": (24, 44), "nyc_supertall_taper": (50, 78), "nyc_midtown_curtain": (22, 42), "eu_haussmann_modern": (8, 14), "eu_art_deco_cathedral": (18, 32),
}
def tower_params():
    """the choices each style really uses, read off the ones Ironport's council persisted, so every tower is a valid design"""
    by = {}
    for t in J("ironport_architecture_plan.json")["towers"]:
        if t["style"] in T_STYLES: by.setdefault(t["style"], []).append(t["recipe"]["params"])
    return by
LIB = tower_params()
MODERN = [s for s in T_STYLES if s in LIB]
GLASS = ["glass_blue", "glass_cerulean", "glass_emerald", "glass_teal", "glass_warm", "glass_silver", "glass_obsidian"]
last = []
def pick(opts, keep=4):
    c = [o for o in opts if o not in last[-keep:]] or opts; o = rnd.choice(c); last.append(o); return o
def tower(w, d, h, styles=None):
    s = pick([q for q in (styles or MODERN) if q in LIB]); p = dict(rnd.choice(LIB[s])); fh = rnd.choice([3.7, 3.9, 4.1, 4.2]); lo, hi = T_STYLES[s]
    p.update(width=round(min(78, max(14, w)), 1), depth=round(min(68, max(14, d)), 1), floors=int(max(8, min(92, h / fh))), floorH=fh, glass=rnd.choice(GLASS), gargoyles=False, flyingButtresses=False, includeSubterranean=False,
             podiumFloors=rnd.choice([1, 2, 2, 3, 4]), spireH=min(p.get("spireH", 0) or 0, h * .16))
    return {"family": "tower", "seed": rnd.randrange(1, 99999), "params": p}, s, p["crown"], p["floors"], p["floors"] * fh
def low(w, d, floors, wall, **k):
    p = {"wall": wall, "width": round(w, 1), "depth": round(d, 1), "floors": floors, "floorH": k.pop("floorH", 3.3), "groundH": k.pop("groundH", 4.4), **k}
    return {"family": "building", "seed": rnd.randrange(1, 99999), "params": p}, "low_" + wall, p.get("roof", "flat"), floors, p["groundH"] + (floors - 1) * p["floorH"]
STONE = ["limestone", "stucco", "stucco", "brick_buff", "limestone"]
def old_town(w, d):
    return low(w, d, rnd.choice([5, 6, 6, 7, 8]), pick(STONE, 1), trim="limestone", window=rnd.choice(["tall", "tall", "paired"]), winW=rnd.choice([.42, .5]), winH=.68, bay=rnd.choice([2.8, 3.2, 3.6]), base="storefront", awning=rnd.choice(["navy", "red", "green", "tan", "charcoal"]),
               cornice=rnd.choice(["classic", "bracketed"]), balconies=rnd.choice(["bays", "continuous", "none"]), roof=rnd.choice(["mansard", "mansard", "flat"]), corner=rnd.choice(["square", "chamfer", "round"]), groundH=5.0, floorH=3.5)
def terrace(w, d):
    return low(w, d, rnd.choice([3, 4, 4, 5]), pick(["brick_red", "brick_buff", "stucco", "brick_brown", "limestone"], 2), window=rnd.choice(["single", "paired", "tall"]), sash=rnd.choice(["white", "dark"]), base=rnd.choice(["storefront", "storefront", "plinth"]), awning=rnd.choice(["none", "green", "stripe_green", "navy", "tan"]),
               cornice=rnd.choice(["simple", "classic", "bracketed"]), balconies=rnd.choice(["none", "none", "bays"]), roof=rnd.choice(["flat", "flat", "mansard", "gable"]))
def flats(w, d, floors):
    return low(w, d, floors, pick(["stucco", "concrete", "stucco", "metal_panel", "limestone"], 1), window=rnd.choice(["triple", "ribbon", "paired"]), winW=.8, winH=.7, sash=rnd.choice(["alu", "dark", "white"]), base="lobby", cornice="none", balconies=rnd.choice(["continuous", "continuous", "bays"]), roof="flat", corner=rnd.choice(["square", "round", "chamfer"]))
def riviera(w, d, floors):
    return low(w, d, floors, "stucco" if rnd.random() < .8 else "limestone", trim="limestone", window=rnd.choice(["tall", "paired", "tall"]), winW=.46, winH=.7, sash="white", base=rnd.choice(["storefront", "plinth", "lobby"]), awning=rnd.choice(["stripe_green", "tan", "none"]), cornice=rnd.choice(["classic", "bracketed", "simple"]),
               balconies=rnd.choice(["continuous", "bays", "bays"]), roof=rnd.choice(["flat", "mansard", "gable"]), corner=rnd.choice(["square", "round"]))
def villa(w, d):
    m = rnd.random() < .4
    return low(w, d, rnd.choice([1, 2, 2]) if m else 2, "concrete" if m else rnd.choice(["stucco", "stucco", "limestone"]), window="ribbon" if m else rnd.choice(["tall", "paired"]), winW=.85 if m else .45, winH=.75, sash="dark" if m else "white", base="lobby" if m else "plinth", cornice="none" if m else "simple",
               balconies="continuous" if m else rnd.choice(["none", "bays"]), roof="flat" if m else rnd.choice(["gable", "gable_front"]), groundH=3.6)
def shop(w, d): return low(w, d, rnd.choice([1, 2, 2, 3]), pick(["brick_red", "stucco", "metal_panel", "brick_brown", "concrete"], 2), window=rnd.choice(["triple", "ribbon", "paired"]), winW=.7, base="storefront", shopBays=rnd.choice([1, 2, 3]), awning=rnd.choice(["green", "red", "navy", "charcoal", "tan"]), cornice="simple", roof="flat", groundH=5.0)

# ---------------------------------------------------------------- lighting: twelve studios, each with its own idea of what a building is at night
STUDIOS = [  # (studio, principle, colours it works in, kinds of building it lights)
    ("Halden & Roe", 0, [((255, 196, 120), (255, 224, 178)), ((255, 214, 160), (255, 180, 96))], "t"),                      # crown lantern: only the top glows, the shaft stays dark
    ("Atelier Sorrel", 1, [((255, 190, 116), (255, 206, 150)), ((255, 212, 164), (244, 236, 220))], "tsl"),                 # uplights on every setback graze the stone above
    ("Ndiaye Lichtwerk", 2, [((255, 176, 98), (255, 206, 148)), ((255, 200, 140), (255, 232, 200))], "tsl"),                # the base: warm pools and a glowing colonnade, nothing above but the eaves
    ("Kestrel Lighting", 3, [((190, 220, 255), (232, 242, 255)), ((255, 224, 180), (255, 240, 220))], "t"),                 # vertical fins grazed from below
    ("Studio Ostrava", 4, [((236, 244, 255), (200, 224, 255)), ((255, 236, 206), (255, 214, 160))], "tm"),                  # contour lines at every fourth floor
    ("Mori-Adeyemi", 5, [((64, 180, 255), (255, 92, 190)), ((80, 255, 210), (90, 120, 255)), ((255, 150, 60), (255, 60, 110))], "t"),        # a slow field of small points: the media facade
    ("Vantage Noir", 6, [((255, 186, 110), (255, 150, 70)), ((255, 206, 150), (255, 176, 100))], "tm"),                     # a dark body split by one glowing atrium
    ("Brightwater", 7, [((255, 204, 144), (255, 222, 180)), ((255, 188, 120), (255, 210, 160))], "msl"),                    # soft light under each balcony
    ("Fern & Filament", 8, [((196, 232, 150), (255, 206, 140)), ((160, 226, 170), (255, 220, 170))], "tmsl"),               # gardens lit, the building in their glow
    ("Lineage", 9, [((255, 244, 226), (255, 70, 60)), ((120, 226, 255), (255, 70, 60))], "t"),                              # one thin line up each corner to a red marker
    ("Penumbra", 10, [((255, 170, 120), (160, 130, 255)), ((120, 170, 255), (190, 220, 255))], "t"),                        # light behind the edges: a silhouette
    ("Selene Works", 11, [((176, 204, 255), (206, 222, 255)), ((196, 214, 246), (255, 226, 190))], "tsl"),                  # one distant cool flood, like the moon
    ("Casa Aurelio", 12, [((255, 120, 80), (120, 70, 200)), ((255, 170, 90), (230, 80, 120)), ((60, 170, 190), (40, 80, 190))], "tm"),      # a dusk gradient washed from ground to roof
]
def light(b, kind, placed):
    near = [q for q in placed if math.dist((q["x"], q["z"]), (b["x"], b["z"])) < (150 if kind == "t" else 60)]; used = {q["light"]["p"] for q in near[-14:]}
    c = [s for s in STUDIOS if kind in s[3]]; free = [s for s in c if s[1] not in used] or c; s = rnd.choice(free); a, bb = rnd.choice(s[2]); j = lambda q: [max(0, min(255, round(v + rnd.uniform(-10, 10)))) for v in q]
    return {"studio": s[0], "p": s[1], "a": j(a), "b": j(bb), "sp": round(rnd.uniform(.8, 1.35), 2), "ph": round(rnd.random(), 3), "k": round(rnd.uniform(.75, 1.2) * {"t": 1, "m": .9, "s": .75, "l": .6}[kind], 2)}

# ---------------------------------------------------------------- lots along the streets
towers, lots, drives, pads, trees, paves = [], [], [], [], [], []
PAVED = {"PD-MARINA", "PD-MARKET"}                                                     # stone from the footway to the walls; elsewhere it is gardens
class Line:
    def __init__(s, r):
        P = np.array(r["xz"], float)[:, :2]; s.r, s.name, s.half, s.P, s.Y = r, r["name"], r["half"], P, np.array(r["y"]); s.s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; s.len = s.s[-1]
    def at(s, q): return np.array([np.interp(q, s.s, s.P[:, 0]), np.interp(q, s.s, s.P[:, 1])]), float(np.interp(q, s.s, s.Y))
    def frame(s, q, sd):
        a, b = s.at(max(0, q - 7))[0], s.at(min(s.len, q + 7))[0]; t = (b - a) / max(1e-6, np.hypot(*(b - a))); p, y = s.at(q); return p, y, t, np.array([-t[1], t[0]]) * sd
def drive(P, half=2.8, w=True): drives.append({"kind": "drive", "driveway": w, "half": half, "xz": [[round(float(v), 1) for v in p] for p in P]})
def put(site, L, q, sd, make, w, d, set_, zone, kind, park, name, alley=None, hill=False, gap=3.0, cut=(5.5, 7.5)):
    """one lot: the building at the footway behind its setback; `park`: 'rear' (a car court behind, off the alley or a drive beside), 'side' (bays beside), 'house' (a drive and two cars), None"""
    p, y, t, n = L.frame(q, sd); rot = math.atan2(-n[0], -n[1]); u = np.array([math.cos(rot), -math.sin(rot)]); face = L.half + WALK + set_
    pw, pd = {"rear": (max(w * .92, 17.0), 17.0), "side": (13.0, 11.5), "house": (6.4, 11.0), None: (0, 0)}[park]
    side = pw + 2.4 if park in ("side", "house") else (7.4 if park == "rear" and alley is None else 0)
    W = w + side + gap; D = set_ + d + (3 + pd if park == "rear" else 2.0); cx = p + n * (face + d / 2); m = p + n * (L.half + WALK + .6 + D / 2) + u * side / 2
    f = p + n * (L.half + WALK + 3.2 + (D - 3.2) / 2) + u * side / 2                           # tested from 3 m behind the footway: the street's own marks round up to a cell
    if not site.ok(f[0], f[1], W - 1, D - 3.7, rot): return False
    i, j = site.cells(m[0], m[1], W, D, rot); g = site.g[i, j]; Yp = y + .2; up, down = float(g.max() - Yp), float(Yp - g.min())
    if hill:
        if up > cut[1] or down > cut[0]: return False
    elif up > 1.2 or down > 1.2: return False
    site.mark(m[0], m[1], W + 1, D + 1, rot)
    paved = zone in PAVED or (zone == "PD-GARDEN" and kind == "l")
    if paved: q0 = L.half + WALK - .4; c0 = p + n * (q0 + (D + 1) / 2) + u * side / 2; paves.append([round(float(v), 2) for v in (*c0, W + .5, D + 1, rot, Yp)])
    if paved or up > .35 or down > .35: pads.append([round(float(v), 2) for v in (*m, W + 1.5, D + 1.5, rot, Yp)])
    rec, style, crown, fl, h = make
    b = {"kind": "showcase_325" if kind == "t" else "procedural_persisted", "id": f"LUM-{len(towers) + 1:03d}", "slug": f"lum-{len(towers) + 1:03d}", "name": name, "era": "Lumina", "district": zone, "style": style, "crown": crown, "cityIndex": -1,
         "x": round(float(cx[0]), 2), "z": round(float(cx[1]), 2), "rotY": round(rot, 4), "w": rec["params"]["width"], "d": rec["params"]["depth"], "floors": fl, "heightM": round(h, 1), "basementLevels": 0, "caissonDepthM": 0, "subwayLink": False, "circuitDist": 0, "lodBias": 1, "recipe": rec, "y": round(Yp, 2), "front": round(set_, 1)}
    b["light"] = light(b, kind, towers); towers.append(b)
    if park == "rear":
        c = p + n * (face + d + 3 + pd / 2); lots.append([round(float(v), 1) for v in (*c, pw, pd)] + [round(rot, 4)])
        if alley is not None: e = c + n * (pd / 2); drive([c - n * 2, np.array([alley, e[1]]) if abs(n[0]) > .7 else e + n * 4], 2.8, False)
        else: o = w / 2 + 1.2 + 2.8; a = p + u * o; b2 = a + n * (face + d + 3 + pd / 2); drive([a, b2, c + u * (pw / 2 - 1)])
    elif park in ("side", "house"):
        o = w / 2 + 1.6 + pw / 2; c = p + u * o + n * (L.half + WALK + 1.2 + pd / 2)
        if park == "side": lots.append([round(float(v), 1) for v in (*c, pw, pd)] + [round(rot, 4)])
        drive([p + u * o, c + n * (pd / 2 - (6 if park == "side" else 1))], 2.8 if park == "side" else 2.0)
    return True
def march(site, L, zone, spec, sides=(-1, 1), a=0, b=None, **k):
    """pack a street's frontage with lots from one end to the other"""
    n = 0
    for sd in sides:
        q = a + 4; end = min(b or L.len, L.len) - 4
        while q < end:
            s = spec(L, q, sd)
            if s is None: q += 6; continue
            w = s["w"]; adv = w / 2 + 2; done = False
            while not done and adv < w / 2 + 26:                                              # step along until it fits (past a junction, another lot, a bend)
                if q + adv > end: break
                done = put(site, L, q + adv, sd, s["make"], w, s["d"], s["set"], zone, s["kind"], s["park"], s["name"], s.get("alley"), s.get("hill", False), s.get("gap", 3.0))
                if not done: adv += 3
            if done: n += 1; q += adv + w / 2 + s.get("gap", 3.0) + (15.4 if s["park"] == "side" else 8.8 if s["park"] == "house" else 0)
            else: q += 9
    return n
A, B_ = ["Pearl", "Jade", "Lantern", "Harbour", "Coral", "Orchid", "Meridian", "Straits", "Saffron", "Marlin", "Cobalt", "Juniper", "Sable", "Tern", "Aster", "Banyan", "Monsoon", "Halcyon", "Lotus", "Compass"], ["Tower", "House", "Exchange", "Centre", "Gate", "Court", "Place", "Point", "Hall", "Quay"]
names = [f"{x} {y}" for x in A for y in B_]; rnd.shuffle(names); nm = lambda: names[len(towers) % len(names)]
def main():
    t0 = time.time(); lum, dis, trk = J("lumina_roads.json")["roads"], J("district_roads.json")["roads"], J("track_roads.json")["roads"]
    site = Site(-7600, 4580, -2900, 8620); inb = lambda P: any(-7700 < p[0] < -2800 and 4500 < p[1] < 8700 for p in P)
    for r in lum: site.road(r["xz"], r["half"] + (WALK if r["name"] != "Lumina Parkway" else 14))
    for r in dis + trk:
        if inb(r["xz"]): site.road([p[:2] for p in r["xz"]], r["half"] + 9)
    for f in ("scenic_roads", "country_roads", "user_streets", "utility_streets"):
        for r in J(f + ".json")["roads"]:
            if inb(r["xz"]): site.road([p[:2] for p in r["xz"]], r.get("half", 3.6) + 5)
    site.road([(-7250, 5130), (-7330, 5290), (-7385, 5560)], 24); site.road([(-6929, 7005), (-6760, 7230), (-6350, 7440)], 24)      # the bridge's decks
    site.mark(-5525, 7275, 420, 290, 0)                                                      # the yacht basin and its quays
    site.mark(-7095, 4950, 150, 150, 0); site.mark(-6175, 7405, 110, 60, 0)                  # inside the two loops: the viewpoints
    for q in J("landscape.json").get("lots", []): site.mark(q[0], q[1], q[2] + 8, q[3] + 8, q[4])
    by = {r["name"]: Line(r) for r in lum if not r.get("patch")}
    # the alley through each city block: from cross street to cross street, half way between the avenues
    X = [("Lumina Esplanade", None), ("Jasmine Row", -4615), ("Lantern Avenue", -4450), ("Opal Row", -4250), ("Jade Avenue", -4050), ("Coral Row", -3850), ("Skyline Avenue", -3650), ("Iris Row", -3515), ("Eastgate Avenue", -3380)]
    Z = [5820, 6130, 6430, 6710, 6995]; al = {}
    sq = (-4450, -4250, 6430, 6710)                                                          # Lantern Square
    for (na, xa), (nb, xb) in zip(X[1:], X[2:]):
        for z0, z1 in zip(Z, Z[1:]):
            if na == "Lantern Avenue" and z0 == sq[2]: site.mark((xa + xb) / 2, (z0 + z1) / 2, xb - xa - 24, z1 - z0 - 24, 0); continue      # the square stays open on all four sides
            x = (xa + xb) / 2 + (by[na].half - by[nb].half) / 2; al[(na, nb, z0)] = x; site.road([(x, z0), (x, z1)], 3.6); drive([(x, z0), (x, (z0 + z1) / 2), (x, z1)], 3.2)
    def alley(p, n):
        for (na, nb, z0), x in al.items():
            z1 = Z[Z.index(z0) + 1]
            if z0 < p[1] < z1 and (0 < (x - p[0]) * np.sign(n[0]) < 110) and abs(n[0]) > .7: return x
        return None
    # Lantern Square: trees in rows round an open lawn, a pavilion on its north side
    for x in range(sq[0] + 24, sq[1] - 18, 13):
        for z in range(sq[2] + 24, sq[3] - 18, 13):
            if x < sq[0] + 50 or x > sq[1] - 46 or z < sq[2] + 50 or z > sq[3] - 46: trees.append([x, z])
    sy = by["Lantern Avenue"].at(float(by["Lantern Avenue"].s[int(np.abs(by["Lantern Avenue"].P[:, 1] - 6570).argmin())]))[1] + .2; cx, cz = (sq[0] + sq[1]) / 2, (sq[2] + sq[3]) / 2
    pads.append([cx, cz, sq[1] - sq[0] - 26, sq[3] - sq[2] - 26, 0, round(sy, 2)])
    for q in ((cx, cz, 34, 34), (cx, cz - 74, 5, 114), (cx, cz + 74, 5, 114), (cx - 52, cz, 70, 5), (cx + 52, cz, 70, 5)): paves.append([*q, 0, round(sy, 2)])      # its walks and the terrace in the middle
    # Lumina Tower first, on the best corner of the city
    L = by["Jade Avenue"]; q = float(L.s[int(np.abs(L.P[:, 1] - HERO[1]).argmin())]); sd = -1 if L.frame(q, -1)[3][0] < 0 else 1
    rec = {"family": "tower", "seed": 88, "params": {**LIB["cn_twisting_supertall"][0], "width": 58, "depth": 56, "floors": 92, "floorH": 4.5, "podiumFloors": 4, "spireH": 40, "glass": "glass_silver", "includeSubterranean": False}}
    assert put(site, L, q, sd, (rec, "cn_twisting_supertall", rec["params"]["crown"], 92, 414.0), 58, 56, 14, "PD-MARINA", "t", None, "Lumina Tower"); towers[-1]["light"].update(p=5, a=[90, 190, 255], b=[255, 120, 200], studio="Mori-Adeyemi", k=1.15)
    def centre(L, q, sd):
        p, y, t, n = L.frame(q, sd); x, z = p + n * 40; dist = math.dist((x, z), HERO); a = alley(p, n)
        avail = 200 if a is None else abs(a - p[0]) - 3.6 - L.half - WALK - 1.5
        if L.name == "Lumina Esplanade" and n[0] < 0: return None                            # the bay side stays a promenade
        if OLD(x, z): w = rnd.choice([18, 22, 26, 30]); d = 15.0; return dict(w=w, d=d, set=1.5, make=old_town(w, d), kind="s", park="rear" if a is not None and avail > 38 else None, name=nm(), alley=a, gap=rnd.choice([.4, .4, 5.0]))
        r = rnd.random(); esp = L.name == "Lumina Esplanade"
        if not esp and r < .22 + (dist > 700) * .2:                                          # a mid-rise between the towers
            w = rnd.choice([26, 32, 38]); d = min(24.0, avail - 24); return dict(w=w, d=d, set=4, make=rnd.choice([flats, riviera])(w, d, rnd.randint(8, 15)), kind="m", park="rear" if avail > 48 else None, name=nm(), alley=a, gap=7)
        h = 62 + 250 * math.exp(-(dist / 520) ** 2) * rnd.uniform(.55, 1.12) + rnd.uniform(0, 45); w = rnd.uniform(30, 46) + (h > 190) * 8; set_ = rnd.choice([6, 8, 11]) if avail > 70 else 5
        if esp: h = rnd.uniform(78, 150); w = rnd.uniform(38, 60)
        d = min(rnd.uniform(28, 44) + (h > 190) * 6, avail - set_ - 21); 
        if d < 18: return None
        st = [s for s in MODERN if T_STYLES[s][0] * 3.2 < h < T_STYLES[s][1] * 5.2] or MODERN
        return dict(w=round(w, 1), d=round(d, 1), set=set_, make=tower(w, d, h, st), kind="t", park="rear", name=nm(), alley=a, gap=rnd.choice([9, 12, 16]))
    c = {}
    for nme in ("Lumina Esplanade", "Jade Avenue", "Lantern Avenue", "Skyline Avenue", "Eastgate Avenue", "Opal Row", "Coral Row", "Jasmine Row", "Iris Row"):
        c[nme] = march(site, by[nme], "PD-MARINA", centre, sides=(-1, 1) if nme != "Eastgate Avenue" else ((-1,) if by[nme].frame(400, -1)[3][0] < 0 else (1,)))
    def fill(L, q, sd):                                                                      # what the avenues left along the cross streets: smaller fronts
        w = rnd.choice([16, 20, 24]); d = 15.0; o = OLD(*(L.at(q)[0])); return dict(w=w, d=d, set=2.5, make=old_town(w, d) if o or rnd.random() < .4 else flats(w, d, rnd.randint(5, 9)), kind="s", park=None, name=nm(), gap=4)
    for nme in ("Harbour Street", "Pearl Street", "Lumen Street", "Orchid Street", "Southgate Street"): c[nme] = march(site, by[nme], "PD-MARINA", fill)
    def garden(L, q, sd): w = rnd.choice([11, 13, 16, 20]); d = 13.0; return dict(w=w, d=d, set=2.5, make=terrace(w, d), kind="l", park="rear" if rnd.random() < .3 else None, name=nm(), gap=rnd.choice([.3, .3, .3, 6]))
    for nme in ("Magnolia Avenue", "Linden Street", "Harbour Street East", "Pearl Street East", "Eastgate Avenue"): c[nme + " e"] = march(site, by[nme], "PD-GARDEN", garden)
    def house(L, q, sd): w = rnd.choice([12, 14, 16]); d = rnd.choice([10., 11.5]); return dict(w=w, d=d, set=rnd.choice([5, 6.5, 8]), make=villa(w, d), kind="l", park="house", name=nm(), gap=5)
    c["Juniper"] = march(site, by["Juniper Avenue"], "PD-JUNIPER", house)
    def market(L, q, sd): w = rnd.choice([18, 24, 30]); d = 16.0; return dict(w=w, d=d, set=3, make=shop(w, d), kind="l", park=rnd.choice(["side", "rear"]), name=nm(), gap=4)
    for nme in ("Market Street", "Lantern Street"): c[nme] = march(site, by[nme], "PD-MARKET", market)
    def bay(L, q, sd):
        p, y, t, n = L.frame(q, sd)
        if L.name == "Bayfront Drive" and (n[1] > 0 or p[0] < -6640 or p[0] > -5100): return None      # the beach side stays open; the approach to the bridge has no driveways
        if rnd.random() < .55:
            h = rnd.uniform(42, 92); w = rnd.uniform(24, 32); d = 20.0; return dict(w=round(w, 1), d=d, set=8, make=flats(w, d, int(h / 3.3)) if rnd.random() < .6 else tower(w, d, h, ["nyc_slender_pencil", "sg_biophilic_sky_garden", "eu_haussmann_modern", "ldn_structural_exoskeleton"]), kind="m", park="rear", name=nm(), gap=14)
        w = rnd.choice([20, 26]); return dict(w=w, d=14., set=5, make=riviera(w, 14., rnd.randint(4, 7)), kind="s", park="side", name=nm(), gap=8)
    for nme in ("Bayfront Drive", "Palm Street"): c[nme] = march(site, by[nme], "PD-BAYFRONT", bay)
    for nme in ("Coconut Lane", "Hibiscus Lane"): c[nme] = march(site, by[nme], "PD-BAYFRONT", house)
    # the hotel at the top of Mont Lumen, then the hills from the harbour up
    L = by["Mont Lumen Drive"]
    for q in range(int(L.len) - 30, int(L.len) - 420, -8):
        if any(put(site, L, q, sd, riviera(46, 18., 7), 46, 18., 8, "PD-MONTLUMEN", "m", "side", "Hotel Mont Lumen", hill=True) for sd in (-1, 1)): break
    def hill(L, q, sd):
        p, y, t, n = L.frame(q, sd); up = y > 62 or L.name in ("Cap Lumen Road",)
        if L.name == "Corniche Lumen" and p[0] < -6060: return None
        if up or rnd.random() < .25: w = rnd.choice([12, 15, 18]); d = rnd.choice([9., 10.5]); return dict(w=w, d=d, set=rnd.choice([2, 3.5, 5]), make=villa(w, d), kind="l", park="house", name="Villa " + nm().split()[0], gap=rnd.choice([8, 14, 20, 30]), hill=True)
        w = rnd.choice([16, 20, 24, 28]); d = rnd.choice([11., 12.5]); return dict(w=w, d=d, set=2, make=riviera(w, d, rnd.randint(4, 8)), kind="s", park=rnd.choice(["side", "side", None]), name=nm(), gap=rnd.choice([4, 8, 14]), hill=True)
    for nme in ("Corniche Lumen", "Vista Alta Road", "Belvedere Road", "Monte Serena Road", "Mont Lumen Drive", "Cap Lumen Road"): c[nme] = march(site, by[nme], "PD-HILLS", hill)
    # gardens: what the lots left on the hills and in the quarters gets trees, clear of roads and buildings
    k = 0
    for _ in range(9000):
        x, z = rnd.uniform(-7450, -2950), rnd.uniform(4700, 8450); near = min((math.dist((x, z), (b["x"], b["z"])) for b in towers[::1]), default=999) if k % 1 == 0 else 0
        if near < 60 and gnd(x, z) > 3 and site.ok(x, z, 7, 7, 0) and len(trees) < 1500: trees.append([round(x, 1), round(z, 1)]); site.mark(x, z, 6, 6, 0)
    # how far each is from the two race courses (the ones a race passes are built first)
    C = np.vstack([by[n].P for n in ("Lumina Esplanade", "Southgate Street", "Jade Avenue", "Lumen Street", "Skyline Avenue", "Harbour Street", "Pearl Street", "Bayfront Drive", "Corniche Lumen")])
    for b in towers: b["circuitDist"] = round(float(np.hypot(C[:, 0] - b["x"], C[:, 1] - b["z"]).min()), 1)
    out = {"version": 1, "towers": towers, "lots": lots, "drives": drives, "pads": pads, "paves": paves, "trees": trees}; f = os.path.join(R, "lumina_city.json")
    with open(f + ".tmp", "w") as o: json.dump(out, o, separators=(",", ":"))
    for k in range(40):
        try: os.replace(f + ".tmp", f); break
        except OSError: time.sleep(.25)
    from collections import Counter
    print({k: v for k, v in c.items()}); print(len(towers), "buildings", len(lots), "lots", len(drives), "drives", len(pads), "pads", len(trees), "trees", os.path.getsize(f) >> 10, "KB", round(time.time() - t0), "s")
    print(Counter(b["district"] for b in towers)); print(Counter(b["light"]["studio"] for b in towers)); print(Counter(b["style"] for b in towers))
    if len(sys.argv) > 1: draw(sys.argv[1], lum)
def draw(f, lum):
    import cv2
    m = 2.0; x0, x1, z0, z1 = -7560, -2920, 4620, 8560; g = gnd(*np.meshgrid(np.arange(x0, x1, m), np.arange(z0, z1, m))); im = np.dstack([np.where(g < 1.5, 100, np.clip(150 + g * .5, 0, 255))] * 3).astype(np.uint8).copy(); im[g < 1.5] = (120, 90, 50)
    X = lambda p: (int((p[0] - x0) / m), int((p[1] - z0) / m))
    def rect(x, z, w, d, r, c, t=-1):
        co, s = math.cos(r), math.sin(r); q = np.array([X((x + u * co + v * s, z - u * s + v * co)) for u, v in ((-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2))], np.int32); cv2.fillPoly(im, [q], c) if t < 0 else cv2.polylines(im, [q], True, c, t)
    for p in pads: rect(*p[:5], (170, 200, 210))
    for r in lum: cv2.polylines(im, [np.array([X(p) for p in r["xz"]], np.int32)], False, (70, 70, 70), max(2, int(r["half"] * 2 / m)))
    for r in drives: cv2.polylines(im, [np.array([X(p) for p in r["xz"]], np.int32)], False, (110, 110, 110), max(1, int(r["half"] * 2 / m)))
    for l in lots: rect(*l, (125, 125, 125))
    for t in trees: cv2.circle(im, X(t), 2, (60, 140, 60), -1)
    for b in towers: h = min(1, b["heightM"] / 220); rect(b["x"], b["z"], b["w"], b["d"], b["rotY"], (int(60 + 40 * h), int(150 * (1 - h) + 40), int(230 - 60 * h)))
    cv2.imwrite(f, im)
if __name__ == "__main__": main()

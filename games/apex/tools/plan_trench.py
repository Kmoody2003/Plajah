"""
The downtown freeways as Detroit built them: depressed below the street grid in a walled trench, with the ramps climbing to the surface streets and the cross streets
carried over on overpasses.

For every freeway carriageway and ramp in region/city_streets.json:
  - resampled every 6 m; the street grade along it is the ground smoothed over ~60 m
  - freeways run 7.5 m below grade; where a carriageway leaves the city network (an end that joins no other freeway), it climbs back to grade over 350 m
  - a ramp takes the depth of the freeway at an end that meets one, and grade at an end that meets a surface street, graded linearly between (as steep as 7 %)
  - the bed is smoothed along the line
Writes region/trench.json: { lines: [{ c, half, xz, y (bed), depth }] }. build_city_mask.py then cuts the trench out of the street mask (alpha), the game draws the bed,
walls and overpasses (src/trench.ts) and the terrain shader leaves the hole open.
Run before build_city_mask.py:  python games/apex/tools/plan_trench.py
"""
import json, math, os
import numpy as np
from scipy.ndimage import gaussian_filter, uniform_filter1d
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = os.path.join(REPO, "public", "games", "apex", "region")
HALF = {"freeway": 6.25, "ramp": 2.75}
DEPTH, CLIMB, STEP = 7.5, 350.0, 6.0


def main():
    hm = json.load(open(os.path.join(R, "height2.json")))
    hi = np.fromfile(os.path.join(R, "height2.u16"), dtype="<u2").reshape(hm["h"], hm["w"]).astype(np.float32) * (hm["max"] - hm["min"]) / 65535.0 + hm["min"]
    sm = gaussian_filter(hi, 60.0 / hm["mpp"] / 2)
    grade = lambda x, z: float(sm[min(max(int(round((z - hm.get("oz", 0)) / hm["mpp"] + hm["h"] / 2)), 0), hm["h"] - 1), min(max(int(round((x - hm.get("ox", 0)) / hm["mpp"] + hm["w"] / 2)), 0), hm["w"] - 1)])
    src = os.path.join(R, "city_streets.before_subdiv.json")
    streets = json.load(open(src if os.path.exists(src) else os.path.join(R, "city_streets.json")))
    lines = []

    def arclen(xz):
        return np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(xz, axis=0).T))])

    for s in streets:
        if s["c"] not in HALF: continue
        p = np.array(s["p"], float)
        out = [p[0]]
        for a, b in zip(p[:-1], p[1:]):
            L = float(np.hypot(*(b - a))); n = max(1, int(round(L / STEP)))
            for k in range(1, n + 1): out.append(a + (b - a) * k / n)
        lines.append({"c": s["c"], "xz": np.array(out)})
    # the regional freeway (region.json) runs from the downtown interchange west through the city grid to the Halcyon Gateway. Through the city it is depressed
    # like the downtown system (Detroit's Lodge and Ford): 7.5 m down in its walled trench, every cross street carried over it. It comes up to grade before the
    # river, where it curves off its line onto the Halcyon Gateway's approach (riverBridges.ts routeOverBridges), and wherever it would leave the street mask (which
    # holds the cut) or cross 400 m of open country. Each climb is 200 m (3.75 %). The line runs as one carriageway pair (half 10, the draped freeway's own width).
    rf = np.array(json.load(open(os.path.join(R, "region.json")))["freeway"]["xz"], float)
    city_pts = []
    for s_ in streets:
        if s_["c"] in HALF: continue
        for a, b in zip(s_["p"][:-1], s_["p"][1:]):
            a, b = np.array(a, float), np.array(b, float); n = max(1, int(np.hypot(*(b - a)) // 10))
            city_pts.extend(a + (b - a) * k / n for k in range(n))
        city_pts.append(s_["p"][-1])
    city_pts = np.array(city_pts, float)
    ctree = cKDTree(city_pts)
    mx0, mx1 = city_pts[:, 0].min() - 40 + 30, city_pts[:, 0].max() + 40 - 30      # the street mask's extent (build_city_mask.py), less a margin
    mz0, mz1 = city_pts[:, 1].min() - 40 + 30, city_pts[:, 1].max() + 40 - 30
    raw = lambda x, z: float(hi[min(max(int(round((z - hm.get("oz", 0)) / hm["mpp"] + hm["h"] / 2)), 0), hm["h"] - 1), min(max(int(round((x - hm.get("ox", 0)) / hm["mpp"] + hm["w"] / 2)), 0), hm["w"] - 1)])
    full = [rf[0]]
    for a, b in zip(rf[:-1], rf[1:]):
        L = float(np.hypot(*(b - a))); n = max(1, int(round(L / STEP)))
        for k in range(1, n + 1): full.append(a + (b - a) * k / n)
    full = np.array(full); fs = arclen(full)
    near_city = ctree.query(full)[0] < 100.0
    wet = np.array([raw(x, z) < 2.5 for x, z in full])
    inside = (full[:, 0] > mx0) & (full[:, 0] < mx1) & (full[:, 1] > mz0) & (full[:, 1] < mz1)
    stop = int(np.nonzero(wet)[0][0]) if wet.any() else len(full) - 1                # the line ends at the river: past it the freeway is on the Gateway approach
    # a short break in the grid (a park, the river bank) doesn't bring the freeway up: only 400 m or more of open country does
    open_ = np.zeros(len(full), bool); k = 0
    while k < len(full):
        if near_city[k]: k += 1; continue
        j = k
        while j + 1 < len(full) and not near_city[j + 1]: j += 1
        if fs[j] - fs[k] >= 400.0 or j == len(full) - 1: open_[k:j + 1] = True
        k = j + 1
    need = open_ | (~inside)
    ws = fs[wet]                                                                         # the bridges: at grade 60 m either side of the water
    if len(ws): need |= np.min(np.abs(fs[:, None] - ws[None, :]), axis=1) < 60.0
    need[0] = False                                                                      # the downtown end joins the depressed system at full depth
    need[stop:] = True
    gs = fs[need]
    rdepth = DEPTH * np.clip(np.min(np.abs(fs[:, None] - gs[None, :]), axis=1) / 200.0, 0, 1)
    end = int(np.nonzero(rdepth > 0)[0].max()) + 2
    # one line per sunken stretch (the river bridge between them is the draped road's own), each with a point at grade on either side
    k = 0
    while k < end:
        if rdepth[k] <= 0: k += 1; continue
        j = k
        while j + 1 < end and rdepth[j + 1] > 0: j += 1
        a, b = max(0, k - 1), min(len(full) - 1, j + 1)
        lines.append({"c": "freeway", "xz": full[a:b + 1], "regional": True, "depth": rdepth[a:b + 1], "half": 10.0})
        k = j + 1
    fw_pts = np.concatenate([l["xz"] for l in lines if l["c"] == "freeway"])
    fw_owner = np.concatenate([[i] * len(l["xz"]) for i, l in enumerate(lines) if l["c"] == "freeway"])
    ftree = cKDTree(fw_pts)

    # freeways: full depth, climbing out at ends that join nothing
    for i, l in enumerate(lines):
        if l["c"] != "freeway" or "depth" in l: continue
        s = arclen(l["xz"]); depth = np.full(len(s), DEPTH)
        for end, d_from_end in ((0, s), (-1, s[-1] - s)):
            e = l["xz"][end]
            others = [j for j in ftree.query_ball_point(e, 25.0) if fw_owner[j] != i]
            if not others:
                depth = np.minimum(depth, DEPTH * np.clip(d_from_end / CLIMB, 0, 1))
        l["depth"] = depth
    fw_depth = np.concatenate([l["depth"] for l in lines if l["c"] == "freeway"])
    # ramps: freeway depth where they meet a freeway, grade where they meet the street
    for l in lines:
        if l["c"] != "ramp": continue
        s = arclen(l["xz"])
        ends = []
        for e in (l["xz"][0], l["xz"][-1]):
            d, j = ftree.query(e)
            ends.append(float(fw_depth[j]) if d < 20.0 else 0.0)
        t = s / max(s[-1], 1e-6)
        depth = ends[0] * (1 - t) + ends[1] * t
        # no steeper than 7 %: shorten the climb toward the deeper end if the ramp is short
        l["depth"] = depth
    # the sides of the regional cut, Detroit style: through the neighbourhoods a grass embankment (1 up : 2 across, as on the Ford and the Chrysler), and
    # a vertical retaining wall (as on the Lodge downtown) only where there is no room: a street running alongside within the slope's reach, a landmark,
    # or the downtown interchange's other cuts. A slope run shorter than 150 m stays a wall. "es" per point is the distance from the centre line to the
    # top of the cut on the + normal side and the - normal side (normal = (-dz, dx)); a wall's top is at half + 1.2.
    cur = [q for q in json.load(open(os.path.join(R, "city_streets.json"))) if q.get("gen") != "svc" and q["c"] in ("street", "arterial")]
    seg_a, seg_b = [], []
    for q in cur:
        for a, b in zip(q["p"][:-1], q["p"][1:]): seg_a.append(a); seg_b.append(b)
    seg_a, seg_b = np.array(seg_a, float), np.array(seg_b, float)
    seg_m = (seg_a + seg_b) / 2; seg_t = seg_b - seg_a; seg_L = np.hypot(seg_t[:, 0], seg_t[:, 1]); seg_t /= np.maximum(seg_L, 1e-6)[:, None]
    mtree = cKDTree(seg_m)
    heroes = np.array([[it["x"], it["z"], max(it.get("w", 10), it.get("d", 10)) / 2] for it in json.load(open(os.path.join(R, "city.json")))["items"] if it["kind"] == "hero"], float).reshape(-1, 3)
    other_cut = np.concatenate([l["xz"] for l in lines if not l.get("regional")])
    otree = cKDTree(other_cut)
    SLOPE = 2.0
    for l in lines:
        if not l.get("regional"): continue
        xz, dep, half = l["xz"], l["depth"], l["half"]; n = len(xz)
        tan = np.gradient(xz, axis=0); tan /= np.maximum(np.linalg.norm(tan, axis=1, keepdims=True), 1e-6)
        nrm = np.stack([-tan[:, 1], tan[:, 0]], 1)
        es = np.zeros((n, 2))
        for si, side in enumerate((1, -1)):
            room = np.zeros(n, bool)
            for i in range(n):
                wall_e = half + 1.2; slope_e = wall_e + SLOPE * max(dep[i], 0.0)
                if dep[i] <= 1.0: continue
                if otree.query(xz[i])[0] < 45.0: continue
                ok = True
                # a street alongside (within 35 deg of the freeway's line) anywhere from the wall to 6 m past the slope's top
                for j in mtree.query_ball_point(xz[i] + nrm[i] * side * (slope_e / 2 + 3), slope_e / 2 + 9 + 40):
                    if abs(float(seg_t[j] @ tan[i])) < math.cos(math.radians(35)): continue
                    a, b = seg_a[j], seg_b[j]
                    for t in np.linspace(0, 1, max(2, int(seg_L[j] // 4) + 1)):
                        q = a + (b - a) * t; v = q - xz[i]
                        off, along = float(v @ nrm[i]) * side, float(v @ tan[i])
                        if abs(along) < 6 and wall_e - 2 < off < slope_e + 6 + 4.25: ok = False; break
                    if not ok: break
                if ok and len(heroes):
                    c = xz[i] + nrm[i] * side * slope_e / 2
                    if (np.hypot(heroes[:, 0] - c[0], heroes[:, 1] - c[1]) - heroes[:, 2] < slope_e / 2 + 4).any(): ok = False
                room[i] = ok
            k = 0
            while k < n:
                if not room[k]: k += 1; continue
                j = k
                while j + 1 < n and room[j + 1]: j += 1
                if j - k + 1 < 150 / STEP: room[k:j + 1] = False
                k = j + 1
            es[:, si] = np.where(room, half + 1.2 + SLOPE * np.maximum(dep, 0), half + 1.2)
        l["es"] = es
        print("regional cut sides: slope", int((es[:, 0] > half + 2).sum()), "/", int((es[:, 1] > half + 2).sum()), "of", n, "points")
    out = []
    for l in lines:
        g = np.array([grade(x, z) for x, z in l["xz"]])
        y = g - l["depth"]
        if len(y) > 5: y = uniform_filter1d(y, 5, mode="nearest")
        out.append({"c": l["c"], "half": l.get("half", HALF[l["c"]]), **({"regional": True} if l.get("regional") else {}), "xz": [[round(float(x), 1), round(float(z), 1)] for x, z in l["xz"]],
                    "y": [round(float(v), 2) for v in y], "depth": [round(float(v), 2) for v in l["depth"]],
                    **({"es": [[round(float(a), 1), round(float(b), 1)] for a, b in l["es"]]} if "es" in l else {})})
    json.dump({"lines": out}, open(os.path.join(R, "trench.json"), "w"), separators=(",", ":"))
    deep = sum(1 for l in out for d in l["depth"] if d > 1.0)
    print("trench lines", len(out), "points", sum(len(l["xz"]) for l in out), "below 1 m", deep)


if __name__ == "__main__":
    main()

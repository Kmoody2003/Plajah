"""
Service drives along the depressed freeway, as Detroit built them beside the Lodge and the Ford: a one-way street at the top of each retaining wall,
running with the traffic below it (the drive on the freeway's right-hand side runs the same way as the carriageway under it). The side streets that the
trench cut off (civil/trenchCut.ts ends them at the wall) end on the drive instead, and the cross streets meet it at the foot of each overpass.

For the regional freeway's walled run (trench.json, line "regional", depth > 1 m):
  - each drive runs at the top of its side of the cut (trench.json "es": a wall's coping or an embankment's top), with a 3 m walk between it and the cut
    (where the side changes between wall and embankment the drive eases across over ~100 m, never closer to the cut than its top), an 8.5 m
    carriageway, and a 3 m walk on the far side
  - where the offset line already runs on a street (an existing street within 6 m for 30 m or more) the drive stops: that street is the frontage there
  - each piece runs from the first street it crosses to the last, so both of its ends are junctions; a piece shorter than 60 m is not built
  - the buildings standing on a drive's corridor (its carriageway and walks, plus 1 m) are taken out of city.json, as the city cleared the frontage
Writes the drives into city_streets.json (c "street", gen "svc", ow 1 = one way in the order of the points; a previous run's drives are replaced), paints
them into city_mask.png (R carriageway, G walks; no centre line: one way), and drops the buildings from city.json.
Run after plan_trench.py and cut_trench_mask.py, then build_curbs.py:  python games/apex/tools/plan_service_drives.py
"""
import json, math, os
import cv2
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.abspath(os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"))
ROAD_W, WALK_W = 8.5, 3.0
CLEAR_EDGE = WALK_W + ROAD_W / 2       # the drive's centre past the top of the cut


def resample(p, step):
    out = [np.array(p[0], float)]
    for a, b in zip(p[:-1], p[1:]):
        a, b = np.array(a, float), np.array(b, float); n = max(1, int(math.ceil(np.hypot(*(b - a)) / step)))
        out.extend(a + (b - a) * k / n for k in range(1, n + 1))
    return np.array(out)


def seg_x(a, b, c, d):
    """intersection of segments ab and cd: (t along ab, point) or None"""
    r, s = b - a, d - c; den = r[0] * s[1] - r[1] * s[0]
    if abs(den) < 1e-9: return None
    t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den; u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
    return (t, a + r * t) if 0 <= t <= 1 and 0 <= u <= 1 else None


def main():
    streets = [s for s in json.load(open(os.path.join(R, "city_streets.json"))) if s.get("gen") != "svc"]
    trench = json.load(open(os.path.join(R, "trench.json")))["lines"]
    reg = [l for l in trench if l.get("regional")]
    surf = [s for s in streets if s["c"] in ("street", "arterial")]
    dense = [(i, resample(s["p"], 3.0)) for i, s in enumerate(surf)]
    pts = np.concatenate([d for _, d in dense]); tree = cKDTree(pts)
    # the trench's other cuts (the downtown carriageways and ramps): a drive never runs into them
    others = np.concatenate([resample(l["xz"], 4.0) for l in trench if not l.get("regional")])
    otree = cKDTree(others)
    drives = []
    heroes = [it for it in json.load(open(os.path.join(R, "city.json")))["items"] if it["kind"] == "hero"]
    for l in reg:
        xz = np.array(l["xz"], float); dep = np.array(l["depth"], float)
        # the sunken stretch, at the line's own points (6 m apart)
        keep = dep > 1.0
        if keep.sum() < 3: continue
        c = xz[keep]; es = np.array(l["es"], float)[keep]
        STEP = float(np.mean(np.hypot(*np.diff(c, axis=0).T)))
        tan = np.gradient(c, axis=0); tan /= np.linalg.norm(tan, axis=1, keepdims=True)
        nrm = np.stack([-tan[:, 1], tan[:, 0]], 1)
        for si, side in enumerate((1, -1)):
            # the top of the cut, eased: the max over +-60 m, then averaged over +-40 m (never less than the top at any point)
            e = es[:, si]; W1, W2 = int(60 / STEP), int(40 / STEP)
            mx = np.array([e[max(0, i - W1):i + W1 + 1].max() for i in range(len(e))])
            ez = np.array([mx[max(0, i - W2):i + W2 + 1].mean() for i in range(len(e))])
            off = c + nrm * ((ez + CLEAR_EDGE) * side)[:, None]
            on_street = tree.query(off)[0] < 6.0
            near_cut = otree.query(off)[0] < 22.0
            ok = ~near_cut
            # a landmark beside the cut: the drive stops short of it (its frontage street serves it), as the drives end at Detroit's institutions
            for h in heroes:
                a = -h.get("rotY", 0.0); hw, hd = h.get("w", 10) / 2 + ROAD_W / 2 + WALK_W + 2, h.get("d", 10) / 2 + ROAD_W / 2 + WALK_W + 2
                dx, dz = off[:, 0] - h["x"], off[:, 1] - h["z"]
                lx, lz = dx * math.cos(a) - dz * math.sin(a), dx * math.sin(a) + dz * math.cos(a)
                ok &= ~((np.abs(lx) < hw) & (np.abs(lz) < hd))
            # a run of 30 m or more already on a street is frontage enough: the drive stops there
            k = 0
            while k < len(off):
                if not on_street[k]: k += 1; continue
                j = k
                while j + 1 < len(off) and on_street[j + 1]: j += 1
                if (j - k) * STEP >= 30: ok[k:j + 1] = False
                k = j + 1
            k = 0
            while k < len(off):
                if not ok[k]: k += 1; continue
                j = k
                while j + 1 < len(off) and ok[j + 1]: j += 1
                piece = off[k:j + 1]
                k = j + 1
                if len(piece) < 3: continue
                # the streets it crosses, by arc length along the piece
                hits = []
                for a_i in range(len(piece) - 1):
                    a, b = piece[a_i], piece[a_i + 1]
                    for _, d in dense:
                        if np.min(np.hypot(d[:, 0] - a[0], d[:, 1] - a[1])) > STEP + 6: continue
                        for q in range(len(d) - 1):
                            h = seg_x(a, b, d[q], d[q + 1])
                            if h: hits.append((a_i + h[0], h[1]))
                if len(hits) < 2: continue
                hits.sort(key=lambda h: h[0])
                s0, p0 = hits[0]; s1, p1 = hits[-1]
                mid = [piece[i] for i in range(int(math.floor(s0)) + 1, int(math.ceil(s1)))]
                line = np.array([p0, *mid, p1])
                L = float(np.sum(np.hypot(*np.diff(line, axis=0).T)))
                if L < 60: continue
                # one way with the traffic below: right-hand driving, and +nrm (-tz, tx) is the driver's right in the game (three.js, y up: facing +z,
                # right is -x; the sim offsets its cars the same way), so the drive on side +1 runs with the line and the one on side -1 against it
                if side == -1: line = line[::-1]
                drives.append({"c": "street", "n": "Service Dr", "gen": "svc", "ow": 1, "p": [[round(float(x), 1), round(float(z), 1)] for x, z in line]})
    # buildings on a drive's corridor
    cj = json.load(open(os.path.join(R, "city.json")))
    half = ROAD_W / 2 + WALK_W + 1.0
    dpts = np.concatenate([resample(d["p"], 2.0) for d in drives]) if drives else np.zeros((0, 2))
    dtree = cKDTree(dpts) if len(dpts) else None
    gone = []
    # and the buildings standing over the cut (an embankment took their ground)
    meta = json.load(open(os.path.join(R, "city_mask.json")))
    im = np.array(Image.open(os.path.join(R, "city_mask.png")).convert("RGBA"))
    def in_cut(x, z):
        j, i = int((z - meta["z0"]) / meta["mpp"]), int((x - meta["x0"]) / meta["mpp"])
        return 0 <= j < im.shape[0] and 0 <= i < im.shape[1] and im[j, i, 3] < 128
    for it in cj["items"]:
        w, d = it.get("w", 10), it.get("d", 10); a = it.get("rotY", 0.0); ca, sa = math.cos(a), math.sin(a)
        for fx in (-0.5, 0, 0.5):
            for fz in (-0.5, 0, 0.5):
                lx, lz = fx * w, fz * d
                if in_cut(it["x"] + lx * ca + lz * sa, it["z"] - lx * sa + lz * ca):
                    gone.append(it); break
            else: continue
            break
    if dtree is not None:
        for it in cj["items"]:
            w, d = it.get("w", 10), it.get("d", 10); r = math.hypot(w, d) / 2
            for qi in dtree.query_ball_point([it["x"], it["z"]], r + half):
                # the point in the building's own frame, against its footprint grown by the corridor's half width
                dx, dz = dpts[qi][0] - it["x"], dpts[qi][1] - it["z"]; a = -(it.get("rotY", 0.0))
                lx, lz = dx * math.cos(a) - dz * math.sin(a), dx * math.sin(a) + dz * math.cos(a)
                if abs(lx) < w / 2 + half and abs(lz) < d / 2 + half:
                    if not any(it is g for g in gone): gone.append(it)
                    break
    # a landmark standing over the cut (the market hall was set down across the freeway's old surface line) is not taken down: it is shortened from its
    # freeway end, its far end where it was, until it stands clear of the cut and the walk along it (never below 60 % of its length; that would stop here)
    fixed = []
    for h in [g for g in gone if g["kind"] == "hero"]:
        a = h.get("rotY", 0.0); ca, sa = math.cos(a), math.sin(a); ax = np.array([ca, -sa]); c0 = np.array([h["x"], h["z"]], float)
        def pts(c, w): return [(c[0] + u * w * ca + v * h["d"] * sa, c[1] - u * w * sa + v * h["d"] * ca) for u in np.linspace(-.5, .5, 25) for v in np.linspace(-.5, .5, 9)]
        def clear(c, w): return not any(in_cut(x + dx, z + dz) for x, z in pts(c, w) for dx, dz in ((0, 0), (WALK_W + 1, 0), (-WALK_W - 1, 0), (0, WALK_W + 1), (0, -WALK_W - 1)))
        near_end = 1 if sum(in_cut(*q) for q in pts(c0 + ax * h["w"] / 4, h["w"] / 2)) >= sum(in_cut(*q) for q in pts(c0 - ax * h["w"] / 4, h["w"] / 2)) else -1
        for cut in np.arange(5, h["w"] * 0.4 + 0.1, 5):
            c = c0 - ax * near_end * cut / 2
            if clear(c, h["w"] - cut):
                k = (h["w"] - cut) / h["w"]
                h.update({"x": round(float(c[0]), 1), "z": round(float(c[1]), 1), "bx": round(float(c[0]), 1), "bz": round(float(c[1]), 1), "w": round(h["w"] - cut, 1), "sx": round(h.get("sx", 1.0) * k, 3)})
                fixed.append(h["slug"]); break
        else: raise SystemExit("a landmark stands over the cut and can't be shortened clear of it: " + h["slug"])
    gone = [g for g in gone if g["kind"] != "hero"]
    if fixed: print("landmarks shortened clear of the cut:", ", ".join(fixed))
    cj["items"] = [it for it in cj["items"] if not any(it is g for g in gone)]
    json.dump(cj, open(os.path.join(R, "city.json"), "w"), separators=(",", ":"))
    json.dump(streets + drives, open(os.path.join(R, "city_streets.json"), "w"))
    # paint them into the street mask
    px = lambda p: (int((p[0] - meta["x0"]) / meta["mpp"]), int((p[1] - meta["z0"]) / meta["mpp"]))
    g, rr = im[..., 1].copy(), im[..., 0].copy()
    for d in drives:
        arr = np.array([px(p) for p in d["p"]], np.int32).reshape(-1, 1, 2)
        cv2.polylines(g, [arr], False, 255, max(1, int((ROAD_W + 2 * WALK_W) / meta["mpp"])), cv2.LINE_AA)
        cv2.polylines(rr, [arr], False, 255, max(1, int(ROAD_W / meta["mpp"])), cv2.LINE_AA)
    im[..., 0], im[..., 1] = rr, g
    Image.fromarray(im).save(os.path.join(R, "city_mask.png"), compress_level=3)
    print("service drives", len(drives), "km", round(sum(float(np.sum(np.hypot(*np.diff(np.array(d["p"]), axis=0).T))) for d in drives) / 1000, 2),
          "buildings cleared", len(gone))


if __name__ == "__main__":
    main()

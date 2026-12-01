"""
Off-road trails and marshlands for the Apex open world (Kenne 2026-12-01): trails through the wilderness and the countryside, some for 4x4s, some for
motorbikes (single-track enduro) and some for walking (players can get out of their vehicle and walk and run), and a few sizeable marshes, not vast swamps.

Trails are routed over the real terrain on a 12 m grid (scipy Dijkstra): each kind has its own steepest grade (4x4 35 %, enduro 50 %, foot 75 %), the
cost rises with grade, roads may only be crossed (never followed), water, venues, built zones and other trails are kept out, and a leg avoids the cells the
earlier legs used so a loop does not come back the way it went. A trail starts at a trailhead beside an existing road and visits scenic waypoints the
search picks in its region: summits and high shoulders for the walks, lake shores, forest and broken ground for the 4x4 and enduro loops.

Marshes are found as low, flat basins near water; the game shapes them at load (pools, hummocks, reeds, a boardwalk; src/wild/marsh.ts) from the numbers
here. Each marsh gets a boardwalk walk through it.

Writes public/games/apex/region/trails.json. Deterministic; rerun after the road network or the venues change.
"""
import json, math, os, random, heapq
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

import plan_venues as pv                                    # the height grid, the keep-out mask and the road mask (rasterised from the region data)

REGION = pv.REGION
h, W, H, MPP, OX, OZ = pv.h, pv.W, pv.H, pv.MPP, pv.OX, pv.OZ
C = 12.0                                                    # routing cell, metres
S = int(C / MPP)                                            # height-grid cells per routing cell

KINDS = {
    'jeep': {'grade': 0.35, 'half': 1.9, 'label': '4x4 trail'},
    'moto': {'grade': 0.5, 'half': 0.8, 'label': 'enduro single-track'},
    'hike': {'grade': 0.75, 'half': 0.6, 'label': 'walking trail'},
}


def venue_mask():
    """the motorsport venues' sites, kept out of the trails and marshes"""
    m = np.zeros((H, W), bool)
    v = json.load(open(os.path.join(REGION, 'venues.json')))
    def disc(x, z, r):
        i, j = pv.cell(x, z); R = int(r / MPP)
        m[max(0, i - R):i + R + 1, max(0, j - R):j + R + 1] = True
    o = v['oval']; disc(o['x'], o['z'], o['straight'] / 2 + o['radius'] + 90)
    for b in v['derby']: disc(b['x'], b['z'], max(b['w'], b['d']) / 2 + 30)
    disc(v['arena']['x'], v['arena']['z'], 160)
    for mo in v['moto']:
        for p in mo['xz'][::3]: disc(p[0], p[1], 30)
    return m


def road_buffer():
    """every road the player can drive (country, town, city, scenic, freeway, coast) with its verge: a trail may cross one, never run along it"""
    from PIL import Image, ImageDraw
    img = Image.new('L', (W, H), 0); d = ImageDraw.Draw(img)
    P = lambda x, z: ((x - OX) / MPP + W / 2, (z - OZ) / MPP + H / 2)
    def line(xz, width):
        if len(xz) > 1: d.line([P(q[0], q[1]) for q in xz], fill=255, width=max(1, int(width / MPP)))
    for f in ['country_roads.json', 'user_streets.json', 'farbank_streets.json', 'utility_streets.json', 'port_streets.json']:
        fp = os.path.join(REGION, f)
        if os.path.exists(fp):
            for r in json.load(open(fp))['roads']:
                if r.get('kind') != 'drive': line(r['xz'], 2 * r.get('half', 4) + 16)
    for r in json.load(open(os.path.join(REGION, 'city_streets.json'))): line(r['p'], 30)
    for r in json.load(open(os.path.join(REGION, 'scenic_roads.json')))['roads']: line(r['xz'], 40)
    meta = json.load(open(os.path.join(REGION, 'region.json')))
    line(meta['freeway']['xz'], 50); line(meta['coastal_highway']['xz'], 40)
    return np.array(img) > 0


ROAD = road_buffer()
BLOCK = (pv.OCC & ~ROAD) | venue_mask()                     # what a trail may not touch at all (roads are crossable, at a cost)


def coarse():
    """the routing grid: heights, blocked cells, road cells, water"""
    hh, ww = H // S, W // S
    hc = h[:hh * S, :ww * S].reshape(hh, S, ww, S).mean(axis=(1, 3))
    blk = BLOCK[:hh * S, :ww * S].reshape(hh, S, ww, S).any(axis=(1, 3))
    road = ROAD[:hh * S, :ww * S].reshape(hh, S, ww, S).mean(axis=(1, 3)) > 0.3
    wet = h[:hh * S, :ww * S].reshape(hh, S, ww, S).min(axis=(1, 3)) < 2.5
    return hc, blk, road, wet


HC, BLK, RD, WET = coarse()
CH, CW = HC.shape
used = np.zeros((CH, CW), bool)                             # cells taken by trails already laid (trails keep apart)


def c2w(i, j): return ((j + 0.5) * C - W * MPP / 2 + OX, (i + 0.5) * C - H * MPP / 2 + OZ)
def w2c(x, z): return (int(np.clip((z - OZ + H * MPP / 2) / C, 0, CH - 1)), int(np.clip((x - OX + W * MPP / 2) / C, 0, CW - 1)))


def route(a, b, kind, window, avoid):
    """least-cost path between cells a and b inside window (i0, j0, i1, j1); avoid: extra cost per cell (a leg keeps off earlier legs)"""
    i0, j0, i1, j1 = window
    hh, ww = i1 - i0, j1 - j0
    hs = HC[i0:i1, j0:j1]
    ok = ~BLK[i0:i1, j0:j1] & ~WET[i0:i1, j0:j1] & ~used[i0:i1, j0:j1]
    gmax = KINDS[kind]['grade']
    rows, cols, cost = [], [], []
    idx = np.arange(hh * ww).reshape(hh, ww)
    for di, dj in ((0, 1), (1, 0), (1, 1), (1, -1)):
        sa = (slice(0, hh - di), slice(max(0, -dj), ww - max(0, dj)))
        sb = (slice(di, hh), slice(max(0, dj), ww - max(0, -dj) if dj < 0 else ww))
        sb = (slice(di, hh), slice(max(0, dj), ww + min(0, dj)))
        d = C * math.hypot(di, dj)
        g = np.abs(hs[sb] - hs[sa]) / d
        good = ok[sa] & ok[sb] & (g <= gmax)
        c = d * (1 + 6 * (g / gmax) ** 2) + d * 0.5 * (avoid[i0:i1, j0:j1][sa] + avoid[i0:i1, j0:j1][sb])
        c = c + d * 30 * (RD[i0:i1, j0:j1][sa] | RD[i0:i1, j0:j1][sb])        # cross a road, never run along one
        ia, ib = idx[sa][good], idx[sb][good]
        rows += [ia, ib]; cols += [ib, ia]; cost += [c[good], c[good]]
    G = coo_matrix((np.concatenate(cost), (np.concatenate(rows), np.concatenate(cols))), shape=(hh * ww, hh * ww)).tocsr()
    sa_, sb_ = (a[0] - i0) * ww + (a[1] - j0), (b[0] - i0) * ww + (b[1] - j0)
    dist, pred = dijkstra(G, indices=sa_, return_predecessors=True)
    if not np.isfinite(dist[sb_]):
        return None
    path, k = [], sb_
    while k != sa_ and k >= 0:
        path.append((k // ww + i0, k % ww + j0)); k = pred[k]
    path.append(a)
    return path[::-1]


def chaikin(pts, it=2, closed=False):
    for _ in range(it):
        out = [] if closed else [pts[0]]
        n = len(pts)
        for i in range(n if closed else n - 1):
            a, b = pts[i], pts[(i + 1) % n]
            out += [(a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25), (a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75)]
        if not closed: out.append(pts[-1])
        pts = out
    return pts


def resample(pts, step):
    out = [pts[0]]
    carry = 0.0
    for a, b in zip(pts, pts[1:]):
        L = math.dist(a, b)
        t = step - carry
        while t < L:
            out.append((a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L)); t += step
        carry = L - (t - step)
    return out


def trailhead(box, rng):
    """a cell beside a road (inside the box, not blocked itself) where the trail starts"""
    i0, j0 = w2c(box[0], box[1]); i1, j1 = w2c(box[2], box[3])
    cands = []
    for i in range(i0 + 2, i1 - 2):
        for j in range(j0 + 2, j1 - 2):
            if BLK[i, j] or WET[i, j] or used[i, j] or RD[i, j]: continue
            near = RD[i - 2:i + 3, j - 2:j + 3].any()                              # at the road's verge
            if near: cands.append((i, j))
    if not cands: return None
    ci, cj = (i0 + i1) / 2, (j0 + j1) / 2
    cands.sort(key=lambda c: (c[0] - ci) ** 2 + (c[1] - cj) ** 2 + rng.random() * 400)
    return cands[0]


def free(i, j, r=1):
    return not (BLK[max(0, i - r):i + r + 1, max(0, j - r):j + r + 1].any() or RD[max(0, i - r):i + r + 1, max(0, j - r):j + r + 1].any() or WET[i, j] or used[i, j])


def waypoints(box, kind, th, n, rng):
    """scenic stops: summits and high shoulders for walks, a spread of forest and broken ground for the motor trails"""
    i0, j0 = w2c(box[0], box[1]); i1, j1 = w2c(box[2], box[3])
    sub = HC[i0:i1, j0:j1]
    pts = []
    if kind == 'hike':
        # the highest free cells, at least 500 m apart
        order = np.dstack(np.unravel_index(np.argsort(-sub, axis=None), sub.shape))[0]
        for a, b in order:
            i, j = a + i0, b + j0
            if not free(i, j): continue
            if all(math.hypot(i - p[0], j - p[1]) * C > 500 for p in pts + [th]):
                pts.append((i, j))
            if len(pts) >= n: break
    else:
        tries = 0
        while len(pts) < n and tries < 4000:
            tries += 1
            i, j = rng.randrange(i0 + 2, i1 - 2), rng.randrange(j0 + 2, j1 - 2)
            if not free(i, j): continue
            if all(math.hypot(i - p[0], j - p[1]) * C > 650 for p in pts + [th]):
                pts.append((i, j))
        # visit them round the trailhead in order of bearing, so the loop does not cross itself
        pts.sort(key=lambda p: math.atan2(p[0] - th[0], p[1] - th[1]))
    return pts


def plan_trail(tid, name, kind, box, n_wp, loop, seed):
    rng = random.Random(seed)
    th = trailhead(box, rng)
    if th is None:
        print(f'{name}: no trailhead'); return None
    wps = waypoints(box, kind, th, n_wp, rng)
    if not wps:
        print(f'{name}: no waypoints'); return None
    i0, j0 = w2c(box[0] - 300, box[1] - 300); i1, j1 = w2c(box[2] + 300, box[3] + 300)
    avoid = np.zeros((CH, CW))
    stops = [th] + wps + ([th] if loop else [])
    cells = []
    for a, b in zip(stops, stops[1:]):
        leg = route(a, b, kind, (i0, j0, i1, j1), avoid)
        if leg is None:
            continue
        cells += leg if not cells else leg[1:]
        for (i, j) in leg: avoid[max(0, i - 2):i + 3, max(0, j - 2):j + 3] += 3      # the next leg keeps off this one
    if len(cells) < 20:
        print(f'{name}: no route'); return None
    for (i, j) in cells: used[max(0, i - 1):i + 2, max(0, j - 1):j + 2] = True     # the next trail keeps off this one
    pts = chaikin([c2w(i, j) for (i, j) in cells], 3, closed=False)
    pts = resample(pts, 4.0)
    ys = [float(pv.hat(x, z)) for x, z in pts]
    gain = sum(max(0, b - a) for a, b in zip(ys, ys[1:]))
    L = 4.0 * (len(pts) - 1)
    end = pts[-1] if not loop else None
    print(f'{name} ({KINDS[kind]["label"]}): {L / 1000:.1f} km, climbs {gain:.0f} m, {len(wps)} stops')
    return {'id': tid, 'name': name, 'kind': kind, 'half': KINDS[kind]['half'], 'loop': loop, 'length_m': round(L), 'climb_m': round(gain),
            'trailhead': [round(c, 1) for c in c2w(*th)], 'overlook': [round(end[0], 1), round(end[1], 1)] if end else None,
            'xz': [[round(x, 1), round(z, 1)] for x, z in pts]}


def plan_marshes(n=4):
    """low, flat basins near water, clear of everything, spread over the map"""
    A, B = 300, 210
    uu, vv = np.meshgrid(np.linspace(-1, 1, 19), np.linspace(-1, 1, 15))
    m = uu ** 2 + vv ** 2 <= 1
    uu, vv = uu[m] * A, vv[m] * B
    ring = [(math.cos(a) * 1.6, math.sin(a) * 1.6) for a in np.linspace(0, 2 * math.pi, 24, endpoint=False)]
    cands = []
    for cz in range(-12000, 4200, 100):
        for cx in range(-7600, 7600, 100):
            for th in (0, 45, 90, 135):
                t = math.radians(th)
                x = cx + uu * math.cos(t) - vv * math.sin(t)
                z = cz + uu * math.sin(t) + vv * math.cos(t)
                i, j = pv.cell(x, z)
                if BLOCK[i, j].any() or pv.ROADS[i, j].any(): continue
                hh = h[i, j]
                if hh.min() < 2.5 or hh.max() > 260: continue
                rng = float(hh.max() - hh.min())
                if rng > 7: continue
                # a basin: lower than the ground around it
                rim = [float(pv.hat(cx + rx * A * math.cos(t) - rz * B * math.sin(t), cz + rx * A * math.sin(t) + rz * B * math.cos(t))) for rx, rz in ring]
                lift = float(np.median(rim)) - float(np.median(hh))
                # water nearby (a lake or river within 900 m) keeps a marsh believable
                wet = min((d for d in (250, 500, 900) if any(pv.hat(cx + d * math.cos(a), cz + d * math.sin(a)) < 1.5 for a in np.linspace(0, 6.28, 16))), default=None)
                score = lift * 1.5 - rng * 0.8 + (3 if wet == 250 else 2 if wet == 500 else 1 if wet else -2)
                cands.append((score, cx, cz, t, rng, float(np.percentile(hh, 30)), wet))
    cands.sort(reverse=True)
    picks = []
    for c in cands:
        if all(math.hypot(c[1] - p[1], c[2] - p[2]) > 3000 for p in picks):
            picks.append(c)
        if len(picks) >= n: break
    names = ['Heron Fen', 'Cattail Flats', 'Blackwater Marsh', 'Sedgemoor', 'Muskrat Slough']
    out = []
    for k, (score, cx, cz, t, rng, level, wet) in enumerate(picks):
        print(f'marsh {names[k]} at ({cx}, {cz}) rot {math.degrees(t):.0f}, relief {rng:.1f} m, water level {level:.1f}, open water within {wet} m')
        out.append({'id': 'marsh_' + str(k), 'name': names[k], 'x': cx, 'z': cz, 'rot': round(t, 3), 'rx': A, 'rz': B, 'level': round(level, 2), 'seed': 101 + k * 17})
        i, j = w2c(cx, cz); R = int(max(A, B) / C) + 4
        BLK[max(0, i - R):i + R, max(0, j - R):j + R] = True                     # the motor trails keep out of the marshes
    return out


def boardwalk(mh):
    """a walk across each marsh: a gentle S from one end to the other on the long axis"""
    t, A, B = mh['rot'], mh['rx'], mh['rz']
    pts = []
    for k in range(0, 41):
        u = -1.15 + 2.3 * k / 40
        v = 0.35 * math.sin(u * 2.6)
        lx, lz = u * A, v * B
        pts.append((mh['x'] + lx * math.cos(t) - lz * math.sin(t), mh['z'] + lx * math.sin(t) + lz * math.cos(t)))
    pts = resample(pts, 4.0)
    return {'id': mh['id'] + '_boardwalk', 'name': mh['name'] + ' Boardwalk', 'kind': 'boardwalk', 'half': 0.9, 'loop': False, 'length_m': round(4 * (len(pts) - 1)),
            'climb_m': 0, 'trailhead': [round(pts[0][0], 1), round(pts[0][1], 1)], 'overlook': [round(pts[-1][0], 1), round(pts[-1][1], 1)], 'marsh': mh['id'],
            'xz': [[round(x, 1), round(z, 1)] for x, z in pts]}


def main():
    marshes = plan_marshes(4)
    T = []
    plans = [
        # 4x4 trails: forest roads, foothill climbs, broken country
        ('jeep_sequoia', 'Sequoia Fire Road', 'jeep', (-6200, -8600, -4200, -6600), 3, True, 3),
        ('jeep_foothills', 'Ridgeback Foothills 4x4', 'jeep', (-2600, -10200, -200, -8400), 3, True, 5),
        ('jeep_millvalley', 'Mill Valley Logging Road', 'jeep', (-3900, -7000, -1700, -5000), 3, True, 7),
        ('jeep_eastwood', 'Eastwood Two-Track', 'jeep', (3000, -9200, 6600, -5600), 3, True, 9),
        # enduro single-track for motorbikes
        ('moto_redwood', 'Redwood Enduro Loop', 'moto', (-4800, -7600, -3000, -5800), 3, True, 11),
        ('moto_escarpment', 'Escarpment Single-Track', 'moto', (-400, -9200, 2400, -7600), 3, True, 13),
        ('moto_kettle', 'Kettle Woods Enduro', 'moto', (-400, 1800, 2800, 4200), 3, True, 15),
        # walking trails: a summit, a lakeshore, the dune bluffs, the creek woods
        ('hike_summit', 'Superior Summit Trail', 'hike', (-3800, -12800, -1400, -10600), 2, False, 17),
        ('hike_fingerlake', 'Finger Lake Shore Path', 'hike', (400, -8800, 2600, -6400), 3, True, 19),
        ('hike_dunebluff', 'Dune Bluff Overlook', 'hike', (-5800, -2900, -3400, -500), 2, False, 21),
        ('hike_otter', 'Otter Creek Woods Walk', 'hike', (-2400, 300, -400, 2400), 3, True, 23),
    ]
    for tid, name, kind, box, n, loop, seed in plans:
        t = plan_trail(tid, name, kind, box, n, loop, seed)
        if t: T.append(t)
    for mh in marshes: T.append(boardwalk(mh))
    out = {'generatedBy': 'tools/plan_trails.py', 'trails': T, 'marshes': marshes}
    f = os.path.join(REGION, 'trails.json')
    json.dump(out, open(f, 'w'), indent=1)
    print('wrote', f, len(T), 'trails', len(marshes), 'marshes')


if __name__ == '__main__':
    main()

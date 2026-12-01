"""
Motorsport venues for the Apex open world (Kenne 2026-12-01):

  * a traditional NASCAR-style oval (1.5 mile class, 24 degree banked turns) on open, flat ground with the Superior Range on the horizon
  * two demolition derby bowls in different parts of the map (a county fairground in the farm country, a speedbowl by the industrial river bank)
  * a large indoor arena in the city (Ironport Arena: the downtown landmark becomes enterable, with a supercross track and a truck-pull lane inside)
  * three motorbike courses that show off the map: one in the mountains, one on a dune field over the lake, one in the farm country

This tool only finds the sites and lays out the motorbike loops on the terrain. The venues themselves (oval geometry, banking, walls, stands, jumps,
dunes) are designed at load by games/apex/src/venues/*.ts from these numbers, so the same code that builds them also grades the ground for them.

Every site is kept off the roads, circuits, zones, buildings and festival sites the map already has (a keep-out mask rasterised from the region data),
off the water, and inside the world's edges. Search is deterministic (fixed seeds); rerun after the road network changes.

Writes public/games/apex/region/venues.json.
"""
import json, math, os, random
import numpy as np
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
REGION = os.path.join(HERE, '..', '..', '..', 'public', 'games', 'apex', 'region')


def load_height():
    hm = json.load(open(os.path.join(REGION, 'height2.json')))
    W, H, mpp = hm['w'], hm['h'], hm['mpp']
    u = np.fromfile(os.path.join(REGION, 'height2.u16'), dtype=np.uint16).reshape(H, W)
    h = hm['min'] + u.astype(np.float32) * (hm['max'] - hm['min']) / 65535
    return h, W, H, mpp, hm.get('ox', 0.0), hm.get('oz', 0.0)


h, W, H, MPP, OX, OZ = load_height()


def cell(x, z):
    j = np.clip(((np.asarray(x, dtype=np.float64) - OX) / MPP + W / 2).astype(int), 0, W - 1)
    i = np.clip(((np.asarray(z, dtype=np.float64) - OZ) / MPP + H / 2).astype(int), 0, H - 1)
    return i, j


def hat(x, z):
    i, j = cell(x, z)
    return h[i, j]


def keep_out():
    """everything already on the map, as a mask over the height grid"""
    img = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(img)
    P = lambda x, z: ((x - OX) / MPP + W / 2, (z - OZ) / MPP + H / 2)

    def line(xz, width):
        if len(xz) > 1:
            d.line([P(p[0], p[1]) for p in xz], fill=255, width=max(1, int(width / MPP)))
    meta = json.load(open(os.path.join(REGION, 'region.json')))
    for f in ['country_roads.json', 'user_streets.json', 'farbank_streets.json', 'utility_streets.json', 'port_streets.json', 'driveways.json']:
        p = os.path.join(REGION, f)
        if os.path.exists(p):
            for r in json.load(open(p))['roads']:
                line(r['xz'], 2 * r.get('half', 4) + 16)
    for r in json.load(open(os.path.join(REGION, 'city_streets.json'))):
        line(r['p'], 30)
    for r in json.load(open(os.path.join(REGION, 'scenic_roads.json')))['roads']:
        line(r['xz'], 40)
    for c in meta['circuits'].values():
        line(c['xz'] + [c['xz'][0]], 44)
    for f in ['industrial_circuit.json', 'harbor_circuit.json', 'civic_circuit.json']:
        c = json.load(open(os.path.join(REGION, f)))
        line(c['xz'] + [c['xz'][0]], 44)
    line(meta['freeway']['xz'], 50)
    line(meta['coastal_highway']['xz'], 40)
    line(json.load(open(os.path.join(REGION, 'shoreline_highway.json')))['xz'], 40)
    fest = json.load(open(os.path.join(REGION, 'festival.json')))
    for s in fest['sites']:
        x, y = P(s['x'], s['z'])
        r = 220 / MPP
        d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    for a in fest.get('access', []):
        line(a['xz'], 16)
    for it in json.load(open(os.path.join(REGION, 'city.json')))['items']:
        x, y = P(it.get('bx', it['x']), it.get('bz', it['z']))
        r = max(it['w'], it['d']) / 2 / MPP + 2
        d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    # zones that are built up (farmland, parkland and the industrial yards' open ground may take a venue: their buildings are masked above), the
    # railways and the airfield
    for f in json.load(open(os.path.join(REGION, 'user_map.json')))['features']:
        pts = f.get('pts') or []
        if f['type'] == 'zone' and f.get('kind') not in ('farmland', 'parkland', 'industrial') and len(pts) > 2:
            d.polygon([P(p[0], p[1]) for p in pts], fill=255)
        elif f['type'] in ('rail', 'road') and len(pts) > 1:
            line(pts, 44)
        elif f['type'] == 'airport' and len(pts) > 1:
            d.polygon([P(p[0], p[1]) for p in pts], fill=255) if len(pts) > 2 else line(pts, 80)
    line([[-5390, 4160], [-4110, 4160]], 300)                     # the runway and its clear zone
    lots = os.path.join(REGION, 'parking_lots.json')
    if os.path.exists(lots):
        for l in json.load(open(lots)):
            x, y = P(l[0], l[1])
            r = max(l[2], l[3]) / 2 / MPP + 2
            d.ellipse([x - r, y - r, x + r, y + r], fill=255)
    return np.array(img) > 0


OCC = keep_out()
EDGE_X = W * MPP / 2 - 300
EDGE_Z = H * MPP / 2 - 300


def inside_world(x, z):
    return abs(x - OX) < EDGE_X and abs(z - OZ) < EDGE_Z


# ---------------------------------------------------------------------------------------------------------------------------------------------- oval
def mountain_view(cx, cz, h0):
    """the highest elevation angle (degrees) to the north, 3 to 14 km out: how big the range stands over the backstretch"""
    best = 0.0
    for bd in range(-80, 81, 5):
        b = math.radians(bd)
        for dist in range(3000, 14001, 250):
            x, z = cx + dist * math.sin(b), cz - dist * math.cos(b)
            if inside_world(x, z):
                best = max(best, math.degrees(math.atan2(float(hat(x, z)) - h0, dist)))
    return best


def plan_oval():
    # the footprint: the track (about 1.1 x 0.55 km over the walls) plus the grandstands and the infield, as an ellipse
    A, B = 640, 340
    uu, vv = np.meshgrid(np.linspace(-1, 1, 33), np.linspace(-1, 1, 19))
    m = uu ** 2 + vv ** 2 <= 1
    uu, vv = uu[m] * A, vv[m] * B
    best = None
    # the plain south of the Superior Range: wine country and the foothills, where the range fills the northern horizon
    for cz in range(-8200, -4900, 50):
        for cx in range(-4000, 4001, 50):
            for th in range(-30, 31, 5):
                t = math.radians(th)
                x = cx + uu * math.cos(t) - vv * math.sin(t)
                z = cz + uu * math.sin(t) + vv * math.cos(t)
                i, j = cell(x, z)
                hh = h[i, j]
                if hh.min() < 4 or OCC[i, j].any():
                    continue
                rng = float(hh.max() - hh.min())
                if rng > 20:
                    continue
                score = -rng
                if best is None or score > best[0]:
                    best = (score, cx, cz, th, rng, float(np.median(hh)))
    score, cx, cz, th, rng, level = best
    view = mountain_view(cx, cz, level)
    print(f'oval at ({cx}, {cz}) heading {th} deg, ground range {rng:.1f} m, level {level:.1f}, range stands {view:.2f} deg over the horizon')
    return {
        'id': 'chora_speedway', 'name': 'Superior Motor Speedway', 'x': cx, 'z': cz, 'heading': math.radians(th),
        # the long axis runs along x (heading 0): main grandstand on the south side, looking north across the infield to the mountains
        'straight': 430.0, 'radius': 230.0, 'easement': 110.0, 'width': 18.0, 'bankTurn': 24.0, 'bankStraight': 6.0, 'apron': 10.0,
        'level': round(level, 2), 'mountainViewDeg': round(view, 2),
    }


# ---------------------------------------------------------------------------------------------------------------------------------------------- flat pads
def road_mask():
    """roads only (for 'near a road' tests), so a venue can have a short drive in from the network"""
    img = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(img)
    P = lambda x, z: ((x - OX) / MPP + W / 2, (z - OZ) / MPP + H / 2)
    for f in ['country_roads.json', 'user_streets.json', 'farbank_streets.json', 'utility_streets.json', 'port_streets.json']:
        p = os.path.join(REGION, f)
        if os.path.exists(p):
            for r in json.load(open(p))['roads']:
                if len(r['xz']) > 1 and r.get('kind') != 'drive':
                    d.line([P(q[0], q[1]) for q in r['xz']], fill=255, width=2)
    for r in json.load(open(os.path.join(REGION, 'city_streets.json'))):
        if len(r['p']) > 1:
            d.line([P(q[0], q[1]) for q in r['p']], fill=255, width=2)
    return np.array(img) > 0


ROADS = road_mask()


def nearest_road(x, z, rmax=320):
    i, j = cell(x, z)
    r = int(rmax / MPP)
    sub = ROADS[max(0, i - r):i + r + 1, max(0, j - r):j + r + 1]
    ii, jj = np.nonzero(sub)
    if not len(ii):
        return None
    ii = ii + max(0, i - r)
    jj = jj + max(0, j - r)
    dd = (ii - i) ** 2 + (jj - j) ** 2
    k = int(np.argmin(dd))
    return ((jj[k] - W / 2) * MPP + OX, (ii[k] - H / 2) * MPP + OZ, math.sqrt(dd[k]) * MPP)


def plan_pad(box, w, d, label, prefer):
    """a flat rectangle w x d (plus a margin) inside box, clear of everything, as close to a road as it can get (a short drive in)"""
    x0, z0, x1, z1 = box
    uu, vv = np.meshgrid(np.linspace(-0.5, 0.5, 13), np.linspace(-0.5, 0.5, 11))
    uu, vv = uu.ravel() * (w + 30), vv.ravel() * (d + 30)
    best = None
    for cz in range(int(z0), int(z1), 25):
        for cx in range(int(x0), int(x1), 25):
            for th in range(0, 180, 15):
                t = math.radians(th)
                x = cx + uu * math.cos(t) + vv * math.sin(t)
                z = cz - uu * math.sin(t) + vv * math.cos(t)
                i, j = cell(x, z)
                if OCC[i, j].any():
                    continue
                hh = h[i, j]
                if hh.min() < 4:
                    continue
                rng = float(hh.max() - hh.min())
                if rng > 9:
                    continue
                rd = nearest_road(cx, cz)
                if rd is None:
                    continue
                score = -rng * 2 - rd[2] * 0.05 - math.hypot(cx - prefer[0], cz - prefer[1]) * 0.004
                if best is None or score > best[0]:
                    best = (score, cx, cz, th, rng, rd)
    score, cx, cz, th, rng, rd = best
    print(f'{label} at ({cx}, {cz}) rot {th} deg, ground range {rng:.1f} m, road {rd[2]:.0f} m away at ({rd[0]:.0f}, {rd[1]:.0f})')
    return cx, cz, math.radians(th), rd


def plan_bowls():
    out = []
    # the county fairground in the farm belt south of the river, by Otter Creek's farms
    cx, cz, rot, rd = plan_pad((-3200, 300, 1800, 3900), 150, 110, 'fairground derby bowl', (-800, 2200))
    out.append({'id': 'fairground_derby', 'name': 'Otter Creek County Fairgrounds', 'kind': 'fairground', 'x': cx, 'z': cz, 'rot': rot,
                'arenaW': 104, 'arenaD': 66, 'w': 150, 'd': 110, 'access': [round(rd[0], 1), round(rd[1], 1)]})
    # the speedbowl among the yards on the industrial west bank of the river
    cx, cz, rot, rd = plan_pad((2200, -4200, 5200, 2600), 150, 110, 'industrial derby bowl', (3600, -2200))
    out.append({'id': 'speedbowl_derby', 'name': 'Port Branch Speedbowl', 'kind': 'speedbowl', 'x': cx, 'z': cz, 'rot': rot,
                'arenaW': 110, 'arenaD': 70, 'w': 150, 'd': 110, 'access': [round(rd[0], 1), round(rd[1], 1)]})
    return out


def plan_arena():
    """Ironport Arena: the downtown arena landmark (city.json hero 'ironport-arena') becomes an enterable building with a supercross track and a truck-pull lane"""
    for it in json.load(open(os.path.join(REGION, 'city.json')))['items']:
        if it.get('slug') == 'ironport-arena':
            x, z = it.get('bx', it['x']), it.get('bz', it['z'])
            print(f"arena replaces hero ironport-arena at ({x:.0f}, {z:.0f}) {it['w']} x {it['d']} m rot {it['rotY']:.2f}")
            return {'id': 'ironport_arena', 'name': 'Ironport Arena', 'x': round(x, 1), 'z': round(z, 1), 'rot': it['rotY'], 'w': it['w'], 'd': it['d'],
                    'replacesSlug': 'ironport-arena'}
    raise SystemExit('no ironport-arena in city.json')


# ---------------------------------------------------------------------------------------------------------------------------------------------- moto loops
def smooth_closed(vals, win):
    n = len(vals)
    k = np.ones(win) / win
    ext = np.concatenate([vals[-win:], vals, vals[:win]])
    return np.convolve(ext, k, mode='same')[win:win + n]


def resample_closed(pts, step):
    pts = list(pts) + [pts[0]]
    out = [pts[0]]
    carry = 0.0
    for a, b in zip(pts, pts[1:]):
        L = math.dist(a, b)
        t = step - carry
        while t < L:
            out.append((a[0] + (b[0] - a[0]) * t / L, a[1] + (b[1] - a[1]) * t / L))
            t += step
        carry = L - (t - step)
    if math.dist(out[-1], out[0]) < step * 0.5:
        out.pop()
    return out


def loop_candidate(rng, cx, cz, r0):
    """a motocross layout: waypoints round the centre whose radius swings in and out (the inner ones fold the course back on itself into hairpins),
    rounded off by corner cutting, so it has real hairpins, sweepers and straights of different lengths"""
    n = rng.randint(9, 14)
    rot = rng.uniform(0, 2 * math.pi)
    sx, sz = rng.uniform(0.8, 1.25), rng.uniform(0.8, 1.25)
    wps = []
    for i in range(n):
        a = (i + rng.uniform(-0.25, 0.25)) / n * 2 * math.pi
        r = r0 * (rng.uniform(0.38, 0.62) if (i % 2 and rng.random() < 0.75) else rng.uniform(0.82, 1.15))
        u, v = r * math.cos(a) * sx, r * math.sin(a) * sz
        wps.append((cx + u * math.cos(rot) - v * math.sin(rot), cz + u * math.sin(rot) + v * math.cos(rot)))
    pts = wps
    for _ in range(4):                                                   # Chaikin corner cutting
        out = []
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            out += [(a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25), (a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75)]
        pts = out
    return resample_closed(pts, 6.0)


def min_turn_radius(pts):
    n = len(pts)
    best = 1e9
    for i in range(n):
        a, b, c = pts[i - 4], pts[i], pts[(i + 4) % n]
        ab, bc, ca = math.dist(a, b), math.dist(b, c), math.dist(c, a)
        cross = abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
        if cross > 1e-6:
            best = min(best, ab * bc * ca / (2 * cross))
    return best


def self_clear(pts, gap=34.0):
    """no two legs of the course closer than gap (the course must not run into itself)"""
    P = np.array(pts)
    n = len(P)
    sub = P[::3]
    idx = np.arange(0, n, 3)
    D = np.sqrt(((sub[:, None, :] - sub[None, :, :]) ** 2).sum(-1))
    di = np.abs(idx[:, None] - idx[None, :])
    di = np.minimum(di, n - di)
    return not ((D < gap) & (di * 6 > gap * 3)).any()


def vista(pts, ys, kind):
    """how much of the map the course shows: water in view, the land falling away below the riders, mountains standing over them"""
    s = 0.0
    P = pts[::10]
    Y = ys[::10]
    for (x, z), y in zip(P, Y):
        water = high = drop = 0.0
        for bd in range(0, 360, 30):
            b = math.radians(bd)
            for dist in (300, 700, 1200, 2000, 3500):
                xx, zz = x + dist * math.sin(b), z + dist * math.cos(b)
                if not inside_world(xx, zz):
                    continue
                t = float(hat(xx, zz))
                if t < 1.5:
                    water = max(water, 1.0 - dist / 4000)
                high = max(high, math.atan2(t - y, dist))
                drop = max(drop, math.atan2(y - t, dist))
        s += water * (1.5 if kind != 'mountain' else 0.8) + math.degrees(high) * (0.25 if kind == 'mountain' else 0.08) + math.degrees(drop) * 0.12
    return s / max(1, len(P))


def plan_moto(cid, name, kind, box, r_range, seed, trials, max_grade, length_range):
    rng = random.Random(seed)
    x0, z0, x1, z1 = box
    best = None
    tried = ok = 0
    while tried < trials:
        tried += 1
        r0 = rng.uniform(*r_range)
        cx, cz = rng.uniform(x0 + r0, x1 - r0), rng.uniform(z0 + r0, z1 - r0)
        pts = loop_candidate(rng, cx, cz, r0)
        L = len(pts) * 6.0
        if not (length_range[0] <= L <= length_range[1]):
            continue
        xs = np.array([p[0] for p in pts])
        zs = np.array([p[1] for p in pts])
        if not all(inside_world(x, z) for x, z in pts[::20]):
            continue
        # a 14 m corridor clear of everything else on the map, and dry
        clear = True
        for off in (-7, 0, 7):
            nx = np.roll(zs, -1) - np.roll(zs, 1)
            nz = -(np.roll(xs, -1) - np.roll(xs, 1))
            nl = np.hypot(nx, nz) + 1e-9
            i, j = cell(xs + nx / nl * off, zs + nz / nl * off)
            if OCC[i, j].any() or (h[i, j] < 3.0).any():
                clear = False
                break
        if not clear:
            continue
        mr = min_turn_radius(pts)
        if mr < 12 or mr > 34 or not self_clear(pts):
            continue
        ground = hat(xs, zs).astype(np.float64)
        ys = smooth_closed(ground, 7)
        grade = np.abs(np.diff(np.concatenate([ys, ys[:1]]))) / 6.0
        if grade.max() > max_grade:
            continue
        cutfill = float(np.abs(ys - ground).max())
        if cutfill > 6:
            continue
        ok += 1
        sc = vista(pts, ys, kind) + float(np.ptp(ys)) * (0.02 if kind == 'mountain' else 0.01) - cutfill * 0.1
        if best is None or sc > best[0]:
            best = (sc, pts, ys, cx, cz, L, grade.max())
    if best is None:
        raise SystemExit(f'{name}: no loop found ({tried} tried)')
    sc, pts, ys, cx, cz, L, gmax = best
    print(f'{name}: {L:.0f} m loop around ({cx:.0f}, {cz:.0f}), {ok}/{tried} valid, vista {sc:.2f}, max grade {gmax * 100:.1f} %, climbs {np.ptp(ys):.0f} m')
    return {'id': cid, 'name': name, 'kind': kind, 'length_m': round(L), 'xz': [[round(p[0], 1), round(p[1], 1)] for p in pts]}


def main():
    oval = plan_oval()
    bowls = plan_bowls()
    arena = plan_arena()
    moto = [
        # alpine meadows under the glaciers, between Glacier Pass and the range: the riders look down the valley to the lake
        plan_moto('moto_alpine', 'Glacier Meadows Motocross', 'mountain', (-5200, -11400, -800, -8800), (260, 420), 11, 9000, 0.24, (2200, 3600)),
        # the dune field on the bluffs over the lake by the Dune Sea outpost (the dunes themselves are shaped at load, src/venues/dunes.ts)
        plan_moto('moto_dunes', 'Dune Sea Sand Scramble', 'dunes', (-5600, -2600, -3300, -300), (200, 330), 23, 12000, 0.3, (1500, 2900)),
        # rolling farm country south of the river, past the kettle lakes
        plan_moto('moto_country', 'Kettle Hills Motocross', 'country', (-3500, 1200, 3600, 4300), (230, 380), 37, 9000, 0.2, (2000, 3400)),
    ]
    out = {'generatedBy': 'tools/plan_venues.py', 'oval': oval, 'derby': bowls, 'arena': arena, 'moto': moto}
    f = os.path.join(REGION, 'venues.json')
    json.dump(out, open(f, 'w'), indent=1)
    print('wrote', f)


if __name__ == '__main__':
    main()

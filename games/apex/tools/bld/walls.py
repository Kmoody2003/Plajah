"""Building walls, drawn from scratch the way the subway station's surfaces are (tools/subway/surfaces.py): real unit sizes, relief from heights in metres,
and roughness of their own. For each, <name>_a (colour) and <name>_n (normal x, y in red and green, roughness in blue).

  python games/apex/tools/bld/walls.py public/games/apex/tex/wall [name ...]

Units across x courses up in one repeat, and its size: brick 8 x 24 in 1.626 m (203 x 68 mm with joints), ashlar 4 x 8 in 4.8 m, granite 2 x 4 in 2.4 m,
terracotta 4 x 8 in 2.4 m, concrete 2 x 4 in 4.8 m, metal 2 x 2 in 3 m, hedge 1.2 m. playkit/parts/photorealArchMaterials.ts (WALL_SETS) holds the same numbers and
the mean colours printed here: it swaps units at random, so every unit must meet its neighbours only at a joint."""
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
g = lambda a, s: G(a, s, mode='wrap')
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def noise(n, scales, seed):
    r = np.random.default_rng(seed); a = np.zeros((n, n))
    for s, w in scales:
        k = 1
        while s / (k * 2) >= 4: k *= 2
        q = g(r.standard_normal((n // k, n // k)), s / k)
        if k > 1:
            t = (np.arange(n) + .5) / k - .5; i = np.floor(t).astype(int); f = (t - i)[:, None]; m = n // k
            q = q[i % m] * (1 - f) + q[(i + 1) % m] * f; f = f.T; q = q[:, i % m] * (1 - f) + q[:, (i + 1) % m] * f; q = g(q, k * .5)
        a += q / q.std() * w
    return a
def save(name, col, h, rough, px_m, q=88, nq=92):
    if col is not None:
        c = np.clip(col, 0, 1); s = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
        Image.fromarray((s * 255 + .5).astype('u1')).save(f'{out}/{name}_a.webp', quality=q, method=4); print(name, 'mean', c.mean((0, 1)).round(3).tolist())
    if h is None: return
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * px_m / 2; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * px_m / 2
    k = 1 / np.sqrt(dx**2 + dy**2 + 1); nm = np.stack([-dx * k * .5 + .5, dy * k * .5 + .5, np.clip(rough, .02, 1)], -1)
    Image.fromarray((nm * 255 + .5).astype('u1')).save(f'{out}/{name}_n.webp', quality=nq, method=4)
def cells(n, nx, ny, bond, warp, seed):
    """distance to the nearest joint (px), four random numbers a unit, place in the unit. Rows count up from the picture's foot, as v does"""
    y, x = np.mgrid[0:n, 0:n] + .5; y = n - y; x = x + noise(n, [(9, 1)], seed) * warp; y = y + noise(n, [(9, 1)], seed + 1) * warp
    fy = y / n * ny; row = np.floor(fy).astype(int); fx = x / n * nx + (row % 2) * bond; col = np.floor(fx).astype(int); u, v = fx - col, fy - row
    d = np.minimum(np.minimum(u, 1 - u) * n / nx, np.minimum(v, 1 - v) * n / ny); return d, np.random.default_rng(seed + 2).random((ny, nx, 4))[row % ny, col % nx], u, v
rgb = lambda a, c: a[..., None] * np.array(c)
over = lambda a, b, k: a * (1 - k[..., None]) + b * k[..., None]

# --- pressed brick: sanded face, knocked edges, weathered concave joint. One relief, three clays
def brick_():
    n = 2048; pm = n / 1.626; d, r, u, v = cells(n, 8, 24, .5, .45, 11); fine = noise(n, [(1.0, 1)], 12); sand = noise(n, [(2.4, 1)], 13); mid = noise(n, [(14, .6), (5, .5)], 14); fire = noise(n, [(60, .7), (22, .5)], 15)
    e = d + noise(n, [(5, .35), (14, .45)], 16); face = sm(5.0, 7.2, e); arris = 1 - np.clip((e - 6) / 9, 0, 1); pit = sm(2.1, 2.6, noise(n, [(2.6, 1)], 17)) * face
    fold = sm(1.5, 2.6, noise(n, [(16, .5)], 18) * 2 + (r[..., 3] > .8)) * face
    h = face * ((u - .5) * (r[..., 0] - .5) * .0022 + (v - .5) * (r[..., 1] - .5) * .0014 + mid * .00011 + sand * .00005 + fine * .00002 - arris ** 3 * .0011 - pit * .0006 - fold * .0002) - (1 - face) * (.0042 - sand * .0002 - fine * .0001)
    tone = 1 + (r[..., 2] - .5) * .34 + fire * .07 + mid * .035 + sand * .035 + fine * .03 - pit * .25 - .30 * (r[..., 2] < .07); tone *= 1 - .10 * arris
    mortar = rgb(.33 + sand * .022 + fine * .02 + noise(n, [(50, .02)], 19), (1, .93, .82)); lime = sm(1.2, 2.6, noise(n, [(45, .8), (9, .5)], 20))[..., None] * face[..., None] * .10
    for name, clay, burnt in [('brick_red', (.285, .098, .060), (.13, .055, .045)), ('brick_buff', (.47, .335, .20), (.30, .19, .105)), ('brick_brown', (.185, .112, .078), (.085, .058, .048))]:
        f = over(np.broadcast_to(np.array(clay), (n, n, 3)), np.array(burnt), np.clip(r[..., 3] * 1.3 - .55 + fire * .10, 0, .75)) * tone[..., None]
        save(name, over(mortar, f, face) * (1 - lime) + .42 * lime, None, None, pm)
    save('brick', None, h, .86 + fine * .02 + sand * .02 - fold * .12 + (1 - face) * .07, pm)

# --- sawn limestone ashlar: bedding, shell flecks, tight joints, worn arrises
def ashlar_():
    n = 2048; pm = n / 4.8; d, r, u, v = cells(n, 4, 8, .5, .25, 31); fine = noise(n, [(1.0, 1)], 32); mid = noise(n, [(20, .6), (6, .5)], 33); big = noise(n, [(120, .7), (45, .5)], 34)
    b = g(np.random.default_rng(35).standard_normal((n, n)), (2.2, 60)); b /= b.std(); chip = sm(1.7, 2.3, noise(n, [(9, 1), (3, .5)], 36) - np.clip(d - 2, 0, 30) * .16); e = d - chip * 3; face = sm(1.0, 2.2, e)
    shell = sm(2.0, 2.6, noise(n, [(1.7, 1)], 37)); vug = sm(2.7, 3.1, noise(n, [(2.4, 1)], 38)); arris = 1 - np.clip((e - 1.5) / 4, 0, 1)
    h = face * ((u - .5) * (r[..., 0] - .5) * .006 + (v - .5) * (r[..., 1] - .5) * .004 + b * .00012 + mid * .00022 + fine * .00008 - vug * .0016 - arris ** 2 * .0012 - chip * .0012) - (1 - face) * .005
    tone = .46 * (1 + (r[..., 2] - .5) * .13 + big * .022 + mid * .018 + b * .022 * (r[..., 3] > .35) + fine * .018 + shell * .06 - vug * .35); col = rgb(tone, (1, .895, .745)); col[..., 2] *= 1 + (r[..., 3] - .5) * .10; col[..., 0] *= 1 + (r[..., 3] - .5) * -.03
    save('ashlar', over(rgb(.27 + fine * .02, (1, .91, .79)), col, face), h, .80 + fine * .025 + mid * .02 - shell * .08 + (1 - face) * .1 + chip * .06, pm)

# --- honed granite panels: feldspar, quartz and mica; the mica and quartz shine
def granite_():
    n = 2048; pm = n / 2.4; d, r, u, v = cells(n, 2, 4, .5, .12, 51); a = noise(n, [(3.4, 1), (1.6, .5)], 52); b = noise(n, [(3.0, 1), (1.4, .4)], 53); q = noise(n, [(5.0, 1), (2, .3)], 54); fine = noise(n, [(1.0, 1)], 55); big = noise(n, [(160, .7), (50, .4)], 56)
    mica = sm(1.0, 1.35, a); feld = sm(.55, 1.0, b) * (1 - mica); quartz = sm(1.0, 1.4, q) * (1 - mica) * (1 - feld); face = sm(2.6, 4.2, d); arris = 1 - np.clip((d - 3) / 6, 0, 1)
    tone = (.235 + feld * .17 + quartz * .05 - mica * .165 + fine * .012) * (1 + (r[..., 2] - .5) * .10 + big * .02); col = rgb(tone, (1, .99, .97)); col[..., 0] += feld * .016
    h = face * ((u - .5) * (r[..., 0] - .5) * .0030 + (v - .5) * (r[..., 1] - .5) * .0020 + big * .00006 + fine * .000012 - mica * .00003 - arris ** 2 * .0012) - (1 - face) * .005
    save('granite', over(rgb(.10 + fine * .008, (1, .98, .95)), col, face), h, .36 + feld * .05 - quartz * .08 - mica * .10 + fine * .015 + big * .02 + (1 - face) * .5, pm)

# --- glazed architectural terracotta: hand-pressed blocks, soft crown, crazed satin glaze, worn corners
def terracotta_():
    n = 2048; pm = n / 2.4; d, r, u, v = cells(n, 4, 8, .5, .5, 71); fine = noise(n, [(1.0, 1)], 72); wave = noise(n, [(30, .6), (75, 1)], 73); big = noise(n, [(110, 1)], 74); mid = noise(n, [(9, 1)], 75)
    chip = sm(1.8, 2.3, noise(n, [(8, 1), (3, .4)], 76) - np.clip(d - 3, 0, 30) * .13); face = sm(2.4, 4.4, d); q = np.abs(noise(n, [(7, 1), (15, .8)], 77)); craze = (1 - sm(0, .03, q)) * (r[..., 0] > .55) * .16; pool = 1 - np.clip((d - 4) / 12, 0, 1)
    tone = .40 * (1 + (r[..., 2] - .5) * .15 + big * .025 + mid * .012 + fine * .008 - pool * .12) * (1 - craze); col = over(rgb(tone, (1, .74, .54)), np.array([.36, .17, .10]), chip * .8)
    h = face * ((u - .5) * (r[..., 0] - .5) * .0036 + (v - .5) * (r[..., 1] - .5) * .0024 + wave * .00012 - pool ** 3 * .0018 - chip * .0016) - (1 - face) * .005
    save('terracotta', over(rgb(.25 + fine * .02, (1, .9, .78)), col, face), h, .30 + craze * .8 + mid * .02 + chip * .5 + (1 - face) * .58, pm)

# --- cast concrete: form panels, tie holes, bug holes, faint pour lines
def concrete_():
    n = 2048; pm = n / 4.8; d, r, u, v = cells(n, 2, 4, 0, .25, 91); fine = noise(n, [(1.0, 1)], 92); mid = noise(n, [(26, .6), (8, .5)], 93); big = noise(n, [(150, .8), (55, .5)], 94); lap = g(np.random.default_rng(95).standard_normal((n, n)), (12, 150)); lap /= lap.std()
    bug = sm(2.5, 2.9, noise(n, [(1.8, 1)], 96)); uu, vv = np.minimum(u, 1 - u) * 2.4, np.minimum(v, 1 - v) * 1.2; tie = np.hypot(uu - .45, vv - .30); hole = 1 - sm(.014, .019, tie); halo = np.exp(-np.clip(tie - .02, 0, 1) / .035) * (1 - hole); joint = 1 - sm(1.2, 3.0, d)
    tone = .345 * (1 + (r[..., 2] - .5) * .12 + big * .045 + mid * .022 + lap * .028 + fine * .022 - bug * .30 - halo * .07) * (1 - .58 * hole) * (1 - .50 * joint); col = rgb(tone, (1, .965, .90))
    save('concrete', col, (r[..., 0] - .5) * .0010 + (u - .5) * (r[..., 1] - .5) * .004 + mid * .00016 + fine * .00006 - bug * .0016 - hole * .012 - joint * .006, .80 + fine * .025 + mid * .02 - big * .02 + bug * .1 + joint * .1, pm)

# --- satin metal cladding: folded panels with an open joint, faint oil-canning, rolled grain, handling marks (grey: the metal's colour is the material's)
def metal_():
    n = 2048; pm = n / 3.0; d, r, u, v = cells(n, 2, 2, 0, 0, 111); lines = g(np.random.default_rng(112).standard_normal((n, n)), (30, .6)); lines /= lines.std(); can = noise(n, [(150, 1), (70, .35)], 113); smear = noise(n, [(60, 1), (18, .4)], 114); sc = sm(2.7, 3.2, noise(n, [(1.6, 1)], 115))
    mm = d / pm; joint = 1 - sm(.0045, .0065, mm); fold = np.clip(1 - (mm - .006) / .012, 0, 1) * (1 - joint); inner = sm(0, .25, mm)
    tone = .60 * (1 + (r[..., 2] - .5) * .05 + lines * .012 + smear * .010 - sc * .05) * (1 - .88 * joint)
    save('metal', rgb(tone, (1, .99, .975)), can * .00042 * inner + (u - .5) * (r[..., 0] - .5) * .006 + (v - .5) * (r[..., 1] - .5) * .006 + lines * .000002 - fold ** 2 * .003 - joint * .014, .30 + lines * .02 + smear * .030 + sc * .1 + joint * .5, pm, nq=95)

# --- clipped hedge, 1.2 m: small oval leaves in layers, dark and deep between them, new growth paler on top
def hedge_():
    n = 1024; z = np.random.default_rng(151); col = rgb(np.full((n, n), .012), (.75, 1, .45)); h = np.full((n, n), -.030); rough = np.full((n, n), .85)
    for k in range(15000):
        t = k / 15000; L = z.uniform(11, 17); W = L * z.uniform(.50, .64); a = z.uniform(0, 2 * np.pi); cx, cy = z.integers(0, n, 2); R = int(L) + 2; yy, xx = np.mgrid[-R:R + 1, -R:R + 1]
        p = (xx * np.cos(a) + yy * np.sin(a)) / L; q = (-xx * np.sin(a) + yy * np.cos(a)) / W; e = p * p + q * q * (1 + .5 * p); m = e < 1; ix = np.ix_((cy + yy[:, 0]) % n, (cx + xx[0]) % n)
        lift = -.026 + .026 * t + (p * z.uniform(-1, 1) + q * z.uniform(-1, 1)) * .0035 - np.abs(q) * .0010; vein = np.exp(-(q / .09) ** 2) * (p < .85)
        tone = (.030 + .085 * t ** 1.6) * z.uniform(.72, 1.28) * (1 - .18 * np.abs(q)) + vein * .014 * t; c = rgb(tone, (z.uniform(.52, .80), 1, z.uniform(.22, .36)))
        s = col[ix]; s[m] = c[m]; col[ix] = s; s = h[ix]; s[m] = lift[m]; h[ix] = s; s = rough[ix]; s[m] = z.uniform(.42, .60); rough[ix] = s
    save('hedge', col, g(h, .8) * .45, rough, n / 1.2)

# --- grime, 8 m: broad soot (red), runs down from ledges (green), splash and scuffs near the ground (blue)
def grime_():
    n = 1024; z = np.random.default_rng(132); a = np.clip(.5 + noise(n, [(110, .8), (30, .45), (8, .2)], 131) * .2, 0, 1); b = g(z.standard_normal((n, n)), (90, 3)); b /= b.std(); c = g(z.standard_normal((n, n)), (140, 9)); c /= c.std()
    Image.fromarray((np.stack([a, np.clip(.32 + b * .2 + c * .18, 0, 1), np.clip(.35 + noise(n, [(5, .5), (18, .5)], 134) * .28, 0, 1)], -1) * 255).astype('u1')).save(out + '/grime.webp', quality=88, method=4)

for f in sys.argv[2:] or ['brick', 'ashlar', 'granite', 'terracotta', 'concrete', 'metal', 'hedge', 'grime']: globals()[f + '_']()

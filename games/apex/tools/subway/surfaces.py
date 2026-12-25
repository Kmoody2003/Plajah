"""The station's surfaces, drawn from scratch (no outside images): for each, <name>_a (colour) and <name>_n (normal x, y in red and green, roughness in blue).

  python tools/subway/surfaces.py <out dir> [name ...]

Sizes (metres a repeat): tile 1.2192 x 1.2192 (3 x 6 inch glazed tiles in running bond), frieze 0.6 x 0.5 (mosaic band), floor 3 x 3 (worn platform concrete),
tactile 0.61 x 0.61 (truncated domes), plaster 4 x 4 (painted concrete, board marks, water stains), steel 0.3 x 0.3 (riveted plate), brushed 0.5 x 0.5, grime 8 x 8.
"""
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G, map_coordinates
out = sys.argv[1]; os.makedirs(out, exist_ok=True); R = np.random.default_rng(7)
g = lambda a, s: G(a, s, mode='wrap')
def noise(n, scales, seed):
    r = np.random.default_rng(seed); a = np.zeros((n, n))
    for s, w in scales:
        k = 1
        while s / (k * 2) >= 4: k *= 2                                    # broad noise is drawn small and enlarged: the same look, a hundredth of the work
        q = g(r.standard_normal((n // k, n // k)), s / k)
        if k > 1:
            t = (np.arange(n) + .5) / k - .5; i = np.floor(t).astype(int); f = (t - i)[:, None]; m = n // k; q = q[i % m] * (1 - f) + q[(i + 1) % m] * f; f = f.T; q = q[:, i % m] * (1 - f) + q[:, (i + 1) % m] * f; q = g(q, k * .5)
        a += q / q.std() * w
    return a
def save(name, col, h, rough, px_m, q=90):
    """col 0..1 linear, h height in metres, px_m pixels a metre"""
    n = col.shape[0]; dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * px_m / 2; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * px_m / 2
    k = 1 / np.sqrt(dx**2 + dy**2 + 1); nm = np.stack([-dx * k * .5 + .5, dy * k * .5 + .5, np.clip(rough, .02, 1)], -1)   # rows run down the picture, v runs up
    c = np.clip(col, 0, 1); srgb = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
    Image.fromarray((srgb * 255 + .5).astype('u1')).save(f'{out}/{name}_a.webp', quality=q, method=6); Image.fromarray((nm * 255 + .5).astype('u1')).save(f'{out}/{name}_n.webp', quality=94, method=6)
rgb = lambda a, c: a[..., None] * np.array(c)
def cells(n, nx, ny, bond, warp, seed):
    """tile grid: distance to the nearest joint in pixels, and a random number per tile"""
    y, x = np.mgrid[0:n, 0:n] + .5; w = noise(n, [(6, 1)], seed) * warp; w2 = noise(n, [(6, 1)], seed + 1) * warp; x, y = x + w, y + w2
    fy = y / n * ny; row = np.floor(fy).astype(int); fx = x / n * nx + (row % 2) * bond; col = np.floor(fx).astype(int)
    d = np.minimum(np.minimum(fx - col, 1 - fx + col) * n / nx, np.minimum(fy - row, 1 - fy + row) * n / ny); r = np.random.default_rng(seed + 2).random((ny, nx, 4)); return d, r[row % ny, col % nx], fx - col, fy - row
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# --- glazed tile: a crowned face, a rounded edge, slightly uneven setting, crazing in some, grey joints
def tile_():
    n = 2048; d, r, u, v = cells(n, 8, 16, .5, .35, 11); pm = n / 1.2192; face = sm(1.6, 3.4, d)
    crown = -(1 - np.clip((d - 2.5) / 13, 0, 1)) ** 3 * .0011; tilt = ((u - .5) * (r[..., 0] - .5) * .1524 + (v - .5) * (r[..., 1] - .5) * .0762) * .022
    wave = noise(n, [(24, .6), (60, 1)], 21) * .000035; grain = noise(n, [(1.0, 1)], 22)
    h = (crown + tilt + wave) * face + (1 - face) * (-.0016 + grain * .00012)
    tone = .79 + (r[..., 2] - .5) * .055 + noise(n, [(120, .008)], 23) - .07 * (r[..., 2] > .965); warm = (r[..., 3] - .5) * .035 + .045 * (r[..., 2] > .965)   # a tile here and there was replaced from another batch
    chip = sm(1.75, 2.1, noise(n, [(7, 1), (2.5, .4)], 27) - np.clip(d - 3, 0, 40) * .10) * (r[..., 1] > .86); crown = crown - chip * .0009
    q = np.abs(noise(n, [(5, 1), (11, .8)], 24)); craze = (1 - sm(.0, .035, q)) * (r[..., 0] > .8) * .10
    col = np.stack([tone + warm * .4, tone * .985, tone * .925 - warm], -1) * (1 - craze[..., None]); edge = 1 - sm(2.5, 7, d); col *= (1 - .10 * edge)[..., None]; col = col * (1 - chip[..., None]) + np.array([.50, .43, .34]) * chip[..., None]
    joint = np.clip(.23 + grain * .035 + noise(n, [(40, .05)], 25), .06, .5); col = col * face[..., None] + rgb(joint, (1, .95, .86)) * (1 - face[..., None])
    save('tile', col, h, .085 + craze + .05 * sm(.6, 2, noise(n, [(30, 1)], 26)) + (1 - face) * .8 + chip * .6, pm)

# --- the mosaic band: 24 x 20 tesserae: a border, gold lines, a repeated diamond on green
def frieze_():
    n = 1024; d, r, u, v = cells(n, 24, 20, 0, .5, 31); yy, xx = np.mgrid[0:n, 0:n]; cx = (xx * 24 // n).astype(int); cy = (yy * 20 // n).astype(int)
    teal = np.array([.012, .15, .15]); lite = np.array([.09, .36, .34]); gold = np.array([.66, .40, .08]); cream = np.array([.74, .67, .50]); red = np.array([.50, .085, .03]); blk = np.array([.022, .028, .03])
    # a stepped zigzag, 12 pieces to a turn: nested chevrons of cream, gold and vermilion on teal between gold lines
    z = cy - np.abs(cx % 12 - 5.5).astype(int) * 1; col = np.broadcast_to(teal, (n, n, 3)).copy(); e = np.minimum(cy, 19 - cy)
    for mask, c in [(z % 20 == 5, cream), (z % 20 == 6, cream), (z % 20 == 7, gold), (z % 20 == 9, red), (z % 20 == 10, red), (z % 20 == 12, lite), (z % 20 == 2, lite), (e == 0, blk), (e == 1, gold), (e == 2, blk)]: col[mask] = c
    col = col * (.72 + .56 * r[..., 0:1]) + (r[..., 1:2] - .5) * .02; face = sm(1.8, 4, d)[..., None]; col = col * face + .17 * (1 - face); f = face[..., 0]
    save('frieze', col, (((u - .5) * (r[..., 2] - .5) + (v - .5) * (r[..., 3] - .5)) * .025 * .09 - (1 - np.clip((d - 2) / 8, 0, 1)) ** 3 * .0008) * f - .0012 * (1 - f), .10 + r[..., 1] * .10 + (1 - f) * .75, n / .6)

# --- platform concrete: trowelled, polished by feet, with gum, stains, hairline cracks and a saw joint each 1.5 m
def floor_():
    n = 2048; pm = n / 3; big = noise(n, [(160, .6), (70, .4)], 41); mid = noise(n, [(22, .5), (9, .4)], 42); fine = noise(n, [(1.1, 1)], 43)
    agg = sm(1.5, 2.6, noise(n, [(2.4, 1)], 44)); tone = .27 + big * .018 + mid * .012 + fine * .012 + agg * .05
    yy, xx = np.mgrid[0:n, 0:n] + .5; crack = np.zeros((n, n))
    w = noise(n, [(50, 1), (12, .35), (4, .1)], 45); wall = np.abs(w - 1.25); gate = sm(.2, 1.0, noise(n, [(170, 1)], 46)); crack = (1 - sm(.0, .022, wall)) * gate
    gum = np.zeros((n, n)); 
    for x, y, s in zip(R.random(16) * n, R.random(16) * n, R.uniform(5, 10, 16)):
        a = np.minimum(abs(xx - x), n - abs(xx - x)); b = np.minimum(abs(yy - y), n - abs(yy - y)); gum = np.maximum(gum, 1 - sm(s * .8, s, np.hypot(a, b * R.uniform(.8, 1.25)) + fine * .6))
    js = np.minimum(np.minimum(xx % (n / 2), n / 2 - xx % (n / 2)), np.minimum(yy % (n / 2), n / 2 - yy % (n / 2))); saw = 1 - sm(1.6, 3.2, js)
    stain = sm(.7, 1.9, noise(n, [(45, 1), (14, .3)], 47)); tone = tone * (1 - .10 * stain) * (1 - .35 * crack) * (1 - .55 * gum) * (1 - .7 * saw)
    save('floor', rgb(tone, (1, .955, .89)), fine * .00005 + mid * .00012 - crack * .0008 + gum * .0006 - saw * .003, .42 + fine * .035 + mid * .04 - big * .05 + stain * -.05 + gum * .18 + saw * .4, pm)

# --- the yellow warning strip: truncated domes on 61 mm centres
def tactile_():
    n = 1024; pm = n / .61; yy, xx = np.mgrid[0:n, 0:n] + .5; p = n / 10; rr = np.hypot(xx % p - p / 2, yy % p - p / 2) / pm; dome = 1 - sm(.0085, .0125, rr); wear = noise(n, [(60, .7), (8, .3)], 51); fine = noise(n, [(1.2, 1)], 52)
    dirt = np.clip(.20 + wear * .13 - dome * .2 + (1 - sm(.012, .019, rr)) * (1 - dome) * .35, 0, .85); col = np.array([.64, .40, .035]) * (1 - dirt[..., None]) + np.array([.10, .085, .06]) * dirt[..., None]
    seam = 1 - sm(2, 4, np.minimum(np.minimum(xx, n - xx), np.minimum(yy, n - yy))); save('tactile', col * (1 - .6 * seam[..., None]) * (1 + fine[..., None] * .03), dome * .005 + fine * .00006 - seam * .003, .52 + fine * .05 - dome * .14, pm)

# --- painted structural concrete: board marks, blow holes, damp stains, flaking
def plaster_():
    n = 2048; pm = n / 4; yy, xx = np.mgrid[0:n, 0:n] + .5; nb = 20; row = (yy * nb // n).astype(int); rb = np.random.default_rng(61).random((nb, 2))[row]
    bj = 1 - sm(1, 2.5, np.minimum(yy % (n / nb), n / nb - yy % (n / nb))); fine = noise(n, [(1.2, 1)], 62); big = noise(n, [(140, 1)], 63); lines = g(np.random.default_rng(64).standard_normal((n, n)), (1.2, 60)); lines /= lines.std()
    hole = sm(2.7, 3.1, noise(n, [(2.6, 1)], 65)); damp = sm(.7, 2.1, noise(n, [(75, 1), (18, .3)], 66)); ring = np.exp(-((noise(n, [(75, 1), (18, .3)], 66) - .95) / .12) ** 2)
    tone = .43 + (rb[..., 0] - .5) * .05 + big * .02 + lines * .012 + fine * .012; tone *= (1 - .5 * hole) * (1 - .25 * bj) * (1 - .13 * damp); col = rgb(tone, (1, .97, .90)) * (1 - ring[..., None] * np.array([.03, .07, .13]))
    save('plaster', col, (rb[..., 1] - .5) * .0016 + lines * .00015 - hole * .003 - bj * .0012 + fine * .00006, .80 + fine * .04 - damp * .22, pm)

# --- painted plate with two rows of rivets; scratches down to primer and rust round the heads (grey: the paint's colour is the material's)
def steel_():
    n = 512; pm = n / .3; yy, xx = np.mgrid[0:n, 0:n] + .5; p = n / 4; ry = (yy % p - p / 2) / pm; rx = np.minimum(abs(xx - n * .2), abs(xx - n * .8)) / pm; rr = np.hypot(rx, ry); head = np.sqrt(np.clip(1 - (rr / .0125) ** 2, 0, 1)); orange = noise(n, [(3, .5), (10, 1)], 71); chip = sm(2.0, 2.5, noise(n, [(7, 1), (2, .4)], 72) + (1 - sm(.012, .02, rr)) * .5)
    grime = np.exp(-np.clip(rr - .0125, 0, 1) / .003) * (rr > .0125) * .5; col = rgb(np.ones((n, n)) * .5 + orange * .02, (1, 1, 1)) * (1 - grime[..., None]); col = col * (1 - chip[..., None]) + np.array([.62, .26, .12]) * .5 * chip[..., None]
    save('steel', col, head * .008 + orange * .00006 - chip * .0002, .34 + orange * .04 + chip * .4 + grime * .3, pm)

# --- brushed stainless
def brushed_():
    n = 512; b = np.random.default_rng(81).standard_normal((n, n)); lines = g(b, (22, .55)); lines /= lines.std(); sc = sm(2.6, 3.2, noise(n, [(1.4, 1)], 82)); smear = noise(n, [(40, 1), (12, .4)], 83)
    save('brushed', rgb(.56 + lines * .022 - sc * .06, (1, .985, .955)), lines * .0000022, .29 + lines * .035 + smear * .035 + sc * .1, n / .5)

# --- grime: broad soot (red), runs down from above (green), scuffs (blue)
def grime_():
    n = 1024; r1 = np.clip(.5 + noise(n, [(110, .8), (30, .45), (8, .2)], 91) * .2, 0, 1); c = np.random.default_rng(92).standard_normal((n, n)); run = g(c, (90, 3)); run /= run.std(); run2 = g(np.random.default_rng(93).standard_normal((n, n)), (140, 9)); run2 /= run2.std()
    Image.fromarray((np.stack([r1, np.clip(.32 + run * .2 + run2 * .18, 0, 1), np.clip(.35 + noise(n, [(5, .5), (18, .5)], 94) * .28, 0, 1)], -1) * 255).astype('u1')).save(out + '/grime.webp', quality=88, method=6)

# ---- the street (tools/subway/surfaces.py public/games/apex/tex/street walk kerb street) ----
def cracks(n, seed, wide, share):
    """thin wandering lines: where a warped broad noise crosses zero, kept in a share of the area"""
    w = noise(n, [(110, 1), (30, .35), (8, .10), (2, .03)], seed); gy, gx = np.gradient(w); d = np.abs(w) / (np.hypot(gx, gy) + 1e-6)
    return (1 - sm(wide * .5, wide * 1.6, d)) * sm(share, share + .5, noise(n, [(190, 1)], seed + 1))
# --- sidewalk, 3.4 m: 2 x 2 slabs, broom finished across the walk, a smooth trowelled border, tooled joints
def walk_():
    n = 2048; pm = n / 3.4; s = n // 2; r = np.random.default_rng(61); yy, xx = np.mgrid[0:n, 0:n] + .5
    broom = g(r.standard_normal((n, n)), (.8, 26)); broom /= broom.std(); b2 = g(r.standard_normal((n, n)), (1.6, 60)); broom = broom * .75 + b2 / b2.std() * .5
    dx, dy = np.minimum(xx % s, s - xx % s) / pm, np.minimum(yy % s, s - yy % s) / pm; d = np.minimum(dx, dy); wob = noise(n, [(14, 1)], 62) * .0012
    border = 1 - sm(.045, .056, d + wob); joint = 1 - sm(.0030, .0075, d + wob * .5); lip = (1 - sm(.006, .020, d)) * (1 - joint)
    fine = noise(n, [(1.0, 1)], 63); sand = noise(n, [(2.2, 1)], 64); mid = noise(n, [(26, .6), (9, .4)], 65); big = noise(n, [(170, .6), (70, .5)], 66)
    worn = sm(.5, 2.0, noise(n, [(60, .8), (16, .4)], 67)); stone = sm(1.35, 1.9, noise(n, [(3.2, 1)], 68)) * worn                      # the cream worn off, the aggregate shows
    crk = cracks(n, 69, 1.1, 1.15) * .8; pit = sm(2.75, 3.1, noise(n, [(1.9, 1)], 71)); stain = sm(.9, 2.2, noise(n, [(38, 1), (9, .25)], 72))
    gum = np.zeros((n, n))
    for x, y, q in zip(r.random(9) * n, r.random(9) * n, r.uniform(6, 11, 9)):
        a, b = np.minimum(abs(xx - x), n - abs(xx - x)), np.minimum(abs(yy - y), n - abs(yy - y)); gum = np.maximum(gum, 1 - sm(q * .8, q, np.hypot(a, b * 1.15) + fine * .7))
    ridge = broom * (1 - border) * (1 - .55 * worn)
    tone = .435 + big * .014 + mid * .012 + sand * .010 + fine * .008 + ridge * .013 + stone * r.uniform(-.09, .07, (n, n)) + border * .012
    for j in range(2):
        for i in range(2): tone[j * s:(j + 1) * s, i * s:(i + 1) * s] *= [1.03, .965, .99, 1.04][j * 2 + i]
    tone *= (1 - .10 * stain) * (1 - .62 * joint) * (1 - .10 * lip) * (1 - .45 * crk) * (1 - .35 * pit) * (1 - .42 * gum)
    col = rgb(tone, (1, .972, .915)); col[..., 0] += stone * .012
    save('walk', col, ridge * .00016 + sand * .00006 + mid * .0002 + stone * .0005 - joint * .007 - lip * .0014 - crk * .0010 - pit * .0010 + gum * .0007, .80 + fine * .03 + mid * .02 - worn * .06 - border * .07 - gum * .12 + joint * .14, pm)
# --- curb stone, 1.2 m: sawn grey granite, a joint each length, knocked arrises are the mesh's own
def kerb_():
    n = 1024; pm = n / 1.2; yy, xx = np.mgrid[0:n, 0:n] + .5; a = noise(n, [(3.0, 1), (1.4, .5)], 81); b = noise(n, [(2.4, 1), (1.1, .4)], 82); fine = noise(n, [(1.0, 1)], 83); mid = noise(n, [(24, .7), (80, .6)], 84)
    dark = sm(1.0, 1.4, a); light = sm(.95, 1.4, b) * (1 - dark); pink = sm(1.35, 1.7, noise(n, [(3.4, 1)], 85)) * (1 - dark); d = np.minimum(xx, n - xx) / pm; joint = 1 - sm(.003, .007, d + mid * .0006); chip = sm(1.9, 2.3, noise(n, [(11, 1), (3, .4)], 86) + (1 - sm(.0, .05, d)) * .7)
    tone = .40 + mid * .012 + fine * .012 - dark * .15 + light * .09 + chip * .05; col = rgb(tone * (1 - .55 * joint), (1, .985, .95)); col[..., 0] += pink * .035
    save('kerb', col, fine * .00008 + a * .00012 + mid * .0002 - joint * .006 - chip * .0016, .66 + fine * .04 + chip * .16 - dark * .08 + joint * .2, pm)
# --- street asphalt, 3 m: crushed stone in a worn binder, polished tops, fine cracks
def street_():
    from scipy.spatial import cKDTree
    n = 2048; pm = n / 3.0; r = np.random.default_rng(91); m = 62000; P = r.random((m, 2)) * n; T = cKDTree(P, boxsize=n); yy, xx = np.mgrid[0:n:1, 0:n:1] + .5
    D, I = T.query(np.stack([yy.ravel(), xx.ravel()], -1), k=2, workers=4); d0, d1, i0 = D[:, 0].reshape(n, n), D[:, 1].reshape(n, n), I[:, 0].reshape(n, n); q = r.random((m, 4)); edge = d1 - d0
    size = .35 + q[i0, 0] * .9; stone = sm(1.0, 2.6, edge * size - .8); top = np.clip(1 - d0 / 7.0, 0, 1) * stone; fine = noise(n, [(1.0, 1)], 92); mid = noise(n, [(24, .6), (8, .3)], 93); big = noise(n, [(190, .7), (80, .5)], 94)
    worn = np.clip(.55 + big * .12 + mid * .08, 0, 1); show = stone * (q[i0, 1] < .35 + .5 * worn); crk = cracks(n, 95, 1.3, .9); tint = q[i0, 2:4]
    tone = .066 + big * .003 + mid * .003 + fine * .005 + show * (.018 + q[i0, 2] ** 3 * .13) * (.55 + .45 * worn); tone *= (1 - .55 * crk) * (1 - .25 * (1 - stone))
    col = np.clip(np.stack([tone * (1 + .07 * (tint[..., 1] - .4)), tone * 1.0, tone * (.965 - .06 * (tint[..., 1] - .5))], -1), 0, 1)
    save('street', col, top * .0011 * (.5 + size * .5) + fine * .00006 + mid * .0003 - crk * .0022, .86 + fine * .03 - show * worn * .16 + crk * .08, pm)

for f in sys.argv[2:] or ['tile', 'frieze', 'floor', 'tactile', 'plaster', 'steel', 'brushed', 'grime']: globals()[f + '_'](); print(f, [os.path.getsize(f'{out}/{q}') // 1024 for q in os.listdir(out) if q.startswith(f)], 'KB')

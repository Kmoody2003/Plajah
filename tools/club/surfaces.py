"""The Blue Lantern rooms' surfaces, drawn from scratch (no outside images): for each, <name>_a (colour) and <name>_n (normal x, y in red and green, roughness in blue).

  python tools/club/surfaces.py <out dir> [name ...]

Most are drawn pale and without a hue of their own, so one set serves all four rooms: each room multiplies them by its own colours (clubTints in
services/jazz/club/clubKit.ts). Sizes (metres a repeat) are CLUB_TILE in the same file: lacquer 1.2, brass 0.5, plaster 3, ceiling 1 (four pressed panels),
boards 2.4 (120 mm planks), parquet 1.2 (300 x 75 mm herringbone), shell 2, chevron 1 x 0.25 (the band), velvet 1, darkWood 2 (100 mm stage boards), tableTop 0.6,
leather 0.6 (150 mm channels), carpet 1.2. sunburst and mirror are laid once over their piece.
"""
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter as G
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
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
def lines(n, along, across, seed, axis=0):
    """streaks: noise drawn out along one axis (0 = down the picture)"""
    a = g(np.random.default_rng(seed).standard_normal((n, n)), (along, across) if axis == 0 else (across, along)); return a / a.std()
def save(name, col, h, rough, px_m, q=90, wrap=True):
    """col 0..1 linear, h height in metres, px_m pixels a metre (a pair where the two axes differ: across, down)"""
    px, py = (px_m, px_m) if np.isscalar(px_m) else px_m
    if wrap: dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * px / 2; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * py / 2
    else: dy, dx = np.gradient(h); dx *= px; dy *= py
    k = 1 / np.sqrt(dx**2 + dy**2 + 1); nm = np.stack([-dx * k * .5 + .5, dy * k * .5 + .5, np.clip(np.broadcast_to(rough, h.shape), .02, 1)], -1)   # rows run down the picture, v runs up
    c = np.clip(col, 0, 1); srgb = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
    Image.fromarray((srgb * 255 + .5).astype('u1')).save(f'{out}/{name}_a.webp', quality=q, method=6); Image.fromarray((nm * 255 + .5).astype('u1')).save(f'{out}/{name}_n.webp', quality=94, method=6)
rgb = lambda a, c: a[..., None] * np.array(c)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def cracks(n, seed, wide, share):
    """thin wandering lines: where a warped broad noise crosses zero, kept in a share of the area"""
    w = noise(n, [(110, 1), (30, .35), (8, .10), (2, .03)], seed); gy, gx = np.gradient(w); d = np.abs(w) / (np.hypot(gx, gy) + 1e-6)
    return (1 - sm(wide * .5, wide * 1.6, d)) * sm(share, share + .5, noise(n, [(190, 1)], seed + 1))

# --- piano lacquer: a deep polish with the faintest orange peel, wiping swirls, a little dust
def lacquer_():
    n = 1024; peel = noise(n, [(5, 1), (14, .6)], 11); sw = lines(n, 30, .6, 12) * .6 + lines(n, 30, .6, 13, 1) * .6; smudge = sm(.5, 1.9, noise(n, [(46, 1), (13, .4)], 14)); dust = sm(2.7, 3.1, noise(n, [(1.1, 1)], 15))
    tone = .8 + noise(n, [(160, .012)], 16) + dust * .12 - smudge * .02
    save('lacquer', rgb(tone, (1, 1, 1)), peel * .0000045, .055 + np.abs(sw) * .035 + smudge * .075 + dust * .35, n / 1.2)

# --- brass: brushed along its length, tarnished in patches, finger marks, a few dark pits
def brass_():
    n = 512; br = lines(n, .55, 24, 21); tar = sm(.9, 2.3, noise(n, [(52, 1), (14, .5)], 22)); pit = sm(2.5, 2.9, noise(n, [(1.6, 1)], 23)); fing = sm(1.2, 2.0, noise(n, [(18, 1), (6, .3)], 24))
    tone = .86 + br * .02 - pit * .4; col = rgb(tone, (1, 1, 1)) * (1 - tar[..., None] * np.array([.16, .25, .42]))
    save('brass', col, br * .0000025 - pit * .00006, .2 + br * .035 + tar * .2 + pit * .3 + fing * .08, n / .5)

# --- painted plaster: trowel sweeps under the paint, hairline cracks, smoke staining that gathered over the years
def plaster_():
    n = 2048; pm = n / 3; fine = noise(n, [(1.1, 1)], 31); big = noise(n, [(150, 1)], 32); tr = lines(n, 46, 9, 33) * .6 + lines(n, 60, 12, 34, 1) * .5 + noise(n, [(20, .5)], 35)
    crk = cracks(n, 36, 1.0, 1.35); stain = sm(.7, 2.2, noise(n, [(95, 1), (26, .3)], 38)); roller = lines(n, 2.2, 70, 39)
    tone = (.82 + big * .016 + fine * .008 + roller * .006) * (1 - .12 * stain) * (1 - .45 * crk)
    save('plaster', rgb(tone, (1, 1, 1)) * (1 - stain[..., None] * np.array([.0, .03, .10])), tr * .00028 + fine * .00004 + roller * .00003 - crk * .0005, .74 + fine * .04 - stain * .06 + crk * .1, pm)

# --- the ceiling: pressed tin, four 500 mm panels a repeat: a beaded edge, a stepped square, a rayed boss; painted, dust in the hollows, a nail at each corner
def ceiling_():
    n = 1024; p = n / 2; yy, xx = np.mgrid[0:n, 0:n] + .5; u = (xx % p) / p * 2 - 1; v = (yy % p) / p * 2 - 1; r = np.maximum(abs(u), abs(v)); rc = np.hypot(u, v); th = np.arctan2(v, u)
    bump = lambda a, b, e=.02: sm(a - e, a + e, r) * (1 - sm(b - e, b + e, r))
    h = bump(.88, .95) * .004 + (1 - sm(.74, .78, r)) * .003 + (1 - sm(.58, .62, r)) * .003 + (sm(.0, .6, np.cos(th * 16)) * (1 - sm(.40, .44, rc)) * sm(.10, .14, rc)) * .0025 + np.sqrt(np.clip(1 - (rc / .12) ** 2, 0, 1)) * .006
    nail = np.sqrt(np.clip(1 - (np.hypot(abs(u) - .965, abs(v) - .965) / .022) ** 2, 0, 1)); h = h + nail * .003; dent = noise(n, [(60, 1)], 41) * .0006; h = h + dent
    hollow = np.clip((g(h, 7) - h) / .0012, 0, 1); fine = noise(n, [(1.1, 1)], 42); flake = sm(2.2, 2.6, noise(n, [(9, 1), (2.5, .4)], 43) + hollow * .4)
    tone = (.84 + fine * .01 + noise(n, [(120, .02)], 44)) * (1 - .45 * hollow) * (1 - sm(.985, 1.0, r) * .6); col = rgb(tone, (1, 1, 1)) * (1 - flake[..., None]) + np.array([.42, .27, .16]) * flake[..., None]
    save('ceiling', col, h, .5 + fine * .04 + hollow * .2 + flake * .25, n / 1.0)

def planks(name, n, size, width, seed, worn_k, gap=.0012):
    """boards running down the picture: per board its own tone and figure, butt joints, nails, gaps that hold dirt, the finish worn off in lanes"""
    r = np.random.default_rng(seed); pm = n / size; nb = round(size / width); pw = n / nb; yy, xx = np.mgrid[0:n, 0:n] + .5; b = np.minimum((xx // pw).astype(int), nb - 1); xl = xx / pw - b
    off = r.random(nb) * n; yo = (yy + off[b]) % n; tone_b = r.normal(0, .055, nb)[b]; hue = r.normal(0, .03, nb)[b]
    grain = lines(n, 70, 1.1, seed + 1); low = lines(n, 260, 14, seed + 2); cath = np.sin(low * 5 + xl * 9 + r.random(nb)[b] * 6.28); fine = noise(n, [(1.0, 1)], seed + 3)
    nj = 2; jp = (r.random((nb, nj)) * n)[b]; dj = np.min(np.minimum(np.abs(yy[..., None] - jp), n - np.abs(yy[..., None] - jp)), -1)
    dg = np.minimum(xl, 1 - xl) * pw; gapm = np.maximum(1 - sm(gap * pm * .5, gap * pm * 1.4, dg), 1 - sm(.6, 1.6, dj)); lip = (1 - sm(2, 7, np.minimum(dg, dj))) * (1 - gapm)
    nail = (np.hypot(np.minimum(abs(xl - .22), abs(xl - .78)) * pw, np.maximum(dj - .018 * pm, 0) - 0) < .0028 * pm) & (dj > .012 * pm) & (dj < .024 * pm)
    worn = sm(.2, 1.6, noise(n, [(130, 1), (36, .45)], seed + 4)) * worn_k; scuff = sm(1.6, 2.4, lines(n, 3, 26, seed + 5, 1) + lines(n, 26, 3, seed + 6)) * (.4 + worn)
    tone = (.80 + tone_b + grain * .03 + cath * .028 + fine * .01) * (1 + worn * .07) * (1 - .78 * gapm) * (1 - .08 * lip) * (1 - .6 * nail) * (1 - .10 * scuff)
    col = np.stack([tone * (1 + hue * .5), tone, tone * (1 - hue)], -1) * (1 - worn[..., None] * np.array([.0, .02, .05]))
    save(name, col, grain * .00003 * (1 + 3 * worn) + fine * .00002 - gapm * .0022 - lip * .0002 + tone_b * .0008 - nail * .0006, .30 + worn * .34 + grain * .03 + scuff * .14 + gapm * .4 + fine * .02, pm)
def boards_(): planks('boards', 2048, 2.4, .12, 51, 1.0)
def darkWood_(): planks('darkWood', 1024, 2.0, .1, 61, 1.25, .0008)

# --- the dance floor: herringbone oak, 300 x 75 mm blocks, waxed and danced on
def parquet_():
    n = 1024; w = n / 16; L = 4; yy, xx = np.mgrid[0:n, 0:n] + .5; x = xx / w; y = yy / w; s = np.floor(x).astype(int); t = np.floor(y).astype(int); d = (s - t) % (2 * L); hz = d < L
    x0 = s - d; y0 = t - (2 * L - 1 - d); u = np.where(hz, (x - x0) / L, x - s); v = np.where(hz, y - t, (y - y0) / L)
    e = np.where(hz, np.minimum(np.minimum(v, 1 - v), np.minimum(u, 1 - u) * L), np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v) * L)) * w
    R = np.random.default_rng(71).random((16, 16, 2, 3)); q = np.where(hz[..., None], R[t % 16, x0 % 16, 0], R[y0 % 16, s % 16, 1])
    gr = np.where(hz, lines(n, 1.0, 40, 72), lines(n, 40, 1.0, 73)); ray = np.where(hz, lines(n, 2.4, 9, 74), lines(n, 9, 2.4, 75)); fine = noise(n, [(1.0, 1)], 76)
    gapm = 1 - sm(.5, 1.5, e); lip = (1 - sm(1.5, 5, e)) * (1 - gapm); worn = sm(-1.2, 2.2, noise(n, [(150, 1), (40, .3)], 77))
    tone = (.80 + (q[..., 0] - .5) * .17 + gr * .03 + sm(1.3, 2.2, ray) * .05 + fine * .008) * (1 - .7 * gapm) * (1 - .06 * lip)
    col = np.stack([tone * (1 + (q[..., 1] - .5) * .06), tone, tone * (1 - (q[..., 1] - .5) * .12)], -1)
    save('parquet', col, gr * .00002 + (q[..., 2] - .5) * .0005 - gapm * .0012 - lip * .00015, .2 + worn * .1 + np.abs(gr) * .03 + gapm * .5 + fine * .015, n / 1.2)

# --- the bandshell's plaster: smooth, with a scale pattern stencilled in a paint that catches the light
def shell_():
    n = 1024; pm = n / 2; yy, xx = np.mgrid[0:n, 0:n] + .5; R = n / 8; row = np.floor(yy / (R * .5)).astype(int); best = np.full((n, n), 9e9)
    for dr in (0, -1, -2):                                                  # each scale covers the ones in the two rows above it (v runs up: down the picture is up the wall)
        rr = row + dr; cy = (rr + 2) * R * .5; cx = (np.floor((xx - (rr % 2) * R) / (2 * R)) + .5) * 2 * R + (rr % 2) * R; dd = np.hypot(xx - cx, yy - cy); best = np.where((dd < R) & (best > 8e9), dd, best)
    dd = np.where(best > 8e9, R, best); line = (1 - sm(1.2, 2.6, np.abs((dd % (R / 4)) - R / 8))) * sm(R * .2, R * .28, dd) + (1 - sm(1.5, 3.2, np.abs(dd - R + 2)))
    line = np.clip(line, 0, 1); fine = noise(n, [(1.1, 1)], 81); big = noise(n, [(140, 1)], 82); tr = lines(n, 40, 8, 83); rub = sm(.4, 1.8, noise(n, [(60, 1), (15, .4)], 84))
    line *= 1 - .6 * rub; tone = .72 + big * .015 + fine * .008 + line * .26
    save('shell', rgb(tone, (1, 1, 1)), tr * .0002 + fine * .00003 + line * .00012, .7 + fine * .03 - line * .42, pm)

# --- the sunburst behind the band: rays in two golds and a cool silver, laid as leaf in 80 mm squares, round a pale sun. u across (0.5 the middle), v up the radius
def sunburst_():
    W, H = 1024, 512; yy, xx = np.mgrid[0:H, 0:W] + .5; X = xx / W * 2 - 1; Y = 1 - yy / H; r = np.hypot(X, Y); th = np.arctan2(Y, X); k = np.floor(th / np.pi * 28).astype(int); f = th / np.pi * 28 - k
    gold = np.array([.80, .52, .13]); deep = np.array([.44, .25, .055]); silver = np.array([.50, .57, .66]); sun = np.array([.90, .74, .36])
    col = np.where((k % 2 == 0)[..., None], gold, deep); col = np.where((k % 7 == 3)[..., None], silver, col); edge = 1 - sm(.03, .09, np.minimum(f, 1 - f))
    ring = (1 - sm(.004, .009, np.abs(r - .22))) + (1 - sm(.003, .007, np.abs(r - .58))) + (1 - sm(.003, .007, np.abs(r - .86))); insun = 1 - sm(.205, .215, r); col = col * (1 - insun[..., None]) + sun * insun[..., None]
    Rn = np.random.default_rng(91); cs = 26; leaf = Rn.uniform(.84, 1.12, (H // cs + 2, W // cs + 2))[(yy // cs).astype(int), (xx // cs).astype(int)]; seam = 1 - sm(.4, 1.4, np.minimum(xx % cs, yy % cs))
    n2 = noise(1024, [(1.2, 1)], 92)[:H]; rub = sm(.9, 2.0, noise(1024, [(40, 1), (10, .4)], 93)[:H]); dark = np.clip(edge * (1 - insun) * .55 + ring * .7, 0, 1)
    col = col * leaf[..., None] * (1 - .25 * seam[..., None]) * (1 + n2[..., None] * .03); col = col * (1 - rub[..., None] * .35) + np.array([.16, .07, .04]) * rub[..., None] * .35; col = col * (1 - dark[..., None]) + np.array([.02, .017, .015]) * dark[..., None]
    h = (k % 2 == 0) * .003 * (1 - insun) * (1 - edge) + insun * .005 + n2 * .00003 - seam * .00004
    save('sunburst', col, h, .22 + rub * .3 + dark * .35 + (leaf - 1) * .2 + n2 * .02, (W / 2, H), wrap=False)

# --- the band that runs round the room: a stepped zigzag in gilt, cream and vermilion on deep blue, between gilt lines. One turn a metre, 250 mm tall
def chevron_():
    W, H = 1024, 256; yy, xx = np.mgrid[0:H, 0:W] + .5; P = W / 4; s = 16; cx = np.floor(xx / s); cy = np.floor(yy / s); z = (cy - np.abs((cx % (P / s)) - (P / s - 1) / 2)).astype(int); e = np.minimum(yy, H - yy)
    blue = np.array([.022, .04, .13]); gold = np.array([.62, .40, .10]); cream = np.array([.66, .59, .43]); red = np.array([.42, .06, .03]); blk = np.array([.012, .012, .014])
    col = np.broadcast_to(blue, (H, W, 3)).copy(); gilt = np.zeros((H, W))
    for m, c, gl in [(z % 8 == 1, cream, 0), (z % 8 == 2, gold, 1), (z % 8 == 4, red, 0), (z % 8 == 5, gold, 1), (e < 26, blk, 0), ((e > 8) & (e < 20), gold, 1)]: col[m] = c; gilt[m] = gl
    Rn = np.random.default_rng(101); fine = noise(1024, [(1.1, 1)], 102)[:H]; chip = sm(2.2, 2.6, noise(1024, [(8, 1), (2.5, .4)], 103)[:H]); rub = sm(.6, 2.0, noise(1024, [(50, 1), (12, .4)], 104)[:H]) * gilt
    col = col * (1 + fine[..., None] * .04) * (1 - rub[..., None] * .4); col = col * (1 - chip[..., None]) + np.array([.52, .49, .44]) * chip[..., None]
    hb = g(gilt, 1.2) * .0018 - chip * .0005 + fine * .00003; hb[:, 0] = hb[:, -1] = (hb[:, 0] + hb[:, -1]) / 2
    save('chevron', col, hb, .58 - gilt * .3 + rub * .25 + chip * .3 + fine * .03, (W / 1.0, H / .25))

# --- the back-bar mirror: old plate in six bevelled panels, the silver going at the edges and in spots. Laid once over the mirror
def mirror_():
    W, H = 2048, 512; yy, xx = np.mgrid[0:H, 0:W] + .5; pw = W / 6; dj = np.minimum(np.minimum(xx % pw, pw - xx % pw), np.minimum(yy, H - yy)); joint = 1 - sm(.8, 2.0, dj); bev = (1 - sm(0, 16, dj)) * (1 - joint)
    nz = np.tile(noise(512, [(22, 1), (6, .5), (2, .3)], 111), (1, 4)); nb = np.tile(noise(512, [(70, 1)], 112), (1, 4)); fox = sm(1.9, 2.7, nz + (1 - sm(3, 46, dj)) * 1.6 + nb * .5); speck = sm(2.7, 3.1, np.tile(noise(512, [(1.5, 1)], 113), (1, 4)))
    lost = np.clip(fox + speck * .7, 0, 1); col = np.array([.93, .93, .91]) * (1 - lost[..., None]) + np.array([.13, .10, .075]) * lost[..., None]; col = col * (1 - joint[..., None] * .9)
    wav = np.tile(noise(512, [(90, 1), (30, .3)], 114), (1, 4)); h = wav * .00005 - bev * .0016 * (1 - sm(0, 16, dj)) - joint * .002
    save('mirror', col, h, .025 + lost * .5 + joint * .4, (W / 6.0, H / 1.5), wrap=False, q=92)

# --- velvet: a deep pile that shows where it has been brushed
def velvet_():
    n = 512; fine = noise(n, [(.9, 1)], 121); st = lines(n, 46, 2.2, 122); br = sm(.3, 1.6, noise(n, [(40, 1), (12, .5)], 123))
    save('velvet', rgb(.74 + st * .05 + fine * .06 + br * .12, (1, 1, 1)), fine * .00018 + st * .0001, .93 - br * .1 + fine * .02, n / 1.0)

# --- a café table: walnut veneer under old varnish, with the rings glasses left
def tableTop_():
    n = 512; pm = n / .6; yy, xx = np.mgrid[0:n, 0:n] + .5; w = noise(n, [(60, 1), (20, .5)], 131); fig = np.sin(w * 7 + lines(n, 3, 40, 132, 1) * 1.2); fine = noise(n, [(1.0, 1)], 133); Rn = np.random.default_rng(134); ring = np.zeros((n, n))
    for x, y, rr in zip(Rn.random(5) * n, Rn.random(5) * n, Rn.uniform(.031, .038, 5) * pm):
        a = np.minimum(abs(xx - x), n - abs(xx - x)); b = np.minimum(abs(yy - y), n - abs(yy - y)); ring = np.maximum(ring, (1 - sm(1.2, 3.0, np.abs(np.hypot(a, b) - rr))) * sm(-.6, .9, noise(n, [(14, 1)], int(x))))
    scr = sm(2.0, 2.7, lines(n, 22, .7, 135) + lines(n, .7, 22, 136)); tone = .78 + fig * .07 + fine * .012 + ring * .10 - scr * .05
    save('tableTop', np.stack([tone * 1.02, tone, tone * .95], -1), fine * .00001 - scr * .00004, .13 + ring * .22 + scr * .2 + np.abs(fig) * .02, pm)

# --- leather: upright padded channels 150 mm wide, a fine grain, creases, the crowns rubbed pale
def leather_():
    n = 512; pm = n / .6; yy, xx = np.mgrid[0:n, 0:n] + .5; f = (xx % (n / 4)) / (n / 4); roll = np.sqrt(np.clip(1 - (2 * f - 1) ** 2, 0, 1)); seam = 1 - sm(.02, .07, np.minimum(f, 1 - f))
    grain = noise(n, [(1.3, 1), (2.6, .6)], 141); cr = cracks(n, 142, .9, .7) * roll; rubd = sm(.75, 1.0, roll) * sm(-.5, 1.2, noise(n, [(50, 1)], 144))
    tone = (.78 + grain * .03 + rubd * .13) * (1 - .55 * seam) * (1 - .3 * cr)
    save('leather', rgb(tone, (1, 1, 1)), roll * .014 + grain * .00012 - cr * .0005, .40 + grain * .05 - rubd * .12 + seam * .2 + cr * .1, pm)

# --- the theatre's carpet: fans in old gold and night blue on wine red, woven
def carpet_():
    n = 1024; pm = n / 1.2; yy, xx = np.mgrid[0:n, 0:n] + .5; R = n / 4; row = np.floor(yy / (R * .5)).astype(int); best = np.full((n, n), 9e9)
    for dr in (0, -1, -2):
        rr = row + dr; cy = (rr + 2) * R * .5; cx = (np.floor((xx - (rr % 2) * R) / (2 * R)) + .5) * 2 * R + (rr % 2) * R; dd = np.hypot(xx - cx, yy - cy); best = np.where((dd < R) & (best > 8e9), dd, best)
    q = np.clip(best / R, 0, 1); band = np.floor(q * 6).astype(int); wine = np.array([.15, .018, .03]); gold = np.array([.36, .23, .07]); navy = np.array([.02, .035, .11]); cream = np.array([.42, .36, .25])
    col = np.broadcast_to(wine, (n, n, 3)).copy()
    for m, c in [(band == 5, gold), (band == 3, navy), (band == 1, gold), (band == 0, cream)]: col[m] = c
    tuft = noise(n, [(1.4, 1)], 151); weave = np.sin(xx * 2 * np.pi / 5.33) * np.sin(yy * 2 * np.pi / 5.33); trod = sm(.3, 1.6, noise(n, [(140, 1), (40, .4)], 152))
    col = col * (1 + tuft[..., None] * .12 + weave[..., None] * .05) * (1 - trod[..., None] * .18) + trod[..., None] * .008
    save('carpet', col, tuft * .0005 + weave * .0003, .95, pm)

# --- old red brick, a running bond of eight by twenty-four a repeat: kiln-dark ends, some soot, lime mortar raked back, worn arrises
def brick_():
    n = 2048; pm = n / 1.8; bw, bh = n / 8, n / 24; yy, xx = np.mgrid[0:n, 0:n] + .5; warp = noise(n, [(24, 1), (7, .5)], 161)
    row = np.floor(yy / bh).astype(int); xs = xx + (row % 2) * bw / 2; col_ = np.floor(xs / bw).astype(int) % 8; fx = (xs % bw); fy = yy % bh; Rn = np.random.default_rng(162); q = Rn.random((24, 8, 4))[row, col_]
    edge = np.minimum(np.minimum(fx, bw - fx), np.minimum(fy, bh - fy)) + warp * 1.0 - (.0045 * pm) - q[..., 3] * 1.2; body = sm(-1.0, 2.2, edge); arris = 1 - sm(0, 9, edge)
    fine = noise(n, [(1.1, 1)], 163); pores = sm(1.7, 2.5, noise(n, [(2.2, 1), (5, .5)], 164)) * body; mott = noise(n, [(13, 1), (34, .8)], 165); soot = sm(.3, 2.0, noise(n, [(170, 1), (50, .4)], 166)); lime = sm(1.3, 2.3, noise(n, [(60, 1), (12, .5)], 167))
    pal = np.array([[.30, .098, .056], [.24, .070, .042], [.36, .135, .072], [.17, .052, .038], [.27, .110, .072]]); base = pal[(q[..., 0] * 5).astype(int)] * (.86 + .28 * q[..., 1])[..., None]
    c = base * (1 + mott * .10 + fine * .05)[..., None] * (1 - .45 * pores)[..., None] * (1 + arris * .16)[..., None]; c = c * (1 - lime[..., None] * .16) + np.array([.40, .35, .29]) * lime[..., None] * .16
    mortar = np.array([.30, .255, .20]) * (1 + fine * .08 + mott * .06)[..., None]; c = c * body[..., None] + mortar * (1 - body[..., None]); c = c * (1 - soot[..., None] * .38)
    save('brick', c, body * .0045 + (q[..., 2] - .5) * .0022 * body + mott * .00022 + fine * .00010 - pores * .0010 + (1 - body) * noise(n, [(3, 1)], 168) * .0002, .80 + fine * .04 - arris * .08 + pores * .1, pm)

# --- billiard cloth: worsted wool, a tight fine twill with the nap laid one way
def felt_():
    n = 1024; pm = n / .3; yy, xx = np.mgrid[0:n, 0:n] + .5; w = noise(n, [(9, 1), (3, .5)], 171); tw = np.sin((xx + yy) * 2 * np.pi / 8 + w * .5); th = np.sin((xx - yy * 3) * 2 * np.pi / 16 + w * .4)
    fuzz = lines(n, 7, .8, 172); fine = noise(n, [(.9, 1)], 173); big = noise(n, [(120, 1)], 174); tone = .80 + tw * .035 + th * .018 + fuzz * .032 + fine * .028 + big * .012
    save('felt', rgb(tone, (1, 1, 1)), tw * .00004 + th * .00002 + fuzz * .00003 + fine * .00002, .92 + fine * .02, pm)

for f in sys.argv[2:] or ['lacquer', 'brass', 'plaster', 'ceiling', 'boards', 'darkWood', 'parquet', 'shell', 'sunburst', 'chevron', 'mirror', 'velvet', 'tableTop', 'leather', 'carpet', 'brick', 'felt']:
    globals()[f + '_'](); print(f, [os.path.getsize(f'{out}/{q}') // 1024 for q in os.listdir(out) if q.startswith(f + '_')], 'KB', flush=True)

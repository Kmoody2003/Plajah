"""The 1590s building surfaces, drawn from scratch at real size (no outside images), the way Apex's subway surfaces are (games/apex/tools/subway/surfaces.py).
For each: <name>_a colour, <name>_n (normal x, y in red and green, roughness in blue), <name>_h (height in red, light reaching the hollow in green).
Heights are in metres, colours are measured reflectances (lime plaster .72, granite .32, smoked tile .10, soot-black cedar .035), so the sun lights them as it would the real thing.

  python tools/arch/surfaces.py <out dir> [name ...]

Metres a repeat: ishigaki 5 x 5 (split-faced castle stone, chinked), granite 1.2 x 1.2 (pick-dressed), shikkui 2.4 x 2.4 (trowelled lime), kawara 2 x 2 (round-and-pan smoked tiles, 6 x 7),
shitami 2 x 2 (lapped cedar boards, soot and persimmon black), timber .8 x 1.6 (adzed post, the grain runs up v), hemp .5 x .5 (tent and curtain cloth), bronze .5 x .5
"""
import os, sys
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
g = lambda a, s: gaussian_filter(a, s, mode='wrap', truncate=3)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
def noise(shape, scales, seed):
    """sum of blurred white noise, each (size in px or (y, x), weight), unit variance a layer; broad layers are drawn small and enlarged"""
    if isinstance(shape, int): shape = (shape, shape)
    r = np.random.default_rng(seed); a = np.zeros(shape)
    for s, w in scales:
        s = np.array(s if isinstance(s, tuple) else (s, s), float); k = [1, 1]
        for i in (0, 1):
            while s[i] / (k[i] * 2) >= 3 and shape[i] // (k[i] * 2) >= 16: k[i] *= 2
        q = g(r.standard_normal((shape[0] // k[0], shape[1] // k[1])), tuple(s / k))
        for ax in (0, 1):
            if k[ax] > 1:
                m = q.shape[ax]; t = (np.arange(shape[ax]) + .5) / k[ax] - .5; i = np.floor(t).astype(int); f = t - i; f = f * f * (3 - 2 * f); f = f[:, None] if ax == 0 else f[None]
                q = np.take(q, i % m, ax) * (1 - f) + np.take(q, (i + 1) % m, ax) * f
        a += (q - q.mean()) / q.std() * w
    return a
def save(name, col, h, rough, px, relief, q=90):
    """col linear 0..1, h in metres, px pixels a metre (or (y, x)), relief: the depth in metres the height picture spans"""
    py, pxx = px if isinstance(px, tuple) else (px, px)
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * pxx / 2; dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * py / 2; k = 1 / np.sqrt(dx ** 2 + dy ** 2 + 1)
    nm = np.stack([-dx * k * .5 + .5, dy * k * .5 + .5, np.clip(rough, .04, 1)], -1)
    ao = np.ones_like(h)
    for r in (.004, .012, .035, .09): s = (r * py, r * pxx); ao *= 1 - np.clip((g(h, s) - h) / r * .55, 0, .62) if min(s) > .7 else 1        # how much of the sky the hollow has lost
    c = np.clip(col, 0, 1); srgb = np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
    hh = np.clip((h - h.max()) / relief + 1, 0, 1); put = lambda a, f, q: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')).save(f'{out}/{name}_{f}.webp', quality=q, method=4)
    put(srgb, 'a', q); put(nm, 'n', 93); put(np.stack([hh, ao, ao * 0], -1), 'h', 90)
    print(name, 'colour', np.round(c.mean((0, 1)), 3), 'rough', round(float(rough.mean()), 2), 'relief', round(float(h.max() - h.min()), 4), 'KB', [os.path.getsize(f'{out}/{name}_{f}.webp') // 1024 for f in 'anh'])
rgb = lambda t, c: t[..., None] * np.array(c)
mixc = lambda a, b, k: a * (1 - k[..., None]) + np.array(b) * k[..., None]
def cells(n, P, k=3, p=4, sx=1.):
    """the nearest k seeds in a squarish metric: distances (px) and which"""
    T = cKDTree(P * [1, sx], boxsize=[n, n * sx]); y, x = np.mgrid[0:n, 0:n] + .5
    return T, lambda wy, wx: [a.reshape(n, n, k) for a in T.query(np.stack([((y + wy) % n).ravel(), ((x + wx) % n * sx % (n * sx)).ravel()], -1), k=k, p=p, workers=2)]

# --- castle stone: big split boulders laid in rough courses, faces knocked flat, small stones driven into the gaps (uchikomi-hagi)
def ishigaki():
    n = 2048; pm = n / 5.; r = np.random.default_rng(3); P = []; rows = 9
    for j in range(rows):
        m = int(r.integers(5, 8)); w = r.uniform(.72, 1.35, m); x = (np.cumsum(w) - w / 2) / w.sum() + r.random()
        for i in range(m): P.append([(j + .5 + r.uniform(-.2, .2)) * n / rows, x[i] % 1 * n])
    P = np.array(P); m = len(P); _, q = cells(n, P, 3, 4, .74); w1, w2 = noise(n, [(60, 1), (14, .22)], 4) * 9, noise(n, [(60, 1), (14, .22)], 5) * 9
    d, I = q(w1, w2); gap = (d[..., 1] - d[..., 0]) * .5 / pm; tri = (d[..., 2] - d[..., 0]) * .5 / pm; i0 = I[..., 0] % m; R = r.random((m, 8)); y, x = np.mgrid[0:n, 0:n] + .5
    near = lambda a, b: (a - b + n / 2) % n - n / 2
    uy, ux = near(y, P[i0, 0]) / pm, near(x, P[i0, 1]) / pm; e = gap + noise(n, [(5, .6), (2, .3)], 6) * .0035
    body = 1 - (1 - np.clip((e - .012) / .075, 0, 1)) ** 2.2                                                                                        # shoulders fall away to the joint
    fac = noise(n, [(46, 1), (20, .5)], 7); split = np.abs(noise(n, [(34, 1), (15, .4)], 8)); fine = noise(n, [(1., 1)], 9); grain = noise(n, [(2.4, 1), (5, .8)], 10)
    H = body * (.075 + R[i0, 0] * .045) + (uy * (R[i0, 1] - .5) + ux * (R[i0, 2] - .5)) * .13 * body + fac * .0055 * body - (1 - sm(0, .35, split)) * .009 * body + (np.abs(noise(n, [(52, 1)], 17)) * .010 - np.abs(noise(n, [((9, 26), 1)], 18)) * .0022) * body + grain * .0011 + fine * .0003
    # wedge holes: the row of slots a boulder was split along, on a few of the big stones
    hole = np.zeros((n, n))
    for i in np.where(R[:, 7] > .93)[0]:
        for k in range(4): a = np.maximum(np.abs(near(y, P[i, 0] - 34 + R[i, 3] * 12)) / 13, np.abs(near(x, P[i, 1] + (k - 1.5) * 42)) / 10); hole = np.maximum(hole, 1 - sm(.75, 1.05, a + fine * .05))
    H -= hole * .035 * body
    # the chinking: fist-sized stones in the wide joints and the corners where three meet
    Q = r.random((1150, 2)) * n; _, q2 = cells(n, Q, 2, 3, .8); D, J = q2(w1 * .5, w2 * .5); j0 = J[..., 0] % 1150; S = r.random((1150, 4)); ge = (D[..., 1] - D[..., 0]) * .5 / pm
    c = (1 - (1 - np.clip(ge / .028, 0, 1)) ** 2) * (.030 + S[j0, 0] * .022) + grain * .0010 + fine * .0003 - .002; open_ = sm(.030, .012, e) * .8 + sm(.055, .028, tri) * .6; chink = (open_ > .32) & (c > H * .92); H = np.where(chink, np.maximum(c, H), H)
    tone = np.where(chink, .20 + S[j0, 1] * .13, .185 + (R[i0, 4] - .4) * .15); warm = np.where(chink, S[j0, 2], R[i0, 5]) - .5
    crys = sm(.9, 1.6, noise(n, [(1.5, 1)], 11)) * .05 - sm(1., 1.7, noise(n, [(1.7, 1)], 12)) * .07; big = noise(n, [(150, .7), (50, .5)], 13)
    tone = tone * (1 + grain * .06 + fac * .05 + big * .05) + crys * .7; col = np.stack([tone * (1.02 + warm * .09), tone * (1 + warm * .035), tone * (.94 - warm * .10)], -1)
    iron = sm(.9, 2.2, noise(n, [((44, 18), 1), (8, .4)], 14)) * (R[i0, 6] > .5); col *= 1 - iron[..., None] * np.array([.07, .18, .29])                    # rust weeping from the feldspar
    deep = sm(.034, .004, H); col = mixc(col, [.045, .036, .025], deep * .85)                                                                              # earth and dark in the joints
    disc = np.zeros((n, n)); lt = np.zeros((n, n)); 
    for a, b, s in zip(r.random(230) * n, r.random(230) * n, r.gamma(2.2, 4.2, 230) + 3):
        s = min(s, 26); t = int(s * 1.7) + 2; ii, jj = np.mgrid[-t:t + 1, -t:t + 1]; Y, X = (int(a) + ii) % n, (int(b) + jj) % n; dd = np.hypot(ii, jj) / s + grain[Y, X] * .13 + fine[Y, X] * .05; v = 1 - sm(.82, 1.02, dd); new = v > disc[Y, X]; disc[Y, X] = np.maximum(disc[Y, X], v); lt[Y, X] = np.where(new, .75 + .35 * sm(.55, .95, dd) , lt[Y, X])
    disc *= sm(.02, .05, H) * sm(-.6, .4, big); col = col * (1 - disc[..., None] * .78) + (disc * lt * .78)[..., None] * np.array([.37, .385, .315])
    save('ishigaki', col, H + disc * .0007, .80 + fine * .03 + grain * .02 + disc * .1 + deep * .12 - crys * .6, pm, .16)

# --- dressed granite: a sawtooth of pick strokes, crystals of quartz, feldspar and mica
def granite():
    n = 1024; pm = n / 1.2; r = np.random.default_rng(21); N = 2600; P = r.random((N, 2)) * n; _, q = cells(n, P, 2, 2, 1.); y, x = np.mgrid[0:n, 0:n] + .5
    d, I = q(noise(n, [(12, 1)], 22) * 3, noise(n, [(12, 1)], 23) * 3); i0 = I[..., 0] % N; S = r.random((N, 4)); near = lambda a, b: (a - b + n / 2) % n - n / 2; a = (S[i0, 0] - .5) * .9 + .7
    u = near(y, P[i0, 0]) * np.sin(a) + near(x, P[i0, 1]) * np.cos(a); scoop = np.clip(u / 14 + .5, 0, 1); fine = noise(n, [(.9, 1)], 24); mid = noise(n, [(7, .6), (30, .5)], 25)
    quartz = sm(.75, 1.25, noise(n, [(1.9, 1)], 26)); mica = sm(1.15, 1.5, noise(n, [(1.5, 1)], 27)); feld = sm(.9, 1.4, noise(n, [(2.3, 1)], 28)) * (1 - mica)
    H = scoop * .0021 * (.5 + S[i0, 1]) + mid * .00075 + fine * .00016 - mica * .00022; big = noise(n, [(130, 1)], 29); pit = sm(2.1, 2.7, noise(n, [(3, 1)], 30)); H -= pit * .0018
    tone = .315 + (S[i0, 2] - .5) * .03 + mid * .014 + big * .018 + quartz * .05 - mica * .19 + feld * .05 - pit * .12; col = rgb(tone, (1, .975, .925)); col[..., 0] += feld * .022
    dirt = sm(.0002, -.0024, H - g(H, 14)); col = mixc(col, [.085, .078, .058], dirt * .7); stain = sm(.6, 2., noise(n, [((70, 24), 1), (10, .3)], 31)); col *= 1 - stain[..., None] * np.array([.17, .20, .25])
    save('granite', col, H, .76 + fine * .03 - quartz * .13 - mica * .10 + dirt * .14, pm, .012)

# --- lime plaster: seven thin coats trowelled tight; laps, hairlines, a slight wave, pinholes, the odd patched area
def shikkui():
    n = 1024; pm = n / 2.4; r = np.random.default_rng(41); y, x = np.mgrid[0:n, 0:n] + .5; sweep_ = np.zeros((n, n)); lap = np.zeros((n, n)); near = lambda a, b: (a - b + n / 2) % n - n / 2
    for a, b, t, l, w in zip(r.random(130) * n, r.random(130) * n, r.normal(.35, .5, 130), r.uniform(80, 190, 130), r.uniform(24, 46, 130)):
        dy, dx = near(y, a), near(x, b); u, v = dx * np.cos(t) + dy * np.sin(t), -dx * np.sin(t) + dy * np.cos(t) + (dx / 150) ** 2 * 18; k = sm(1, .8, np.abs(u) / l) * sm(1, .75, np.abs(v) / w); ridge = np.exp(-((np.abs(v) - w * .87) / 1.6) ** 2) * sm(1, .7, np.abs(u) / l); sweep_ = sweep_ * (1 - k) + k * r.uniform(-1, 1); lap = np.maximum(lap * (1 - k * .8), ridge * r.uniform(.2, 1))
    broad = noise(n, [(90, 1), (34, .4)], 42); fine = noise(n, [(1., 1)], 43); mid = noise(n, [(5, 1)], 44); drag = noise(n, [((1., 40), 1)], 45)
    def hair(seed, wide, share): w = noise(n, [(130, 1), (30, .16), (6, .035)], seed); gy, gx = np.gradient(w); return (1 - sm(wide * .4, wide * 1.3, np.abs(w) / (np.hypot(gx, gy) + 1e-6))) * sm(share, share + .7, noise(n, [(120, 1)], seed + 9))
    crk = np.maximum(hair(46, 1.0, .5), hair(47, .8, .7)); pin = sm(2.9, 3.3, noise(n, [(1.7, 1)], 48)); damp = sm(.3, 3.0, noise(n, [(70, 1), (24, .5), (6, .25)], 49))
    H = broad * .0011 + sweep_ * .00022 + lap * .0004 + mid * .00005 + drag * .000035 + fine * .00002 - crk * .0007 - pin * .0009
    tone = .725 + sweep_ * .016 + broad * .012 + drag * .004 + fine * .006 - lap * .012; tone *= (1 - .42 * crk) * (1 - .4 * pin) * (1 - .10 * damp); col = rgb(tone, (1, .975, .915)) * (1 - damp[..., None] * np.array([.0, .015, .05]))
    save('shikkui', col, H, .68 + sweep_ * .05 + fine * .03 + mid * .015 - broad * .02 + crk * .2 + damp * .06, pm, .012)

# --- smoked clay tiles (ibushi): pans under round covers, 6 across and 7 up; the carbon skin is half metallic grey, worn matt where water runs
def kawara():
    n = 1024; pm = n / 2.; y, x = np.mgrid[0:n, 0:n] + .5; r = np.random.default_rng(61); v = 1 - y / n; cu, rv = x / n * 6, v * 7; ci = np.floor(cu + .5).astype(int) % 6; pi = np.floor(cu).astype(int); du = np.abs(cu - np.floor(cu + .5)); W = 2 / 6.
    S, T = r.random((7, 6, 6)), r.random((7, 6, 6)); row = np.floor(rv).astype(int) % 7; f = rv - np.floor(rv); cov = du * W < .072; e = du * W / .072
    jit = np.where(cov, S[row, ci, 0], T[row, pi, 0]) - .5; f2 = f; lip = 1 - f2                                                                          # each course rides over the one below: high at its foot
    round_ = .070 * np.sqrt(np.clip(1 - e ** 2, 0, 1)); pan = .030 * ((np.clip(np.abs(cu - pi - .5) * 2, 0, 1)) ** 2); fine = noise(n, [(1.1, 1)], 62); mid = noise(n, [(9, 1), (3, .4)], 63); big = noise(n, [(120, 1)], 64)
    H = np.where(cov, round_ + .016 + lip * .011, pan + lip * .030) + jit * .006 + mid * .00035 + fine * .00007; foot = sm(.045, .0, f2); joint = sm(.985, 1., f2)
    H -= joint * .012; tone = np.where(cov, .098 + (S[row, ci, 1] - .5) * .045, .092 + (T[row, pi, 1] - .5) * .05); worn = np.where(cov, sm(.5, .0, e) * .5, sm(.5, .1, np.abs(cu - pi - .5)) * .55) * (.5 + .5 * sm(-1, 1, mid))
    tone = tone * (1 + big * .06 + mid * .06 + fine * .04) + worn * .032; hue = np.where(cov, S[row, ci, 2], T[row, pi, 2]) - .5; col = np.stack([tone * (.95 + hue * .10), tone * (.985 + hue * .02), tone * (1.045 - hue * .12)], -1)
    shade = np.clip(sm(.80, 1.0, f2) * .55 + np.where(cov, sm(.86, 1, e) * .6, sm(.115, .076, du * W) * .6), 0, .9); col = mixc(col, [.030, .030, .022], shade * sm(-1.6, .6, mid + big * .6))
    lich = sm(2.25, 2.7, noise(n, [(7, 1), (2.2, .4)], 66) + big * .45 + shade * .2); col = mixc(col, [.29, .305, .235], lich * .62); moss = sm(1.5, 2.3, noise(n, [(6, .8), (2, .5)], 67) + shade * 1.7 - .25); col = mixc(col, [.050, .062, .020], moss * .85); chip = sm(2.6, 3., noise(n, [(3, 1)], 68) + foot * 1.); col = mixc(col, [.20, .185, .165], chip * .7)
    skin = np.where(cov, S[row, ci, 3], T[row, pi, 3]); save('kawara', col, H + moss * .004 + lich * .0006, .40 + skin * .16 + worn * .14 + mid * .03 + fine * .02 + shade * .3 + lich * .35 + moss * .4 + chip * .3, pm, .11)

def figure(shape, seed, rings, per, knots=5):
    """flat-sawn wood, the grain running down the picture: ring lines wandering along the board, pinched round knots. Returns (late wood 0..1, fibre, knot 0..1)"""
    H, W = shape; y, x = np.mgrid[0:H, 0:W] + .5; r = np.random.default_rng(seed); w = noise(shape, [((H * .55, W / 6), 1), ((H / 5, W / 14), .10)], seed + 1); u = x / W * rings + w * per; kn = np.zeros(shape)
    for a, b, s in zip(r.random(knots) * H, r.random(knots) * W, r.uniform(.010, .019, knots) * W):
        dy, dx = (y - a + H / 2) % H - H / 2, (x - b + W / 2) % W - W / 2; d = np.hypot(dy / 2.1, dx) / s; u += np.sign(dx) * np.exp(-(d / 2.2) ** 2) * 1.6; kn = np.maximum(kn, 1 - sm(.75, 1.05, d))
    f = u - np.floor(u); late = sm(.35, .86, f) * (1 - sm(.93, 1., f)); fib = noise(shape, [((26, .8), .8), ((70, 1.8), .6)], seed + 2); return late, fib, kn

# --- weatherboard: lapped cedar boards a foot deep, blacked with pine soot and persimmon juice, gone brown and silver where rain gets at it
def shitami():
    n = 1024; pm = n / 2.; nb = 8; late, fib, kn = figure((n, n), 81, 190, 8, 16); late, fib, kn = late.T, fib.T, kn.T; r = np.random.default_rng(82); y, x = np.mgrid[0:n, 0:n] + .5; v = (1 - y / n) * nb; b = np.floor(v).astype(int) % nb; f = v - np.floor(v)
    S = r.random((nb, 6)); sh = (S[:, 0] * n).astype(int); idx = (x.astype(int) + sh[b]) % n; yy = y.astype(int); late, fib, kn = late[yy, idx], fib[yy, idx], kn[yy, idx]
    butt = np.abs(((x / n + S[b, 1]) % 1) - .5) * n; end = 1 - sm(.8, 2.2, butt); mid = noise(n, [((9, 40), 1)], 83); big = noise(n, [((9, 150), .9), ((2.2, 60), .7), (60, .6)], 84) * .8; fine = noise(n, [(.9, 1)], 85); under = sm(.90, .995, f); foot = sm(.07, .0, f)
    chk = sm(2.3, 2.9, noise(n, [((.8, 34), 1)], 86) + sm(40, 0, butt) * .9); H = (1 - f) * .016 + late * .0007 + fib * .00016 + (S[b, 2] - .5) * .002 + mid * .0006 - end * .006 - chk * .003 + kn * .0006
    wear = np.clip(sm(-.9, 1.7, big + (S[b, 3] - .5) * 1.5 + foot * .7 + late * .45 - .2), 0, 1); black = .021 + fib * .0022 + late * .004; col = rgb(black, (1.03, 1, .95)); bare = .095 + (1 - late) * .045 + fib * .010; col = col * (1 - wear[..., None] * .62) + rgb(bare, (1.12, .98, .82)) * wear[..., None] * .62
    col *= ((1 - .7 * under) * (1 - .75 * end) * (1 - .8 * chk) * (1 - .3 * kn))[..., None]; nail = np.zeros((n, n))
    for k in range(4): nail = np.maximum(nail, 1 - sm(1.4, 2.4, np.hypot((x - (k + .5) * n / 4), (f - .16) * n / nb)))
    col = mixc(col, [.060, .032, .018], nail * .9); save('shitami', col, H + nail * .001, .66 - (1 - wear) * .13 + late * -.05 + fine * .03 + chk * .2 + under * .15, pm, .03)

# --- a squared post or beam: adze scallops across the grain, long drying checks, knots; neutral, the wood's own colour is the material's
def timber():
    H_, W_ = 2048, 1024; px = (H_ / 1.6, W_ / .8); sh = (H_, W_); late, fib, kn = figure(sh, 101, 150, 9, 6); r = np.random.default_rng(102); N = 330; P = r.random((N, 2)) * [H_, W_]; y, x = np.mgrid[0:H_, 0:W_] + .5
    T = cKDTree(P * [1, .62], boxsize=[H_, W_ * .62]); d, I = T.query(np.stack([y.ravel(), (x * .62).ravel()], -1), k=2, workers=2); d, I = d.reshape(*sh, 2), I.reshape(*sh, 2) % N; i0 = I[..., 0]; S = r.random((N, 3)); scal = np.clip((d[..., 1] - d[..., 0]) / 44, 0, 1); dy = (y - P[i0, 0] + H_ / 2) % H_ - H_ / 2
    fine = noise(sh, [(1., 1)], 103); mid = noise(sh, [((90, 14), 1)], 104); big = noise(sh, [((300, 60), 1)], 105); long = noise(sh, [((150, 1.5), 1)], 106); chk = sm(2.25, 2.75, long + .25 * big)
    H = -(scal ** .7) * .0011 * (.6 + S[i0, 0]) + dy / 60 * .0006 * (S[i0, 1] - .2) + late * .00042 + fib * .00013 + mid * .0003 - chk * .0045 + kn * .0008; tone = (.56 - late * .10 + fib * .04 + mid * .035 + big * .035 + (S[i0, 2] - .5) * .06) * (1 - .72 * chk) * (1 - .5 * kn)
    col = np.stack([tone * 1.05, tone * (.985 - late * .04), tone * (.90 - late * .10)], -1); save('timber', col, H, .64 - late * .08 + fine * .03 + mid * .03 + chk * .25 - kn * .1, px, .012)

# --- hemp cloth: plain weave, slubby yarn, washed and sun-bleached; neutral
def hemp():
    n = 1024; pm = n / .5; m = 128; y, x = np.mgrid[0:n, 0:n] + .5; a, b = noise(n, [((60, 5), 1)], 121) * .13, noise(n, [((5, 60), 1)], 122) * .13; u, v = x / n * m + a, y / n * m + b; r = np.random.default_rng(123); iu, iv = np.floor(u).astype(int) % m, np.floor(v).astype(int) % m; over = ((iu + iv) % 2) == 0
    cu, cv = np.abs(u - np.floor(u) - .5) * 2, np.abs(v - np.floor(v) - .5) * 2; slub1, slub2 = noise((n, n), [((40, 1.6), 1)], 124), noise((n, n), [((1.6, 40), 1)], 125); warp = np.sqrt(np.clip(1 - cu ** 2, 0, 1)) * (.75 + .1 * slub1) + (np.cos((v - .5 - iv) * np.pi) if False else 0); weft = np.sqrt(np.clip(1 - cv ** 2, 0, 1)) * (.75 + .1 * slub2)
    top = np.where(over, warp * (.55 + .45 * np.sqrt(np.clip(1 - cv ** 2, 0, 1))) + .12, weft * (.55 + .45 * np.sqrt(np.clip(1 - cu ** 2, 0, 1)))); hole = sm(.34, .10, top); fuzz = noise(n, [(.9, 1)], 126); broad = noise(n, [(110, 1), (30, .4)], 127); tint = r.random(m); tint2 = r.random(m); yarn = np.where(over, tint[iu], tint2[iv]) - .5
    H = top * .00055 + broad * .0006 + fuzz * .00003; tone = (.60 + yarn * .10 + broad * .022 + fuzz * .02 + np.where(over, slub1, slub2) * .022) * (.62 + .38 * sm(.15, .8, top)); save('hemp', rgb(tone, (1.03, .97, .85)), H, .88 + fuzz * .02 + hole * .08, pm, .006)

# --- cast bronze and hammered iron: neutral, the metal's colour is the material's
def bronze():
    n = 512; pm = n / .5; r = np.random.default_rng(141); N = 420; P = r.random((N, 2)) * n; _, q = cells(n, P, 2, 2, 1.); d, I = q(0, 0); f = np.clip((d[..., 1] - d[..., 0]) / 22, 0, 1); mid = noise(n, [(24, 1), (7, .5)], 142); fine = noise(n, [(1., 1)], 143); rub = sm(-.5, 1.4, mid)
    save('bronze', rgb(.62 + mid * .05 + fine * .02 - (1 - f) * .1, (1, 1, 1)), -(f ** .6) * .0005 + mid * .0002 + fine * .00003, .52 - rub * .16 + fine * .03, pm, .004)

for f in sys.argv[2:] or ['ishigaki', 'granite', 'shikkui', 'kawara', 'shitami', 'timber', 'hemp', 'bronze']: globals()[f]()

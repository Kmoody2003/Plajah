"""Trace the Apex aircraft from Kenne's reference sheets (racer/Small and Light Aircraft) into geometry: games/apex/src/air/traced.ts.

Per aircraft, from the sheet's side view: the fuselage's top and bottom line along its length (wing root bridged, the fin split off) and the fin's outline;
from the top view: the fuselage's half width along its length, the wing planform (leading and trailing edge across the span) and the tailplane planform.
Scaled to the real dimensions the sheets give (length nose to tail, span), in the game's frame: z forward (the nose tip at `noseZ`), y up from the ground
(the side view's lowest point, the wheels or skids), x the half span.
usage: python tools/trace_aircraft.py [debugDir]
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

R = 'D:/plajah game assets deign from promtps/racer/Small and Light Aircraft/'
OUT = os.path.join(os.path.dirname(__file__), '..', 'games', 'apex', 'src', 'air', 'traced.ts')

# side: crop, which way the nose points, erase boxes (labels, stray drawings); top: crop, turn to nose-up; length/span in metres; noseZ: where the nose
# tip goes in the model frame; skipFront: metres at the nose that are propeller or spinner (not body)
AC = {
    'skylark': dict(sheet='Light_aircraft_asset_sheet_7efea27c.jpg', side=((75, 405, 500, 560), 'left', []), top=((40, 105, 520, 395), None, []),
                    length=7.36, span=10.87, noseZ=3.45, skipFront=0.3),
    'pelican': dict(sheet='Light_aircraft_asset_sheet_284ab2fa.jpg',
                    side=((85, 180, 850, 510), 'right', [(520, 0, 765, 76), (88, 8, 208, 44), (288, 14, 425, 42), (148, 70, 268, 102), (632, 60, 708, 92), (128, 252, 218, 284), (512, 266, 612, 300), (0, 300, 765, 330)]),
                    top=((915, 40, 1300, 350), 'flip', [(240, 0, 385, 60), (300, 120, 385, 300)], 'edges'), length=12.7, span=15.9, noseZ=6.35, skipFront=0.45, half='left'),
    'swift': dict(sheet='Asset_sheet_of_light_aircraft_f207b778.jpg', side=((90, 160, 625, 385), 'left', []), top=((735, 70, 1295, 455), None, [(0, 200, 120, 385), (420, 200, 560, 385)]),
                  length=6.7, span=8.4, noseZ=3.55, skipFront=0.3),
    'heron': dict(sheet='Light_helicopter_asset_sheet_a7e25859.jpg', side=((870, 275, 1285, 405), 'left', []), top=((860, 70, 1285, 272), 'cw', [(0, 80, 60, 200)]),
                  length=10.9, span=None, noseZ=2.85, skipFront=0.0),
}

def mask(img, erase=()):
    a = np.asarray(img.filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32)
    border = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3), a[:, :4].reshape(-1, 3), a[:, -4:].reshape(-1, 3)])
    fg = np.abs(a - np.median(border, 0)).max(-1) > 14
    for x0, y0, x1, y1 in erase: fg[y0:y1, x0:x1] = False
    return fg

def edges(img):
    """outlines, closed and filled: for white aircraft drawn on white grid paper, where the paint barely differs from the paper"""
    import cv2
    g = cv2.cvtColor(np.asarray(img), cv2.COLOR_RGB2GRAY)
    e = cv2.Canny(cv2.GaussianBlur(g, (3, 3), 0), 60, 150) > 0
    return ndi.binary_fill_holes(ndi.binary_closing(ndi.binary_dilation(e, np.ones((3, 3))), np.ones((5, 5)), iterations=2))

def clean(fg, k=5, frac=0.12):
    fg = ndi.binary_opening(fg, np.ones((k, k)))
    lab, n = ndi.label(fg)
    if n == 0: return fg
    sizes = ndi.sum(fg, lab, range(1, n + 1)); big = sizes.max()
    fg = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= big * frac])
    holes = ndi.binary_fill_holes(fg) & ~fg; hl, hn = ndi.label(holes)
    if hn: fg |= np.isin(hl, [i + 1 for i, s in enumerate(ndi.sum(holes, hl, range(1, hn + 1))) if s < fg.sum() * 0.04])
    return fg

def runs(col):
    """the [start, end) runs of True in a column"""
    d = np.diff(np.concatenate([[0], col.astype(np.int8), [0]]))
    return list(zip(np.where(d == 1)[0], np.where(d == -1)[0]))

def smooth(v, k=5):
    v = np.asarray(v, float); p = np.pad(v, k, mode='edge'); w = np.ones(2 * k + 1) / (2 * k + 1)
    return np.convolve(p, w, 'valid')

def fit_planform(secs):
    """a wing's leading edge and chord across the span as gentle curves (a planform is straight or tapered; the trace carries struts and shadows); the
    outer tenth keeps its traced shape for the rounded tip"""
    if len(secs) < 4: return secs
    a = np.array(secs, float); x = a[:, 0]; semi = x.max(); inner = x < semi * 0.9
    out = []
    for col in (1, 2):
        cf = np.polyfit(x[inner], a[inner, col], 2 if inner.sum() > 6 else 1)
        v = np.polyval(cf, x)
        tipm = ~inner; v[tipm] = np.minimum(a[tipm, col], np.polyval(cf, x[tipm])) if col == 2 else np.polyval(cf, x[tipm])
        out.append(v)
    # the tip: the chord falls to ~45% over the outer tenth (a rounded tip), the leading edge moves back by half the loss
    ch = out[1].copy(); le = out[0].copy()
    for i in np.where(~inner)[0]:
        t = (x[i] - semi * 0.9) / (semi * 0.1); f = 1 - 0.55 * t ** 2; le[i] -= ch[i] * (1 - f) * 0.5; ch[i] *= f
    return [[round(float(xi), 3), round(float(l), 3), round(float(c), 3)] for xi, l, c in zip(x, le, ch)]

def trace_side(m, nose_left):
    """the fuselage's top and bottom along its length, following the body column by column from its deepest point outward (a run may not jump far from
    the previous column's: that keeps the propeller, the wheels and the wing struts out); the fin is what rises above the cone's top line at the tail"""
    if not nose_left: m = m[:, ::-1]
    ys, xs = np.where(m); x0, x1, gy = xs.min(), xs.max(), ys.max()
    W = x1 - x0 + 1
    top = np.full(W, np.nan); bot = np.full(W, np.nan)
    # seed: the column at 38% of the length, its biggest run
    sx = x0 + int(W * 0.38); rs = runs(m[:, sx]); a, b = max(rs, key=lambda r: r[1] - r[0])
    top[sx - x0], bot[sx - x0] = a, b
    for direction in (1, -1):
        pa, pb = a, b
        x = sx + direction
        while x0 <= x <= x1:
            best = None
            for ra, rb in runs(m[:, x]):
                ov = min(rb, pb) - max(ra, pa)
                if ov > 0 and (best is None or ov > best[2]): best = (ra, rb, ov)
            if best is None: break
            ra, rb, _ = best; h0 = pb - pa
            ra = max(ra, pa - max(2, h0 * 0.08)); rb = min(rb, pb + max(2, h0 * 0.08))   # a body grows or shrinks smoothly: clip jumps (the prop, a wheel)
            top[x - x0], bot[x - x0] = ra, rb; pa, pb = ra, rb
            x += direction
    return dict(top=top, bot=bot, x0=x0, W=W, ground=gy, m=m)

def main():
    dbg = sys.argv[1] if len(sys.argv) > 1 else None
    out = {}
    for ac, c in AC.items():
        sh = Image.open(R + c['sheet']).convert('RGB')
        (sb, nose, se) = c['side']; sm = clean(mask(sh.crop(sb), se))
        S = trace_side(sm, nose == 'left')
        L = c['length']; px = L / S['W']                                              # metres per pixel in the side view
        zs = c['noseZ'] - np.arange(S['W']) * px
        top_y = (S['ground'] - S['top']) * px; bot_y = (S['ground'] - S['bot']) * px
        ok = ~np.isnan(top_y)
        # the top view: nose up after the turn
        tb, turn, te = c['top'][:3]; tim = sh.crop(tb)
        tm = mask(tim, te)
        if len(c['top']) > 3 and c['top'][3] == 'edges': tm |= edges(tim); [tm.__setitem__((slice(y0, y1), slice(x0, x1)), False) for x0, y0, x1, y1 in te]
        if turn == 'flip': tm = tm[::-1]
        elif turn == 'cw': tm = np.rot90(tm, -1)
        tm = ndi.binary_fill_holes(clean(tm))                                              # a top view has no open gaps to keep: fill the white wings
        ys, xs = np.where(tm); ty0, ty1 = ys.min(), ys.max(); tx0, tx1 = xs.min(), xs.max()
        tL = ty1 - ty0 + 1; tpx = L / tL
        # the centre line: the fuselage's middle along its nose (the first tenth of its length; the spinner and cowl)
        cxp = float(np.median(np.where(tm[ty0 + int(tL * 0.03): ty0 + int(tL * 0.1)])[1]))
        half = c.get('half', 'right')                                                    # the half drawn cleanly (the other may be faint or overdrawn)
        semi = (cxp - tx0) if half == 'left' else (tx1 - cxp)
        tpx_span = c['span'] / (2 * semi) if c['span'] else tpx
        sgn = -1 if half == 'left' else 1; tip = tx0 if half == 'left' else tx1
        # fuselage half width at each row: the run through the centre column; where the run is far wider than its neighbours (a wing, the tailplane) it is
        # bridged afterwards
        hw = np.full(tL, np.nan)
        cx = int(round(cxp))
        for r in range(tL):
            row = tm[ty0 + r]
            if not row[cx]: continue
            a = cx; b = cx
            while a > 0 and row[a - 1]: a -= 1
            while b < len(row) - 1 and row[b + 1]: b += 1
            hw[r] = (b - a + 1) / 2 * tpx_span
        tz = c['noseZ'] - np.arange(tL) * tpx
        # wing planform: the widest rows are the wing; for each spanwise column out to the tip, its leading and trailing edge within the wing's band
        widths = np.array([((tm[ty0 + r]).sum()) for r in range(tL)])
        band = widths > 0.6 * widths.max()
        rows = np.where(band)[0]
        wing = None
        if len(rows) and c['span']:
            r0, r1 = rows.min(), rows.max()
            pad = int((r1 - r0) * 0.6) + 4
            secs = []
            for xcol in range(cx, tip + sgn, sgn * max(1, abs(tip - cx) // 24)):
                colm = tm[ty0 + max(0, r0 - pad): ty0 + min(tL, r1 + pad), xcol]
                rr = runs(colm)
                if not rr: continue
                a, b = max(rr, key=lambda q: q[1] - q[0])
                le = c['noseZ'] - (max(0, r0 - pad) + a) * tpx; chord = (b - a) * tpx
                secs.append([round(abs(xcol - cxp) * tpx_span, 3), round(le, 3), round(chord, 3)])
            wing = secs
        # tailplane: the widest rows in the rear 30%
        tail_rows = np.arange(int(tL * 0.7), tL)
        tw = widths[tail_rows]; stab = None; tr = np.array([], int)
        if len(tw) and tw.max() > 0:
            tr = tail_rows[tw > 0.6 * tw.max()]; r0, r1 = tr.min(), tr.max(); pad = int((r1 - r0) * 0.5) + 3
            cols = np.where(tm[ty0 + r0: ty0 + r1 + 1].any(0))[0]; xmax = cols.min() if half == 'left' else cols.max(); secs = []
            for xcol in range(cx, xmax + sgn, sgn * max(1, abs(xmax - cx) // 12)):
                colm = tm[ty0 + max(0, r0 - pad): ty0 + min(tL, r1 + pad), xcol]; rr = runs(colm)
                if not rr: continue
                a, b = max(rr, key=lambda q: q[1] - q[0])
                secs.append([round(abs(xcol - cxp) * tpx_span, 3), round(c['noseZ'] - (max(0, r0 - pad) + a) * tpx, 3), round((b - a) * tpx, 3)])
            stab = secs
        # the body's own half width: a fuselage is never much wider than it is deep, so a row wider than 1.25x the side view's half height there (+15 cm)
        # is a wing, tailplane, strut or rotor: bridged by interpolation
        sz, sh_ = zs[ok][::-1], ((top_y - bot_y) / 2)[ok][::-1]
        half_h = np.interp(tz, sz, sh_)
        hb = hw.copy(); hb[~(hb <= half_h * 1.25 + 0.15)] = np.nan
        good = ~np.isnan(hb)
        if good.sum() > 2: hb = np.interp(np.arange(tL), np.where(good)[0], hb[good])
        hb = smooth(hb, 3)
        root_hw = float(np.interp(rows.mean(), np.arange(tL), hb)) if len(rows) else 0.0
        if wing: wing = fit_planform([w for w in wing if w[0] > root_hw * 1.05])
        tail_hw = float(np.interp(tr.mean(), np.arange(tL), hb)) if len(tw) and tw.max() > 0 else 0.0
        if stab: stab = fit_planform([w for w in stab if w[0] > tail_hw * 1.05])
        zs_ok, top_ok, bot_ok = zs[ok], top_y[ok], bot_y[ok]
        # a skin is smooth: spikes from legs, struts, steps and labels (narrower than ~0.6 m) go with a median, then a light average
        k = max(5, int(0.6 / px) | 1)
        top_ok = smooth(ndi.median_filter(top_ok, size=k, mode='nearest'), max(2, k // 4))[:len(top_ok)]
        bot_ok = smooth(ndi.median_filter(bot_ok, size=k, mode='nearest'), max(2, k // 4))[:len(bot_ok)]
        n = len(zs_ok); i0 = int(n * 0.62)
        h0 = top_ok[i0] - bot_ok[i0]
        cone_top = np.array([bot_ok[i] + max(0.12, h0 * (1 - (i - i0) / max(1, n - 1 - i0)) * 0.9 + 0.08) if i >= i0 else top_ok[i] for i in range(n)])
        fin = [[round(float(zs_ok[i]), 3), round(float(cone_top[i]), 3), round(float(top_ok[i]), 3)] for i in range(i0, n) if top_ok[i] > cone_top[i] + 0.12]
        side = [[round(float(zs_ok[i]), 3), round(float(min(top_ok[i], cone_top[i])), 3), round(float(bot_ok[i]), 3)] for i in range(n)]
        out[ac] = dict(fin=fin,
            side=side,
            halfWidth=[[round(float(z), 3), round(float(w), 3)] for z, w in zip(tz, hb)],
            wing=wing, stab=stab, length=L, span=c['span'], noseZ=c['noseZ'],
        )
        if dbg:
            os.makedirs(dbg, exist_ok=True)
            im = np.stack([~S['m'] * 255] * 3, -1).astype(np.uint8)
            for i in range(S['W']):
                if not np.isnan(S['top'][i]): im[int(S['top'][i]), S['x0'] + i] = [255, 0, 0]; im[int(S['bot'][i]) - 1, S['x0'] + i] = [0, 0, 255]
            Image.fromarray(im).save(os.path.join(dbg, f'trace_{ac}_side.png'))
            Image.fromarray((~tm * 255).astype(np.uint8)).save(os.path.join(dbg, f'trace_{ac}_top.png'))
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('// Generated by tools/trace_aircraft.py from the reference sheets: do not edit by hand. Per aircraft, in metres (z forward, y up, x half span):\n')
        f.write('// side [z, top, bottom] of the fuselage; halfWidth [z, w]; wing and stab [x, leading-edge z, chord]; fin [z, base, top].\n')
        f.write('export interface Traced { side: number[][]; halfWidth: number[][]; wing: number[][] | null; stab: number[][] | null; fin: number[][]; length: number; span: number | null; noseZ: number }\n')
        f.write('export const TRACED: Record<string, Traced> = ' + json.dumps(out, separators=(',', ':')) + ';\n')
    print('wrote', OUT, {k: (len(v['side']), len(v['halfWidth']), len(v['wing'] or []), len(v['stab'] or [])) for k, v in out.items()})

main()

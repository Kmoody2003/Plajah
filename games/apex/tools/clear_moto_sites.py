"""Moves a motocross loop, shape and all, off what was built through it since it was planned (the scenic railway, Halcyon's airside fence).
usage (from games/apex): python tools/clear_moto_sites.py airside_ring.json        writes venues.json; a loop already in the clear stays put"""
import json, math, os, sys
import numpy as np
from PIL import Image, ImageDraw
import plan_venues as V
B = V.REGION; ven = json.load(open(os.path.join(B, 'venues.json'))); img = Image.fromarray((V.OCC * 255).astype(np.uint8)); d = ImageDraw.Draw(img)
P = lambda q: ((q[0] - V.OX) / V.MPP + V.W / 2, (q[1] - V.OZ) / V.MPP + V.H / 2)
d.polygon([P(q) for q in json.load(open(sys.argv[1]))], fill=255)
for f in ('track_roads.json', 'lumina_roads.json'):
    for r in json.load(open(os.path.join(B, f)))['roads']: d.line([P(q) for q in r['xz']], fill=255, width=int(50 / V.MPP))
occ = np.array(img) > 0
def fits(X, Z, kind, w=13):
    nx, nz = np.roll(Z, -1) - np.roll(Z, 1), np.roll(X, 1) - np.roll(X, -1); l = np.hypot(nx, nz) + 1e-9
    for off in (-w, 0, w):
        x, z = X + nx / l * off, Z + nz / l * off
        if (abs(x - V.OX) > V.EDGE_X).any() or (abs(z - V.OZ) > V.EDGE_Z).any(): return None
        i, j = V.cell(x, z)
        if occ[i, j].any() or (V.h[i, j] < 3).any(): return None
    g = V.hat(X, Z).astype(float); y = V.smooth_closed(g, 7); gr = np.abs(np.diff(np.r_[y, y[:1]])).max() / 6
    return gr, np.abs(y - g).max(), np.ptp(y)
LIM = {'mountain': .24, 'dunes': .3, 'country': .2}
for m in ven['moto']:
    Q = np.array(m['xz'], float); c = Q.mean(0)
    if m['id'] == 'moto_dunes' or fits(Q[:, 0], Q[:, 1], m['kind']): print(m['id'], 'stays'); continue
    best = first = None                                                                       # the nearest ground with some hills in it and little digging
    for r in range(60, 2600, 40):
        for a in np.linspace(0, 2 * math.pi, max(12, int(r / 30)), endpoint=False):
            for t in np.linspace(0, 2 * math.pi, 12, endpoint=False):
                R = np.array([[math.cos(t), -math.sin(t)], [math.sin(t), math.cos(t)]]); q = (Q - c) @ R.T + c + [r * math.cos(a), r * math.sin(a)]; f = fits(q[:, 0], q[:, 1], m['kind'])
                if f and f[0] < LIM[m['kind']] and f[1] < 6 and (best is None or f[2] - 3 * f[1] - r / 100 > best[0]): best = (f[2] - 3 * f[1] - r / 100, r, t, q, f[0], f[1], f[2]); first = first or r
        if best and r > first + 500: break
    if not best: print(m['id'], 'NO ROOM'); continue
    m['xz'] = [[round(float(v), 1) for v in p] for p in best[3]]; print(m['id'], f'moved {best[1]} m to', best[3].mean(0).round(), f'turned {math.degrees(best[2]):.0f}, steepest {best[4]:.2f}, earthwork {best[5]:.1f} m, climbs {best[6]:.0f} m')
f = os.path.join(B, 'venues.json'); open(f + '.tmp', 'w').write(json.dumps(ven)); os.replace(f + '.tmp', f)

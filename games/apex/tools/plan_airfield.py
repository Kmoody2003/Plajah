"""
A rural airfield for the Apex open world (Kenne 2026-12-01): a small country airstrip with prop planes and helicopters the player can drive up to, get
out, walk to and fly; skydiving from the small planes (an AI co-pilot flies the plane home).

Finds a flat strip for a 900 m runway (with run-off and an apron) in the farm country: clear of the roads, circuits, venues, trails, marshes, zones and
water, within a short drive of a road, and with open approaches (no high ground rising across either end of the runway within 2 km). The airfield's
buildings, aircraft and runway are laid out at load (src/air/airfield.ts) from these numbers.

Writes public/games/apex/region/airfield.json.
"""
import json, math, os
import numpy as np
import plan_venues as pv

REGION = pv.REGION
h = pv.h


def trail_mask():
    m = np.zeros_like(pv.OCC)
    f = os.path.join(REGION, 'trails.json')
    if not os.path.exists(f):
        return m
    d = json.load(open(f))
    for t in d['trails']:
        for p in t['xz'][::2]:
            i, j = pv.cell(p[0], p[1]); m[max(0, i - 4):i + 5, max(0, j - 4):j + 5] = True
    for mh in d['marshes']:
        i, j = pv.cell(mh['x'], mh['z']); R = int(max(mh['rx'], mh['rz']) * 1.3 / pv.MPP)
        m[max(0, i - R):i + R, max(0, j - R):j + R] = True
    return m


def venue_mask():
    m = np.zeros_like(pv.OCC)
    v = json.load(open(os.path.join(REGION, 'venues.json')))
    def disc(x, z, r):
        i, j = pv.cell(x, z); R = int(r / pv.MPP); m[max(0, i - R):i + R + 1, max(0, j - R):j + R + 1] = True
    o = v['oval']; disc(o['x'], o['z'], o['straight'] / 2 + o['radius'] + 120)
    for b in v['derby']: disc(b['x'], b['z'], 140)
    disc(v['arena']['x'], v['arena']['z'], 200)
    for mo in v['moto']:
        for p in mo['xz'][::3]: disc(p[0], p[1], 40)
    return m


BLOCK = pv.OCC | trail_mask() | venue_mask()


def main():
    L, Wd = 900 + 160, 140                                  # runway + run-off, and runway + taxiway + apron width
    uu, vv = np.meshgrid(np.linspace(-0.5, 0.5, 41), np.linspace(-0.5, 0.5, 9))
    uu, vv = uu.ravel() * L, vv.ravel() * Wd
    best = None
    for cz in range(-9000, 4200, 60):
        for cx in range(-7400, 2400, 60):                       # the farm country west of the river: a rural strip, not the city's edge
            for th in range(0, 180, 10):
                t = math.radians(th)
                c, s = math.cos(t), math.sin(t)
                x = cx + uu * s + vv * c                    # runway along heading t (x = sin, z = cos)
                z = cz + uu * c - vv * s
                i, j = pv.cell(x, z)
                if BLOCK[i, j].any(): continue
                hh = h[i, j]
                if hh.min() < 4: continue
                rng = float(hh.max() - hh.min())
                if rng > 8: continue
                rd = pv.nearest_road(cx + 110 * c, cz - 110 * s, 600)
                if rd is None: continue
                # open approaches: the ground 2 km out from each end stays under a 4 % glide slope
                lvl = float(np.median(hh)); clear = True
                for sgn in (1, -1):
                    for d in range(200, 2001, 200):
                        ax, az = cx + sgn * (L / 2 + d) * s, cz + sgn * (L / 2 + d) * c
                        if pv.inside_world(ax, az) and pv.hat(ax, az) > lvl + 0.04 * d + 15: clear = False; break
                    if not clear: break
                if not clear: continue
                score = -rng * 2 - rd[2] * 0.01
                if best is None or score > best[0]:
                    best = (score, cx, cz, t, rng, lvl, rd)
    score, cx, cz, t, rng, lvl, rd = best
    print(f'airfield at ({cx}, {cz}) heading {math.degrees(t):.0f} deg, relief {rng:.1f} m, level {lvl:.1f}, road {rd[2]:.0f} m away')
    out = {'generatedBy': 'tools/plan_airfield.py', 'id': 'meadowbrook_airfield', 'name': 'Meadowbrook Airfield', 'x': cx, 'z': cz, 'heading': round(t, 4),
           'runway': {'length': 900, 'width': 23}, 'level': round(lvl, 2), 'road': [round(rd[0], 1), round(rd[1], 1)]}
    json.dump(out, open(os.path.join(REGION, 'airfield.json'), 'w'), indent=1)
    print('wrote airfield.json')


if __name__ == '__main__':
    main()

"""Pinewood Rally Stage: takes out what the hand-drawn map left in its line (region/region.json).
 - a dead end near (-1982,-2219): the stage ran 180 m down it, turned about on the spot and came back up the same gravel;
 - hairpins that turned on a point at (-3483,-2914) and (-24,-3626), now arcs a rally car can drive;
 - a Z-shaped jog at (-1070,-3590), now an S bend.
Works on the original 526 points; running it again changes nothing.   python games/apex/tools/smooth_pinewood.py"""
import json, math, os
F = os.path.join(os.path.dirname(__file__), '../../../public/games/apex/region/region.json')
raw = open(F, encoding='utf8').read(); D = json.loads(raw); C = D['circuits']['pinewood_rally_stage']; P, Y = C['xz'], C['y']
if len(P) != 526: raise SystemExit('already done')

def unit(a, b): l = math.dist(a, b); return ((b[0] - a[0]) / l, (b[1] - a[1]) / l)
def height(q): i = min(range(526), key=lambda i: math.dist(P[i], q)); return Y[i]
def arc(corner, a, b, r):                                             # legs a -> corner -> b, rounded to radius r; a point every ~6 m
    u, v = unit(corner, a), unit(corner, b); h = math.acos(max(-1, min(1, u[0] * v[0] + u[1] * v[1]))) / 2; d = r / math.tan(h)
    m = unit((0, 0), (u[0] + v[0], u[1] + v[1])); c = (corner[0] + m[0] * r / math.sin(h), corner[1] + m[1] * r / math.sin(h))
    s, e = (corner[0] + u[0] * d, corner[1] + u[1] * d), (corner[0] + v[0] * d, corner[1] + v[1] * d)
    a0, a1 = math.atan2(s[1] - c[1], s[0] - c[0]), math.atan2(e[1] - c[1], e[0] - c[0]); t = (a1 - a0 + math.pi) % (2 * math.pi) - math.pi; n = max(3, round(abs(t) * r / 6))
    assert d < min(math.dist(corner, a), math.dist(corner, b)), ('legs too short', corner, d)
    return [(c[0] + r * math.cos(a0 + t * k / n), c[1] + r * math.sin(a0 + t * k / n)) for k in range(n + 1)]
def meet(a, b, c, d):                                                 # where the line a-b crosses the line c-d
    u, v = unit(a, b), unit(c, d); t = ((c[0] - a[0]) * v[1] - (c[1] - a[1]) * v[0]) / (u[0] * v[1] - u[1] * v[0]); return (a[0] + u[0] * t, a[1] + u[1] * t)
def ess(a, u, b, v):                                                  # an S bend from a (heading u) to b (heading v)
    L = math.dist(a, b); o = []
    for k in range(1, 8): t = k / 8; h = (2*t**3 - 3*t*t + 1, t**3 - 2*t*t + t, 3*t*t - 2*t**3, t**3 - t*t); o.append(tuple(h[0] * a[i] + h[1] * u[i] * L + h[2] * b[i] + h[3] * v[i] * L for i in (0, 1)))
    return o

cuts = [(51, 73, arc((-1952, -2060), P[51], P[73], 12)),                                   # first point kept before, first kept after, what goes between
        (163, 169, arc(meet(P[163], P[165], P[167], P[169]), P[163], P[169], 11)),
        (288, 294, ess(P[288], unit(P[287], P[288]), P[294], (1, 0))),
        (338, 342, arc(meet(P[338], P[340], P[341], P[342]), P[338], P[342], 11))]
xz, y, at = [], [], 0
for a, b, mid in cuts:
    xz += P[at:a + 1]; y += Y[at:a + 1]
    for q in mid: xz.append([round(q[0], 1), round(q[1], 1)]); y.append(height(q))
    at = b
C['xz'], C['y'] = xz + P[at:], y + Y[at:]
with open(F + '.new', 'w', encoding='utf8', newline='') as f: json.dump(D, f, ensure_ascii=False)
os.replace(F + '.new', F)
Q = C['xz']; print(len(Q), 'points', round(sum(math.dist(Q[i], Q[i - 1]) for i in range(1, len(Q)))), 'm')
for i in range(1, len(Q) - 1):
    a, b = unit(Q[i - 1], Q[i]), unit(Q[i], Q[i + 1]); t = math.degrees(math.acos(max(-1, min(1, a[0] * b[0] + a[1] * b[1]))))
    if t > 40: print('turn', i, Q[i], round(t))

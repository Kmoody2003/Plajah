"""The Civic Riverfront's built bank. The river's natural edge wandered up to 120 m from the line the promenade, the marina and the park are laid out on
(civic_riverfront.json `shore`), so railings crossed lawns and yachts stood on grass. Like Detroit's RiverWalk this bank is engineered: the ground is
filled behind the line and dredged in front of it, so the wall, the boardwalk and the water meet. Kept as they are: the two old freight basins and their
mouths (the Drive's bridges), Riverwalk Drive and everything inland of it, and downtown's own bank south of z 640.
The urban beach (z -500..-100) slopes into the river instead of ending at a wall.
Always starts from its own backup, so it can be run again. Then: node scripts/games/packApexHeight.mjs, tools/plan_landscape.py, tools/plan_street_edges.py.
usage: python plan_seawall.py [preview.jpg]"""
import json, os, shutil, subprocess, sys, numpy as np, cv2
HERE = os.path.dirname(os.path.abspath(__file__)); R = os.path.join(HERE, "..", "..", "..", "public", "games", "apex", "region"); BK = "D:/plajah-backups/apex-before-seawall"
os.makedirs(BK, exist_ok=True)
for f in ("height2.u16", "height2.u16.dsgz"):
    if not os.path.exists(os.path.join(BK, f)): shutil.copy2(os.path.join(R, f), os.path.join(BK, f))
hm = json.load(open(os.path.join(R, "height2.json"))); raw = np.fromfile(os.path.join(BK, "height2.u16"), "<u2").reshape(hm["h"], hm["w"]); k = (hm["max"] - hm["min"]) / 65535
P = np.array(json.load(open(os.path.join(R, "civic_riverfront.json")))["shore"], float)
x0, x1, z0, z1 = 4700, 6900, -2640, 860; j0, j1 = int((x0 - hm["ox"]) / 6 + hm["w"] / 2), int((x1 - hm["ox"]) / 6 + hm["w"] / 2); i0, i1 = int((z0 - hm["oz"]) / 6 + hm["h"] / 2), int((z1 - hm["oz"]) / 6 + hm["h"] / 2)
h = raw[i0:i1, j0:j1] * k + hm["min"]; ii, jj = np.mgrid[i0:i1, j0:j1]; X = (jj - hm["w"] / 2) * 6 + hm["ox"]; Z = (ii - hm["h"] / 2) * 6 + hm["oz"]
# signed distance to the line, + inland (east of it), and where along the bank (z of the nearest point on it)
D = np.full(X.shape, 1e9); near = np.zeros(X.shape)
for a, b in zip(P[:-1], P[1:]):
    e = b - a; t = np.clip(((X - a[0]) * e[0] + (Z - a[1]) * e[1]) / (e @ e), 0, 1); qx, qz = a[0] + e[0] * t, a[1] + e[1] * t; d = np.hypot(X - qx, Z - qz); s = np.sign((X - a[0]) * -e[1] + (Z - a[1]) * e[0]); m = d < np.abs(D); s = np.where(s == 0, 1, s)
    D = np.where(m, d * s, D); near = np.where(m, qz, near)
if D[np.unravel_index(np.argmax(X - 1e3 * np.abs(Z + 1000)), X.shape)] < 0: D = -D
sm = lambda a, b, v: (lambda t: t * t * (3 - 2 * t))(np.clip((v - a) / (b - a), 0, 1))
# the freight basins: the water joined to their middles, inland of the line
wet = ((h < 1.2) & (D > -14)).astype(np.uint8); _, lab = cv2.connectedComponents(wet, connectivity=4); basin = np.zeros(h.shape, np.uint8)
for bx, bz in ((6020, -1190), (5760, -830)): basin |= (lab == lab[int((bz - Z[0, 0]) / 6), int((bx - X[0, 0]) / 6)]).astype(np.uint8)
basin &= (((Z > -1440) & (Z < -1010)) | ((Z > -1010) & (Z < -700))).astype(np.uint8)
db = cv2.distanceTransform(1 - basin, cv2.DIST_L2, 5) * 6; keep = 1 - sm(6, 30, db)                      # 1 at the basins, 0 away from them
beach = sm(-525, -480, near) * (1 - sm(-125, -80, near))
along = sm(-2560, -2450, near) * (1 - sm(620, 800, near))                                                # eased in at the north end and out into downtown's bank
wall = np.where(D >= 0, 2.75 + D * 0.012, np.maximum(-4.0, 2.75 + D * 0.85))
sand = np.where(D >= 0, np.minimum(3.0, 0.5 + D * 0.075), np.maximum(-4.0, 0.5 + D * 0.09))
bank = wall * (1 - beach) + sand * beach
inland = sm(14, 42, D)                                                                                    # back to the natural ground before the Drive's footway
new = np.where(D < 0, np.where(D > -230, np.minimum(np.maximum(h, bank) if False else bank, np.where(D < -40, np.maximum(h, -4) * 0 - 4, bank)), h), bank * (1 - inland) + np.maximum(h, 2.6) * inland)
new = np.where((D >= 42) & (D < 130) & (h < 2.6), 2.6, np.where(D >= 42, h, new))                         # low, wet hollows behind the wall are filled
far = 1 - sm(190, 230, -D)                                                                               # out in the river: back to its own bed
w = along * (1 - keep) * np.where(D < 0, far, 1); w = np.where((D >= 42) & (h >= 2.6), 0, w)
out = h * (1 - w) + new * w
print("cells changed", int((np.abs(out - h) > 0.05).sum()), "fill m3 %d" % ((out - h).clip(0).sum() * 36), "dredge m3 %d" % ((h - out).clip(0).sum() * 36))
Q = lambda x, z: out[int(round((z - Z[0, 0]) / 6)), int(round((x - X[0, 0]) / 6))]
for a, b in zip(P[::2], P[1::2]):
    if a[1] > 800: break
    e = (b - a) / np.hypot(*(b - a)); n = np.array([-e[1], e[0]]); n = n if n[0] > 0 else -n; print([int(v) for v in a], " ".join("%d:%.1f" % (d, Q(*(a + n * d))) for d in (-60, -20, -10, 0, 10, 20, 40)))
full = raw.copy(); q = np.clip(np.round((out - hm["min"]) / k), 0, 65535).astype("<u2"); ch = np.abs(out - h) > 0.02; full[i0:i1, j0:j1][ch] = q[ch]
t = os.path.join(R, "tmp-height2.u16"); full.astype("<u2").tofile(t)
try: os.replace(t, os.path.join(R, "height2.u16"))
except PermissionError: subprocess.run([shutil.which("mv") or "mv", "-f", t, os.path.join(R, "height2.u16")], check=True)
if len(sys.argv) > 1:
    c = lambda g: cv2.resize(np.where(g[..., None] < 0, np.array([170, 90, 30]), np.where(g[..., None] < 2.4, np.array([150, 200, 225]), np.array([70, 150, 90]) + np.clip(g[..., None], 0, 20) * 4)).astype(np.uint8), None, fx=2, fy=2, interpolation=0)
    im = np.hstack([c(h), c(out)])
    for o in (0, im.shape[1] // 2): cv2.polylines(im, [np.array([[(p[0] - x0) / 3 + o, (p[1] - z0) / 3] for p in P], np.int32)], False, (0, 0, 255), 1)
    cv2.imwrite(sys.argv[1], im)
# ---------- the lines the walk is built on (src/riverWalk.ts): the river wall and the quays round the two basins, every 6 m, [x, z, inland x, inland z] ----------
def frames(pts, smooth):
    p = np.asarray(pts, float); s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]); u = np.linspace(0, s[-1], int(round(s[-1] / 6)) + 1); q = np.stack([np.interp(u, s, p[:, 0]), np.interp(u, s, p[:, 1])], 1)
    if smooth: pad = np.concatenate([np.repeat(q[:1], smooth, 0), q, np.repeat(q[-1:], smooth, 0)]); ker = np.ones(2 * smooth + 1) / (2 * smooth + 1); q2 = np.stack([np.convolve(pad[:, k], ker, "valid") for k in (0, 1)], 1); q2[0], q2[-1] = q[0], q[-1]; q = q2
    t = np.gradient(q, axis=0); pad = np.concatenate([np.repeat(t[:1], 3, 0), t, np.repeat(t[-1:], 3, 0)]); t = np.stack([np.convolve(pad[:, k], np.ones(7) / 7, "valid") for k in (0, 1)], 1); t /= np.hypot(*t.T)[:, None]
    return q, np.stack([-t[:, 1], t[:, 0]], 1)
G = lambda x, z: out[np.clip(np.round((np.asarray(z) - Z[0, 0]) / 6).astype(int), 0, out.shape[0] - 1), np.clip(np.round((np.asarray(x) - X[0, 0]) / 6).astype(int), 0, out.shape[1] - 1)]
q, n = frames(P, 0)
if n[len(n) // 2][0] < 0: n = -n
m = (q[:, 1] > -2540) & (q[:, 1] < 1000); quays = [np.concatenate([q[m], n[m]], 1).round(2).tolist()]
_, lab = cv2.connectedComponents(basin, connectivity=4)
for bx, bz in ((6020, -1190), (5760, -830)):
    b = (lab == lab[int((bz - Z[0, 0]) / 6), int((bx - X[0, 0]) / 6)]).astype(np.uint8); c = max(cv2.findContours(cv2.resize(b, None, fx=4, fy=4, interpolation=cv2.INTER_LINEAR), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)[0], key=len)[:, 0].astype(float)
    p = np.stack([X[0, 0] + (c[:, 0] / 4 - 0.375) * 6, Z[0, 0] + (c[:, 1] / 4 - 0.375) * 6], 1); d = D[np.clip(((p[:, 1] - Z[0, 0]) / 6).round().astype(int), 0, D.shape[0] - 1), np.clip(((p[:, 0] - X[0, 0]) / 6).round().astype(int), 0, D.shape[1] - 1)]
    k0 = int(np.argmin(d)); p, d = np.roll(p, -k0, 0), np.roll(d, -k0); keep_ = np.where(d > 2)[0]; p = p[keep_[0]:keep_[-1] + 1]           # opened at the mouth
    q, n = frames(p, 3); side = np.sign(np.median(G(q[:, 0] + n[:, 0] * 14, q[:, 1] + n[:, 1] * 14) - G(q[:, 0] - n[:, 0] * 14, q[:, 1] - n[:, 1] * 14))); quays.append(np.concatenate([q, n * side], 1).round(2).tolist())
f = os.path.join(R, "civic_riverfront.json"); src = open(f, encoding="utf8").read(); j = json.loads(src); j["quays"] = quays
j.pop("quays"); open(f, "w", encoding="utf8").write(json.dumps(j, indent=1)[:-2] + ",\n \"quays\": " + json.dumps(quays, separators=(",", ":")) + "\n}\n"); print("quays", [len(v) for v in quays], os.path.getsize(f) // 1024, "KB")
if len(sys.argv) > 1:
    im = cv2.imread(sys.argv[1])
    for v in quays:
        for x, z, a, b in v[::3]: o = im.shape[1] // 2; cv2.line(im, (int((x - x0) / 3) + o, int((z - z0) / 3)), (int((x + a * 15 - x0) / 3) + o, int((z + b * 15 - z0) / 3)), (0, 0, 255), 1)
    cv2.imwrite(sys.argv[1], im)

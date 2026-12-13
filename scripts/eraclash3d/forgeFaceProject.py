"""
forgeFaceProject.py — paint a head's face from a sharp front portrait, placed by the face's own landmarks.

A turntable video gives every side of the head but it is soft: the face comes out smeared and faceted. A front portrait
(art.front, or an upscaled copy of it) is many times sharper where it matters most — eyes, brows, nose, mouth. This
finds the portrait's 478 MediaPipe landmarks, solves the camera that took it from the head's own 468 landmarks (node
extras.face.landmarks, bind space), and bends the leftover misfit away with a thin-plate warp on the landmarks, so the
portrait's eyes land on the mesh's eyes. Then every texel of the material that faces that camera and is not hidden
behind the nose or brow takes its colour from the portrait; the face's sides beyond it (cheek back to the ear, the
jaw's underside) take the portrait's skin carried round the head; the rest keeps the texture it had. Alongside <out>
it writes <out>.painted.png, how much of each texel this step painted, for forgeFaceClean --protect.

Only skin is taken from outside the face outline (the portrait's hair, collar and background are not), the portrait's
own light is fitted (second-order spherical harmonics on skin, as forgeDelight does) and divided out, its shine is
pressed down, and its colour is matched to the texture it lands in so the edge doesn't show. Run forgeFaceClean after.

  python forgeFaceProject.py <model.glb> <material> <portrait.jpg|png> <base.jpg> <out.jpg> [--landmarks file.json]

  FACEPROJECT_DEBUG=<png>  writes the blend weight (red), the landmarks' fit and the facing map.
"""
import sys, os, json, struct
import numpy as np, cv2
from scipy.spatial import cKDTree
from scipy.interpolate import RBFInterpolator
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from forgeDelight import read_glb, bake_normals, sh9  # noqa: E402
from forgeFaceCompose import bake_positions  # noqa: E402

TASK = os.environ.get('FORGE_FACE_TASK', r'D:\Plajah Runtime\forge\models\face_landmarker.task')
BAKE = 2048                 # positions/normals/visibility are solved at this size, the portrait sampled at full size
FACING = (0.30, 0.62)       # cosine to the portrait camera: none below, all above (smoothstep)
OCCLUDE_MM = 3.0            # a texel more than this behind the nearest surface along the camera ray is hidden
WARP_FADE = 0.18            # the landmark warp fades out this far (× face width) beyond the nearest landmark
FEATHER_PX = 6              # the portrait mask is softened this much (portrait pixels) before it is sampled
SHADOW_DL = 14.0            # outside the face outline, portrait skin this much darker (Lab L) than the face's is shadow
SHINE = 0.75                # how much of the portrait's shine is pressed back
SIDE_EAR_BACK_MM = 12.0     # the face's sides, beyond the portrait, are re-skinned back to this far behind 234/454
SIDE_REACH_MM = 70.0        # ...from the portrait's own skin this near on the surface
SIDE_SMOOTH_MM = 12.0       # ...then averaged over this much of the surface (twice)
FACE_OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176,
             149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]


def head_landmarks(path):
    b = open(path, 'rb').read(); jl = struct.unpack_from('<I', b, 12)[0]; j = json.loads(b[20:20 + jl])
    for n in j['nodes']:
        if n.get('mesh') is None: continue
        f = (n.get('extras') or {}).get('face') or (j['meshes'][n['mesh']].get('extras') or {}).get('face')
        if f and f.get('landmarks'):
            return np.array(f['landmarks'], np.float64).reshape(-1, 3)[:468]
    raise SystemExit('no extras.face.landmarks on any mesh node')


def detect(photo, saved=None):
    if saved and os.path.exists(saved):
        d = json.load(open(saved)); return np.array(d['points'], np.float64)[:, :2]
    import mediapipe as mp
    from mediapipe.tasks.python import vision, BaseOptions
    det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=BaseOptions(model_asset_path=TASK), num_faces=1))
    img = mp.Image.create_from_file(photo); res = det.detect(img)
    if not res.face_landmarks: raise SystemExit(f'no face found in {photo}')
    pts = np.array([[p.x * img.width, p.y * img.height] for p in res.face_landmarks[0]], np.float64)
    if saved: json.dump({'photo': os.path.basename(photo), 'points': pts.tolist()}, open(saved, 'w'))
    return pts


def solve_camera(L3, L2, W, H):
    """the pinhole camera that best maps the head's landmarks onto the portrait's (focal searched; portraits are long lenses)"""
    best = None
    for f in W * np.array([1.2, 1.8, 2.5, 3.5, 5, 7, 10, 14, 20, 30]):
        K = np.array([[f, 0, W / 2], [0, f, H / 2], [0, 0, 1]], np.float64)
        ok, rv, tv = cv2.solvePnP(L3, L2, K, None, flags=cv2.SOLVEPNP_EPNP)
        if not ok: continue
        ok, rv, tv = cv2.solvePnP(L3, L2, K, None, rv, tv, True, cv2.SOLVEPNP_ITERATIVE)
        pr, _ = cv2.projectPoints(L3, rv, tv, K, None); e = np.linalg.norm(pr[:, 0] - L2, axis=1)
        if best is None or np.median(e) < best[0]: best = (float(np.median(e)), K, rv, tv)
    return best


def project(X, K, rv, tv):
    R, _ = cv2.Rodrigues(rv); C = X @ R.T + tv.ravel()
    return np.stack([K[0, 0] * C[:, 0] / C[:, 2] + K[0, 2], K[1, 1] * C[:, 1] / C[:, 2] + K[1, 2]], 1), C[:, 2]


def sample(img, xs, ys):
    """bilinear lookups at many points (remap wants a 2-D grid under 32k a side)"""
    n = len(xs); k = 4096; pad = (-n) % k
    gx = np.concatenate([xs, np.zeros(pad, np.float32)]).reshape(-1, k); gy = np.concatenate([ys, np.zeros(pad, np.float32)]).reshape(-1, k)
    r = cv2.remap(img, gx, gy, cv2.INTER_LINEAR)
    return r.reshape((-1,) + img.shape[2:])[:n]


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def spread(img, w, rounds=(1, 3, 8)):
    """push values into texels with no weight (island gutters) so resizing doesn't drag zeros in"""
    img = img.copy(); w = w.astype(np.float32).copy()
    for r in rounds:
        bw = cv2.GaussianBlur(w, (0, 0), r); bl = cv2.GaussianBlur(img * w[..., None] if img.ndim == 3 else img * w, (0, 0), r)
        g = (w < 1e-3) & (bw > 1e-4)
        img[g] = (bl[g] / bw[g][:, None]) if img.ndim == 3 else bl[g] / bw[g]
        w = np.maximum(w, g.astype(np.float32))
    return img


def main():
    a = sys.argv[1:]; saved = None
    if '--landmarks' in a: i = a.index('--landmarks'); saved = a[i + 1]; del a[i:i + 2]
    glb, matname, photo_p, base_p, dst = a[:5]
    photo = cv2.imread(photo_p).astype(np.float32); H, W = photo.shape[:2]
    base = cv2.imread(base_p).astype(np.float32); N = base.shape[0]
    L3 = head_landmarks(glb); L2 = detect(photo_p, saved)[:468]
    err, K, rv, tv = solve_camera(L3, L2, W, H)
    pr, _ = project(L3, K, rv, tv); res = L2 - pr
    face_w = np.linalg.norm(L2[454] - L2[234])
    warp = RBFInterpolator(pr, res, kernel='thin_plate_spline', smoothing=len(pr) * 0.5)
    print(f'camera: focal {K[0, 0] / W:.1f}x width, landmark misfit median {err:.1f}px (face {face_w:.0f}px wide), max {np.abs(res).max():.1f}px before the warp')

    # the head's surface at BAKE size: where each texel is, which way it faces
    P, U, I = read_glb(glb, matname, want='POSITION'); Nn, _, _ = read_glb(glb, matname)
    pos, cov = bake_positions(P, U, I, BAKE); nrm, cov2 = bake_normals(Nn, U, I, BAKE); cov &= cov2
    X = pos[cov].astype(np.float64)
    xy, z = project(X, K, rv, tv)
    R, _ = cv2.Rodrigues(rv); cam = -R.T @ tv.ravel()
    view = cam - X; view /= np.linalg.norm(view, axis=1, keepdims=True)
    facing = (nrm[cov] * view).sum(1)
    # bend onto the portrait's landmarks, fading the bend out away from them
    dl, _ = cKDTree(pr).query(xy)
    xy = xy + warp(xy) * smoothstep(WARP_FADE * face_w, 0, dl)[:, None] ** 0.5
    # hidden texels: deeper than the nearest surface splatted into a coarse depth buffer of the portrait
    S = 4; gx = np.clip((xy[:, 0] / S).astype(int), 0, W // S); gy = np.clip((xy[:, 1] / S).astype(int), 0, H // S)
    zb = np.full((H // S + 1, W // S + 1), np.inf); front = facing > 0
    np.minimum.at(zb, (gy[front], gx[front]), z[front])
    zb = -cv2.erode(-np.where(np.isfinite(zb), zb, 1e3).astype(np.float32), np.ones((3, 3)))  # cover splat gaps
    vis = z <= zb[gy, gx] + OCCLUDE_MM / 1000
    inside = (xy[:, 0] > 2) & (xy[:, 0] < W - 3) & (xy[:, 1] > 2) & (xy[:, 1] < H - 3)

    # what may be taken from the portrait: the face inside its outline, and skin-coloured pixels beyond it
    lab = cv2.cvtColor(photo.astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
    Lp, ap, bp = lab[..., 0] * 100 / 255, lab[..., 1] - 128, lab[..., 2] - 128
    chroma = np.hypot(ap, bp); hue = np.degrees(np.arctan2(bp, ap))
    skinlike = (Lp > 30) & (chroma > 12) & (hue > 25) & (hue < 85)
    oval = np.zeros((H, W), np.uint8); cv2.fillPoly(oval, [L2[FACE_OVAL].astype(np.int32)], 1)
    oval = cv2.erode(oval, np.ones((int(face_w * 0.06),) * 2, np.uint8)).astype(bool)
    # outside the outline only lit skin: the shadow under the jaw is skin-coloured too, and texels at the jaw's edge
    # that land on it paint a dark outline there (they get the carried-round side skin instead)
    lit = Lp > np.median(Lp[oval & skinlike]) - SHADOW_DL
    take = (oval | (skinlike & lit)).astype(np.float32)
    take = cv2.morphologyEx(take, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    take = cv2.GaussianBlur(take, (0, 0), FEATHER_PX)

    # the portrait's light: SH in log luminance over skin it shows, fitted per texel (bind-space normals)
    xs, ys = xy[:, 0].astype(np.float32), xy[:, 1].astype(np.float32)
    samp = sample(photo, xs, ys)
    tk = sample(take, xs, ys)
    sk = sample(skinlike.astype(np.float32), xs, ys) > 0.9
    w = smoothstep(*FACING, facing) * vis * inside * tk
    lin = (samp / 255) ** 2.2; Y = lin[:, ::-1] @ np.array([0.2126, 0.7152, 0.0722])
    fit = (w > 0.5) & sk & (Y > 0.01)
    A = sh9(nrm[cov][fit]); y = np.log(Y[fit]); keep = np.ones(len(y), bool)
    for _ in range(3):
        c, *_ = np.linalg.lstsq(A[keep], y[keep], rcond=None); r = y - A @ c; keep = np.abs(r) < 2 * r[keep].std()
    shade = sh9(nrm[cov]) @ c; shade -= np.median(shade[fit])
    print(f'portrait light: {fit.sum()} skin texels, shading 5-95% {np.exp(np.percentile(shade[fit], 5)):.2f}..{np.exp(np.percentile(shade[fit], 95)):.2f}')

    # maps at BAKE size: portrait coordinates, weight, light gain; then lifted to the texture's size
    def tomap(v, fill=0.0):
        m = np.full((BAKE, BAKE) + v.shape[1:], fill, np.float32); m[cov] = v; return m
    covw = cov.astype(np.float32)
    mx = cv2.resize(spread(tomap(xy[:, 0]), covw), (N, N), interpolation=cv2.INTER_LINEAR)
    my = cv2.resize(spread(tomap(xy[:, 1]), covw), (N, N), interpolation=cv2.INTER_LINEAR)
    mg = cv2.resize(spread(tomap(np.exp(-0.85 * shade)), covw), (N, N), interpolation=cv2.INTER_LINEAR)
    mw = cv2.resize(tomap(w), (N, N), interpolation=cv2.INTER_LINEAR)
    proj = cv2.remap(photo, mx, my, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
    lin = np.clip(proj / 255, 0, 1) ** 2.2 * np.clip(mg, 0.5, 2.0)[..., None]
    # shine: small spots brighter and whiter than the skin around them
    Lf = lin[..., ::-1] @ np.array([0.2126, 0.7152, 0.0722]); bL = cv2.GaussianBlur(Lf, (0, 0), N / 400)
    sat = (lin.max(-1) - lin.min(-1)) / np.maximum(1e-4, lin.max(-1)); sb = cv2.GaussianBlur(sat, (0, 0), N / 400)
    ratio = Lf / np.maximum(1e-4, bL)
    sh = np.clip((ratio - 1.08) / 0.25, 0, 1) * np.clip((sb - sat) / 0.1 + 0.4, 0, 1) * SHINE
    lin *= (1 + sh * ((bL * (1.08 + (ratio - 1.08) * 0.2)) / np.maximum(1e-4, Lf) - 1))[..., None]
    proj = np.clip(lin, 0, 1) ** (1 / 2.2) * 255

    # colour: the portrait's skin matched to the texture's skin under it (Lab mean and spread, per channel)
    m = mw > 0.8
    pl = cv2.cvtColor(np.clip(proj, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
    bl = cv2.cvtColor(base.astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)
    sk2 = m & (pl[..., 1] > 133) & (pl[..., 0] > 70)
    for ch in range(3):
        ps, bs = pl[..., ch][sk2], bl[..., ch][sk2]
        k = np.clip(bs.std() / max(1e-3, ps.std()), 0.85, 1.15) if ch == 0 else 1.0
        pl[..., ch] = (pl[..., ch] - np.median(ps)) * k + np.median(bs)
    proj = cv2.cvtColor(np.clip(pl, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)

    wf = cv2.GaussianBlur(mw, (0, 0), 2)[..., None]
    out = proj * wf + base * (1 - wf)

    # beyond the portrait the face's sides (cheek back to the ear, temple to jaw) are what the turntable saw worst:
    # smear and hanging hair. They take the portrait's own skin carried round the head (nearest portrait skin on the
    # surface, softly weighted, so it is a smooth continuation), (livingSkin draws the pores.)
    from forgeFaceClean import head_frame, glb_json
    c0, nside, up, chin_h, Lm = head_frame(glb_json(glb))
    fwd = np.cross(nside, up); fwd *= np.sign((Lm[1] - c0) @ fwd)
    eye_h = ((Lm[[33, 263, 133, 362]] - c0) @ up).mean()
    ear_front = ((Lm[[234, 454]] - c0) @ fwd).mean() - SIDE_EAR_BACK_MM / 1000
    hgt, dep, sid = (X - c0) @ up, (X - c0) @ fwd, np.abs((X - c0) @ nside)
    zone = smoothstep(chin_h - 0.012, chin_h + 0.004, hgt) * smoothstep(eye_h + 0.03, eye_h + 0.015, hgt) \
        * smoothstep(ear_front - 0.008, ear_front + 0.004, dep) * smoothstep(0.015, 0.03, sid)
    # the jaw's underside too, back to the ear and down to the throat: a front portrait never sees it, and the turntable
    # saw it in shadow (at the jaw's edge that reads as a black outline)
    nupX = nrm[cov] @ up
    under = smoothstep(-0.05, -0.3, nupX) * smoothstep(chin_h - 0.03, chin_h - 0.015, hgt) * smoothstep(eye_h - 0.02, eye_h - 0.035, hgt) \
        * smoothstep(ear_front - 0.03, ear_front - 0.015, dep) * smoothstep(0.01, 0.02, sid)
    zone = np.maximum(zone, under)
    pS = cv2.resize(out, (BAKE, BAKE), interpolation=cv2.INTER_AREA)
    labS = cv2.cvtColor(np.clip(pS, 0, 255).astype(np.uint8), cv2.COLOR_BGR2LAB).astype(np.float32)[cov]
    wS = cv2.resize(mw, (BAKE, BAKE), interpolation=cv2.INTER_AREA)[cov]
    # the portrait's plain skin: its own median colour, give or take (not stubble, brows or the shadow side of the nose)
    core = (wS > 0.85) & (labS[:, 1] > 134) & (labS[:, 0] > 90)
    med = np.median(labS[core], 0)
    src = core & (np.abs(labS[:, 0] - med[0]) < 22) & (np.linalg.norm(labS[:, 1:] - med[1:], axis=1) < 10) \
        & (sid > 0.02) & (hgt > chin_h) & (hgt < eye_h + 0.02)
    need = zone * (1 - wS) > 0.02
    side_w = np.zeros(len(X), np.float32)
    if src.sum() > 100 and need.any():
        d, ix = cKDTree(X[src]).query(X[need], k=48, distance_upper_bound=SIDE_REACH_MM / 1000, workers=-1)
        ok = np.isfinite(d); ixs = np.where(ok, ix, 0); ww = np.where(ok, 1 / (d + 0.02) ** 2, 0)
        got = ww.sum(1) > 0
        fl = (labS[src][ixs] * ww[..., None]).sum(1) / np.maximum(1e-9, ww.sum(1))[:, None]
        # then smoothed over the surface itself, so where the nearest portrait skin changes (cheek to stubble) no edge shows
        Xn = X[need]; tn = cKDTree(Xn)
        for _ in range(2):
            dd, jj = tn.query(Xn, k=40, distance_upper_bound=SIDE_SMOOTH_MM / 1000, workers=-1)
            okk = np.isfinite(dd); jj = np.where(okk, jj, 0); wk = okk.astype(np.float32)
            fl = (fl[jj] * wk[..., None]).sum(1) / np.maximum(1, wk.sum(1))[:, None]
        fill = np.zeros((len(X), 3), np.float32); fill[need] = fl
        side_w[need] = np.where(got, zone[need] * (1 - wS[need]), 0)
        fmap = cv2.cvtColor(np.clip(tomap(fill), 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR).astype(np.float32)
        fmap = cv2.resize(spread(fmap, tomap(side_w) > 0), (N, N), interpolation=cv2.INTER_LINEAR)
        # the weight is carried into the gutters first, so an island's own edge keeps it (else the old rim shows as a line)
        swm = spread(tomap(side_w)[..., None].repeat(3, -1), covw)[..., 0]
        sw = cv2.resize(cv2.GaussianBlur(swm, (0, 0), 1.5), (N, N), interpolation=cv2.INTER_LINEAR)[..., None]
        out = out * (1 - sw) + fmap * sw
        if os.environ.get('FACEPROJECT_DEBUG'):
            cv2.imwrite(os.environ['FACEPROJECT_DEBUG'].replace('.jpg', '_side.jpg'), cv2.resize(np.dstack([tomap(zone) * 0, tomap(src.astype(np.float32)), tomap(side_w)]) * 255, (1024, 1024)))
    cv2.imwrite(dst, np.clip(out, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 94])
    # what this step painted (portrait or re-skinned side), for forgeFaceClean --protect: it is clean already
    swf = sw[..., 0] if side_w.any() else np.zeros((N, N), np.float32)
    cv2.imwrite(os.path.splitext(dst)[0] + '.painted.png', (np.maximum(wf[..., 0], swf) * 255).astype(np.uint8))
    if os.environ.get('FACEPROJECT_WEIGHTS'):  # portrait weight in red, side re-skin in green, as a texture
        cv2.imwrite(os.environ['FACEPROJECT_WEIGHTS'], np.dstack([np.full((N, N), 40, np.float32), swf * 255, wf[..., 0] * 255]).astype(np.uint8))
    print(json.dumps({'material': matname, 'texels': int(cov.sum()), 'fromPortrait': round(float((w > 0.5).mean()), 3),
                      'hidden': round(float(((~vis) & (facing > 0.3)).mean()), 3),
                      'sidesReskinned': round(float((side_w > 0.5).mean()), 3), 'size': N}))
    dbg = os.environ.get('FACEPROJECT_DEBUG')
    if dbg:
        d = photo.copy() * 0.6
        for p in pr: cv2.circle(d, tuple(int(v) for v in p), 2, (0, 0, 255), -1)
        for p in L2: cv2.circle(d, tuple(int(v) for v in p), 2, (0, 255, 0), -1)
        cv2.imwrite(dbg, np.concatenate([cv2.resize(d, (1024, 1024)), cv2.resize(np.dstack([mw * 0, mw * 0, mw]) * 255 * 0.7 + base * 0.3, (1024, 1024))], 1))


if __name__ == '__main__':
    main()

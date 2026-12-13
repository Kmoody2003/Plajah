"""
forgeFaceClean.py — tidy a head's photographed texture after forgeFaceCompose + forgeDelight, measured on the head.

A turntable that turned only one way sees one side of the face well and the other badly (smear, hair streaks across
the cheek). Photos also paint what was in front of the skin: the collar onto the neck, and hair with the clip's cool
highlights, which on a scalp under hair cards reads as blue-grey streaks. Three passes, all in 3D on the model's own
surface (the texture is cut into islands, so picture neighbours are not head neighbours):

  1. mirror  — the head's midline plane comes from its 468 face landmarks (node extras.face.landmarks). Whichever
               side of the face is sharper (Laplacian energy over its skin) is copied onto the other — only when it is at
               least MIRROR_RATIO× sharper (--mirror forces it) — blended in
               from MID_MM to FULL_MM off the midline. Off with --no-mirror.
  2. neck    — below the chin, texels that are not skin-coloured (cloth, collar) are filled from skin within FILL_MM;
               so is dark hair on the cheeks (below the eye line, off the midline, away from moustache and beard) and on the
               temples (beside the eye's outer corner, short of the ear, below the brow). Skin shadow keeps skin's hue and stays.
  3. hair    — dark, low-chroma texels (hair) keep their light/dark strand detail but take the model's hair colour
               (the hairCards material's baseColorFactor, or --hair r,g,b in 0..255 sRGB), so no blue cast remains.

  python forgeFaceClean.py <model.glb> <material> <in.jpg|png> <out.jpg> [--no-mirror | --mirror] [--no-neck] [--hair r,g,b]
                           [--protect <in>.painted.png]   (after forgeFaceProject: its texels are never taken for stray hair)

Runs after forgeDelight, before glbSetImage. Deterministic; re-running from the same input gives the same output.
"""
import sys, os, json, struct
import numpy as np, cv2
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from forgeDelight import read_glb, bake_normals  # noqa: E402
from forgeFaceCompose import bake_positions  # noqa: E402

MID_MM, FULL_MM = 5.0, 16.0   # mirror blend: none at the midline, all of it from FULL_MM out
MIRROR_RATIO = 1.35          # mirror only when one side is clearly blurrier than the other (or --mirror forces it)
CHEEK_BELOW_EYE_MM, CHEEK_SIDE_MM, BEARD_MM = 8.0, 22.0, 24.0  # where hair on the face is stray, not brow/beard
TEMPLE_UP_MM, TEMPLE_OUT_MM = 12.0, 10.0  # temple strip: up to this above the eye line, this far out past the eye corner
EAR_BACK_MM = 25.0            # cheek/temple zones end this far behind the face outline's side points (in front of the ear)
SHADE_DL = 14.0               # cheek/temple skin this much darker than the face's skin is baked shadow
DARK_L = 30.0                 # Lab L below which a cheek/temple texel is hair whatever its hue
RIM_PX = 3                    # island edge texels (at full size) replaced from inside the island
FILL_MM = 30.0                # neck cloth is filled from skin this near on the surface
JAW_DOWN = -0.25              # under the jaw: the surface faces down at least this much (normal · up)
GOATEE_MM = 18.0              # ...but the beard under the chin, this near the chin, is kept
NECK_DL = 18.0                # a neck texel this much darker than the face's skin is a blot (paint, the collar's shadow)
JAW_LIFT_BELOW = 4.0          # under the jaw, skin is lifted to this far below the face's skin lightness (Lab L)
HAIR_BELOW_NOSE_MM = 6.0      # the hair tone stops this far below the nose: beard and the jaw's shadow are not hair
# MediaPipe face-mesh indices
MIDLINE = [1, 4, 6, 168, 10, 151, 9, 8, 0, 13, 14, 17, 152, 199, 200]
PAIRS = [(33, 263), (133, 362), (234, 454), (61, 291), (127, 356), (172, 397)]
CHIN, BROW = 152, 10


def glb_json(path):
    b = open(path, 'rb').read(); jl = struct.unpack_from('<I', b, 12)[0]
    return json.loads(b[20:20 + jl])


def head_frame(j):
    """midline point, left→right normal, up vector, chin height — from the head node's landmarks (mesh space)"""
    for n in j['nodes']:
        f = (n.get('extras') or {}).get('face') or (j['meshes'][n['mesh']].get('extras') or {}).get('face') if n.get('mesh') is not None else None
        if f and f.get('landmarks'):
            L = np.array(f['landmarks'], np.float64).reshape(-1, 3)[:468]; break
    else:
        raise SystemExit('no extras.face.landmarks on any mesh node')
    nrm = sum(L[b] - L[a] for a, b in PAIRS); nrm /= np.linalg.norm(nrm)
    c = L[MIDLINE].mean(0); c = c - nrm * ((L[MIDLINE] - c) @ nrm).mean()
    up = L[BROW] - L[CHIN]; up -= nrm * (up @ nrm); up /= np.linalg.norm(up)
    return c, nrm, up, (L[CHIN] - c) @ up, L


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)


def bleed(img, mask, px):
    """push the colour inside mask outward px texels (each step: the mean of filled neighbours), so filtering and
    upsampling at an island's edge never pulls in the gutter"""
    img = img.copy(); m = mask.astype(np.float32); k = np.ones((3, 3), np.float32)
    for _ in range(px):
        s = cv2.filter2D(img * m[..., None], -1, k, borderType=cv2.BORDER_CONSTANT)
        n = cv2.filter2D(m, -1, k, borderType=cv2.BORDER_CONSTANT)
        grow = (m == 0) & (n > 0)
        img[grow] = s[grow] / n[grow][:, None]; m[grow] = 1
    return img


def fill_gutters(img, mask):
    """every texel outside the islands takes the colour of the islands nearest it (push-pull over a pyramid), so no
    mip level, however small, averages black gutter into an island's edge: at a silhouette (the jaw) that reads as
    a dark outline"""
    H, W = mask.shape; w = mask.astype(np.float32); levels = []
    # the pyramid starts at half size: gutters need only the islands' broad colour, and full-size float copies are heavy
    cw = cv2.resize(w, (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    cur = cv2.resize((img * w[..., None]).astype(np.float32), (W // 2, H // 2), interpolation=cv2.INTER_AREA)
    while min(cw.shape) > 4:
        levels.append((cur, cw))
        cur = cv2.resize(cur, (cur.shape[1] // 2, cur.shape[0] // 2), interpolation=cv2.INTER_AREA)
        cw = cv2.resize(cw, (cw.shape[1] // 2, cw.shape[0] // 2), interpolation=cv2.INTER_AREA)
    filled = cur / np.maximum(cw, 1e-6)[..., None]
    for cur, cw in reversed(levels):
        up = cv2.resize(filled, (cw.shape[1], cw.shape[0]), interpolation=cv2.INTER_LINEAR)
        mine = cur / np.maximum(cw, 1e-6)[..., None]
        a = np.clip(cw * 4, 0, 1)[..., None]  # partly covered texels lean on their own colour
        filled = mine * a + up * (1 - a)
    filled = cv2.resize(filled.astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
    img[~mask] = filled[~mask]
    return img


def to_lin(s): return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)
def to_srgb(l): return np.where(l <= 0.0031308, l * 12.92, 1.055 * np.power(np.maximum(l, 0), 1 / 2.4) - 0.055)


def main():
    a = sys.argv[1:]
    glb, mat, src, dst = a[:4]
    mirror, neck, force_mirror = '--no-mirror' not in a, '--no-neck' not in a, '--mirror' in a
    protect_p = a[a.index('--protect') + 1] if '--protect' in a else None
    j = glb_json(glb)
    hair = None
    if '--hair' in a:
        hair = np.array([float(v) for v in a[a.index('--hair') + 1].split(',')]) / 255
    else:
        hm = next((m for m in j['materials'] if m['name'] == 'hairCards'), None)
        if hm: hair = to_srgb(np.array(hm['pbrMetallicRoughness']['baseColorFactor'][:3]))
    c, nrm, up, chin_h, L = head_frame(j)

    img = cv2.imread(src).astype(np.float32) / 255; N = img.shape[0]
    P, U, I = read_glb(glb, mat, want='POSITION')
    F = min(N, 2048); k = N // F
    pos, cov = bake_positions(P, U, I, F)
    Nn, _, _ = read_glb(glb, mat)
    tnrm, tcov = bake_normals(Nn, U, I, F); cov &= tcov
    sm = cv2.resize(img, (F, F), interpolation=cv2.INTER_AREA)
    protect = cv2.resize(cv2.imread(protect_p, cv2.IMREAD_GRAYSCALE), (F, F), interpolation=cv2.INTER_AREA).astype(np.float32) / 255 if protect_p else None
    side = (pos - c) @ nrm; height = (pos - c) @ up
    out = img.copy()
    report = {'material': mat, 'size': N}

    # skin colour: the cheeks/forehead between chin and brow, near the midline-ish, robust median in Lab
    lab = cv2.cvtColor(sm, cv2.COLOR_BGR2Lab)
    face_zone = cov & (height > chin_h * 0.6) & (np.abs(side) < 0.05)
    sk = lab[face_zone]; sk = sk[(sk[:, 0] > 35) & (sk[:, 1] > 8)]  # lit, warm
    skin_ab = np.median(sk[:, 1:], 0) if len(sk) > 50 else np.array([18.0, 22.0])
    skin_L = float(np.median(sk[:, 0])) if len(sk) > 50 else 60.0
    report['skinAB'] = [round(float(v), 1) for v in skin_ab]; report['skinL'] = round(skin_L, 1)

    # ── 1. mirror the sharper side onto the other ──
    if mirror:
        lap = np.abs(cv2.Laplacian(cv2.cvtColor(sm, cv2.COLOR_BGR2GRAY), cv2.CV_32F, ksize=3))
        # judged on skin only: hair strands are sharp too and would pick the side with more hair painted on it
        skin_t = np.linalg.norm(lab[..., 1:] - skin_ab[None, None], axis=-1) < 12
        zone = cov & skin_t & (lab[..., 0] > 35) & (height > chin_h) & (np.abs(side) > FULL_MM / 1000) & (np.abs(side) < 0.07)
        eL, eR = lap[zone & (side < 0)].mean(), lap[zone & (side > 0)].mean()
        good = 1.0 if eR > eL else -1.0
        ratio = max(eL, eR) / max(1e-9, min(eL, eR))
        report['mirror'] = {'from': 'positive' if good > 0 else 'negative', 'sharpness': [round(float(eL), 4), round(float(eR), 4)], 'ratio': round(float(ratio), 3)}
        if ratio < MIRROR_RATIO and not force_mirror:
            report['mirror']['skipped'] = f'sides within {MIRROR_RATIO}x: both kept'
            mirror = False
    if mirror:
        src_m = cov & (side * good > 0)
        dst_m = cov & (side * good < -MID_MM / 1000)
        tree = cKDTree(pos[src_m]); sy, sx = np.nonzero(src_m)
        refl = pos[dst_m] - 2 * side[dst_m][:, None] * nrm[None, :]
        d, ix = tree.query(refl, k=1, distance_upper_bound=0.006, workers=-1)
        ok = np.isfinite(d); ix = np.where(ok, ix, 0)
        # per-texel source coordinate at full size (nearest-up, then linear sample inside the island)
        mx = np.full((F, F), -1, np.float32); my = np.full((F, F), -1, np.float32); w = np.zeros((F, F), np.float32)
        dy, dx = np.nonzero(dst_m)
        mx[dy[ok], dx[ok]] = sx[ix[ok]]; my[dy[ok], dx[ok]] = sy[ix[ok]]
        w[dy[ok], dx[ok]] = smooth(MID_MM / 1000, FULL_MM / 1000, -side[dy[ok], dx[ok]] * good)
        MX = cv2.resize(mx, (N, N), interpolation=cv2.INTER_NEAREST); MY = cv2.resize(my, (N, N), interpolation=cv2.INTER_NEAREST)
        fy, fx = np.mgrid[0:N, 0:N].astype(np.float32)
        sub_x = (fx % k) if k > 1 else 0; sub_y = (fy % k) if k > 1 else 0
        valid = MX >= 0
        mapx = np.where(valid, MX * k + sub_x, fx).astype(np.float32); mapy = np.where(valid, MY * k + sub_y, fy).astype(np.float32)
        warped = cv2.remap(img, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        W = cv2.resize(cv2.GaussianBlur(w, (0, 0), 1.0), (N, N), interpolation=cv2.INTER_LINEAR) * valid
        # tone the copied side to the side it lands on (baked light differs side to side)
        out = out * (1 - W[..., None]) + warped * W[..., None]
        report['mirror']['texels'] = int(ok.sum())

    # ── 2. neck: cloth painted below the chin → skin from nearby ──
    if neck:
        lab2 = cv2.cvtColor(cv2.resize(out, (F, F), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2Lab)
        dab = np.linalg.norm(lab2[..., 1:] - skin_ab[None, None], axis=-1)
        below = cov & (height < chin_h + 0.01)
        cloth = below & ((dab > 16) | (lab2[..., 0] < 22) | (lab2[..., 0] < skin_L - NECK_DL))
        # stray hair on the cheeks: side locks the photo saw hanging in front of the face, painted onto the skin.
        # Brows sit above the eye line, moustache and beard near the mouth and chin: those are kept.
        eye_h = (L[[33, 263, 133, 362]] - c) @ up
        eye_h = eye_h.mean()
        mouth = L[[13, 14, 61, 291, 17, 152, 0]]
        dm = cKDTree(mouth).query(pos.reshape(-1, 3), k=1, workers=-1)[0].reshape(F, F)
        # front to back: the ear sits behind the face outline's side points (234/454); stop EAR_BACK_MM behind them so
        # the zone takes the sideburn strip in front of the ear but never the nape
        fwd = np.cross(nrm, up); fwd *= np.sign((L[1] - c) @ fwd)
        depth = (pos - c) @ fwd; ear_front = ((L[[234, 454]] - c) @ fwd).mean() - EAR_BACK_MM / 1000
        cheek = cov & (height < eye_h - CHEEK_BELOW_EYE_MM / 1000) & (height > chin_h) & (np.abs(side) > CHEEK_SIDE_MM / 1000) \
            & (depth > ear_front) & (dm > BEARD_MM / 1000)
        # the temple strip beside the eye, between the eye's outer corner and the ear, below the brow
        eye_out = np.abs((L[[33, 263]] - c) @ nrm).mean()
        cheek |= cov & (height >= eye_h - CHEEK_BELOW_EYE_MM / 1000) & (height < eye_h + TEMPLE_UP_MM / 1000) \
            & (np.abs(side) > eye_out + TEMPLE_OUT_MM / 1000) & (depth > ear_front)
        # hair, not shadow: a shadow on skin keeps skin's hue; hair is near-neutral or off-hue (cool, purple)
        a2, b2 = lab2[..., 1], lab2[..., 2]
        hue_off = np.abs(np.degrees(np.arctan2(b2, a2) - np.arctan2(skin_ab[1], skin_ab[0])))
        # ...or simply very dark: the texture is delit, so skin there is never this dark (crevices sit outside these zones)
        # ...or a shadow the photo baked in (hair hanging over the cheek): skin-hued but far darker than the face's skin
        stray = cheek & (((lab2[..., 0] < 50) & ((np.hypot(a2, b2) < 7) | (hue_off > 28))) | (lab2[..., 0] < DARK_L)
                         | (lab2[..., 0] < skin_L - SHADE_DL))
        # under the jaw: a photo lit from the front sees it dark, or sees the collar's shadow there; at the jaw's edge
        # that reads as a black outline. Skin only, except the beard under the chin.
        mouth_h = ((L[[61, 291]] - c) @ up).mean()
        dchin = np.linalg.norm(pos - L[CHIN], axis=-1)
        nup = tnrm @ up
        jaw = cov & (height < mouth_h) & (nup < JAW_DOWN) & (dchin > GOATEE_MM / 1000)
        stray |= jaw & ((lab2[..., 0] < skin_L - SHADE_DL) | (dab > 16))
        report['jaw'] = int((jaw & stray).sum())
        if protect is not None:  # what forgeFaceProject painted is the portrait's own face: its creases are not stray hair
            stray &= protect < 0.5
        cloth = cloth | stray
        skin = cov & ~cloth & (dab < 12) & (lab2[..., 0] > 30) & (height < eye_h)
        if os.environ.get('FACECLEAN_DEBUG'):
            dbg = (np.clip(sm, 0, 1) * 255).astype(np.uint8); dbg[cloth & ~stray] = (255, 80, 0); dbg[stray] = (0, 0, 255); dbg[cov & ~cheek & (np.abs(side) > CHEEK_SIDE_MM / 1000) & (height < eye_h + 0.03) & (height > eye_h - 0.03)] //= 2
            cv2.imwrite(os.environ['FACECLEAN_DEBUG'], cv2.resize(dbg, (1024, 1024)))
        if os.environ.get('FACECLEAN_MASKS'):  # cloth in blue, stray (cheek/temple/jaw) in red, as a texture
            mk = np.zeros((F, F, 3), np.uint8); mk[cov] = (60, 160, 60); mk[cloth & ~stray] = (255, 0, 0); mk[stray] = (0, 0, 255)
            cv2.imwrite(os.environ['FACECLEAN_MASKS'], cv2.resize(mk, (N, N), interpolation=cv2.INTER_NEAREST))
        report['neck'] = {'cloth': int((cloth & ~stray).sum()), 'cheekHair': int(stray.sum()), 'skin': int(skin.sum())}
        if cloth.any() and skin.sum() > 50:
            t = cKDTree(pos[skin]); cols = lab2[skin]
            d, ix = t.query(pos[cloth], k=10, distance_upper_bound=FILL_MM / 1000, workers=-1)
            ok = np.isfinite(d); ixs = np.where(ok, ix, 0); ww = np.where(ok, 1 / (d + 0.003) ** 2, 0)
            got = ww.sum(1) > 0
            fill = (cols[ixs] * ww[..., None]).sum(1) / np.maximum(1e-9, ww.sum(1))[:, None]
            lab_f = lab2.copy(); cy, cx = np.nonzero(cloth)
            lab_f[cy[got], cx[got]] = fill[got]
            # keep the photo's own light/dark (folds, shadow under the jaw), take skin colour
            # cloth keeps some of the photo's own light/dark (folds, shadow under the jaw); hair and baked shadow don't
            keep = np.where(stray[cy[got], cx[got]], 0.1, 0.4)
            lab_f[cy[got], cx[got], 0] = np.clip((1 - keep) * fill[got, 0] + keep * lab2[cy[got], cx[got], 0], 0, 100)
            m = np.zeros((F, F), np.float32); m[cy[got], cx[got]] = 1
            m = cv2.GaussianBlur(m, (0, 0), 1.2)
            fill_bgr = bleed(cv2.cvtColor(lab_f, cv2.COLOR_Lab2BGR), cov, 4)
            Mf = cv2.resize(m, (N, N))[..., None]
            out = out * (1 - Mf) + cv2.resize(fill_bgr, (N, N), interpolation=cv2.INTER_CUBIC) * Mf

        # under the jaw the photo's shadow is baked into what is left too: there, skin is lifted to the face's own skin
        # lightness (detail kept, as a gain), since the game's light shades it again and doubled it reads as a black edge
        if True:
            Lj = cv2.cvtColor(cv2.resize(out, (F, F), interpolation=cv2.INTER_AREA).astype(np.float32), cv2.COLOR_BGR2Lab)[..., 0]
            tgt_L = skin_L - JAW_LIFT_BELOW
            # how much: all of it where the surface faces down, none where it faces out; fading in below the mouth and
            # away from the goatee, so no edge of the zone shows
            lw = (smooth(0.1, -0.3, nup) * smooth(mouth_h, mouth_h - 0.012, height) * smooth(GOATEE_MM / 1000, GOATEE_MM / 1000 + 0.01, dchin) * cov).astype(np.float32)
            full = np.clip(((np.maximum(Lj, tgt_L) + 16) / (Lj + 16)) ** 3, 1, 2.5)
            gain = (1 + (full - 1) * lw).astype(np.float32)
            gain = cv2.GaussianBlur(gain, (0, 0), 2.0)
            G = cv2.resize(gain, (N, N), interpolation=cv2.INTER_LINEAR)[..., None]
            out = to_srgb(np.clip(to_lin(np.clip(out, 0, 1)) * G, 0, 1)).astype(np.float32)
            report['jawLift'] = round(float(np.median(gain[lw > 0.5])), 3) if (lw > 0.5).any() else 1.0

    # ── 3. hair tone: strand detail kept, colour from the model's hair ──
    if hair is not None:
        lab3 = cv2.cvtColor(out, cv2.COLOR_BGR2Lab)
        Lc, ab = lab3[..., 0], lab3[..., 1:]
        dab = np.linalg.norm(ab - skin_ab[None, None], axis=-1)
        chroma = np.linalg.norm(ab, axis=-1)
        # hair: dark, or cool/grey (not skin-warm) and not bright
        hairish = smooth(42, 28, Lc) * smooth(6, 14, dab) + smooth(30, 18, Lc) * 0.5
        hairish = np.clip(hairish, 0, 1) * smooth(70, 50, Lc) * (1 - smooth(14, 22, chroma) * (ab[..., 0] > 6))
        # only where hair grows: above the nose's base (the beard and the shadow under the jaw are left as they are)
        nose_h = (L[2] - c) @ up - HAIR_BELOW_NOSE_MM / 1000
        grows = cv2.resize(smooth(nose_h - 0.006, nose_h + 0.006, height).astype(np.float32) * cov, (N, N), interpolation=cv2.INTER_LINEAR)
        hairish = hairish * grows
        hb = hair[::-1].astype(np.float32)[None, None, :]  # BGR
        hlab = cv2.cvtColor(hb, cv2.COLOR_BGR2Lab)[0, 0]
        # strand detail: luminance relative to the hair's local median, compressed toward the hair's own range
        Lh = np.clip(hlab[0] + (Lc - 20) * 0.45, hlab[0] * 0.6, hlab[0] + 22)
        tgt = np.dstack([Lh, np.full_like(Lc, hlab[1]), np.full_like(Lc, hlab[2])]).astype(np.float32)
        tgt_bgr = cv2.cvtColor(tgt, cv2.COLOR_Lab2BGR)
        Hm = cv2.GaussianBlur(hairish.astype(np.float32), (0, 0), 0.8)[..., None]
        out = out * (1 - Hm) + tgt_bgr * Hm
        report['hair'] = {'rgb': [round(float(v) * 255) for v in hair], 'share': round(float((hairish > 0.5).mean()), 4)}

    # gutters: the islands' own colour carried a few texels out, so mipmaps and filtering don't draw dark seams
    cov_n = cv2.resize(cov.astype(np.uint8), (N, N), interpolation=cv2.INTER_NEAREST).astype(bool)
    # (the source's own islands carry a dark rim from their black gutters: trimmed RIM_PX and refilled from inside)
    cov_n = cv2.erode(cov_n.astype(np.uint8), np.ones((2 * RIM_PX + 1, 2 * RIM_PX + 1), np.uint8)).astype(bool)
    out = bleed(out, cov_n, 3 * k + 2 + RIM_PX)
    out = fill_gutters(out, cv2.dilate(cov_n.astype(np.uint8), np.ones((3, 3), np.uint8), iterations=3 * k + 2 + RIM_PX).astype(bool))
    cv2.imwrite(dst, np.clip(out * 255 + 0.5, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])
    print(json.dumps(report))


if __name__ == '__main__':
    main()

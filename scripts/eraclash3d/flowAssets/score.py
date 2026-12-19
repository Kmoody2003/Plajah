"""Silhouette score: each Flow asset's GLB render vs Kenne's sheet views and 360 turntable frames.

  python score.py <asset> [--seg]          score (writes renders/<asset>/score.json, matched.json)
  python score.py <asset> --sbs            compose side-by-sides (after run.mjs --match rendered match_*.png)

Silhouettes: the sheet / frame is segmented from its studio backdrop (the backdrop estimated by a grey closing with a
large kernel, so anything darker or more coloured than it is object), holes filled, specks dropped. Both masks are
cropped to their bounding box, centred in a square and resized to 128 px; the score is IoU (intersection over union).
The render is the best of a yaw × elevation grid (run.mjs masks), so a view's score is "how well can this model's
outline match that picture from some camera", and the matched camera is reported with it.
"""
import sys, os, glob, json
import numpy as np, cv2

FLOW = 'D:/plajah game assets deign from promtps/Era clash assest'
REND = 'D:/plajah-tmp/eraassets/renders'
SBS = 'D:/plajah-tmp/eraassets/sbs'

# sheets: (file stem, view x-ranges as fractions or None for auto-split, y-range); tt: (video stem, y-max fraction)
REFS = {
  'katana_wakizashi': {'sheets': [('Katana_and_wakizashi_on_display_4c6c876c', [(0, .40), (.40, .60), (.60, 1)], (0, 1)),
                                    ('Katana_and_wakizashi_on_display_898f2493', [(0, .40), (.40, .60), (.60, 1)], (0, 1))],
                       'tt': ('Katana_and_wakizashi_rotating_08d7c49a', .87)},
  'staff_beads': {'sheets': [('Fighting_staff_with_prayer_beads_0f14585a', [(0, .33), (.33, .66), (.66, 1)], (0, 1)),
                              ('Fighting_staff_with_prayer_beads_f321b6fa', [(0, .33), (.33, .66), (.66, 1)], (0, 1))],
                  'tt': ('Fighting_staff_rotating_on_turnt', .97)},
  'grapple_harpoon': {'sheets': [('Grappling_harpoon_weapon_views_4763caa0', [(0, .33), (.33, .66), (.66, 1)], (0, 1)),
                                  ('Grappling_harpoon_weapon_design_c286b9fb', [(0, .33), (.33, .66), (.66, 1)], (0, 1))],
                      'tt': ('Grappling_harpoon_rotating_on_tu', .97)},
  'knight_sword_shield': {'sheets': [('Sword_and_shield_views_2c9507be', [(0, .333), (.333, .666), (.666, 1)], (0, .97))]},
  'raider_kit': {'sheets': [], 'tt': ('Norse_raider_weapon_kit_rotation_1dd2792d', .84)},
  'temple_bell': {'sheets': [('Temple_bell_hanging_in_tower_70900d07', [(0, .335), (.335, .665), (.665, 1)], (0, 1))]},
  'castle_seal': {'sheets': [('Carved_stone_castle_seal_7a207af6', [(0, .333), (.333, .666), (.666, 1)], (0, 1))],
                  'tt': ('Castle_seal_in_box_rotating_c497072b', .80)},
  'writing_set': {'sheets': [('Letter_and_writing_supplies_on_8d91e48a', [(0, .333), (.333, .666), (.666, 1)], (0, 1)),
                              ('Sayo_letter_and_writing_tools_ba1ee15a', [(0, .333), (.333, .666), (.666, 1)], (0, 1))]},
  'dock_props': {'sheets': [('Sengoku_dock_set_dressing_props_79383082', [(0, .335), (.335, .665), (.665, 1)], (0, 1)), ('Dock_set_props_design_views_82e73bc6', [(0, .335), (.335, .665), (.665, 1)], (0, 1))],
                 'tt': ('Game_asset_rotating_on_turntable_5c0a8f6e', .86)},
  'fishing_boat': {'fill': 'all', 'sheets': [('Japanese_fishing_boat_views_ecde5e99', None, (0, 1)), ('Japanese_fishing_boat_views_f8089d79', None, (0, 1))],
                   'tt': ('Fishing_boat_360-degree_rotation_d95bfb63', 1)},
  'tenma': {'sheets': [('Japanese_tenma_rowing_boat_views_5536e560', None, (0, 1))], 'tt': ('Japanese_boat_rotating_on_turntable_6e09f22b', .9)},
  'sengoku_rowboat': {'sheets': [('Sengoku-era_Japanese_rowing_boat_2cad978d', [(0, .2), (.2, .675), (.675, 1)], (0, 1))]},
  'longship': {'fill': 'all', 'sheets': [], 'tt': ('Longship_rotating_in_studio_e7f15d4d', 1)},
  'warship': {'fill': 'all', 'sheets': [('Norse-style_warship_three_views_b17d2c23', None, (0, 1)), ('Norse_warship_multi-view_diagram_caca7e8f', None, (0, 1))],
              'tt': ('Norse_warship_rotating_in_studio_dc0178a1', 1)},
  'raider_skiff': {'sheets': []},
  'fleet_lineup': {'fill': 'all', 'sheets': [('Norse_raider_ship_fleet_lineup_6ea0086d', [(0, 1)], (0, 1)), ('Norse_raider_ship_fleet_lineup_76cefcec', [(0, 1)], (0, 1))]},
}

def find(stem, ext):
    fs = glob.glob(os.path.join(FLOW, '*', stem + '*' + ext))
    if not fs: raise SystemExit(f'no {stem}*{ext}')
    return fs[0]

def imread(f):
    return cv2.imdecode(np.fromfile(f, np.uint8), cv2.IMREAD_COLOR)

def segment(bgr, k=None, fill='small'):
    """Object mask of a studio photo: darker or more coloured than the smooth backdrop."""
    h, w = bgr.shape[:2]
    lab = cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)
    L = lab[..., 0]
    k = k or max(31, (min(h, w) // 6) | 1)
    small = cv2.resize(L, (w // 4, h // 4))
    bg = cv2.morphologyEx(small, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k // 4 | 1, k // 4 | 1)))
    bg = cv2.GaussianBlur(bg, (0, 0), 6)
    bg = cv2.resize(bg, (w, h))
    dark = (bg - L) > 26
    a, b = lab[..., 1] - 128, lab[..., 2] - 128
    # the backdrop's own tint, from the border
    ab0 = np.median(np.concatenate([a[:8].ravel(), a[-8:].ravel()])), np.median(np.concatenate([b[:8].ravel(), b[-8:].ravel()]))
    chroma = np.hypot(a - ab0[0], b - ab0[1]) > 14
    m = (dark | chroma).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    # fill holes (a sail's pale stripes, the paper on a desk) from the border inward
    ff = m.copy(); pad = np.zeros((h + 2, w + 2), np.uint8); cv2.floodFill(ff, pad, (0, 0), 1)
    holes = (1 - ff).astype(np.uint8)
    if fill == 'all': m = m | holes
    else:
        # only small holes (specks of highlight inside a part), not the open space a frame or a stand encloses
        nh, hl, hs, _ = cv2.connectedComponentsWithStats(holes)
        for i in range(1, nh):
            if hs[i, cv2.CC_STAT_AREA] < 0.002 * h * w: m[hl == i] = 1
    n, lab_, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    if n > 1:
        big = st[1:, cv2.CC_STAT_AREA].max()
        for i in range(1, n):
            if st[i, cv2.CC_STAT_AREA] > max(0.02 * big, 0.0004 * h * w): keep[lab_ == i] = 1
    return keep

def split(mask, gap=0.02):
    """Column groups of the mask separated by empty gaps (each a view)."""
    cols = mask.sum(0) > 0
    w = mask.shape[1]; runs = []; i = 0
    while i < w:
        if cols[i]:
            j = i
            while j < w and (cols[j] or (j + int(gap * w) < w and cols[j:j + int(gap * w)].any())): j += 1
            runs.append((i, j)); i = j
        else: i += 1
    runs = [r for r in runs if r[1] - r[0] > 0.04 * w]
    return [(a / w, b / w) for a, b in runs]

def norm(m, S=128):
    ys, xs = np.nonzero(m)
    if len(xs) == 0: return np.zeros((S, S), np.uint8)
    c = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = c.shape; s = max(h, w)
    sq = np.zeros((s, s), np.uint8); sq[(s - h) // 2:(s - h) // 2 + h, (s - w) // 2:(s - w) // 2 + w] = c
    return (cv2.resize(sq * 255, (S, S), interpolation=cv2.INTER_AREA) > 127).astype(np.uint8)

def iou(a, b):
    u = (a | b).sum()
    return float((a & b).sum() / u) if u else 0.0

def load_grid(asset):
    out = []
    for f in glob.glob(os.path.join(REND, asset, 'masks', '*.png')):
        n = os.path.basename(f)[:-4]; yaw, elev = n[1:].split('_e')
        m = (cv2.imread(f, cv2.IMREAD_GRAYSCALE) > 127).astype(np.uint8)
        out.append(((int(yaw), int(elev)), norm(m), m))
    return out

def best(target, grid):
    t = norm(target)
    sc = [(iou(t, g), cam) for cam, g, _ in grid]
    return max(sc, key=lambda s: s[0])

def refs(asset):
    """(label, bgr crop, mask) for every reference view of the asset."""
    R = REFS[asset]; out = []
    for stem, views, (y0, y1) in R.get('sheets', []):
        img = imread(find(stem, '.jpg')); H, W = img.shape[:2]
        img = img[int(y0 * H):int(y1 * H)]
        fill = R.get('fill', 'small')
        if views is None: views = split(segment(img, fill=fill))
        for vi, (a, b) in enumerate(views):
            crop = img[:, int(a * W):int(b * W)]
            m = segment(crop, fill=fill)
            # a neighbouring view's edge caught in a panel's crop: keep only the components near the largest one
            n, lab_, st, _ = cv2.connectedComponentsWithStats(m)
            if n > 2:
                big = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA])); bx, bw = st[big, 0], st[big, 2]
                for i in range(1, n):
                    if st[i, 0] + st[i, 2] < bx - 0.15 * crop.shape[1] or st[i, 0] > bx + bw + 0.15 * crop.shape[1]: m[lab_ == i] = 0
            out.append((f'{stem[:28]}#v{vi}', crop, m))
    if R.get('tt'):
        stem, ymax = R['tt']; cap = cv2.VideoCapture(find(stem, '.mp4')); n = int(cap.get(7))
        for fi in np.linspace(0, n - 1, 12).astype(int):
            cap.set(1, int(fi)); ok, fr = cap.read()
            if not ok: continue
            fr = fr[:int(ymax * fr.shape[0])]
            out.append((f'turntable#f{fi}', fr, segment(fr, fill=R.get('fill', 'small'))))
    return out

def overlay(ref, ren):
    """Red: sheet only, blue: render only, grey: both."""
    a, b = norm(ref, 256), norm(ren, 256)
    o = np.full((256, 256, 3), 255, np.uint8)
    o[(a == 1) & (b == 0)] = (60, 60, 230); o[(a == 0) & (b == 1)] = (230, 120, 40); o[(a == 1) & (b == 1)] = (150, 150, 150)
    return o

def score(asset, seg_only=False):
    grid = load_grid(asset)
    rs = refs(asset)
    os.makedirs(os.path.join(REND, asset, 'seg'), exist_ok=True)
    res = []
    for label, crop, m in rs:
        dbg = crop.copy(); dbg[m == 1] = (dbg[m == 1] * 0.5 + np.array([0, 0, 255]) * 0.5).astype(np.uint8)
        cv2.imwrite(os.path.join(REND, asset, 'seg', label.replace('#', '_') + '.jpg'), cv2.resize(dbg, (dbg.shape[1] * 360 // dbg.shape[0], 360)))
        if seg_only or not grid: continue
        s, cam = best(m, grid)
        res.append({'ref': label, 'iou': round(s, 3), 'yaw': cam[0], 'elev': cam[1]})
    if seg_only: return
    sheet = [r['iou'] for r in res if not r['ref'].startswith('turntable')]
    tt = [r['iou'] for r in res if r['ref'].startswith('turntable')]
    summary = {'asset': asset, 'sheet_mean': round(float(np.mean(sheet)), 3) if sheet else None,
               'turntable_mean': round(float(np.mean(tt)), 3) if tt else None,
               'turntable_min': round(float(np.min(tt)), 3) if tt else None, 'views': res}
    json.dump(summary, open(os.path.join(REND, asset, 'score.json'), 'w'), indent=1)
    # the cameras to render beauty shots from, for the side-by-sides (sheet views + 3 turntable frames)
    pick = [r for r in res if not r['ref'].startswith('turntable')] + [r for r in res if r['ref'].startswith('turntable')][::4]
    json.dump([{'ref': r['ref'], 'yaw': r['yaw'], 'elev': r['elev'], 'fov': 22} for r in pick], open(os.path.join(REND, asset, 'matched.json'), 'w'), indent=1)
    print(json.dumps({k: v for k, v in summary.items() if k != 'views'}))
    for r in res: print('  ', r)

def sbs(asset):
    """One image: per matched view, the sheet crop | the render from the matched camera | the silhouette overlay."""
    os.makedirs(SBS, exist_ok=True)
    matched = json.load(open(os.path.join(REND, asset, 'matched.json')))
    sc = {r['ref']: r['iou'] for r in json.load(open(os.path.join(REND, asset, 'score.json')))['views']}
    rs = {l: (c, m) for l, c, m in refs(asset)}
    grid = {cam: raw for cam, _, raw in load_grid(asset)}
    rows = []
    H = 300
    for i, v in enumerate(matched):
        crop, m = rs[v['ref']]
        ren = cv2.imread(os.path.join(REND, asset, f'match_{i}.png'))
        if ren is None: continue
        def fit(im):
            ys, xs = np.nonzero(m) if im is crop else np.nonzero((cv2.cvtColor(im, cv2.COLOR_BGR2GRAY) < 200) | True)
            return cv2.resize(im, (im.shape[1] * H // im.shape[0], H))
        # crop both to the object's box with a margin, so the pair reads at the same size
        def box(im, mask):
            ys, xs = np.nonzero(mask)
            if len(xs) == 0: return cv2.resize(im, (H, H))
            pad = int(0.08 * max(ys.ptp(), xs.ptp()))
            y0, y1, x0, x1 = max(0, ys.min() - pad), min(im.shape[0], ys.max() + pad), max(0, xs.min() - pad), min(im.shape[1], xs.max() + pad)
            c = im[y0:y1, x0:x1]; s = max(c.shape[:2])
            sq = np.full((s, s, 3), (210, 214, 216), np.uint8); sq[(s - c.shape[0]) // 2:(s - c.shape[0]) // 2 + c.shape[0], (s - c.shape[1]) // 2:(s - c.shape[1]) // 2 + c.shape[1]] = c
            return cv2.resize(sq, (H, H))
        rm = grid.get((v['yaw'], v['elev']))
        renmask = (cv2.cvtColor(ren, cv2.COLOR_BGR2GRAY) * 0 + 1).astype(np.uint8)
        if rm is not None: renmask = cv2.resize(rm, (ren.shape[1], ren.shape[0]), interpolation=cv2.INTER_NEAREST)
        row = np.hstack([box(crop, m), box(ren, renmask), cv2.resize(overlay(m, renmask), (H, H))])
        cv2.putText(row, f"{v['ref']}  IoU {sc.get(v['ref'], 0):.2f}  cam yaw {v['yaw']} elev {v['elev']}", (8, 22), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (20, 20, 20), 1, cv2.LINE_AA)
        rows.append(row)
    if rows:
        head = np.full((34, rows[0].shape[1], 3), 245, np.uint8)
        cv2.putText(head, f'{asset}: Flow sheet | GLB render | silhouettes (red sheet only, blue render only)', (8, 23), cv2.FONT_HERSHEY_SIMPLEX, 0.62, (0, 0, 0), 1, cv2.LINE_AA)
        cv2.imwrite(os.path.join(SBS, f'{asset}.jpg'), np.vstack([head] + rows), [cv2.IMWRITE_JPEG_QUALITY, 86])
        print('wrote', os.path.join(SBS, f'{asset}.jpg'))

if __name__ == '__main__':
    a = sys.argv[1]
    if '--sbs' in sys.argv: sbs(a)
    else: score(a, '--seg' in sys.argv)

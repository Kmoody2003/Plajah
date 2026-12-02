"""Score the code-built Apex aircraft against Kenne's reference sheets (racer/Small and Light Aircraft): per aircraft and view, the silhouette overlap
(IoU, with the render stretched to the sheet view's aspect), the aspect-ratio match, and the colour match (histogram intersection inside the shapes).
usage: python scripts/apex-aircraft-score.py viewsDir [outDir]   (viewsDir from scripts/apex-aircraft-views.mjs)"""
import sys, os, json
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage as ndi

R = 'D:/plajah game assets deign from promtps/racer/Small and Light Aircraft/'
# sheet file, and per view: crop box, and the turn that puts the nose where the render has it (side: as the sheet draws it; top: nose up)
SHEETS = {
    'skylark': ('Light_aircraft_asset_sheet_7efea27c.jpg', {'side': ((75, 405, 500, 560), None), 'top': ((40, 105, 520, 395), None), 'front': ((30, 575, 525, 725), None)}),
    'pelican': ('Light_aircraft_asset_sheet_284ab2fa.jpg', {'side': ((85, 180, 850, 510), None, [(505, 0, 765, 72), (95, 12, 215, 48), (10, 68, 140, 108), (290, 18, 430, 42), (600, 110, 690, 150), (125, 245, 220, 285), (590, 255, 720, 315)]), 'top': ((915, 40, 1300, 350), 'flip'), 'front': ((905, 370, 1305, 510), None)}),
    'swift': ('Asset_sheet_of_light_aircraft_f207b778.jpg', {'side': ((90, 160, 625, 385), None), 'top': ((735, 70, 1295, 455), None), 'front': ((40, 450, 650, 675), None)}),
    'heron': ('Light_helicopter_asset_sheet_a7e25859.jpg', {'side': ((870, 275, 1285, 405), None), 'top': ((860, 70, 1285, 272), 'cw'), 'front': ((870, 425, 1100, 560), None)}),
}

OPEN = np.ones((5, 5))                                                    # thin things (leader lines, wires, grid lines) are dropped from both shapes alike

def keep_big(fg, frac=0.12):
    lab, n = ndi.label(fg)
    if n == 0: return fg
    sizes = ndi.sum(fg, lab, range(1, n + 1)); big = sizes.max()
    return np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= big * frac])

def fill_small_holes(fg, frac=0.04):
    holes = ndi.binary_fill_holes(fg) & ~fg; hl, hn = ndi.label(holes)
    if hn == 0: return fg
    hs = ndi.sum(holes, hl, range(1, hn + 1))
    return fg | np.isin(hl, [i + 1 for i, s in enumerate(hs) if s < fg.sum() * frac])

def sheet_mask(img, erase=()):
    """the sheets are shaded drawings on light paper: whatever differs from the paper colour (taken from the crop's border), thin lines dropped,
    labels and stray drawings dropped (the aircraft is the big shape), small holes filled (big ones, like the gap under a rotor, stay open)"""
    a = np.asarray(img.filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32)
    border = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3), a[:, :4].reshape(-1, 3), a[:, -4:].reshape(-1, 3)])
    fg = np.abs(a - np.median(border, 0)).max(-1) > 14
    for x0, y0, x1, y1 in erase: fg[y0:y1, x0:x1] = False
    fg = ndi.binary_opening(fg, OPEN)
    return fill_small_holes(keep_big(fg))

def render_mask(img, size=None):
    """the model's silhouette (a clean render: no line removal, which would drop its thin struts and fins that the sheets draw thick)"""
    a = np.asarray(img.convert('L')) < 128
    return fill_small_holes(keep_big(a, 0.02))

def bbox(m):
    ys, xs = np.where(m); return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1

def norm(m, w, h):
    x0, y0, x1, y1 = bbox(m); c = Image.fromarray((m[y0:y1, x0:x1] * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR)
    return np.asarray(c) > 127

def hist(img, m):
    a = np.asarray(img.convert('RGB'))[m] // 64
    h = np.bincount(a[:, 0] * 16 + a[:, 1] * 4 + a[:, 2], minlength=64).astype(np.float64)
    return h / max(1, h.sum())

def turn(im, t):
    if t == 'flip': return im.transpose(Image.FLIP_TOP_BOTTOM)
    if t == 'cw': return im.transpose(Image.ROTATE_270)
    return im

def main():
    vd = sys.argv[1]; od = sys.argv[2] if len(sys.argv) > 2 else vd
    res = {}
    for ac, (f, views) in SHEETS.items():
        sh = Image.open(R + f).convert('RGB'); res[ac] = {}
        for v, spec in views.items():
            box, t = spec[0], spec[1]; erase = spec[2] if len(spec) > 2 else ()
            crop = sh.crop(box); rm = np.asarray(turn(Image.fromarray(sheet_mask(crop, erase)), t)); ref = turn(crop, t)
            sil = Image.open(os.path.join(vd, f'{ac}_{v}_sil.png')); col = Image.open(os.path.join(vd, f'{ac}_{v}.png'))
            rx0, ry0, rx1, ry1 = bbox(rm)
            mm = render_mask(sil, (rx1 - rx0, ry1 - ry0)); mx0, my0, mx1, my1 = bbox(mm)
            col = col.resize(sil.size)
            ra, ma = (rx1 - rx0) / (ry1 - ry0), (mx1 - mx0) / (my1 - my0)
            W = 320; H = max(16, int(W / ra))
            a, b = norm(rm, W, H), norm(mm, W, H)
            iou = (a & b).sum() / max(1, (a | b).sum())
            aspect = min(ra, ma) / max(ra, ma)
            colour = np.minimum(hist(ref, rm), hist(col, render_mask(sil))).sum()
            score = 100 * (0.55 * iou + 0.2 * aspect + 0.25 * colour)
            res[ac][v] = {'iou': round(float(iou), 3), 'aspect': round(float(aspect), 3), 'refAspect': round(float(ra), 2), 'modelAspect': round(float(ma), 2), 'colour': round(float(colour), 3), 'score': round(float(score), 1)}
            # an overlay for looking at it: sheet shape red, model shape blue, overlap purple
            ov = np.zeros((H, W, 3), np.uint8) + 255; ov[a] = [230, 90, 90]; ov[b] = [90, 120, 230]; ov[a & b] = [150, 60, 170]
            Image.fromarray(ov).save(os.path.join(od, f'overlay_{ac}_{v}.png'))
        res[ac]['overall'] = round(sum(res[ac][v]['score'] for v in views) / len(views), 1)
    # one contact sheet: per aircraft, the overlays for each view, and the sheet crop beside the model's colour render
    tiles = []
    for ac, (f, views) in SHEETS.items():
        sh = Image.open(R + f).convert('RGB')
        for v, spec in views.items():
            o = Image.open(os.path.join(od, f'overlay_{ac}_{v}.png')); o.thumbnail((300, 300))
            c = turn(sh.crop(spec[0]), spec[1]); c.thumbnail((300, 300))
            m = Image.open(os.path.join(vd, f'{ac}_{v}.png')).convert('RGB'); m = m.crop(m.getbbox() if False else (0, 0, m.size[0], m.size[1])); m.thumbnail((300, 300))
            tiles.append((o, c, m))
    th = sum(max(t[0].size[1], t[1].size[1], t[2].size[1]) + 4 for t in tiles)
    cs = Image.new('RGB', (920, th), '#3a3a3a'); y = 0
    for o, c, m in tiles:
        cs.paste(o, (0, y)); cs.paste(c, (310, y)); cs.paste(m, (620, y)); y += max(o.size[1], c.size[1], m.size[1]) + 4
    cs.save(os.path.join(od, 'contact.png'))
    print(json.dumps(res, indent=1))
    json.dump(res, open(os.path.join(od, 'scores.json'), 'w'), indent=1)

main()

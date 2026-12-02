"""Exact views of a world vehicle from Kenne's sheets (racer/Motorcycles, Monster Trucks & Demolition Derby), named for the car pipeline's cloud
bake-off (scripts/gamestudio/vehicleBakeoff.ts: front_*.png, left_*.png, back_*.png, right_*.png), cut out on a square canvas.

  python games/apex/vehicles/vehicle_views.py <id>      ->  games/apex/vehicles/<id>/views/

Each sheet elevation is cropped, its labels painted out, cut out with the paper mask (games/apex/aircraft/air_shell.py; end views filled row by row
with their mirror, as the trains), and the right side is the left mirrored (the sheets draw one flank).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'aircraft'))
import air_shell  # noqa: E402

R = 'D:/plajah game assets deign from promtps/racer/Motorcycles, Monster Trucks & Demolition Derby/'
# side views are drawn with the nose to the left (the vehicle's left flank); boxes are sheet pixels, erase boxes crop pixels
VEH = {
    'monster': dict(sheet='Heavy_monster_truck_design_sheet_1bbdc202.jpg', blueBackdrop=True, views={
        'front': ((55, 100, 390, 395), []), 'left': ((430, 90, 985, 400), [(0, 40, 115, 62), (415, 10, 570, 30)]),
        'back': ((1025, 100, 1345, 395), [])}),
    'derby03': dict(sheet='Destruction_derby_car_design_asset_72dbc812.jpg', views={
        'front': ((950, 122, 1250, 385), []), 'left': ((85, 450, 885, 688), [(20, 25, 112, 52), (710, 192, 800, 210)]),
        'back': ((955, 455, 1250, 685), [])}),
    'derby01': dict(sheet='Battered_destruction_derby_car_d\u2026_1fa34a77.jpg', views={
        'front': ((120, 128, 460, 385), []), 'left': ((560, 145, 1295, 365), []), 'back': ((120, 432, 460, 705), [])}),
    # the dirt bike's side is drawn nose-right (its right flank): 'right', and the left is its mirror
    'dirtbike': dict(sheet='Dirt_bike_design_asset_sheet_33a22707.jpg', open=True, views={
        'front': ((735, 105, 960, 450), []), 'right': ((65, 95, 655, 445), []), 'back': ((1040, 108, 1265, 450), [])}),
    # the classic: both flanks drawn; the tank badge and the engine-cover emblem (a real maker's marks) are painted out (`inpaint`)
    'classic': dict(sheet='Classic_motorcycle_design_asset_…_43d843ea.jpg', open=True, views={
        'front': ((85, 95, 295, 405), []), 'left': ((400, 95, 965, 405), []), 'right': ((715, 395, 1262, 705), []), 'back': ((1050, 95, 1255, 405), [])},
        inpaint={'left': [(183, 95, 234, 119)], 'right': [(318, 98, 369, 122), (268, 215, 305, 255)]}),
}


def sheet(name):
    p = Path(R) / name
    if p.exists(): return p
    tail = name.split('_')[-1]
    return next(q for q in Path(R).glob('*.jpg') if q.name.endswith(tail))


def end_fill(m):
    ys0, xs0 = np.where(m)
    if not len(xs0): return m
    cx = (xs0.min() + xs0.max()) / 2; yy, xx = np.where(m); x2 = np.round(2 * cx - xx).astype(int); ok = (x2 >= 0) & (x2 < m.shape[1])
    mir = np.zeros_like(m); mir[yy[ok], x2[ok]] = True; m = m | mir
    h = ys0.max() - ys0.min()
    y0, y1 = ys0.min() + int(h * 0.25), ys0.min() + int(h * 0.7)                         # below stacks and light bars, above the tyres (gaps stay open)
    for y in range(y0, y1):
        xs = np.where(m[y])[0]
        if len(xs) > 1: m[y, xs.min():xs.max() + 1] = True
    return m


def main():
    global tela
    import os
    repo = HERE.parents[2]; cache = repo / '.cache' / 'tela-car'
    for n in ['numba', 'temp']: (cache / n).mkdir(parents=True, exist_ok=True)
    os.environ['NUMBA_CACHE_DIR'] = str(cache / 'numba'); os.environ['TMP'] = os.environ['TEMP'] = str(cache / 'temp')
    os.environ.setdefault('U2NET_HOME', 'D:/Plajah Models/u2net')
    sys.path.insert(0, str(repo / 'engines' / 'tela-3d'))
    import tela3d_runtime as tela
    vid = sys.argv[1]; c = VEH[vid]; out = HERE / vid / 'views'; out.mkdir(parents=True, exist_ok=True)
    sh = Image.open(sheet(c['sheet'])).convert('RGB')
    for name, (box, erase) in c['views'].items():
        im = sh.crop(box); a = np.asarray(im)
        paper = tuple(int(v) for v in np.median(np.concatenate([a[:3].reshape(-1, 3), a[-3:].reshape(-1, 3)]), 0))
        d = ImageDraw.Draw(im)
        for b in erase: d.rectangle(b, fill=paper)
        if c.get('inpaint', {}).get(name):                                                # marks painted out from their surroundings
            import cv2
            bgr = cv2.cvtColor(np.asarray(im), cv2.COLOR_RGB2BGR); mk = np.zeros(bgr.shape[:2], np.uint8)
            for x0, y0, x1, y1 in c['inpaint'][name]: mk[y0:y1, x0:x1] = 255
            im = Image.fromarray(cv2.cvtColor(cv2.inpaint(bgr, mk, 7, cv2.INPAINT_TELEA), cv2.COLOR_BGR2RGB)); a = np.asarray(im)
        # these sheets are photo-style renders on a smooth dark backdrop (a gradient, so neither one paper colour nor rembg separates them): the
        # vehicle is what stands out from the local backdrop (a wide median), holes filled, the big shape kept
        from scipy import ndimage as ndi
        af = ndi.gaussian_filter(a.astype(np.float32), (1.0, 1.0, 0))
        bg = np.stack([ndi.median_filter(af[..., k], size=(91, 91)) for k in range(3)], -1)
        border = np.concatenate([af[:4].reshape(-1, 3), af[-4:].reshape(-1, 3), af[:, :4].reshape(-1, 3), af[:, -4:].reshape(-1, 3)])
        m = (np.abs(af - bg).max(-1) > 18) | (np.abs(af - np.median(border, 0)).max(-1) > 34)
        if c.get('blueBackdrop'): m |= (af[..., 2] - af[..., 0]) < 4                       # a blue-tinted backdrop: neutral or warm is vehicle (the dark tyres)
        for b in erase: m[b[1]:b[3], b[0]:b[2]] = False
        m = ndi.binary_opening(m, np.ones((3, 3)))
        lab, n = ndi.label(m)
        if n: sz = ndi.sum(m, lab, range(1, n + 1)); m = np.isin(lab, [i + 1 for i, v in enumerate(sz) if v >= sz.max() * 0.05])
        m = ndi.binary_fill_holes(ndi.binary_closing(m, np.ones((5, 5))))
        if name in ('front', 'back') and not c.get('open'): m = end_fill(m)              # (a bike is open between bars and forks: no fill)
        rgba = im.convert('RGBA'); rgba.putalpha(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)))
        sq = air_shell.square_rgba(rgba)
        # the cloud engines take a plain background: composite on white
        flat = Image.new('RGB', sq.size, (255, 255, 255)); flat.paste(sq, mask=sq.split()[3])
        flat.save(out / f'{name}_{vid}.png'); sq.save(out / f'cut_{name}.png')
        # one flank drawn: the other is its mirror
        if name == 'left' and 'right' not in c['views']:
            flat.transpose(Image.FLIP_LEFT_RIGHT).save(out / f'right_{vid}.png'); sq.transpose(Image.FLIP_LEFT_RIGHT).save(out / 'cut_right.png')
        if name == 'right' and 'left' not in c['views']:
            flat.transpose(Image.FLIP_LEFT_RIGHT).save(out / f'left_{vid}.png'); sq.transpose(Image.FLIP_LEFT_RIGHT).save(out / 'cut_left.png')
        print(f'{vid}: {name}', flush=True)


if __name__ == '__main__':
    main()

"""The car shell pipeline (games/apex/car: Tela engine, Hunyuan3D-2mv) applied to the airfield aircraft, from Kenne's reference sheets.

  views <id>   crop the sheet's front, side (and rear) elevations, paint out the labels, scale onto a square canvas, cut out with Tela's cut_out
  shell <id>   a multi-view Hunyuan shell from those cutouts (front, left, right = the side mirrored, back where the sheet has one)

Run with the installed Tela Python: "D:/Plajah Runtime/tela3d-py/Scripts/python.exe" games/apex/aircraft/air_shell.py views skylark
Outputs stay in games/apex/aircraft/<id>/ (views/, hunyuan_mv.glb); finish_air.py orients, sizes, cuts the propeller or rotor and paints it.
"""
import base64
import json
import os
import sys
from pathlib import Path

os.environ.setdefault('OMP_NUM_THREADS', '2')
os.environ.setdefault('HF_HUB_OFFLINE', '1')
os.environ.setdefault('TRANSFORMERS_OFFLINE', '1')
sys.dont_write_bytecode = True

R = 'D:/plajah game assets deign from promtps/racer/Small and Light Aircraft/'
# per aircraft: the sheet, and each view's crop box (sheet pixels), labels to paint out (crop pixels), and a flip so the side view shows the left flank
# with the nose to the left (the car pipeline's turntable convention for 'left')
AC = {
    'skylark': dict(sheet='Light_aircraft_asset_sheet_7efea27c.jpg', views={
        'front': ((30, 575, 525, 725), [(360, 95, 495, 150), (300, 0, 495, 40)], False),
        'side': ((75, 405, 500, 560), [], False)}),
    'pelican': dict(sheet='Light_aircraft_asset_sheet_284ab2fa.jpg', views={
        'front': ((905, 370, 1305, 510), [], False),
        'side': ((85, 180, 850, 510), [(520, 0, 765, 76), (88, 8, 208, 44), (288, 14, 425, 42), (148, 70, 268, 102), (632, 60, 708, 92), (128, 252, 218, 284), (512, 266, 612, 300), (0, 300, 765, 330), (0, 255, 80, 285), (300, 62, 530, 146)], True)}),   # the last: the wing, drawn in perspective above the roof
    'swift': dict(sheet='Asset_sheet_of_light_aircraft_f207b778.jpg', views={
        'front': ((40, 450, 650, 675), [(585, 170, 610, 225)], False),
        'side': ((90, 160, 625, 385), [], False)}),
    'heron': dict(sheet='Light_helicopter_asset_sheet_a7e25859.jpg', views={
        'front': ((870, 425, 1100, 560), [], False),
        'side': ((870, 275, 1285, 405), [], False),
        'back': ((1100, 425, 1290, 560), [], False)}),
}
HERE = Path(__file__).parent


def square(img, size=1024, pad=0.08):
    from PIL import Image
    w, h = img.size; k = size * (1 - 2 * pad) / max(w, h)
    im = img.resize((max(1, int(w * k)), max(1, int(h * k))), Image.LANCZOS)
    c = Image.new('RGB', (size, size), (255, 255, 255)); c.paste(im, ((size - im.size[0]) // 2, (size - im.size[1]) // 2)); return c


def paper_mask(img):
    """at the sheet's own resolution (as tools/trace_aircraft.py): what differs from the paper, thin lines dropped, the big shape kept, small
    enclosed holes filled (the gaps under a wing or rotor stay open)"""
    import numpy as np
    from PIL import ImageFilter
    from scipy import ndimage as ndi
    a = np.asarray(img.filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32)
    border = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3), a[:, :4].reshape(-1, 3), a[:, -4:].reshape(-1, 3)])
    fg = np.abs(a - np.median(border, 0)).max(-1) > 14
    fg = ndi.binary_opening(fg, np.ones((5, 5)))
    lab, n = ndi.label(fg)
    if n:
        sizes = ndi.sum(fg, lab, range(1, n + 1)); fg = np.isin(lab, [i + 1 for i, s in enumerate(sizes) if s >= sizes.max() * 0.12])
    holes = ndi.binary_fill_holes(fg) & ~fg; hl, hn = ndi.label(holes)
    if hn: fg |= np.isin(hl, [i + 1 for i, s in enumerate(ndi.sum(holes, hl, range(1, hn + 1))) if s < fg.sum() * 0.04])
    return fg


def square_rgba(img, size=1024, pad=0.08):
    from PIL import Image
    w, h = img.size; k = size * (1 - 2 * pad) / max(w, h)
    im = img.resize((max(1, int(w * k)), max(1, int(h * k))), Image.LANCZOS)
    c = Image.new('RGBA', (size, size), (255, 255, 255, 0)); c.alpha_composite(im, ((size - im.size[0]) // 2, (size - im.size[1]) // 2)); return c


def views(tela, ac):
    from PIL import Image, ImageDraw, ImageFilter
    c = AC[ac]; out = HERE / ac / 'views'; out.mkdir(parents=True, exist_ok=True)
    sheet = Image.open(R + c['sheet']).convert('RGB')
    paper = None
    for name, (box, erase, flip) in c['views'].items():
        im = sheet.crop(box)
        if paper is None:
            px = list(im.getdata()); border = [px[i] for i in range(0, im.size[0])]
            paper = tuple(sorted(p[k] for p in border)[len(border) // 2] for k in range(3))
        d = ImageDraw.Draw(im)
        for b in erase: d.rectangle(b, fill=paper)
        if flip: im = im.transpose(Image.FLIP_LEFT_RIGHT)
        # a drawing on paper (rembg is made for photos and keeps the paper): the alpha is the paper mask at the crop's own resolution
        import numpy as np
        m = paper_mask(im); rgba = im.convert('RGBA'); rgba.putalpha(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)))
        sq = square(im); sq.save(out / f'{name}.png')
        clean = square_rgba(rgba)
        clean.save(out / f'cut_{name}.png')
        print(f'{ac}: {name} view cut out (paper mask)', flush=True)


def shell(tela, ac, steps=10, octree=380, faces=150000):
    from PIL import Image
    folder = HERE / ac; v = folder / 'views'
    out = folder / 'hunyuan_mv.glb'
    if out.exists(): raise FileExistsError(f'Refusing to overwrite review shell: {out}')
    if not (v / 'cut_side.png').exists(): raise FileNotFoundError('run views first')
    left = Image.open(v / 'cut_side.png'); right = left.transpose(Image.FLIP_LEFT_RIGHT); right.save(v / 'cut_right.png')
    enc = lambda p: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode('ascii')
    vs = {'front': enc(v / 'cut_front.png'), 'left': enc(v / 'cut_side.png'), 'right': enc(v / 'cut_right.png')}
    if (v / 'cut_back.png').exists(): vs['back'] = enc(v / 'cut_back.png')
    print(f'{ac}: multi-view shell from {sorted(vs)}', flush=True)
    r = tela.multiview_to_mesh({'views': vs, 'options': {'alreadyCut': True, 'steps': steps, 'octreeResolution': octree, 'faceLimit': faces}})
    out.write_bytes(base64.b64decode(r.pop('glbBase64')))
    (folder / 'hunyuan_mv.metrics.json').write_text(json.dumps(r, indent=2), encoding='utf-8')
    print(f"Saved {out}: {r.get('faces')} faces, {r.get('executionTimeMs')} ms, VRAM peak {r.get('vramPeakMb')} MB", flush=True)


def main():
    cmd, ac = sys.argv[1], sys.argv[2]
    repo = Path(__file__).resolve().parents[3]
    cache = repo / '.cache' / 'tela-car'
    for n in ['numba', 'temp']: (cache / n).mkdir(parents=True, exist_ok=True)
    os.environ['NUMBA_CACHE_DIR'] = str(cache / 'numba'); os.environ['TMP'] = os.environ['TEMP'] = str(cache / 'temp')
    sys.path.insert(0, str(repo / 'engines' / 'tela-3d'))
    import tela3d_runtime as tela
    if cmd == 'views': views(tela, ac)
    elif cmd == 'shell':
        if tela.DEVICE != 'cuda' or not tela.backend_available('hunyuan_mv'): raise RuntimeError('CUDA Hunyuan3D-2mv not ready')
        free = tela.torch.cuda.mem_get_info()[0] // 2 ** 20
        if free < 4800: raise RuntimeError(f'Hunyuan needs ~4.5 GB free VRAM (free {free} MB)')
        shell(tela, ac)


if __name__ == '__main__':
    main()

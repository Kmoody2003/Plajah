"""The sheet-to-shell pipeline (games/apex/aircraft/air_shell.py, itself the car shell pipeline) for the trains, from Kenne's railroad sheets
(D:\\plajah game assets deign from promtps\\racer\\Modern Railroad Assets).

  views <id>   crop each sheet elevation (end views and the side), paint out labels, cut out with the paper mask
  shell <id>   a multi-view Hunyuan3D-2mv shell (front/back = the end elevations, left/right = the side and its mirror)

Run with the installed Tela Python: "D:/Plajah Runtime/tela3d-py/Scripts/python.exe" games/apex/rail/rail_shell.py views loco
"""
import base64
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'aircraft'))
import air_shell  # noqa: E402  (paper_mask, square, square_rgba)

R = 'D:/plajah game assets deign from promtps/racer/Modern Railroad Assets/'
REMBG = {'cabcar'}                                                      # end views cut out with Tela's rembg (clean renderings)
# per model: the sheet, and each view (front = the end that leads, +Z; back = the other end; side = the flank, drawn with the front end on the
# left, else flip): crop box, label boxes (crop pixels) to paint out, flip
RAIL = {
    'loco': dict(sheet='Locomotive_engine_asset_sheet_49063e59.jpg', views={
        'side': ((45, 40, 1345, 340), [], False), 'front': ((45, 405, 262, 715), [], False), 'back': ((330, 405, 545, 715), [], False)}),
    'boxcar': dict(sheet='Railroad_freight_boxcar_asset_sheet_30e941d0.jpg', views={
        'side': ((280, 50, 1100, 300), [], False), 'front': ((1130, 385, 1320, 672), [], False), 'back': ((65, 385, 255, 672), [], False)}),
    'hopper': dict(sheet='Railroad_coal_hopper_asset_sheet_7dcb73a7.jpg', views={
        'side': ((88, 92, 862, 318), [], False), 'front': ((895, 428, 1088, 688), [], False), 'back': ((1125, 428, 1320, 688), [], False)}),
    'tanker': dict(sheet='Railroad_freight_tanker_car_view_3a67783c.jpg', views={
        'side': ((550, 440, 1280, 700), [(90, 5, 170, 28), (235, 235, 340, 255), (390, 235, 530, 255)], False),
        'front': ((85, 440, 245, 705), [], False), 'back': ((310, 440, 480, 705), [], False)}),
    'flatcar': dict(sheet='Freight_train_container_car_sheet_d4e3e4ff.jpg', views={
        'side': ((25, 350, 1075, 492), [], False), 'front': ((1100, 328, 1345, 492), [], False), 'back': ((1100, 88, 1350, 270), [], False)}),
    'wellcar': dict(sheet='Intermodal_container_well_car_as\u2026_581afc27.jpg', views={
        'side': ((35, 230, 1340, 548), [], False)}),                       # loaded: the sheet's end views show it empty, so the side alone
    'autorack': dict(sheet='Autorack_train_car_orthographic_\u2026_0da9af73.jpg', views={
        'side': ((35, 40, 1115, 340), [], False), 'front': ((1155, 40, 1335, 340), [], False), 'back': ((1155, 412, 1335, 700), [], False)}),
    'caboose': dict(sheet='Red_train_caboose_asset_sheet_0f843f54.jpg', views={
        'side': ((70, 90, 640, 358), [(413, 8, 455, 24), (448, 36, 508, 52), (523, 250, 572, 266)], False),
        'front': ((770, 410, 955, 700), [], False), 'back': ((1075, 410, 1260, 700), [], False)}),
    'cabcar': dict(sheet='Modern_commuter_train_car_asset_ac008802.jpg', views={
        'side': ((70, 78, 1320, 292), [], False), 'front': ((202, 524, 336, 720), [], False), 'back': ((480, 524, 626, 720), [], False)}),
    'coach': dict(sheet='Passenger_train_coach_asset_sheet_3c7395f9.jpg', views={
        'side': ((80, 65, 1120, 258), [], False), 'front': ((1160, 65, 1315, 252), [], False), 'back': ((1160, 305, 1315, 495), [], False)}),
}


def sheet_path(name):
    import glob
    p = Path(R) / name
    if p.exists(): return p
    hits = [h for h in glob.glob(R + '*.jpg') if Path(h).name.split('_')[-1] == name.split('_')[-1]]   # names shortened with an ellipsis
    return Path(hits[0])


def views(ac):
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
    c = RAIL[ac]; out = HERE / ac / 'views'; out.mkdir(parents=True, exist_ok=True)
    sheet = Image.open(sheet_path(c['sheet'])).convert('RGB')
    for name, (box, erase, flip) in c['views'].items():
        im = sheet.crop(box)
        a = np.asarray(im); border = np.concatenate([a[:3].reshape(-1, 3), a[-3:].reshape(-1, 3)]); paper = tuple(int(v) for v in np.median(border, 0))
        d = ImageDraw.Draw(im)
        for b in erase: d.rectangle(b, fill=paper)
        if flip: im = im.transpose(Image.FLIP_LEFT_RIGHT)
        m = air_shell.paper_mask(im)
        if name in ('front', 'back') and ac in REMBG:
            # a clean rendering on grid paper: the Tela cut-out (rembg) separates it better than the paper colour
            import tela3d_runtime as tela
            cut, _ = tela.cut_out(air_shell.square(im).convert('RGBA')); air_shell.square(im).save(out / f'{name}.png'); cut.save(out / f'cut_{name}.png')
            print(f'{ac}: {name} view cut out (rembg)', flush=True); continue
        if name in ('front', 'back'):
            # an end view is symmetric and solid above the wheels: the mask OR its mirror (about the drawing's middle), then each row filled
            # between its outer edges (a dark car on a dark sheet leaves holes otherwise)
            ys0, xs0 = np.where(m)
            if len(xs0):
                cx = (xs0.min() + xs0.max()) / 2; mir = np.zeros_like(m)
                yy, xx = np.where(m); x2 = np.round(2 * cx - xx).astype(int); ok = (x2 >= 0) & (x2 < m.shape[1]); mir[yy[ok], x2[ok]] = True; m = m | mir
            ys = np.where(m.any(1))[0]
            if len(ys):
                y0, y1 = ys.min(), ys.min() + int((ys.max() - ys.min()) * 0.8)
                for y in range(y0, y1):
                    xs = np.where(m[y])[0]
                    if len(xs) > 1: m[y, xs.min():xs.max() + 1] = True
        rgba = im.convert('RGBA')
        rgba.putalpha(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)))
        air_shell.square(im).save(out / f'{name}.png'); air_shell.square_rgba(rgba).save(out / f'cut_{name}.png')
        print(f'{ac}: {name} view cut out', flush=True)


def shell(tela, ac):
    from PIL import Image
    folder = HERE / ac; v = folder / 'views'; out = folder / 'hunyuan_mv.glb'
    if out.exists(): raise FileExistsError(f'Refusing to overwrite review shell: {out}')
    enc = lambda p: 'data:image/png;base64,' + base64.b64encode(p.read_bytes()).decode('ascii')
    left = Image.open(v / 'cut_side.png'); left.transpose(Image.FLIP_LEFT_RIGHT).save(v / 'cut_right.png')
    vs = {'left': enc(v / 'cut_side.png'), 'right': enc(v / 'cut_right.png')}
    if (v / 'cut_front.png').exists(): vs['front'] = enc(v / 'cut_front.png')
    if (v / 'cut_back.png').exists(): vs['back'] = enc(v / 'cut_back.png')
    print(f'{ac}: multi-view shell from {sorted(vs)}', flush=True)
    octree = int(sys.argv[3]) if len(sys.argv) > 3 else 380                              # a lower volume resolution needs less VRAM (8 GB laptop GPU)
    r = tela.multiview_to_mesh({'views': vs, 'options': {'alreadyCut': True, 'steps': 10, 'octreeResolution': octree, 'faceLimit': 150000}})
    out.write_bytes(base64.b64decode(r.pop('glbBase64')))
    (folder / 'hunyuan_mv.metrics.json').write_text(json.dumps(r, indent=2), encoding='utf-8')
    print(f"Saved {out}: {r.get('faces')} faces, {r.get('executionTimeMs')} ms", flush=True)


def main():
    cmd, ac = sys.argv[1], sys.argv[2]
    repo = HERE.parents[2]; cache = repo / '.cache' / 'tela-car'
    for n in ['numba', 'temp']: (cache / n).mkdir(parents=True, exist_ok=True)
    os.environ['NUMBA_CACHE_DIR'] = str(cache / 'numba'); os.environ['TMP'] = os.environ['TEMP'] = str(cache / 'temp')
    os.environ.setdefault('OMP_NUM_THREADS', '2'); os.environ.setdefault('HF_HUB_OFFLINE', '1')
    sys.path.insert(0, str(repo / 'engines' / 'tela-3d'))
    if cmd == 'views': return views(ac)
    import tela3d_runtime as tela
    if tela.DEVICE != 'cuda' or not tela.backend_available('hunyuan_mv'): raise RuntimeError('CUDA Hunyuan3D-2mv not ready')
    if tela.torch.cuda.mem_get_info()[0] // 2 ** 20 < 4800: raise RuntimeError('Hunyuan needs ~4.5 GB free VRAM')
    shell(tela, ac)


if __name__ == '__main__':
    main()

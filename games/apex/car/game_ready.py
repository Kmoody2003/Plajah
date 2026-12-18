"""Make a generated, textured car shell game-ready (car pipeline, after the bake-off and its review).

  python -I game_ready.py <car folder> <winner.glb> <out dir> [--dims 4.78,1.98,1.37] [--lods 150000,40000,12000] [--wheel-scale 1 --wheel-margin m --wheel-inner x | --wheels-from-fit --wheel-halfwidth h] [--paint rrggbb [--no-match]] [--auto-yaw] [--flip]

1. Orient and size: nose +Z, y up, wheels on y = 0, centred, scaled to the design's length/width/height
   (finish_shell.py's nose finder; no mirroring: the textures carry lettering).
2. Wheels: the baked wheels are found in the mesh (the low, outer clusters at each end), measured, and their
   triangles removed, so the game's real spinning wheels go in their place. The measurements go to wheels.json.
3. LODs: quadric edge collapse that keeps the UVs (pymeshlab), smooth normals averaged by position so UV seams
   do not show as creases. Geometry-only GLBs (position, normal, uv): the game builds one shared PBR material.
4. Textures: base colour, normal and metal/roughness at 2048 and 1024 as JPG, plus KTX2 twins
   (UASTC for colour and normals, ETC1S for metal/roughness) when KTX-Software is installed (src/ktx2.ts loads them first).
   Every map is island-padded first (pad_islands: 16 px nearest-texel dilation, push-pull fill beyond) so mips stay seam-free.
   game_ready.py --pad-only <out dir> ... pads already shipped maps in place (mask from the LODs' UVs) and rebuilds the KTX2s.
5. With --paint: paint match, then each LOD is split into a 'paint' and a 'trim' primitive and paint_<size> (grey light
   and shade) is written, so the game can recolour the paint (split_paint). --split-only redoes just this on an output folder.
"""
import io
import json
import os
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
import trimesh
from PIL import Image

sys.path.insert(0, str(Path(__file__).parent))
from finish_shell import nose_axis  # noqa: E402

KTX = os.environ.get('KTX_BIN', r'D:\Plajah Runtime\ktx\bin\ktx.exe')


def glb_parts(path):
    """mesh (positions, uvs, faces) and the material's images, read straight from the GLB (fal's C2PA chunk skipped)"""
    b = Path(path).read_bytes()
    o, js, binc = 12, None, None
    while o + 8 <= len(b):
        ln, ty = struct.unpack('<II', b[o:o + 8])
        if ty == 0x4E4F534A:
            js = json.loads(b[o + 8:o + 8 + ln])
        elif ty == 0x004E4942:
            binc = b[o + 8:o + 8 + ln]
        o += 8 + ln

    def acc(i):
        a = js['accessors'][i]
        bv = js['bufferViews'][a['bufferView']]
        n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        dt = {5126: np.float32, 5125: np.uint32, 5123: np.uint16}[a['componentType']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(binc, dtype=dt, count=a['count'] * n, offset=off).reshape(-1, n) if n > 1 else \
            np.frombuffer(binc, dtype=dt, count=a['count'], offset=off)

    prim = js['meshes'][0]['primitives'][0]
    pos = acc(prim['attributes']['POSITION']).astype(np.float64)
    node = next((n for n in js.get('nodes', []) if n.get('mesh') == 0), {})      # the node's own transform (Hunyuan: +90° about X, z-up -> y-up)
    if 'matrix' in node:
        M = np.array(node['matrix']).reshape(4, 4).T
        pos = pos @ M[:3, :3].T + M[:3, 3]
    else:
        if 'rotation' in node:
            x, y, z, w = node['rotation']
            pos = pos @ trimesh.transformations.quaternion_matrix([w, x, y, z])[:3, :3].T
        if 'scale' in node:
            pos = pos * node['scale']
        if 'translation' in node:
            pos = pos + node['translation']
    uv = acc(prim['attributes']['TEXCOORD_0']).astype(np.float64)
    faces = acc(prim['indices']).reshape(-1, 3).astype(np.int64)
    mat = js['materials'][prim.get('material', 0)]

    def img(tex_ref):
        if not tex_ref:
            return None
        src = js['textures'][tex_ref['index']]['source']
        bv = js['bufferViews'][js['images'][src]['bufferView']]
        return Image.open(io.BytesIO(binc[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']])).convert('RGB')

    pbr = mat.get('pbrMetallicRoughness', {})
    return pos, uv, faces, {'base': img(pbr.get('baseColorTexture')), 'nrm': img(mat.get('normalTexture')),
                            'mr': img(pbr.get('metallicRoughnessTexture'))}


def find_wheels(v, dims, ws=1.0):
    """the baked wheels, by fitting the tyre circle in side projection: a tyre is a disc of radius r centred at height r.
    Only the visible side surface counts (the outermost point per 1 cm z/y cell), beyond 0.80 m from the centreline where
    the sidewalls stand proud of the body. Both sides are fitted and averaged; their disagreement is reported.
    (The first version took the median of the lowest points: splitter and diffuser touch the ground too and dragged the
    rear axle 9 cm forward.)
    ws scales the car-sized windows (tyre radius 0.30-0.45 m, heights, sidewall depth) for bigger wheels: a monster truck's 66" tyres are ~2.3."""
    L, W, _ = dims
    out, per_side = {}, {}
    for side in (1, -1):
        b = v[(v[:, 1] < 0.85 * ws) & (v[:, 0] * side > 0)]
        cell = np.floor(b[:, [2, 1]] / 0.01).astype(np.int64)
        key = cell[:, 0] * 1000 + cell[:, 1]
        order = np.lexsort((-(b[:, 0] * side), key))
        k = key[order]
        surf = b[order][np.r_[True, k[1:] != k[:-1]]]
        outer = surf[surf[:, 0] * side > W / 2 - 0.19 * ws]
        for end, (zlo, zhi) in (('front', (0.5 * ws, L / 2 - 0.2)), ('rear', (-L / 2 + 0.2, -0.5 * ws))):
            best = (-1e9, 0.0, 0.0, 0.0)
            for zc in np.arange(zlo, zhi, 0.01):
                near = outer[np.abs(outer[:, 2] - zc) < 0.5 * ws]
                for r in np.arange(0.30 * ws, 0.45 * ws, 0.005 * ws):
                    d = np.hypot(near[:, 2] - zc, near[:, 1] - r)
                    sc = ((d > r * 0.9) & (d < r)).sum() + 0.3 * (d < r).sum() - 0.8 * ((d > r) & (d < r * 1.12) & (near[:, 1] > 0.05)).sum()
                    if sc > best[0]:
                        best = (sc, zc, r, float(np.median(np.abs(near[d < r][:, 0]))) if (d < r).any() else W / 2 - 0.12 * ws)
            per_side[(end, side)] = best[1:]
    for end in ('front', 'rear'):
        a, b2 = per_side[(end, 1)], per_side[(end, -1)]
        zc = (a[0] + b2[0]) / 2
        # the circle fit finds the axle's z, but its radius grows into the wheel arch: take the radius from the hub instead.
        # At the axle the side surface is deepest at the rim's dish, which sits at axle height, and a tyre on the ground has r = axle height.
        hubs = []
        for side in (1, -1):
            col = v[(np.abs(v[:, 2] - zc) < 0.02) & (v[:, 0] * side > 0.6 * ws) & (v[:, 1] > 0.2 * ws) & (v[:, 1] < 0.5 * ws)]
            hb = np.floor(col[:, 1] / 0.01).astype(int)
            if len(np.unique(hb)) < 6:                                                # too few vertices at the axle (a narrow car): keep the circle fit's radius
                hubs.append(per_side[(end, side)][1]); continue
            prof = {h: (col[hb == h, 0] * side).max() for h in np.unique(hb)}
            hs = np.array(sorted(prof))
            xs = np.convolve([prof[h] for h in hs], np.ones(5) / 5, mode='same')
            hubs.append(hs[2:-2][np.argmin(xs[2:-2])] / 100 + 0.005)
        out[end] = {'z': round(zc, 3), 'r': round(float(np.clip(np.mean(hubs), 0.30 * ws, 0.40 * ws)), 3), 'x': round((a[2] + b2[2]) / 2, 3),
                    'sideDisagreeM': round(abs(a[0] - b2[0]), 3)}
    return out


def smooth_normals(v, f):
    """vertex normals averaged over every vertex at the same position, so UV seams stay smooth"""
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    key = np.round(v * 1e4).astype(np.int64)
    _, inv = np.unique(key, axis=0, return_inverse=True)
    acc = np.zeros((inv.max() + 1, 3))
    for k in range(3):
        np.add.at(acc, inv[f[:, k]], fn)
    n = acc[inv]
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def export_glb(path, v, n, uv, f):
    m = trimesh.Trimesh(vertices=v, faces=f, vertex_normals=n, process=False)
    m.visual = trimesh.visual.TextureVisuals(uv=uv)
    m.export(path, include_normals=True)


def ktx_encode(p, color):
    """KTX2 twin of a JPG (UASTC for colour/normals, ETC1S for metal/roughness); returns 'ok' or the error"""
    if not os.path.isfile(KTX):
        return 'no ktx'
    k = p.with_suffix('.ktx2')
    enc = ['--encode', 'basis-lz', '--clevel', '2', '--qlevel', '160'] if p.stem.replace('_pad_', '').startswith('mr') else \
          ['--encode', 'uastc', '--uastc-quality', '2', '--uastc-rdo', '--zstd', '18']
    cs = ['--assign-oetf', 'srgb', '--assign-primaries', 'bt709'] if color else ['--assign-oetf', 'linear', '--assign-primaries', 'none']
    r = subprocess.run([KTX, 'create', '--format', 'R8G8B8_SRGB' if color else 'R8G8B8_UNORM', *cs, '--generate-mipmap', *enc, str(p), str(k)],
                       capture_output=True, text=True)
    return 'ok' if r.returncode == 0 else r.stderr.strip()[:200]


def uv_mask(out, size):
    """the texels the car's meshes sample: every LOD's UV triangles (all primitives) rasterised at size x size.
    glTF UVs put v = 0 at the top of the image, so the image row is v * size (as split_paint samples it)."""
    import cv2
    mask = np.zeros((size, size), np.uint8)
    for lp in sorted(Path(out).glob('lod?.glb')):
        sc = trimesh.load(lp, process=False)
        for g in (sc.geometry.values() if hasattr(sc, 'geometry') else [sc]):
            uv = getattr(g.visual, 'uv', None)
            if uv is None or not len(g.faces):
                continue
            pts = ((np.clip(np.asarray(uv), 0, 1)[np.asarray(g.faces)] * size - 0.5) * 16).round().astype(np.int32)   # pixel centres, 4 bits subpixel
            cv2.fillPoly(mask, list(pts), 1, lineType=cv2.LINE_8, shift=4)
    return mask > 0


def push_pull(x, w):
    """fill the texels where w == 0 from a pyramid of coverage-weighted averages (push: 2x2 sums down to 1x1, pull: each
    level's holes take the bilinear-upsampled level below), so the gaps between islands carry their neighbours' colour
    smoothly at every size and no mip level averages in the old background"""
    import cv2
    pyr = [(x * w[..., None], w.astype(np.float32))]
    while min(pyr[-1][1].shape) > 1:
        c, ww = pyr[-1]
        h, wd = ww.shape[0] // 2 * 2, ww.shape[1] // 2 * 2
        c, ww = c[:h, :wd], ww[:h, :wd]
        pyr.append((c[0::2, 0::2] + c[1::2, 0::2] + c[0::2, 1::2] + c[1::2, 1::2], ww[0::2, 0::2] + ww[1::2, 0::2] + ww[0::2, 1::2] + ww[1::2, 1::2]))
    c, ww = pyr[-1]
    col = c / np.maximum(ww, 1e-8)[..., None]
    for c, ww in reversed(pyr[:-1]):
        up = cv2.resize(col, (ww.shape[1], ww.shape[0]), interpolation=cv2.INTER_LINEAR).reshape(c.shape)
        k = np.minimum(ww, 1.0)[..., None]                                       # >= one whole known texel under this one: its own average
        col = c / np.maximum(ww, 1e-8)[..., None] * k + up * (1 - k)
    return col


def pad_islands(a, mask, normal=False, band=16, keep_px=2):
    """UV-island padding (edge dilation). a: HxWxC uint8, mask: the texels the mesh samples (uv_mask). The islands plus
    keep_px texels (the bilinear footprint) stay as they are; out to `band` texels beyond, each texel copies the nearest
    island texel; everything further is filled by push_pull. The generated bakes had 2-4 px of padding on a dark background,
    which the mipmaps (and the 4x4 GPU blocks) bled into the paint as dark seams at distance.
    normal=True: the fill works on the decoded vectors and is renormalised (a padded normal is the island's normal, never black)."""
    from scipy import ndimage
    keep = ndimage.binary_dilation(mask, iterations=keep_px)
    x = a.astype(np.float32) / 255.0
    if normal:
        x = x * 2 - 1
    dist, (iy, ix) = ndimage.distance_transform_edt(~keep, return_indices=True)
    near = dist <= band
    x = np.where(near[..., None], x[iy, ix], x)
    known = keep | near
    x = np.where(known[..., None], x, push_pull(x, known.astype(np.float32)))
    if normal:
        x[..., 2] = np.maximum(x[..., 2], 0.05)
        x = x / np.maximum(np.linalg.norm(x, axis=2, keepdims=True), 1e-6) * 0.5 + 0.5
    out = (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
    out[keep] = a[keep]                                                          # the islands themselves: byte for byte
    return out


def pad_folder(out, report):
    """pad every shipped map in an output folder in place ({base,nrm,mr,paint}_{2048,1024}.jpg), keeping each JPG's own
    quantisation tables and chroma subsampling, and rebuild its KTX2 twin with ktx_encode's settings (from a lossless PNG
    of the padded map, so the islands are not JPEG-ed twice in the KTX2)"""
    from PIL import JpegImagePlugin
    masks, rep = {}, {}
    for p in sorted(Path(out).glob('*_*.jpg')):
        name, size = p.stem.rsplit('_', 1)
        if name not in ('base', 'nrm', 'mr', 'paint') or not size.isdigit():
            continue
        src = Image.open(p)
        a = np.asarray(src.convert('RGB'))
        if a.shape[0] not in masks:
            masks[a.shape[0]] = uv_mask(out, a.shape[0]) if a.shape[0] == a.shape[1] else None
        m = masks[a.shape[0]]
        if m is None or not m.any():
            rep[p.name] = 'no uv mask'
            continue
        padded = pad_islands(a, m, normal=(name == 'nrm'))
        im = Image.fromarray(padded)
        im.save(p, qtables=src.quantization, subsampling=JpegImagePlugin.get_sampling(src))
        png = p.with_name('_pad_' + p.stem + '.png')
        im.save(png)
        k = ktx_encode(png, name in ('base', 'paint'))
        for i in range(30 if k == 'ok' else 0):                                  # a dev server or browser may hold the old KTX2 open for a moment
            try:
                png.with_suffix('.ktx2').replace(p.with_suffix('.ktx2'))
                break
            except PermissionError:
                if i == 29:                                                      # still held: keep the old KTX2, say so, carry on
                    k = 'locked: old KTX2 kept, padded one at ' + png.with_suffix('.ktx2').name
                    break
                import time
                time.sleep(2)
        png.unlink()
        rep[p.name] = {'uvCover': round(float(m.mean()), 3), 'ktx2': k}
    report['islandPad'] = rep
    return rep


def srgb_to_lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def panel_of(c, n, panels):
    """which opening panel each face belongs to ('body' if none), by its centre and normal against spec.json textured.panels"""
    part = np.array(['body'] * len(c), dtype=object)
    for name, pr in (panels or {}).items():
        if 'box' in pr:
            lo, hi = np.array(pr['box'][0]), np.array(pr['box'][1])
            sel = np.all((c >= lo) & (c <= hi), 1) & (n[:, 1] >= pr.get('minNy', -1))
        else:
            sd, (z0, z1), (y0, y1) = pr['side'], pr['z'], pr['y']
            sel = (c[:, 0] * sd > pr['minAbsX']) & (c[:, 2] >= z0) & (c[:, 2] <= z1) & (c[:, 1] >= y0) & (c[:, 1] <= y1)
            (pz0, py0), (pz1, py1) = pr['aPillar']                              # above the belt: side-facing skin and glass ahead of nothing past the A-pillar
            pillar_z = pz0 + (c[:, 1] - py0) * (pz1 - pz0) / (py1 - py0)
            upper = c[:, 1] > pr['beltY']
            sel &= ~upper | ((n[:, 0] * sd > pr['upperMinNx']) & (c[:, 2] < pillar_z))
        part[sel & (part == 'body')] = name
    return part


def cut_plane(v, n, uv, f, pn, d, region):
    """split the faces inside region (a face mask) that cross the plane pn.x = d, so a panel's edge follows the plane and
    not the face boundaries (lod0 edges came out jagged). New vertices are shared per cut edge; v / n / uv interpolate."""
    s = v @ pn - d
    pos = s[f] >= 0
    cnt = pos.sum(1)
    cross = region & (cnt > 0) & (cnt < 3)
    if not cross.any():
        return v, n, uv, f
    fc = f[cross]
    pc = pos[cross]
    lone = np.where(pc.sum(1) == 1, np.argmax(pc, 1), np.argmin(pc, 1))      # the vertex alone on its side
    rot = np.stack([lone, (lone + 1) % 3, (lone + 2) % 3], 1)
    abc = np.take_along_axis(fc, rot, 1)                                       # cyclic: winding kept
    ea = np.concatenate([abc[:, [0, 1]], abc[:, [0, 2]]])                      # edges a-b and a-c
    key = np.sort(ea, 1)
    uk, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    t = (s[uk[:, 0]] / (s[uk[:, 0]] - s[uk[:, 1]]))[:, None]
    nv = v[uk[:, 0]] + t * (v[uk[:, 1]] - v[uk[:, 0]])
    nn = n[uk[:, 0]] + t * (n[uk[:, 1]] - n[uk[:, 0]])
    nn /= np.maximum(np.linalg.norm(nn, axis=1, keepdims=True), 1e-12)
    nuv = uv[uk[:, 0]] + t * (uv[uk[:, 1]] - uv[uk[:, 0]])
    base = len(v)
    k = len(abc)
    pab, pac = base + inv[:k], base + inv[k:]
    a, b, c = abc[:, 0], abc[:, 1], abc[:, 2]
    new = np.concatenate([np.stack([a, pab, pac], 1), np.stack([pab, b, c], 1), np.stack([pab, c, pac], 1)])
    return (np.concatenate([v, nv]), np.concatenate([n, nn]), np.concatenate([uv, nuv]), np.concatenate([f[~cross], new]))


def cut_panels(v, n, uv, f, panels, margin=0.1):
    """cut the mesh along every straight edge of the panel regions panel_of() tests, near that panel only"""
    for pr in (panels or {}).values():
        if 'box' in pr:
            lo, hi = np.array(pr['box'][0], float), np.array(pr['box'][1], float)
            planes = [(np.eye(3)[i], lim[i]) for i in range(3) for lim in (lo, hi)]
        else:
            sd, (z0, z1), (y0, y1) = pr['side'], pr['z'], pr['y']
            x0, x1 = (pr['minAbsX'], 1.6) if sd > 0 else (-1.6, -pr['minAbsX'])
            lo, hi = np.array([x0, y0, z0]), np.array([x1, y1, z1])
            planes = [(np.array([0., 0, 1]), z0), (np.array([0., 0, 1]), z1), (np.array([0., 1, 0]), y0), (np.array([0., 1, 0]), y1),
                      (np.array([1., 0, 0]), pr['minAbsX'] * sd)]
            (pz0, py0), (pz1, py1) = pr['aPillar']
            pn = np.array([0., -(pz1 - pz0), py1 - py0])                          # normal to the pillar line in the y-z plane
            pn /= np.linalg.norm(pn)
            planes.append((pn, float(pn @ np.array([0., py0, pz0]))))
        for p, dd in planes:
            c = v[f].mean(1)
            region = np.all((c >= lo - margin) & (c <= hi + margin), 1)
            v, n, uv, f = cut_plane(v, n, uv, f, p, dd, region)
    return v, n, uv, f


def split_paint(out, paint_hex, report, panels=None, keep=None):
    """5. Paint and trim. The body faces whose texels are paint (by hue/saturation on the matched base map) become their
    own primitive ('paint'), everything else ('trim': grille, lamps, glass, carbon, badges) keeps the base map. The game
    gives 'paint' a clearcoat paint material the player can recolour. Its map is paint_<size>: the base map's light and
    shade as grey, 0.5 = the design paint (the game multiplies by colour x 2). Generated maps bake paint as a mirror
    metal; as a metal it washed out white at grazing angles (the pale rear haunches), the clearcoat material does not."""
    a = np.asarray(Image.open(out / 'base_2048.jpg').convert('RGB')).astype(np.float64) / 255.0
    N = a.shape[0] - 1
    mx, mn = a.max(2), a.min(2)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    hue = (np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) + 360) % 360
    from scipy import ndimage
    # paint sits at hue 20-34 (orange copper); red lamps are 0-12, so they stay trim. Shadowed paint drops to sat ~0.25
    # other paints (12-13): a window centred on the design paint's own hue (blue, green, ...); copper keeps its tuned 14-46
    pr, pg, pb = ((paint_hex >> 16) & 255) / 255, ((paint_hex >> 8) & 255) / 255, (paint_hex & 255) / 255
    ph = (np.degrees(np.arctan2(np.sqrt(3) * (pg - pb), 2 * pr - pg - pb)) + 360) % 360
    lo_h, hi_h = (14, 46) if 10 <= ph <= 40 else (ph - 20, ph + 20)
    in_hue = lambda h: ((h - lo_h) % 360) < (hi_h - lo_h)
    paint = in_hue(hue) & (sat > 0.25) & (mx > 0.10)
    paint = ndimage.binary_closing(ndimage.binary_opening(paint, iterations=1), iterations=2)
    # paint in deep shadow (low on the rear arches) keeps the hue but drops under mx 0.10: grow the paint into darker
    # same-hue texels that touch it, so those slivers recolour too (black liner has no copper hue and stays trim)
    dark = in_hue(hue) & (sat > 0.3) & (mx > 0.035)
    paint = ndimage.binary_propagation(paint, mask=paint | dark)
    target = srgb_to_lin(np.array([(paint_hex >> 16) & 255, (paint_hex >> 8) & 255, paint_hex & 255]) / 255.0)
    lw = np.array([0.2126, 0.7152, 0.0722])
    shade = (srgb_to_lin(a) @ lw) / max(float(target @ lw), 1e-6)
    shade = np.clip(shade, 0, 4) ** 0.85                                       # a little of the baked light flattened out
    grey = (lin_to_srgb(shade / 2) * 255 + 0.5).astype(np.uint8)
    im = Image.fromarray(np.repeat(grey[:, :, None], 3, 2))
    for size in (2048, 1024):
        p = out / f'paint_{size}.jpg'
        Image.fromarray(pad_islands(np.asarray(im.resize((size, size), Image.LANCZOS)), uv_mask(out, size))).save(p, quality=92)
        report.setdefault('ktx2', {})[p.with_suffix('.ktx2').name] = ktx_encode(p, True)
    rep = {'paintTexels': round(float(paint.mean()), 3)}
    for lp in sorted(out.glob('lod?.glb')):
        keep.mkdir(exist_ok=True)
        src = keep / lp.name                                                    # the unsplit LOD, kept out of public/ so this step can be redone
        if not src.exists():
            import shutil
            shutil.copy(lp, src)
        m = trimesh.load(src, force='mesh', process=False)
        v, f, uv = np.asarray(m.vertices), np.asarray(m.faces), np.asarray(m.visual.uv)
        n = np.asarray(m.vertex_normals)
        nf0 = len(f)
        v, n, uv, f = cut_panels(v, n, uv, f, panels)
        tri = uv[f]
        cen = tri.mean(1, keepdims=True)
        samples = np.concatenate([tri * 0.8 + cen * 0.2, cen], 1)                # three corners pulled in, plus the centre
        hit = paint[np.clip((samples[:, :, 1] * N).round().astype(int), 0, N), np.clip((samples[:, :, 0] * N).round().astype(int), 0, N)]
        is_paint = hit.sum(1) >= 3
        fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
        fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
        part = panel_of(v[f].mean(1), fn, panels)
        sc = trimesh.Scene()
        for pn in ['body'] + [k for k in (panels or {})]:
          for kind, sel0 in (('paint', is_paint), ('trim', ~is_paint)):
            sel = sel0 & (part == pn)
            if not sel.any():
                continue
            name = kind if pn == 'body' else f'{pn}_{kind}'
            ff = f[sel]
            used, inv = np.unique(ff, return_inverse=True)
            mm = trimesh.Trimesh(vertices=v[used], faces=inv.reshape(-1, 3), vertex_normals=n[used], process=False)
            mm.visual = trimesh.visual.TextureVisuals(uv=uv[used])
            sc.add_geometry(mm, node_name=name, geom_name=name)
        sc.export(lp, include_normals=True)
        rep[lp.stem] = {'paint': round(float(is_paint.mean()), 3), 'cutFaces': int(len(f) - nf0), **{k: int((part == k).sum()) for k in (panels or {})}}
    report['paintSplit'] = rep


def main():
    if sys.argv[1] == '--pad-only':                                              # pad the shipped maps of output folders in place: game_ready.py --pad-only <out dir> ...
        for o in map(Path, sys.argv[2:]):
            rp = o / 'report.json'
            report = json.loads(rp.read_text()) if rp.exists() else {}
            print(o.name, json.dumps(pad_folder(o, report)))
            rp.write_text(json.dumps(report, indent=1))
        return
    folder, src, out = Path(sys.argv[1]), sys.argv[2], Path(sys.argv[3])
    if '--split-only' in sys.argv:                                               # redo step 5 on an existing output folder
        report = json.loads((out / 'report.json').read_text())
        panels = json.loads((folder / 'spec.json').read_text()).get('textured', {}).get('panels')
        split_paint(out, int(sys.argv[sys.argv.index('--paint') + 1], 16), report, panels, folder / '_lods')
        (out / 'report.json').write_text(json.dumps(report, indent=1))
        print(json.dumps(report.get('paintSplit'), indent=1), report.get('ktx2'))
        return
    dims = [float(x) for x in (sys.argv[sys.argv.index('--dims') + 1] if '--dims' in sys.argv else '4.78,1.98,1.37').split(',')]
    lods = [int(x) for x in (sys.argv[sys.argv.index('--lods') + 1] if '--lods' in sys.argv else '150000,40000,12000').split(',')]
    out.mkdir(parents=True, exist_ok=True)
    pos, uv, faces, tex = glb_parts(src)
    report = {'source': Path(src).name, 'rawFaces': int(len(faces))}

    # 1. orient and size
    fit = json.loads((folder / 'fit.json').read_text())
    if '--auto-yaw' in sys.argv:                                                  # a three-quarter main view comes back yawed: turn the long axis onto z
        c = pos[:, [0, 2]] - pos[:, [0, 2]].mean(0)
        angs = np.radians(np.arange(0, 180, 0.5))
        widths = [np.ptp(c @ np.array([np.cos(t), np.sin(t)])) for t in angs]
        t = angs[int(np.argmin(widths))]                                          # the direction of least extent becomes x
        R = np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]])
        pos = pos @ R.T
        report['autoYawDeg'] = round(float(np.degrees(t)), 1)
    err, ax, sign = nose_axis(pos, fit)
    if ax == 0:
        R = trimesh.transformations.rotation_matrix(-np.pi / 2 * sign, [0, 1, 0])[:3, :3]
        pos = pos @ R.T
    elif sign < 0:
        pos = pos * [-1, 1, -1]
    if '--flip' in sys.argv:                                                      # the nose finder chose the tail (a short-deck coupe): turn it round
        pos = pos * [-1, 1, -1]
    lo, hi = pos.min(0), pos.max(0)
    pos = pos - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]
    ext = pos.max(0) - pos.min(0)
    pos = pos * [dims[1] / ext[0], dims[2] / ext[1], dims[0] / ext[2]]
    report['profileErr'] = round(err, 3)

    # 2. wheels: measure, then cut the baked ones out
    ws = float(sys.argv[sys.argv.index('--wheel-scale') + 1]) if '--wheel-scale' in sys.argv else 1.0
    if '--wheels-from-fit' in sys.argv and fit.get('wheels'):                          # measured on the sheet (a bike: one track, no side to fit)
        wh = {w['end']: {'z': w['z'], 'r': w['r'], 'x': w.get('x', 0.0), 'sideDisagreeM': 0.0} for w in fit['wheels'] if 'end' in w}
    else:
        wh = find_wheels(pos, dims, ws)
    report['wheels'] = wh
    cen = pos[faces].mean(1)
    cut = np.zeros(len(faces), bool)
    for w in wh.values():
        d = np.hypot(cen[:, 2] - w['z'], cen[:, 1] - w['r'])
        margin = float(sys.argv[sys.argv.index('--wheel-margin') + 1]) if '--wheel-margin' in sys.argv else 0.025 * ws   # beyond the fitted radius
        inner = float(sys.argv[sys.argv.index('--wheel-inner') + 1]) if '--wheel-inner' in sys.argv else dims[1] / 2 - 0.30 * ws   # |x| the cut reaches in to
        if '--wheel-halfwidth' in sys.argv:                                            # a bike's tyre sits on the centreline: cut within its half width
            hw = float(sys.argv[sys.argv.index('--wheel-halfwidth') + 1]); cut |= (d < w['r'] + margin) & (np.abs(cen[:, 0] - w['x']) < hw)
        else:
            cut |= (d < w['r'] + margin) & (np.abs(cen[:, 0]) > inner)
    faces = faces[~cut]
    report['wheelFacesCut'] = int(cut.sum())

    # 3. LODs (pymeshlab keeps the UVs through the collapse)
    import pymeshlab
    # one vertex per position (UV seams would otherwise be boundaries the collapse cannot cross); the seams live on in per-corner UVs
    key = np.round(pos * 1e5).astype(np.int64)
    upos_key, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    mv, mf = pos[first], inv[faces]
    wuv = uv[faces].reshape(-1, 2)
    keep = (mf[:, 0] != mf[:, 1]) & (mf[:, 1] != mf[:, 2]) & (mf[:, 0] != mf[:, 2])
    mf, wuv = mf[keep], wuv.reshape(-1, 3, 2)[keep].reshape(-1, 2)
    # pymeshlab needs a texture index on every face, which only its importers set: hand it an OBJ + MTL
    tmp = out / '_work'
    tmp.mkdir(exist_ok=True)
    Image.new('RGB', (4, 4)).save(tmp / 'tex.png')
    nl = chr(10)
    (tmp / 'm.mtl').write_text('newmtl m' + nl + 'map_Kd tex.png' + nl)
    obj = tmp / 'm.obj'
    with open(obj, 'w') as fh:
        fh.write('mtllib m.mtl' + nl + 'usemtl m' + nl)
        np.savetxt(fh, mv, fmt='v %.6f %.6f %.6f')
        np.savetxt(fh, wuv, fmt='vt %.6f %.6f')
        c = np.arange(len(mf) * 3).reshape(-1, 3) + 1
        np.savetxt(fh, np.stack([mf[:, 0] + 1, c[:, 0], mf[:, 1] + 1, c[:, 1], mf[:, 2] + 1, c[:, 2]], 1), fmt='f %d/%d %d/%d %d/%d')
    for i, target in enumerate(lods):
        ms = pymeshlab.MeshSet()
        ms.load_new_mesh(str(obj))
        if len(mf) > target:
            ms.meshing_decimation_quadric_edge_collapse_with_texture(targetfacenum=target, qualitythr=0.6, preserveboundary=True, boundaryweight=2.0, planarquadric=True, extratcoordw=1.5)
        m = ms.current_mesh()
        v, f = m.vertex_matrix(), m.face_matrix()
        # per-corner UVs back to per-vertex: split a vertex wherever its corners disagree
        wt = m.wedge_tex_coord_matrix().reshape(-1, 2)
        key2 = np.concatenate([f.reshape(-1, 1), np.round(wt * 1e5).astype(np.int64)], 1)
        uniq, inv2 = np.unique(key2, axis=0, return_inverse=True)
        nv, nuv, nf = v[uniq[:, 0]], uniq[:, 1:] / 1e5, inv2.reshape(-1, 3)
        n = smooth_normals(nv, nf)
        export_glb(out / f'lod{i}.glb', nv, n, nuv, nf)
        report[f'lod{i}'] = {'faces': int(len(nf)), 'vertices': int(len(nv)), 'kb': round((out / f'lod{i}.glb').stat().st_size / 1024)}

    # 4. textures. Paint match first: de-lighting leaves the body colour dark (Sovereign: red channel 2.2x under the
    # design paint in linear light), so the paint pixels (by hue and saturation) are gained toward spec.json's paint,
    # per channel in linear light, with a soft mask so the edges of the islands do not band. Detail is kept: it is a gain.
    if '--paint' in sys.argv and '--no-match' not in sys.argv and tex.get('base') is not None:   # --no-match: the generated colour is already right
        hexv = int(sys.argv[sys.argv.index('--paint') + 1], 16)
        target = np.array([(hexv >> 16) & 255, (hexv >> 8) & 255, hexv & 255]) / 255.0
        a = np.asarray(tex['base']).astype(np.float64) / 255.0
        lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
        tl = np.where(target <= 0.04045, target / 12.92, ((target + 0.055) / 1.055) ** 2.4)
        mx, mn = a.max(2), a.min(2)
        sat = (mx - mn) / np.maximum(mx, 1e-6)
        hue_ok = (a[:, :, 0] >= a[:, :, 1]) & (a[:, :, 1] >= a[:, :, 2] * 0.9)     # reds through oranges, like the target
        from scipy import ndimage
        mask = ndimage.gaussian_filter((hue_ok & (sat > 0.45) & (mx > 0.12)).astype(np.float64), 2.0)
        core = mask > 0.6
        gain = tl / np.maximum(lin[core].mean(0), 1e-6)
        gain = np.clip(gain, 0.5, 3.0)
        out_lin = lin * (1 + (gain - 1) * mask[:, :, None])
        srgb = np.where(out_lin <= 0.0031308, out_lin * 12.92, 1.055 * np.clip(out_lin, 0, 1) ** (1 / 2.4) - 0.055)
        tex['base'] = Image.fromarray((np.clip(srgb, 0, 1) * 255 + 0.5).astype(np.uint8))
        report['paintMatch'] = {'target': f'{hexv:06x}', 'paintCover': round(float(core.mean()), 3), 'gain': [round(float(g), 2) for g in gain]}
        for f in out.glob('base_*'):                                                   # the base maps change: rebuild them
            f.unlink()
    for name, im in tex.items():
        if im is None:
            continue
        for size in (2048, 1024):
            p = out / f'{name}_{size}.jpg'
            if p.exists() and p.with_suffix('.ktx2').exists():
                continue
            m = uv_mask(out, size)                                                       # 16+ px island padding, then push-pull fill
            Image.fromarray(pad_islands(np.asarray(im.resize((size, size), Image.LANCZOS)), m, normal=(name == 'nrm'))).save(p, quality=92 if name == 'base' else 95)
            report.setdefault('ktx2', {})[p.with_suffix('.ktx2').name] = ktx_encode(p, name == 'base')
    import shutil
    shutil.rmtree(tmp, ignore_errors=True)
    if '--paint' in sys.argv:
        for f in (folder / '_lods').glob('lod?.glb'):                           # fresh LODs: drop stale unsplit copies
            f.unlink()
        panels = json.loads((folder / 'spec.json').read_text()).get('textured', {}).get('panels') if (folder / 'spec.json').exists() else None
        split_paint(out, int(sys.argv[sys.argv.index('--paint') + 1], 16), report, panels, folder / '_lods')
    (out / 'wheels.json').write_text(json.dumps(wh, indent=1))
    (out / 'report.json').write_text(json.dumps(report, indent=1))
    print(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()

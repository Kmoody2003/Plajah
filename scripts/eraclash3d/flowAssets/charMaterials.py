"""Character material swatches from Kenne's Flow material sheets (skin, hair, cloth, cord, straw, lacquer, mail, iron),
as tileable detail sets for the rig builds.

  python charMaterials.py <flow-root> <out-dir>

For each swatch: <name>_albedo.png (tileable colour, 512), <name>_detail.png (high-passed luminance, 128 = no change:
multiplied into a painted albedo it adds the weave/pores without moving the colour), <name>_normal.png (tangent-space,
from the high-passed luminance as height) and an entry in swatches.json (mean colour, roughness from the sphere's
highlight spread is not measurable reliably, so a per-kind value). Crop boxes are fractions of the 2720x1530 sheets.
"""
import sys, glob, os, json
import numpy as np
from PIL import Image, ImageFilter
sys.path.insert(0, os.path.dirname(__file__))
from textures import trim, tileable

CAP = 'Captain_material_reference_sheet_73935a3e'
MAG = 'Magistrate_Kuroda_material_refer*12d69f33'
MAG2 = 'Magistrate_Kuroda_material_refer*f160659b'
LADY = 'Material_reference_sheet_for_Lad*7f073510'
ARM = 'Material_reference_sheet_for_armor_84eaae39'
ARM3 = 'Material_reference_sheet_for_armor_a6c02457'
HARU = 'Material_reference_sheet_for_armor_8d0fb9f0'   # Haru's red lacquer + navy lacing (Kenne 12-19)
TF = 'Material_reference_sheet_for_cha*1ad82851'
TF2 = 'Material_reference_sheet_for_cha*5e166f4c'
CHF = 'Material_reference_sheet_for_chi*2787801e'
CHF2 = 'Material_reference_sheet_for_chi*98eff842'
FIS = 'Material_reference_sheet_for_fis*795617da'
MONK = 'Material_reference_sheet_for_monk_373885a8'
KN = 'Medieval_knight_material_referen*60003be7'
KN2 = 'Medieval_knight_material_referen*e8bd2dc8'
MONK2 = 'Monk_texture_reference_sheet_ee393877'
RAD = 'Northern_sea-raider_material_ref*22cc51bc'
RAD2 = 'Northern_sea_raider_material_ref*32035f7a'
OTSU = 'Otsu-no-ura_fisherman_material_r*3d8b2d4c'

# name: (sheet, box, kind). kind sets roughness/metalness and the normal strength
CROPS = {
  'cap_mail': (CAP, (.19, .15, .32, .37), 'mail'), 'cap_wool': (CAP, (.19, .62, .32, .85), 'wool'),
  'cap_leather': (CAP, (.52, .62, .65, .85), 'leather'), 'cap_iron': (CAP, (.85, .15, .98, .37), 'iron'),
  'mag_silk': (MAG, (.18, .55, .31, .80), 'silk'), 'mag_linen': (MAG, (.34, .55, .47, .80), 'linen'),
  'mag_pleat': (MAG, (.50, .55, .63, .80), 'wool'), 'mag_grey': (MAG2, (.34, .38, .49, .62), 'linen'),
  'sayo_skin': (LADY, (.02, .52, .14, .96), 'skin'), 'sayo_hair': (LADY, (.16, .52, .215, .96), 'hair'),
  'sayo_cord': (LADY, (.225, .52, .28, .96), 'cord'), 'sayo_indigo': (LADY, (.30, .52, .42, .96), 'linen'),
  'sayo_linen': (LADY, (.44, .52, .56, .96), 'linen'), 'sayo_silk': (LADY, (.58, .52, .69, .96), 'silk'),
  'sayo_straw': (LADY, (.715, .52, .77, .96), 'straw'), 'sayo_lacquer': (LADY, (.86, .52, .98, .96), 'lacquer'),
  'dmy_skin': (ARM, (.02, .25, .11, .47), 'skin'), 'dmy_lacquer': (ARM, (.26, .25, .48, .47), 'lacquer'),
  'dmy_lacing': (ARM, (.51, .25, .65, .47), 'cord'), 'dmy_gold': (ARM, (.83, .25, .98, .47), 'gold'),
  'dmy_cloth': (ARM, (.02, .74, .12, .96), 'wool'), 'dmy_iron': (ARM, (.31, .74, .45, .96), 'iron'),
  'haru_skin': (HARU, (.025, .38, .16, .62), 'skin'), 'haru_lacquer': (HARU, (.19, .72, .32, .96), 'lacquer'),
  'haru_lacing': (HARU, (.35, .38, .485, .62), 'cord'), 'haru_gold': (HARU, (.515, .38, .65, .62), 'gold'),
  'haru_cloth': (HARU, (.84, .72, .975, .96), 'wool'), 'haru_tsuka': (HARU, (.515, .72, .65, .96), 'cord'),
  'arm_mail': (ARM3, (.02, .64, .15, .95), 'mail'), 'arm_plate': (ARM3, (.19, .64, .32, .95), 'iron'),
  'tf_skin_old': (TF, (.02, .51, .11, .74), 'skin'), 'tf_skin_mid': (TF, (.12, .51, .20, .74), 'skin'),
  'tf_skin_young': (TF, (.21, .51, .29, .74), 'skin'), 'tf_indigo': (TF, (.31, .51, .39, .74), 'linen'),
  'tf_patched': (TF, (.41, .51, .48, .74), 'linen'), 'tf_linen': (TF, (.51, .51, .58, .74), 'linen'),
  'tf_wicker': (TF, (.60, .51, .67, .74), 'straw'), 'tf_wood': (TF, (.69, .51, .77, .74), 'wood'),
  'tf_iron': (TF, (.89, .51, .98, .74), 'iron'), 'tf_grey': (TF2, (.41, .27, .51, .44), 'linen'),
  'tf_rope': (TF2, (.80, .27, .88, .44), 'cord'),
  'chf_skin': (CHF, (.13, .30, .23, .47), 'skin'), 'chf_hair': (CHF, (.26, .30, .37, .47), 'hair'),
  'chf_fur': (CHF, (.52, .30, .62, .47), 'fur'), 'chf_mail': (CHF, (.76, .30, .87, .47), 'mail'),
  'chf_iron': (CHF, (.02, .78, .12, .96), 'iron'), 'chf_leather': (CHF, (.52, .78, .62, .96), 'leather'),
  'chf_wood': (CHF, (.88, .78, .98, .96), 'wood'), 'chf_braid': (CHF2, (.50, .04, .64, .31), 'hair'),
  'fis_skin': (FIS, (.02, .34, .12, .64), 'skin'), 'fis_indigo': (FIS, (.26, .34, .36, .64), 'linen'),
  'fis_linen': (FIS, (.38, .34, .48, .64), 'linen'), 'fis_wrap': (FIS, (.50, .34, .60, .64), 'linen'),
  'fis_straw': (FIS, (.74, .34, .84, .64), 'straw'), 'fis_rope': (FIS, (.86, .34, .98, .64), 'cord'),
  'monk_skin': (MONK, (.83, .04, .98, .32), 'skin'), 'monk_mustard': (MONK, (.18, .36, .33, .64), 'linen'),
  'monk_grey': (MONK, (.50, .36, .65, .64), 'linen'), 'monk_wrap': (MONK, (.83, .36, .98, .64), 'linen'),
  'monk_wood': (MONK2, (.17, .73, .33, .96), 'wood'),
  'kn_skin': (KN2, (.02, .03, .17, .25), 'skin'), 'kn_mail': (KN2, (.35, .03, .50, .48), 'mail'),
  'kn_wool': (KN2, (.67, .03, .82, .48), 'wool'), 'kn_leather': (KN2, (.02, .52, .17, .73), 'leather'),
  'kn_hood': (KN, (.50, .05, .65, .31), 'mail'),
  'rad_fur': (RAD, (.38, .03, .50, .32), 'fur'), 'rad_quilt': (RAD, (.62, .03, .73, .32), 'wool'),
  'rad_mail': (RAD, (.87, .03, .98, .32), 'mail'), 'rad_iron': (RAD, (.13, .35, .25, .64), 'iron'),
  'rad_wool': (RAD, (.62, .35, .73, .64), 'wool'), 'rad_leather': (RAD, (.87, .67, .98, .96), 'leather'),
  'rad_skin': (RAD2, (.17, .04, .32, .30), 'skin'),
  'otsu_skin': (OTSU, (.02, .50, .17, .77), 'skin'), 'otsu_indigo': (OTSU, (.18, .50, .33, .77), 'linen'),
  'otsu_linen': (OTSU, (.34, .50, .49, .77), 'linen'), 'otsu_straw': (OTSU, (.66, .50, .81, .77), 'straw'),
  'otsu_rope': (OTSU, (.83, .50, .98, .77), 'cord'),
}
# roughness, metalness, normal strength, tile size in metres (how much surface one swatch covers)
KIND = {
  'skin': (0.55, 0.0, 1.6, 0.05), 'hair': (0.45, 0.0, 1.2, 0.08), 'linen': (0.88, 0.0, 2.2, 0.12),
  'wool': (0.9, 0.0, 2.2, 0.14), 'silk': (0.5, 0.0, 1.2, 0.18), 'cord': (0.8, 0.0, 3.0, 0.06),
  'straw': (0.75, 0.0, 3.0, 0.12), 'lacquer': (0.25, 0.0, 0.8, 0.3), 'mail': (0.45, 0.85, 4.0, 0.08),
  'iron': (0.5, 0.8, 1.5, 0.3), 'gold': (0.35, 0.9, 1.0, 0.2), 'leather': (0.65, 0.0, 1.8, 0.2),
  'wood': (0.7, 0.0, 1.5, 0.3), 'fur': (0.85, 0.0, 2.5, 0.15),
}
S = 512

def lum(a): return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114

def main(root, out):
    os.makedirs(out, exist_ok=True); meta = {}
    for name, (pat, (x0, y0, x1, y1), kind) in CROPS.items():
        f = glob.glob(os.path.join(root, pat + '.jpg'))
        if not f: print('missing', name, pat); continue
        im = Image.open(f[0]).convert('RGB'); W, H = im.size
        c = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H)))
        bg = np.asarray(im.crop((4, 4, 24, 24))).reshape(-1, 3).mean(0)
        c = trim(c, bg)
        # square: centre crop of the long side, then 512
        w, h = c.size; m = min(w, h); c = c.crop(((w - m) // 2, (h - m) // 2, (w - m) // 2 + m, (h - m) // 2 + m)).resize((S, S), Image.LANCZOS)
        a = tileable(np.asarray(c))
        Image.fromarray(a).save(f'{out}/{name}_albedo.png')
        # detail: luminance over its own blur (the swatch's lighting and shade removed), centred on 128
        L = lum(a.astype(np.float32)) + 1
        big = np.asarray(Image.fromarray(L.clip(0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(S / 10))).astype(np.float32) + 1
        r = np.clip(L / big, 0.5, 1.5)
        Image.fromarray(((r - 1) * 255 + 128).clip(0, 255).astype(np.uint8)).save(f'{out}/{name}_detail.png')
        # normal: high-passed luminance as height, wrapped Sobel so it tiles
        rough, metal, strength, tile = KIND[kind]
        hgt = (r - 1) * strength
        dx = (np.roll(hgt, -1, 1) - np.roll(hgt, 1, 1)) * 0.5; dy = (np.roll(hgt, -1, 0) - np.roll(hgt, 1, 0)) * 0.5
        n = np.stack([-dx * 8, dy * 8, np.ones_like(dx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
        Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(f'{out}/{name}_normal.png')
        meta[name] = {'kind': kind, 'rough': rough, 'metal': metal, 'tile': tile, 'mean': [round(float(v)) for v in a.reshape(-1, 3).mean(0)], 'sheet': os.path.basename(f[0])}
    json.dump(meta, open(f'{out}/swatches.json', 'w'), indent=1)
    print(len(meta), 'swatches ->', out)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])

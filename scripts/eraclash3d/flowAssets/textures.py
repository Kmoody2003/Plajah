"""Crops texture swatches out of Kenne's Flow material reference sheets into tileable 512px JPEGs.

  python textures.py <flow-root> <out-dir>

Each entry: sheet file prefix, crop box as fractions of the sheet (x0, y0, x1, y1). The crop is inset 8%, resized
to 512 and made tileable (half-offset, the seams cross-faded with the mirrored image).
"""
import sys, glob, os
import numpy as np
from PIL import Image

KAT = 'Katana_and_wakizashi_reference_s*01714570'
KAT2 = 'Katana_and_wakizashi_reference_s*5f787687'
STAFF = 'Hardwood_staff_and_prayer_beads_44bd931f'
HARP = 'Grappling_harpoon_texture_refere*500d77d1'
MED = 'Medieval_sword_and_shield_reference_ae111d3d'
NOR = 'Norse_raider_weapon_material_ref*520827e5'
BELL = 'Temple_bell_material_reference_s*abc2e8b4'
SEAL = 'Castle_seal_and_lacquer_box_d1e19cd9'
CAL = 'Calligraphy_writing_set_material*3871279b'
DOCK = 'Japanese_harbour_dock_material_r*c1ed4b11'
FISH = 'Japanese_fishing_boat_material_r*432ea5a3'
TEN = 'Tenma_boat_material_reference_sheet_8c98dcbf'
SEN = 'Sengoku_boat_material_reference_*e0fc7f45'
LONG = 'Longship_material_reference_sheet_4e823139'
NLS = 'Norse_longship_material_referenc*31ec2fe0'
CAS = 'Material_reference_sheet_for_cas*12f08a20'      # the castle's seal props: stone, lacquer, cloth, brass, cord
HB1 = 'Japanese_harbor_dock_material_re*3adec57a'      # the second harbour sheet (straw, staves, net, crate, paper)

CROPS = {
  # katana / wakizashi
  'kat_steel': (KAT, (.025, .58, .155, .80)), 'kat_lacquer': (KAT, (.185, .58, .32, .80)), 'kat_cord': (KAT, (.35, .58, .485, .80)),
  'kat_rayskin': (KAT, (.51, .58, .645, .80)), 'kat_iron': (KAT, (.675, .58, .81, .80)), 'kat_brass': (KAT, (.84, .58, .975, .80)),
  'kat_wrap': (KAT2, (.27, .72, .48, .91)), 'kat_tsuba': (KAT2, (.76, .25, .97, .44)), 'kat_stand': (KAT2, (.76, .72, .97, .91)),
  # staff + beads
  'staff_wood': (STAFF, (.04, .515, .23, .68)), 'staff_iron': (STAFF, (.25, .515, .45, .68)), 'staff_beads': (STAFF, (.47, .745, .66, .91)),
  'staff_cloth': (STAFF, (.68, .515, .87, .68)), 'staff_cord': (STAFF, (.68, .745, .87, .91)),
  # harpoon
  'harp_iron': (HARP, (.04, .34, .19, .60)), 'harp_wood': (HARP, (.23, .34, .38, .60)), 'harp_rope': (HARP, (.43, .34, .57, .60)),
  'harp_rope2': (HARP, (.62, .34, .77, .60)),
  # knight's sword + kite shield
  'kn_steel': (MED, (.02, .50, .13, .81)), 'kn_iron': (MED, (.14, .50, .25, .81)), 'kn_leather': (MED, (.26, .50, .37, .81)),
  'kn_grip': (MED, (.385, .50, .49, .81)), 'kn_brass': (MED, (.51, .50, .61, .81)), 'kn_red': (MED, (.63, .50, .735, .81)),
  'kn_lion': (MED, (.75, .50, .86, .81)), 'kn_tan': (MED, (.87, .50, .98, .81)),
  # Norse raider kit
  'nr_iron': (NOR, (.02, .32, .17, .61)), 'nr_wood': (NOR, (.18, .32, .33, .61)), 'nr_iron2': (NOR, (.34, .32, .49, .61)),
  'nr_planks': (NOR, (.505, .32, .655, .61)), 'nr_boss': (NOR, (.67, .32, .82, .61)), 'nr_mail': (NOR, (.83, .32, .98, .61)),
  # temple bell
  'bell_bronze': (BELL, (.195, .16, .32, .38)), 'bell_wood': (BELL, (.51, .16, .64, .38)), 'bell_shingle': (BELL, (.83, .16, .96, .38)),
  'bell_rope': (BELL, (.195, .56, .32, .78)), 'bell_log': (BELL, (.51, .56, .64, .78)), 'bell_stone': (BELL, (.83, .56, .96, .78)),
  # castle seal + lacquer box
  'seal_stone': (SEAL, (.02, .58, .20, .90)), 'seal_lacquer': (SEAL, (.21, .58, .39, .90)), 'seal_cloth': (SEAL, (.41, .58, .59, .90)),
  'seal_brass': (SEAL, (.60, .58, .78, .90)), 'seal_cord': (SEAL, (.80, .58, .98, .90)),
  # Sayo's writing set
  'cal_paper': (CAL, (.167, .005, .314, .12)), 'cal_wax': (CAL, (.50, .005, .65, .12)), 'cal_stone': (CAL, (.167, .33, .314, .46)),
  'cal_sumi': (CAL, (.50, .33, .65, .46)), 'cal_bamboo': (CAL, (.83, .33, .98, .46)), 'cal_ceramic': (CAL, (.167, .66, .314, .79)),
  'cal_lacquer': (CAL, (.50, .66, .65, .79)), 'cal_cord': (CAL, (.83, .005, .98, .10)),
  # dock set dressing
  'dock_straw': (DOCK, (.18, .14, .32, .38)), 'dock_barrel': (DOCK, (.50, .14, .64, .38)), 'dock_net': (DOCK, (.82, .14, .96, .38)),
  'dock_crate': (DOCK, (.18, .55, .32, .79)), 'dock_paper': (DOCK, (.50, .55, .64, .79)), 'dock_wheel': (DOCK, (.82, .55, .96, .79)),
  # fishing boat
  'fb_planks': (FISH, (.17, .14, .32, .41)), 'fb_mat': (FISH, (.50, .14, .65, .41)), 'fb_net': (FISH, (.83, .14, .98, .41)),
  'fb_floats': (FISH, (.17, .58, .32, .86)), 'fb_brazier': (FISH, (.50, .58, .65, .86)), 'fb_bamboo': (FISH, (.83, .58, .98, .86)),
  # tenma
  'tn_planks': (TEN, (.07, .275, .19, .45)), 'tn_weather': (TEN, (.38, .275, .50, .45)), 'tn_oiled': (TEN, (.69, .275, .80, .45)),
  'tn_rope': (TEN, (.20, .745, .31, .92)), 'tn_iron': (TEN, (.07, .745, .19, .92)), 'tn_dark': (TEN, (.38, .745, .50, .92)),
  'tn_paper': (TEN, (.50, .745, .62, .92)), 'tn_moss': (TEN, (.69, .745, .80, .92)),
  # Sengoku rowing boat
  'sg_planks': (SEN, (.07, .23, .18, .43)), 'sg_weather': (SEN, (.32, .23, .43, .43)), 'sg_oiled': (SEN, (.57, .23, .68, .43)),
  'sg_iron': (SEN, (.82, .23, .93, .43)), 'sg_rope': (SEN, (.07, .73, .18, .93)), 'sg_brown': (SEN, (.32, .73, .43, .93)),
  'sg_barnacle': (SEN, (.57, .73, .68, .93)), 'sg_dark': (SEN, (.82, .73, .93, .93)),
  # Norse ships
  'ls_hull': (NLS, (.185, .03, .325, .27)), 'ls_carve': (NLS, (.50, .03, .64, .27)), 'ls_sail': (NLS, (.82, .03, .96, .27)),
  'ls_shield': (NLS, (.185, .34, .325, .59)), 'ls_rope': (NLS, (.50, .34, .64, .59)), 'ls_planks': (NLS, (.82, .34, .96, .59)),
  'ls_iron': (NLS, (.34, .66, .47, .91)), 'ls_wood': (NLS, (.66, .66, .80, .91)),
  'ls_deck': (LONG, (.29, .79, .46, .93)), 'ls_rope2': (LONG, (.05, .79, .23, .93)),
  # castle seal sheet
  'cas_stone': (CAS, (.18, .17, .33, .43)), 'cas_lacquer': (CAS, (.50, .17, .645, .43)), 'cas_cloth': (CAS, (.815, .17, .965, .43)),
  'cas_brass': (CAS, (.33, .57, .48, .83)), 'cas_cord': (CAS, (.665, .57, .815, .83)),
  # second harbour sheet
  'hb_straw': (HB1, (.18, .17, .325, .43)), 'hb_staves': (HB1, (.50, .17, .645, .43)), 'hb_net': (HB1, (.815, .17, .965, .43)),
  'hb_planks': (HB1, (.18, .57, .325, .83)), 'hb_paper': (HB1, (.50, .57, .645, .83)),
}
# swatches whose whole crop is the design (no inset, no tiling): the painted shields, the lion
WHOLE = {'kn_lion', 'ls_shield', 'nr_boss', 'kat_tsuba', 'nr_planks'}

def trim(c, bg):
    """Drop border rows/columns that are mostly sheet background (light, near the sheet's corner colour)."""
    a = np.asarray(c).astype(np.float32)
    near = np.abs(a - bg).max(-1) < 26
    t, b, l, r = 0, a.shape[0], 0, a.shape[1]
    while b - t > 40 and near[t, l:r].mean() > 0.3: t += 1
    while b - t > 40 and near[b - 1, l:r].mean() > 0.3: b -= 1
    while r - l > 40 and near[t:b, l].mean() > 0.3: l += 1
    while r - l > 40 and near[t:b, r - 1].mean() > 0.3: r -= 1
    pad = max(4, int(0.05 * min(b - t, r - l)))
    return c.crop((l + pad, t + pad, r - pad, b - pad))

def tileable(a):
    h, w = a.shape[:2]
    s = np.roll(np.roll(a, h // 2, 0), w // 2, 1).astype(np.float32)
    # weight: 1 away from the (now central) seams, falling to 0 on them; fill from the original there
    yy = np.abs(np.arange(h) - h / 2) / (h / 2); xx = np.abs(np.arange(w) - w / 2) / (w / 2)
    wy = np.clip(yy[:, None] * 4, 0, 1); wx = np.clip(xx[None, :] * 4, 0, 1)
    wgt = np.minimum(wy, wx)[..., None]
    return (s * wgt + a.astype(np.float32) * (1 - wgt)).clip(0, 255).astype(np.uint8)

def main(root, out):
    os.makedirs(out, exist_ok=True)
    for name, (pat, (x0, y0, x1, y1)) in CROPS.items():
        fs = glob.glob(os.path.join(root, '*', pat + '.jpg'))
        if not fs: print('missing', name, pat); continue
        im = Image.open(fs[0]).convert('RGB'); W, H = im.size
        if name not in WHOLE:
            ix, iy = (x1 - x0) * 0.08, (y1 - y0) * 0.08; x0, x1, y0, y1 = x0 + ix, x1 - ix, y0 + iy, y1 - iy
        c = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H)))
        if name not in WHOLE: c = trim(c, np.asarray(im.crop((4, 4, 60, 60))).reshape(-1, 3).mean(0))
        a = np.asarray(c.resize((512, 512), Image.LANCZOS))
        if name not in WHOLE: a = tileable(a)
        Image.fromarray(a).save(os.path.join(out, name + '.jpg'), quality=88)
    print('done', len(CROPS))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])

def derived(out):
    """Textures composed from the cropped swatches (the sheet shows them only as a whole object)."""
    ld = lambda n: np.asarray(Image.open(os.path.join(out, n + '.jpg')).convert('RGB')).astype(np.float32)
    # tsuka: dark brown cord wrap crossing over ray skin, one diamond per tile
    cord, ray = ld('kat_cord'), ld('kat_rayskin')
    cord = cord.mean(-1, keepdims=True) * np.array([0.55, 0.42, 0.3]) / 120 * 90
    y, x = np.mgrid[0:512, 0:512] / 512.0
    d = np.abs(x - 0.5) / 0.22 + np.abs(y - 0.5) / 0.34
    m = np.clip((1 - d) * 8, 0, 1)[..., None]
    seam = np.clip(1 - np.abs(np.abs(x - 0.5) - np.abs(y - 0.5) * 0.65) / 0.03, 0, 1)[..., None] * 0.35
    a = cord * (1 - seam) * (1 - m) + ray * 0.92 * m
    Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(os.path.join(out, 'kat_tsuka.jpg'), quality=90)

if __name__ == '__main__' and len(sys.argv) > 2:
    derived(sys.argv[2])

def derived2(out):
    ld = lambda n: np.asarray(Image.open(os.path.join(out, n + '.jpg')).convert('RGB')).astype(np.float32)
    y, x = np.mgrid[0:512, 0:512] / 512.0 - 0.5
    ang = np.arctan2(y, x); r = np.hypot(x, y)
    # Norse raider round shield: red ground, eight cream wedges narrowing to the boss, weathered by the plank grain
    wood = ld('nr_wood'); g = wood.mean(-1, keepdims=True) / 140
    red = np.array([150, 38, 30]) * g; cream = np.array([205, 180, 130]) * g
    wedge = (np.cos(ang * 4) > 0.55 + r * 0.5)[..., None]
    a = np.where(wedge, cream, red)
    rim = (r > 0.47)[..., None]; a = np.where(rim, wood * 0.55, a)
    Image.fromarray(a.clip(0, 255).astype(np.uint8)).save(os.path.join(out, 'nr_shield.jpg'), quality=90)

if __name__ == '__main__' and len(sys.argv) > 2:
    derived2(sys.argv[2])


# ── Full sheet sets for the world (public/games/era-clash/3d/assets/textures/sheets/<name>/, read by
#    core/materials.ts sheetMaterial): a swatch at 1024, tileable, with height / normal / roughness derived from it.
#    `python textures.py <flow-root> <out-dir> --sheets <sheets-dir>`
SHEET_SETS = {
  # weathered grey crate boards (both harbour sheets show them; HB1's is the cleanest): town boarding
  'weathered_planks': (HB1, (.18, .57, .325, .83), {'rough': (0.62, 0.95), 'depth': 3.0}),
  # red-stained barrel staves: shop fronts, shrine boards
  'red_staves': (HB1, (.50, .17, .645, .43), {'rough': (0.55, 0.9), 'depth': 2.5}),
  # rice-straw bundles bound with rope: tawara, straw screens
  'straw_bundle': (DOCK, (.18, .14, .32, .38), {'rough': (0.75, 0.98), 'depth': 4.0}),
}

def _blur(a, r):
    """Gaussian blur with wrap-around (FFT), so the derived maps tile like the albedo."""
    h, w = a.shape; fy = np.fft.fftfreq(h)[:, None]; fx = np.fft.rfftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * r) ** 2 * (fx ** 2 + fy ** 2))
    return np.fft.irfft2(np.fft.rfft2(a.astype(np.float64)) * g, s=(h, w)).astype(np.float32)

def sheet_sets(root, sheets):
    for name, (pat, (x0, y0, x1, y1), o) in SHEET_SETS.items():
        fs = glob.glob(os.path.join(root, '*', pat + '.jpg'))
        if not fs: print('missing', name, pat); continue
        im = Image.open(fs[0]).convert('RGB'); W, H = im.size
        ix, iy = (x1 - x0) * 0.08, (y1 - y0) * 0.08; x0, x1, y0, y1 = x0 + ix, x1 - ix, y0 + iy, y1 - iy
        c = im.crop((int(x0 * W), int(y0 * H), int(x1 * W), int(y1 * H)))
        c = trim(c, np.asarray(im.crop((4, 4, 60, 60))).reshape(-1, 3).mean(0))
        a = tileable(np.asarray(c.resize((1024, 1024), Image.LANCZOS)))
        # the sheet's studio light: take out the low-frequency shading so the world's sun does the lighting
        f = a.astype(np.float32); lum = f.mean(-1)
        low = _blur(lum, 96); f = f * (lum.mean() / np.maximum(low, 1))[..., None]
        alb = f.clip(0, 255).astype(np.uint8)
        # height: band-passed luminance (grain and board gaps dark), 0..1
        l2 = f.mean(-1); hp = l2 - _blur(l2, 24); hp = _blur(hp, 1.2)
        h = (hp - hp.min()) / max(1e-6, np.ptp(hp)); h = np.clip((h - 0.5) * 1.4 + 0.5, 0, 1)
        # normal (OpenGL, +Y up) from the height's slope, wrapped at the edges so it tiles
        d = o['depth']
        gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * d; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * d
        n = np.stack([-gx, gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
        # roughness: crevices and dark grain rougher, raised faces a little worn smooth
        r0, r1 = o['rough']; rough = r1 - (r1 - r0) * np.clip(h * 0.7 + (l2 / 255) * 0.3, 0, 1)
        out = os.path.join(sheets, name); os.makedirs(out, exist_ok=True)
        Image.fromarray(alb).save(os.path.join(out, 'albedo.jpg'), quality=90)
        Image.fromarray((h * 255).astype(np.uint8)).save(os.path.join(out, 'height.jpg'), quality=92)
        Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8)).save(os.path.join(out, 'normal.jpg'), quality=92)
        Image.fromarray((rough * 255).astype(np.uint8)).save(os.path.join(out, 'roughness.jpg'), quality=92)
        print('sheet', name)

if __name__ == '__main__' and '--sheets' in sys.argv:
    sheet_sets(sys.argv[1], sys.argv[sys.argv.index('--sheets') + 1])

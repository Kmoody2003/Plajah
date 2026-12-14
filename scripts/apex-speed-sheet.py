# Before/after contact sheet from two scripts/apex-speed-feel.mjs runs: one row per (view, speed), the 4-frame filmstrip of each run side by
# side, labelled with the measured numbers. usage: python scripts/apex-speed-sheet.py BEFORE_DIR AFTER_DIR OUT.jpg
import json, sys, os
from PIL import Image, ImageDraw, ImageFont

before, after, out = sys.argv[1], sys.argv[2], sys.argv[3]
rb = json.load(open(os.path.join(before, 'report.json'))); ra = json.load(open(os.path.join(after, 'report.json')))
VIEWS = {0: 'Chase', 1: 'Far chase', 2: 'Hood', 3: 'Dash', 4: 'Driver', 5: 'Bumper'}
TW, TH, GAP, LAB = 320, 180, 6, 34
try: font = ImageFont.truetype('arial.ttf', 15)
except OSError: font = ImageFont.load_default()
rows = [(r['view'], r['mph']) for r in rb['rows']]
W = 2 * (4 * TW + 3 * GAP) + 3 * GAP * 4
sheet = Image.new('RGB', (W, len(rows) * (TH + LAB + GAP) + 40), (16, 16, 20))
d = ImageDraw.Draw(sheet)
d.text((10, 10), 'BEFORE (?speedfeel=classic, the 12-13 rig)', fill=(230, 230, 230), font=font)
d.text((W // 2 + 10, 10), 'AFTER (tuned)', fill=(120, 230, 160), font=font)
def lab(r):
    f = r.get('feel') or {}
    return f"{VIEWS.get(r['view'], r['view'])} {r['mph']} mph | world {r['worldMph']} mph @ {r['fps']} fps | vfov {r['vfov']} | cam {r['camBackM']} m back, {r['camUpM']} m up | horizon {r['horizonFromBottom']}" + (f" | shake {f.get('shakeDeg', 0):.2f} deg blur {f.get('motion', 0):.2f}" if f else '')
y = 40
for i, (v, mph) in enumerate(rows):
    for side, (root, rep) in enumerate(((before, rb), (after, ra))):
        x0 = side * (W // 2) + GAP
        r = next((q for q in rep['rows'] if q['view'] == v and q['mph'] == mph), None)
        if r: d.text((x0, y + 4), lab(r), fill=(200, 200, 200), font=font)
        for k in range(4):
            p = os.path.join(root, f'v{v}_{mph:03d}_{k}.jpg')
            if os.path.exists(p): sheet.paste(Image.open(p).resize((TW, TH)), (x0 + k * (TW + GAP), y + LAB))
    y += TH + LAB + GAP
sheet.save(out, quality=86)
print(out, sheet.size)

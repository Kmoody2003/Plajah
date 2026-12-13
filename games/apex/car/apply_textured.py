"""Point a car's spec.json at its game-ready textured shell (public/games/apex/car/<id>_hy, from game_ready.py):
`textured` block, the measured wheels (the old scan-shell wheels move to `wheelsScan`).
  python apply_textured.py <id> [--tyre 0.36] [--inset 0.14]"""
import json, sys
from pathlib import Path
here = Path(__file__).parent
cid = sys.argv[1]
arg = lambda n, d: float(sys.argv[sys.argv.index(n) + 1]) if n in sys.argv else d
rep = json.loads((here.parent.parent.parent / f'public/games/apex/car/{cid}_hy/report.json').read_text())
sp = here / cid / 'spec.json'
s = json.loads(sp.read_text())
w = rep['wheels']
tyre = arg('--tyre', round((w['front']['r'] + w['rear']['r']) / 2, 3))
inset = arg('--inset', 0.14)                                       # the measured x is the tyre's outer face; the wheel plane sits inside it
if 'wheelsScan' not in s: s['wheelsScan'] = s['wheels']
old = s['wheelsScan']
s['wheels'] = {'frontZ': w['front']['z'], 'rearZ': w['rear']['z'], 'frontX': round(w['front']['x'] - inset, 3), 'rearX': round(w['rear']['x'] - inset, 3),
               'scale': round(tyre / 0.355, 3), 'discardR': round(tyre + 0.03, 3), 'centreY': tyre, 'tyreR': tyre, 'rimR': round(tyre * 0.69, 3),
               **({'style': old['style']} if 'style' in old else {})}
s['textured'] = {'dir': f'/games/apex/car/{cid}_hy/', 'lods': [[0, 'lod0'], [14, 'lod1'], [45, 'lod2']], 'roughnessScale': 2.2}
s['texturedFrom'] = f"2026-12-13: Hunyuan3D v3.1 Pro (fal) from the turntable/sheet views in views/tt, car/game_ready.py; wheels measured on that shell ({rep.get('profileErr')} profile error)"
sp.write_text(json.dumps(s, indent=2))
print(cid, s['wheels'])

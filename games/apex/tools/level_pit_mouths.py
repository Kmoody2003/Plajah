"""A side street that a race's pit lane crosses stays level until it is past the lane, then climbs (region/district_roads.json).
Canal Street rose 0.4 m within 4 m of Riverwalk Drive: a ledge right across the Civic Riverfront pit lane. Safe to run again.   python games/apex/tools/level_pit_mouths.py"""
import json, math, os
F = os.path.join(os.path.dirname(__file__), '../../../public/games/apex/region/district_roads.json')
MOUTHS = [('Canal Street', (5946, -1653), 24, 50)]                  # street, the junction, level this far from it (m), then back on its own profile over this many metres
raw = open(F, encoding='utf8').read(); D = json.loads(raw)
for name, (x, z), flat, ease in MOUTHS:
    r = next(r for r in D['roads'] if r['name'] == name)
    i0 = min(range(len(r['xz'])), key=lambda i: math.dist(r['xz'][i], (x, z))); y0 = r['y'][i0]; s = 0
    for i in range(i0 + 1, len(r['xz'])):
        s += math.dist(r['xz'][i], r['xz'][i - 1]); t = max(0, min(1, (s - flat) / ease)); w = t * t * (3 - 2 * t)
        if t >= 1: break
        r['y'][i] = round(y0 + (r['y'][i] - y0) * w, 3)
    print(name, [round(v, 2) for v in r['y'][i0:i0 + 22]])
with open(F + '.new', 'w', encoding='utf8', newline='') as f: json.dump(D, f, separators=(',', ':') if '": ' not in raw[:200] else None, ensure_ascii=False)
os.replace(F + '.new', F)

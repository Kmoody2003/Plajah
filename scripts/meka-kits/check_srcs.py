import sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
import build_kits as b
for kid, k in b.KITS.items():
    for p in k['pads']:
        if not p: continue
        for s in p['sources']:
            if not b.discover(s): print(kid, p['name'], 'MISSING', s['dir'], s.get('re') and s['re'].pattern)
print('checked')

"""Undo apply_textured.py for a car whose generated shell did not pass review: the scan-shell wheels come back, `textured` goes."""
import json, sys
from pathlib import Path
p = Path(__file__).parent / sys.argv[1] / 'spec.json'
s = json.loads(p.read_text())
if 'wheelsScan' in s: s['wheels'] = s.pop('wheelsScan')
s.pop('textured', None)
s['texturedFrom'] = 'generated shell rejected on review (12-13): ' + (sys.argv[2] if len(sys.argv) > 2 else '')
p.write_text(json.dumps(s, indent=2)); print(sys.argv[1], 'back on the scan shell')

import json, sys, numpy as np, soundfile as sf
man = json.load(open('out/manifest.json')); sr = 44100
def load(h):
    x, _ = sf.read(f'out/files/{h}.flac', dtype='float32', always_2d=True)
    return np.repeat(x, 2, 1) if x.shape[1] == 1 else x
def render(kid, bpm=94, bars=4):
    kit = man[kid]; pads = {p['n']: p for p in kit['pads'] if p}
    step = 60 / bpm / 4; n = int((bars * 16 + 16) * step * sr); out = np.zeros((n, 2), 'float32')
    rr = {}; choke_end = {}
    hits = []
    for b in range(bars):
        o = b * 16
        for s in (0, 8 + (2 if b % 2 else 0)): hits.append((o + s, 'Kick', 118))
        if b % 2: hits.append((o + 7, 'Kick', 70))
        for s in (4, 12): hits.append((o + s, 'Snare', 112))
        for s in (3, 6, 11, 14): hits.append((o + s, 'Snare', 30))  # ghosts
        for s in range(0, 16, 2): hits.append((o + s, 'Closed Hat', 96 if s % 4 == 0 else 62))
        if b == bars - 1:
            for s, t in ((12, 'Tom Hi' if 'Tom Hi' in pads else 'Tom 1'), (13, 'Tom Mid' if 'Tom Mid' in pads else 'Tom 2'), (14, next((t for t in ('Floor Tom', 'Tom Low', 'Tom 3') if t in pads), 'Tom Mid')), (15, next((t for t in ('Floor Tom', 'Tom Low', 'Tom 3') if t in pads), 'Tom Mid'))):
                hits.append((o + s, t, 100))
    hits.append((0, 'Crash', 110)); hits.append((bars * 16, 'Crash', 120)); hits.append((bars * 16, 'Kick', 120))
    if 'Open Hat' in pads: hits.append((2 * 16 - 2, 'Open Hat', 90))
    for st, name, vel in sorted(hits):
        p = pads.get(name)
        if not p: continue
        layer = next((L for L in p['L'] if vel <= L[0]), p['L'][-1])
        k = rr.get(name, 0); rr[name] = k + 1
        x = load(layer[1][k % len(layer[1])][0]['h'] if False else layer[1][k % len(layer[1])]['h'])
        g = 10 ** (p.get('g', 0) / 20) * (vel / 127) ** 0.6
        pan = p.get('p', 0); a = (pan + 1) * np.pi / 4
        x = x * g * np.array([np.cos(a), np.sin(a)]) * 1.414
        i = int(st * step * sr)
        if p.get('ch'):
            for nm, (end, i0) in list(choke_end.items()):
                if pads[nm].get('ch') == p['ch'] and end > i:
                    pass
        out[i:i + len(x)] += x[: n - i]
    out *= 0.7 / max(1e-6, np.abs(out).max())
    sf.write(f'out/demo-{kid}.wav', out, sr, subtype='PCM_16')
    print(kid, 'ok')
for k in (sys.argv[1:] or man): render(k)

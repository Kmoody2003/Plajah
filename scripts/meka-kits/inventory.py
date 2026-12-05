import os, re, sys, collections, soundfile as sf
root = sys.argv[1]
pat = re.compile(r'^(?P<base>.*?)[_ ]?(?:vl|v|vel)(?P<vl>\d+)(?P<rest>.*)$', re.I)
for dirpath, dirs, files in sorted(os.walk(root)):
    aud = [f for f in files if f.lower().endswith(('.wav', '.flac', '.ogg'))]
    if not aud: continue
    rel = os.path.relpath(dirpath, root)
    groups = collections.defaultdict(lambda: [set(), set(), set(), 0])
    for f in aud:
        stem = os.path.splitext(f)[0]
        m = pat.match(stem)
        if not m:
            g = groups[re.sub(r'\d+', '#', stem)]; g[3] += 1; continue
        rest = m.group('rest')
        rr = re.search(r'rr(\d+)', rest, re.I)
        mic = re.sub(r'_?rr\d+', '', rest).strip('_ ')
        g = groups[m.group('base')]
        g[0].add(int(m.group('vl'))); g[1].add(int(rr.group(1)) if rr else 0); g[2].add(mic); g[3] += 1
    info = sf.info(os.path.join(dirpath, aud[0]))
    print(f"[{rel}] {len(aud)} files  {info.samplerate}Hz {info.channels}ch {info.subtype}")
    for b, (vl, rr, mic, n) in sorted(groups.items()):
        vls = f"vl {min(vl)}-{max(vl)} ({len(vl)})" if vl else ''
        print(f"   {b:28s} n={n:4d} {vls} rr={sorted(rr)} mics={sorted(mic)[:8]}")

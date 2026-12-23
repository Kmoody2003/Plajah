"""Levels and MP3s for the Palmares music (called by buildPalmaresDrums.ts): one gain for every drum layer of a set, so their
balance stays as played; each tune set `rel` LU beside the drums it plays with; a soft ceiling on peaks; loudness by ITU-R
BS.1770 K-weighting. Always masters everything rendered so far, so layers never drift apart."""
import glob, json, os, sys, numpy as np, soundfile as sf
from concurrent.futures import ThreadPoolExecutor
from scipy.signal import lfilter
SR = 48000; tmp, out = sys.argv[1:3]
cues = {os.path.basename(f)[:-5]: json.load(open(f)) for f in glob.glob(f'{tmp}/*.json')}
TARGET = {'day': -17.0, 'night': -21.0, 'raid': -15.0, 'call': -14.0, 'hunt': -19.0, 'river': -18.0, 'feast': -16.5, 'sleep': -21.0}
MIXES = {'dance': ('path', 'circle', 'lead'), 'feast': ('feast-drums', 'feast-tune'), 'run': ('drive', 'horns')}  # whole songs, for the 2D game
load = lambda n: np.fromfile(f'{tmp}/{n}.f32', np.float32).reshape(-1, 2).astype(np.float64)
def loud(x):
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x, axis=0)
    y = lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], y, axis=0)
    w, h = int(.4 * SR), int(.1 * SR); p = np.array([(y[i:i + w] ** 2).mean(0).sum() for i in range(0, max(1, len(y) - w), h)]); l = -0.691 + 10 * np.log10(p + 1e-12)
    g = p[l > -70]; t = -0.691 + 10 * np.log10(g.mean()) - 10; return -0.691 + 10 * np.log10(p[(l > -70) & (l > t)].mean())
def ceil(x, k=.62, top=.93):
    a = np.abs(x); return np.where(a > k, np.sign(x) * (k + (top - k) * np.tanh((a - k) / (top - k))), x)
def write(n, y, loop, call=False):
    over = (np.abs(y) > .62).mean() * 100; y = ceil(y); note = ''
    if call: y[-SR:] *= np.linspace(1, 0, SR)[:, None]
    sf.write(f'{out}/{n}.mp3', y, SR, format='MP3', subtype='MPEG_LAYER_III')
    if not call:  # the step across the loop point, after the MP3
        a, m = int(.15 * SR), int(loop * SR); d, _ = sf.read(f'{out}/{n}.mp3'); note = f'  loop error {20 * np.log10(np.abs(d[a + m - 200:a + m + 200] - d[a - 200:a + 200]).max() + 1e-9):.0f} dB'
    F = np.abs(np.fft.rfft(y.mean(1))) ** 2; f = np.fft.rfftfreq(len(y), 1 / SR); b = [round(100 * F[(f >= a) & (f < z)].sum() / F.sum()) for a, z in ((0, 60), (60, 150), (150, 500), (500, 2000), (2000, 20000))]
    return f"{n:12} {loud(y):6.1f} LUFS  peak {np.abs(y).max():.2f}  over {over:.2f}%  energy <60/150/500/2k/+ {b}{note}"
xs = {n: load(n) for n in cues}; ys = {}; sets = {}
for n, c in cues.items():
    if not c.get('under'): sets.setdefault(n if c['call'] else c['set'], []).append(n)
for names in sets.values():
    full = xs['drive'] if 'drive' in names else sum(xs[n] for n in names); g = 10 ** ((TARGET[cues[names[0]]['set']] - loud(full)) / 20)
    for n in names: ys[n] = xs[n] * g
for n, c in cues.items():
    if c.get('under'): ys[n] = xs[n] * 10 ** ((loud(ys[c['under']]) + c['rel'] - loud(xs[n])) / 20)
jobs = [(n, y, cues[n]['loop'], cues[n]['call']) for n, y in ys.items()] + [(m, sum(ys[n] for n in l), cues[l[0]]['loop']) for m, l in MIXES.items() if all(n in ys for n in l)]
with ThreadPoolExecutor(8) as ex: print('\n'.join(ex.map(lambda j: write(*j), jobs)))
result = {n: {k: c[k] for k in ('set', 'loop', 'pulse')} for n, c in cues.items()}
result.update({m: {'set': m, 'loop': cues[l[0]]['loop'], 'pulse': cues[l[0]]['pulse']} for m, l in MIXES.items() if l[0] in cues})
json.dump(result, open(f'{out}/cues.json', 'w'), indent=1)

"""Lay a Pulse seed song's vocal stem over a rendered Pulse band, mixed like a dance record
(listening copies; the on-air player uses the same chain and levels, see VOCAL_MIX below).

    python scripts/singer/mix_sung.py <band.wav> <placements.json> <stem dir> <out.mp3> [--vocal-lu -2.5]

Chain: high-pass, mud cut, presence, de-ess, two gentle compressors; then sends a dance vocal
wears: a tempo-synced ping-pong delay (dotted 1/8 left, 1/4 right, filtered, fed into the reverb)
and a long dark plate. She sits *in* the band: a couple of LU under the band where she sings, with
the band ducking only ~1 dB around her.
"""
import argparse, json
import numpy as np, soundfile as sf, pyloudnorm as pyln, lameenc
from scipy.signal import resample_poly, butter, sosfilt, fftconvolve
from mix_vocal import compress, peaking, plate, envelope

ap = argparse.ArgumentParser()
ap.add_argument("band"); ap.add_argument("info"); ap.add_argument("stem"); ap.add_argument("out")
ap.add_argument('--phrase-mix', action='store_true', help='Leave space in verses and open the stack on the final chorus')
ap.add_argument("--vocal-lu", type=float, default=-2.5, help="vocal loudness relative to the band where she sings")
ap.add_argument("--reverb", type=float, default=0.32); ap.add_argument("--delay", type=float, default=0.22)
a = ap.parse_args()

band, sr = sf.read(a.band, always_2d=True)
info = json.load(open(a.info))
voc, vsr = sf.read(a.stem + '/vocal.wav')
if voc.ndim > 1: voc = voc.mean(1)
voc = resample_poly(voc, sr, vsr) if vsr != sr else voc
beat = 60 / info['bpm']

# place the sung sections on the band's timeline (dry, mono)
def place(stem, layer=None):
    out = np.zeros(len(band))
    for p in info['vocal']:
        s0 = int((p['stemStartSec'] - beat) * sr); s1 = int((p['stemStartSec'] + p['stemDurSec'] + beat) * sr)
        seg = stem[max(0, s0):s1]
        # Preserve the original offset when the stem has less than one beat of preroll.
        at = round((p['bar'] * 4 * beat - p['stemStartSec']) * sr) + max(0, s0)
        if at < 0:
            seg = seg[-at:]
            at = 0
        seg = seg[: max(0, min(len(seg), len(out) - at))]
        gain = 1.0
        if a.phrase_mix and layer:
            # Keep the verse close and let the bridge clear before the last chorus.
            last_chorus = max((c['bar'] for c in info['vocal'] if c['section'] == 'chorus'), default=-1)
            level = {'verse': -5, 'bridge': -7, 'chorus': 0 if p['bar'] == last_chorus else -3}[p['section']]
            gain = 10 ** (level / 20)
        out[at:at + len(seg)] += seg * gain
    return out

def load(name):
    import os
    f = os.path.join(a.stem, name)
    if not os.path.exists(f): return None
    x, xsr = sf.read(f)
    if x.ndim > 1: x = x.mean(1)
    return resample_poly(x, sr, xsr) if xsr != sr else x

def strip(v, hp=140, air=1.5, pres=2.0):
    v = sosfilt(butter(2, hp, "high", fs=sr, output="sos"), v)
    v = peaking(v, sr, 320, -2.5, 0.9)      # mud
    v = peaking(v, sr, 3400, pres, 0.9)     # presence (words through the synths)
    v = peaking(v, sr, 11000, air, 0.7)     # air
    # de-ess: duck the 5.5–9 kHz band when it spikes
    hi = sosfilt(butter(2, [5500, 9000], "band", fs=sr, output="sos"), v)
    e_hi, e_all = envelope(hi, sr, 0.002, 0.06), envelope(v, sr, 0.002, 0.06)
    v = v - hi * np.clip((e_hi / (e_all + 1e-9) - 0.35) * 2.0, 0, 0.6)
    v = compress(v, sr, -24, 2.5)
    return compress(v, sr, -18, 4.0)

def pan(x, p):  # constant-power, p -1..1
    th = (p + 1) * np.pi / 4
    return np.stack([x * np.cos(th), x * np.sin(th)], 1) * np.sqrt(2)

v = strip(place(voc))
lead_dry = v.copy()
# her stacks: (file, gain dB vs lead, pan, reverb send, delay send, strip high-pass)
LAYERS = [
    ('layer_double.wav', -8.0, -0.35, 1.0, 0.6, 160),
    ('layer_harmony.wav', -7.0, 0.35, 1.2, 0.6, 180),
    ('layer_ooh1.wav', -15.0, -0.65, 2.2, 0.2, 200),
    ('layer_ooh2.wav', -15.0, 0.0, 2.2, 0.2, 200),
    ('layer_ooh3.wav', -15.0, 0.65, 2.2, 0.2, 200),
    ('layer_adlib.wav', -5.5, 0.45, 1.4, 1.8, 160),
]
stack = pan(v, 0.0)
send_rev = v.copy(); send_dly = v.copy()
for fname, db, pn, rs, ds, hp in LAYERS:
    x = load(fname)
    if x is None: continue
    x = strip(place(x, fname), hp=hp, air=2.5 if 'ooh' in fname else 1.5, pres=0.5 if 'ooh' in fname else 1.5) * 10 ** (db / 20)
    if a.phrase_mix and 'adlib' in fname:
        # Ad-libs answer the lead in the gaps.
        e = envelope(lead_dry, sr, 0.015, 0.14)
        x *= 1 - 0.65 * np.clip(e / (np.percentile(e, 95) + 1e-8), 0, 1)
    stack += pan(x, pn); send_rev += x * rs; send_dly += x * ds

# ── sends ──
send = sosfilt(butter(2, [400, 6000], "band", fs=sr, output="sos"), send_dly)
def tap(x, sec, fb, n=6):
    out = np.zeros_like(x); d = int(sec * sr); g = 1.0
    for k in range(1, n + 1):
        g *= fb if k > 1 else 1.0
        if d * k >= len(x): break
        out[d * k:] += x[:-d * k] * g
    return out
dl = tap(send, beat * 0.75, 0.38); dr = tap(send, beat * 1.0, 0.38)
dly = np.stack([dl, dr], 1) * a.delay
ir = plate(sr, sec=2.6, predelay=0.04, dark=6500)
rv_in = sosfilt(butter(2, [300, 7000], "band", fs=sr, output="sos"), send_rev + 0.5 * (dl + dr))
rv_in = peaking(rv_in, sr, 450, -3.0, 0.8)   # keep the tail out of the low mids
rev = np.stack([fftconvolve(rv_in, ir[0])[:len(v)], fftconvolve(rv_in, ir[1])[:len(v)]], 1) * a.reverb
vox = stack + dly + rev

# ── the band: a little low-mid cleanup always, and a carve where her voice lives while she sings ──
band = np.stack([peaking(band[:, c], sr, 280, -1.5, 0.8) for c in range(2)], 1)
key = envelope(lead_dry + 0.5 * (stack[:, 0] + stack[:, 1] - 2 * lead_dry), sr, 0.02, 0.25)
key = np.clip(key / (np.percentile(key[key > 1e-6], 85) + 1e-9), 0, 1) if (key > 1e-6).any() else key * 0
mid, side = (band[:, 0] + band[:, 1]) / 2, (band[:, 0] - band[:, 1]) / 2
pres_bp = sosfilt(butter(2, [1800, 4500], "band", fs=sr, output="sos"), mid)
low_bp = sosfilt(butter(2, [200, 420], "band", fs=sr, output="sos"), mid)
mid = mid - key * (0.30 * pres_bp + 0.20 * low_bp)
band = np.stack([mid + side, mid - side], 1)

# ── level against the band where she sings ──
meter = pyln.Meter(sr)
mask = np.abs(v) > 1e-4
h = sr // 4
cm = np.cumsum(np.concatenate([np.zeros(h + 1), mask.astype(np.float64), np.zeros(h)]))
idx = np.where((cm[2 * h + 1:] - cm[:-2 * h - 1]) > 0)[0]
band_l = meter.integrated_loudness(band[idx]) if len(idx) > sr else meter.integrated_loudness(band)
vox_l = meter.integrated_loudness(vox[idx]) if len(idx) > sr else meter.integrated_loudness(vox)
vox *= 10 ** ((band_l + a.vocal_lu - vox_l) / 20)

# band ducks ~1 dB under her, slowly
k = int(0.3 * sr)
c = np.cumsum(np.concatenate([np.zeros(k), np.abs(v)]))
env = (c[k:] - c[:-k]) / k
duck = 1 - 0.11 * np.clip(env / (np.percentile(env[env > 0], 90) + 1e-9), 0, 1)
mix = band * duck[:, None] + vox
mix = pyln.normalize.loudness(mix, meter.integrated_loudness(mix), -14.0)
peak = np.abs(mix).max()
if peak > 0.98: mix *= 0.98 / peak
enc = lameenc.Encoder(); enc.set_bit_rate(192); enc.set_in_sample_rate(sr); enc.set_channels(2); enc.set_quality(2)
open(a.out, 'wb').write(enc.encode((np.clip(mix, -1, 1) * 32767).astype(np.int16).tobytes()) + enc.flush())
print(f"mixed {len(mix)/sr:.0f} s -> {a.out}  (band {band_l:.1f} LUFS where she sings, vocal set {a.vocal_lu:+.1f} LU)")

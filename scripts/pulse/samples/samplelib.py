"""Shared finishing for the Pulse sample library: trim, light vocal polish, normalise, Opus.

Every file ends the same way: 48 kHz (libsndfile's Opus needs 48k), at most 5 ms of pre-roll
before the onset, a 2 ms fade-in and a short fade-out, peak -1 dBFS, Ogg Opus at ~110-128 kbps.
"""
import numpy as np
import soundfile as sf
import librosa
from scipy.signal import butter, sosfilt, lfilter

SR = 48000
PEAK = 10 ** (-1 / 20)
NAMES = "C C# D Eb E F F# G Ab A Bb B".split()
# Krumhansl-Kessler key profiles
KK_MAJ = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
KK_MIN = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def load(path, mono=False):
    y, sr = sf.read(path, always_2d=True)
    y = y.T.astype(np.float64)  # (ch, n)
    if sr != SR:
        y = librosa.resample(y, orig_sr=sr, target_sr=SR, res_type="soxr_hq")
    if mono:
        y = y.mean(axis=0, keepdims=True)
    return y


def env_follow(x, att=0.003, rel=0.08):
    ax = np.abs(x)
    ca, cr = np.exp(-1 / (att * SR)), np.exp(-1 / (rel * SR))
    fast = lfilter([1 - ca], [1, -ca], ax)
    slow = lfilter([1 - cr], [1, -cr], ax)
    return np.maximum(fast, slow)


def vocal_polish(y, hpf=90.0, deess=True, air=0.12, comp=True):
    """Dry-ish pop vocal polish: high-pass, gentle 2:1 compression, light de-ess, a little air.
    No reverb: the composer adds space."""
    out = []
    for ch in y:
        v = sosfilt(butter(2, hpf, "high", fs=SR, output="sos"), ch)
        if comp:
            e = env_follow(v, 0.008, 0.2)
            db = 20 * np.log10(e + 1e-9)
            thr = np.percentile(db[e > 1e-4], 90) - 8 if (e > 1e-4).any() else -30
            over = np.maximum(0, db - thr)
            v = v * 10 ** (-(over / 2) / 20)
        if deess:
            band = sosfilt(butter(2, [5000, 9500], "band", fs=SR, output="sos"), v)
            be = env_follow(band, 0.001, 0.04)
            fe = env_follow(v, 0.003, 0.08)
            ratio = be / (fe + 1e-9)
            # sibilance = band dominates: pull just that band down up to 6 dB
            red = np.clip((ratio - 0.35) / 0.35, 0, 1) * (1 - 10 ** (-6 / 20))
            v = v - band * red
        if air:
            v = v + air * sosfilt(butter(1, 9000, "high", fs=SR, output="sos"), v)
        out.append(v)
    return np.array(out)


def onset_index(y, rel_db=-40.0):
    mono = np.abs(y).max(axis=0)
    thr = mono.max() * 10 ** (rel_db / 20)
    idx = np.argmax(mono > thr)
    return int(idx)


def end_index(y, rel_db=-60.0):
    mono = np.abs(y).max(axis=0)
    thr = mono.max() * 10 ** (rel_db / 20)
    above = np.nonzero(mono > thr)[0]
    return int(above[-1]) + 1 if len(above) else y.shape[1]


def trim(y, onset_db=-40.0, end_db=-60.0, preroll=0.004, fade_out=0.02, fixed_len=None, keep_end=False):
    """Cut to <= 5 ms before the onset; fixed_len (s) keeps an exact length from the onset (beats).
    keep_end leaves the tail untouched (risers and reverse FX end on their peak)."""
    on = onset_index(y, onset_db)
    start = max(0, on - int(preroll * SR))
    if fixed_len:
        stop = start + (on - start) + int(round(fixed_len * SR))
    elif keep_end:
        stop = end_index(y, -80.0)
    else:
        stop = min(y.shape[1], end_index(y, end_db) + int(0.01 * SR))
    z = y[:, start:stop].copy()
    if z.shape[1] < stop - start:
        z = np.pad(z, ((0, 0), (0, stop - start - z.shape[1])))
    fi = max(1, min(int(0.002 * SR), (on - start) or int(0.002 * SR)))
    z[:, :fi] *= np.linspace(0, 1, fi)
    fo = int((0.004 if keep_end else fade_out) * SR)
    fo = min(fo, z.shape[1] // 4)
    if fo > 0:
        z[:, -fo:] *= np.linspace(1, 0, fo)
    return z, (on - start) / SR


def normalise(y):
    pk = np.abs(y).max()
    return y * (PEAK / pk) if pk > 0 else y


def write_opus(path, y):
    level = 0.58 if y.shape[0] == 1 else 0.78
    data = y[0] if y.shape[0] == 1 else y.T
    # Opus overshoots or undershoots the source peak a little: encode, read back, correct once
    for _ in range(2):
        sf.write(path, data.astype(np.float32), SR, format="OGG", subtype="OPUS", compression_level=level)
        back, _sr = sf.read(path)
        pk = np.abs(back).max()
        if pk <= 0 or abs(20 * np.log10(pk / PEAK)) < 0.15:
            break
        data = data * (PEAK / pk)


def pitch_track(y, fmin=60, fmax=1000):
    mono = y.mean(axis=0).astype(np.float32)
    f0, vf, _ = librosa.pyin(mono, fmin=fmin, fmax=fmax, sr=SR, frame_length=2048, hop_length=480)
    return f0, vf


def first_stable_midi(f0, min_frames=6):
    """First pitch held (±0.6 st) for min_frames frames (~60 ms)."""
    m = librosa.hz_to_midi(f0)
    run = []
    for v in m:
        if np.isnan(v):
            run = []; continue
        if run and abs(v - np.median(run)) > 0.6:
            run = []
        run.append(v)
        if len(run) >= min_frames:
            return int(round(np.median(run)))
    good = m[~np.isnan(m)]
    return int(round(np.median(good))) if len(good) else None


def estimate_key(midis):
    """Krumhansl-Schmuckler over a list of (rounded) MIDI pitches. Returns (pc, mode, score)."""
    if len(midis) < 10:
        return None, None, 0.0
    hist = np.bincount(np.array(midis, dtype=int) % 12, minlength=12).astype(float)
    best = (None, None, -2.0)
    for pc in range(12):
        for mode, prof in (("major", KK_MAJ), ("minor", KK_MIN)):
            r = np.corrcoef(hist, np.roll(prof, pc))[0, 1]
            if r > best[2]:
                best = (pc, mode, float(r))
    return best

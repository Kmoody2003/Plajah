"""Quick look at raw downloads: silence map, voiced share, percussive share, pitch median.

    python scripts/pulse/samples/analyze.py <file> [<file> ...]

Prints the non-silent regions (>-40 dB below peak, gaps >= 0.25 s) with each region's pyin median
pitch, so a cappella takes can be chopped into phrases and checked for stray instruments.
"""
import sys
import numpy as np
import soundfile as sf
import librosa

NAMES = "C C# D Eb E F F# G Ab A Bb B".split()


def regions(y, sr, thresh_db=-40, min_gap=0.25, min_len=0.15):
    hop = 256
    rms = librosa.feature.rms(y=y, frame_length=1024, hop_length=hop)[0]
    db = 20 * np.log10(rms / (rms.max() + 1e-9) + 1e-9)
    on = db > thresh_db
    out, start, last_on = [], None, None
    for i, v in enumerate(on):
        t = i * hop / sr
        if v:
            if start is None:
                start = t
            last_on = t
        elif start is not None and t - last_on >= min_gap:
            if last_on - start >= min_len:
                out.append((start, last_on + hop / sr))
            start = None
    if start is not None:
        out.append((start, len(y) / sr))
    return out


def pitch_of(y, sr):
    f0, vf, _ = librosa.pyin(y, fmin=60, fmax=900, sr=sr, frame_length=2048)
    f0 = f0[vf] if vf is not None else f0
    f0 = f0[~np.isnan(f0)]
    if len(f0) < 3:
        return None, 0.0, []
    midi = librosa.hz_to_midi(f0)
    return float(np.median(midi)), len(f0) / max(1, len(vf)), midi


def main():
    for path in sys.argv[1:]:
        y, sr = sf.read(path, always_2d=True)
        y = y.mean(axis=1).astype(np.float32)
        h, p = librosa.effects.hpss(y)
        perc = float((p ** 2).sum() / ((y ** 2).sum() + 1e-12))
        print(f"== {path}  {len(y) / sr:.1f}s  sr {sr}  percussive share {perc:.2f}")
        allm = []
        for a, b in regions(y, sr):
            seg = y[int(a * sr):int(b * sr)]
            med, vshare, midi = pitch_of(seg, sr)
            allm.extend(list(np.round(midi) % 12) if len(midi) else [])
            name = f"{NAMES[int(round(med)) % 12]}{int(round(med)) // 12 - 1} ({med:.1f})" if med else "-"
            print(f"  {a:6.2f}-{b:6.2f}  {b - a:5.2f}s  pitch {name}  voiced {vshare:.2f}")
        if allm:
            hist = np.bincount(np.array(allm, dtype=int), minlength=12)
            print("  pitch-class histogram:", " ".join(f"{NAMES[i]}:{hist[i]}" for i in np.argsort(-hist)[:7]))


if __name__ == "__main__":
    main()

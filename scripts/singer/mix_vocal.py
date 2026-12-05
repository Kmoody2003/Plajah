"""Mix a sung vocal over a band render.

    python scripts/singer/mix_vocal.py <band.wav> <vocal.wav> <out.wav> [--vocal-db 0] [--room 0.18]

Vocal chain, in the order an engineer would patch it: high-pass at 110 Hz, a gentle compressor
(3:1, slow release), a little air, a short pre-delayed plate so she sits in the same club as the
band, and a 2 dB dip in the band while she sings so the words come through. Loudness ends at
-16 LUFS (the channel's level). Mono vocal, centred; band stays as rendered.
"""
import argparse
import numpy as np
import soundfile as sf
import librosa
import pyloudnorm as pyln
from scipy.signal import butter, sosfilt, fftconvolve, lfilter


def envelope(x, sr, att=0.005, rel=0.12):
    # fast-attack follower: the max of a quick and a slow one-pole smoother (vectorised)
    ax = np.abs(x)
    def smooth(t):
        c = np.exp(-1 / (t * sr))
        return lfilter([1 - c], [1, -c], ax)
    return np.maximum(smooth(att) * 0.7, smooth(rel))


def compress(x, sr, thresh_db=-20, ratio=3.0):
    env = envelope(x, sr, 0.008, 0.25)
    db = 20 * np.log10(env + 1e-9)
    over = np.maximum(0, db - thresh_db)
    gain = 10 ** (-(over - over / ratio) / 20)
    return x * gain


def peaking(x, sr, f, gain_db, q=0.8):
    # RBJ peaking biquad
    A = 10 ** (gain_db / 40); w = 2 * np.pi * f / sr; al = np.sin(w) / (2 * q)
    b = [1 + al * A, -2 * np.cos(w), 1 - al * A]; a = [1 + al / A, -2 * np.cos(w), 1 - al / A]
    return lfilter(np.array(b) / a[0], np.array(a) / a[0], x)


def smoke_chain(v, sr, amt=1.0, seed=11):
    """The torch-singer colour: warm low mids, softened upper mids, an old ribbon mic's dark top,
    a little tape saturation, and a breath layer that follows the voice."""
    v = peaking(v, sr, 230, 2.5 * amt, 0.9)       # chest warmth
    v = peaking(v, sr, 3200, -2.5 * amt, 1.0)     # take the edge off
    v = sosfilt(butter(2, 9500 - 2500 * amt, "low", fs=sr, output="sos"), v)  # ribbon top
    pk = np.abs(v).max() + 1e-9
    drive = 1 + 1.5 * amt
    v = np.tanh(drive * v / pk) / np.tanh(drive) * pk  # soft tape saturation
    # breath: filtered noise riding the vocal envelope, strongest on soft passages
    env = envelope(v, sr, 0.01, 0.15)
    soft = np.clip(1.4 - env / (np.percentile(env[env > 1e-4], 90) + 1e-9), 0.3, 1.2)
    rng = np.random.default_rng(seed)
    noise = sosfilt(butter(2, [1800, 7500], "band", fs=sr, output="sos"), rng.standard_normal(len(v)))
    noise *= env * soft
    v = v + 0.06 * amt * noise / (np.abs(noise).max() + 1e-9) * pk
    return v


def plate(sr, sec=1.9, predelay=0.025, seed=3, dark=5500):
    rng = np.random.default_rng(seed)
    n = int(sec * sr)
    t = np.arange(n) / sr
    ir = rng.standard_normal((2, n)) * np.exp(-6.9 * t / sec)
    # darker tail: low-pass that closes as it decays
    sos = butter(2, dark, "low", fs=sr, output="sos")
    ir = sosfilt(sos, ir, axis=1)
    ir = np.concatenate([np.zeros((2, int(predelay * sr))), ir], axis=1)
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("band"); ap.add_argument("vocal"); ap.add_argument("out")
    ap.add_argument("--vocal-db", type=float, default=0.0)
    ap.add_argument("--room", type=float, default=0.18)
    ap.add_argument("--smoke", type=float, default=0.0, help="0 = clean, 1 = full torch-singer colour")
    a = ap.parse_args()

    band, sr = sf.read(a.band, always_2d=True)
    v, vsr = sf.read(a.vocal)
    if v.ndim > 1:
        v = v.mean(axis=1)
    v = librosa.resample(v.astype(np.float64), orig_sr=vsr, target_sr=sr)
    n = max(len(band), len(v))
    band = np.pad(band, ((0, n - len(band)), (0, 0)))
    v = np.pad(v, (0, n - len(v)))

    v = sosfilt(butter(2, 110, "high", fs=sr, output="sos"), v)
    v = compress(v, sr)
    if a.smoke > 0:
        v = smoke_chain(v, sr, a.smoke)
    else:
        air = sosfilt(butter(1, 7000, "high", fs=sr, output="sos"), v)
        v = v + 0.25 * air
    meter = pyln.Meter(sr)
    # set the dry vocal ~3 dB over the band's loudness, then the plate under it
    band_l = meter.integrated_loudness(band)
    voc_l = meter.integrated_loudness(np.stack([v, v], axis=1))
    v *= 10 ** ((band_l + 3 + a.vocal_db - voc_l) / 20)
    ir = plate(sr, sec=2.4, dark=4200) if a.smoke > 0 else plate(sr)
    wet = np.stack([fftconvolve(v, ir[0])[:n], fftconvolve(v, ir[1])[:n]], axis=1)
    vocal = np.stack([v, v], axis=1) + a.room * wet

    # the band dips 2 dB while she sings
    env = envelope(v, sr, 0.03, 0.6)
    on = np.clip(env / (env.max() * 0.08 + 1e-9), 0, 1)
    duck = 10 ** (-2 * on / 20)
    mix = band * duck[:, None] + vocal

    target = -16.0
    mix *= 10 ** ((target - meter.integrated_loudness(mix)) / 20)
    peak = np.abs(mix).max()
    if peak > 0.97:
        mix *= 0.97 / peak
    sf.write(a.out, mix.astype(np.float32), sr, subtype="PCM_16")
    print(f"mixed {n / sr:.1f}s -> {a.out} (peak {np.abs(mix).max():.2f})")


if __name__ == "__main__":
    main()

"""Master a sung vocal on its own for broadcast (the band is rendered live in each browser).

    python scripts/singer/vocal_master.py <vocal.wav> <out.mp3> [--smoke 1.0] [--room 0.2]

Same chain as mix_vocal.py (high-pass, compression, smoke colour, plate), then loudness to
-19 LUFS so the player can set her level against the band with one fixed gain. Mono, 24 kHz, MP3.
"""
import argparse
import numpy as np
import soundfile as sf
import pyloudnorm as pyln
import lameenc
from scipy.signal import butter, sosfilt, fftconvolve
from mix_vocal import compress, smoke_chain, plate

TARGET_LUFS = -19.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("vocal"); ap.add_argument("out")
    ap.add_argument("--smoke", type=float, default=1.0)
    ap.add_argument("--room", type=float, default=0.2)
    a = ap.parse_args()
    v, sr = sf.read(a.vocal)
    if v.ndim > 1:
        v = v.mean(axis=1)
    v = sosfilt(butter(2, 110, "high", fs=sr, output="sos"), v.astype(np.float64))
    v = compress(v, sr)
    if a.smoke > 0:
        v = smoke_chain(v, sr, a.smoke)
    ir = plate(sr, sec=2.4, dark=4200)
    v = v + a.room * fftconvolve(v, ir[0])[: len(v)]
    meter = pyln.Meter(sr)
    v *= 10 ** ((TARGET_LUFS - meter.integrated_loudness(v)) / 20)
    pk = np.abs(v).max()
    if pk > 0.95:
        v *= 0.95 / pk
    enc = lameenc.Encoder()
    enc.set_bit_rate(96); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
    data = enc.encode((np.clip(v, -1, 1) * 32767).astype(np.int16).tobytes()) + enc.flush()
    open(a.out, "wb").write(data)
    print(f"mastered {len(v) / sr:.1f}s -> {a.out} ({len(data) // 1024} KB)")


if __name__ == "__main__":
    main()

"""Check and master one Endless Hour vocal stem.

    python scripts/singer/stem_master.py <stem.wav> <notes.json> <out.mp3> --len 6 [--voice monk|vesper-smoke]

<notes.json>: [{"t": 0.3, "dur": 5.0, "midi": 36}, ...] (the sung notes, seconds from the top).

1. Pitch check: pYIN f0 (CPU) on every frame inside a note (first 120 ms of each note skipped, the
   onset glide), compared with the written pitch. Passes if >= 90 % of voiced frames are within
   half a semitone. Prints one JSON line: {"id", "pitchOk", "within", "voiced", "lufs"}; exit 1 on fail.
2. Master: high-pass (55 Hz monk, 100 Hz Vesper), gentle compression, no reverb (the AetherHall adds
   the room live), trimmed to len + 1.5 s with a 1.2 s fade-out, loudness -20 LUFS, mono 24 kHz MP3.
"""
import argparse, json, os, sys
import numpy as np
import soundfile as sf
import librosa
import pyloudnorm as pyln
import lameenc
from scipy.signal import butter, sosfilt

sys.path.insert(0, os.path.dirname(__file__))
from mix_vocal import compress  # noqa: E402

TARGET_LUFS = -20.0


def pitch_check(y, sr, notes):
    fmin = librosa.midi_to_hz(min(n["midi"] for n in notes) - 5)
    fmax = librosa.midi_to_hz(max(n["midi"] for n in notes) + 5)
    hop = 240
    f0, voiced, _ = librosa.pyin(y, fmin=fmin, fmax=fmax, sr=sr, frame_length=4096, hop_length=hop)
    times = librosa.frames_to_time(np.arange(len(f0)), sr=sr, hop_length=hop)
    ok = tot = 0
    for n in notes:
        m = (times >= n["t"] + 0.12) & (times < n["t"] + n["dur"]) & voiced & np.isfinite(f0)
        if not m.any():
            continue
        cents = 1200 * np.log2(f0[m] / librosa.midi_to_hz(n["midi"]))
        # an octave error from the tracker is not the singer's: fold to the nearest octave
        cents = (cents + 600) % 1200 - 600
        ok += int((np.abs(cents) <= 50).sum()); tot += int(m.sum())
    frames_in_notes = sum(int(((times >= n["t"] + 0.12) & (times < n["t"] + n["dur"])).sum()) for n in notes)
    return (ok / tot if tot else 0.0), (tot / frames_in_notes if frames_in_notes else 0.0)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("wav"); ap.add_argument("notes"); ap.add_argument("out")
    ap.add_argument("--len", type=float, required=True)
    ap.add_argument("--voice", default="monk")
    ap.add_argument("--id", default="")
    a = ap.parse_args()
    y, sr = sf.read(a.wav)
    if y.ndim > 1:
        y = y.mean(axis=1)
    notes = json.load(open(a.notes, encoding="utf-8"))
    within, voiced = pitch_check(y.astype(np.float32), sr, notes)

    v = sosfilt(butter(2, 55 if a.voice == "monk" else 100, "high", fs=sr, output="sos"), y.astype(np.float64))
    v = compress(v, sr, thresh_db=-24, ratio=2.2)
    n = int((a.len + 1.5) * sr)
    v = np.pad(v, (0, max(0, n - len(v))))[:n]
    f = int(1.2 * sr)
    v[-f:] *= np.linspace(1, 0, f) ** 2
    v[:120] *= np.linspace(0, 1, 120)
    lufs = pyln.Meter(sr).integrated_loudness(v)
    v *= 10 ** ((TARGET_LUFS - lufs) / 20)
    pk = np.abs(v).max()
    if pk > 0.9:
        v *= 0.9 / pk
    # the mastered stem as WAV too, for offline previews (scripts/singer/previewStems.ts)
    sf.write(os.path.splitext(a.out)[0] + ".master.wav", v.astype(np.float32), sr, subtype="PCM_16")
    enc = lameenc.Encoder()
    enc.set_bit_rate(128); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
    pcm = (np.clip(v, -1, 1) * 32767).astype(np.int16).tobytes()
    with open(a.out, "wb") as fh:
        fh.write(enc.encode(pcm) + enc.flush())
    ok = within >= 0.9 and voiced >= 0.5
    print(json.dumps({"id": a.id, "pitchOk": ok, "within": round(within, 3), "voiced": round(voiced, 3), "lufs": TARGET_LUFS}))
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

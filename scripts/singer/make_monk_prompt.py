"""Make the "monk" prompt voice for the Endless Hour stems from a voice Plajah already owns.

    python scripts/singer/make_monk_prompt.py <src_prompt_dir> <out_dir> [--semis -12]

SoulX-Singer copies the timbre of its prompt. Plajah has no male singing prompt of its own yet, so
this drops Vesper's smoke prompt (an original Suno take Plajah owns) by an octave with the
formants moving too: a larger, darker vocal tract that sings low C2–A#2 tones without strain. The
prompt metadata (note pitches + f0) moves with it. A real low male prompt can replace it later
(swap the folder; no code changes).
"""
import argparse, json, os
import numpy as np
import soundfile as sf
import librosa


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("src"); ap.add_argument("out")
    ap.add_argument("--semis", type=int, default=-12)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    y, sr = sf.read(os.path.join(a.src, "prompt.wav"))
    if y.ndim > 1:
        y = y.mean(axis=1)
    z = librosa.effects.pitch_shift(y.astype(np.float32), sr=sr, n_steps=a.semis, bins_per_octave=12, res_type="soxr_hq")
    z = z / (np.abs(z).max() + 1e-9) * 0.9
    sf.write(os.path.join(a.out, "prompt.wav"), z, sr)
    meta = json.load(open(os.path.join(a.src, "prompt.json"), encoding="utf-8"))
    ratio = 2 ** (a.semis / 12)
    for m in meta:
        m["note_pitch"] = " ".join(str(int(p) + a.semis) if int(p) > 0 else "0" for p in m["note_pitch"].split())
        if "f0" in m:
            m["f0"] = " ".join(f"{float(f) * ratio:.1f}" if float(f) > 0 else "0.0" for f in m["f0"].split())
    json.dump(meta, open(os.path.join(a.out, "prompt.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"monk prompt -> {a.out} ({a.semis:+d} semitones)")


if __name__ == "__main__":
    main()

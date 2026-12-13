"""Check SoulX renders against their score: share of voiced frames within 1/2 semitone of a scored note.

    python scripts/pulse/samples/check_pitch.py [--work D:/plajah-tmp/pulse-samples/work]

For each rendered phrase, every voiced pyin frame is compared with the nearest pitch the phrase
was scored on (octave errors of the tracker are folded). Prints per-phrase misses and the totals.
"""
import argparse, json, os
import numpy as np
import soundfile as sf
import librosa


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", default="D:/plajah-tmp/pulse-samples/work")
    a = ap.parse_args()
    jobs = {j["id"]: j for j in json.load(open(os.path.join(a.work, "jobs.json"), encoding="utf-8"))}
    ok_all = tot_all = 0
    bad = []
    for jid, j in jobs.items():
        if not os.path.exists(j["out"]):
            continue
        y, sr = sf.read(j["out"])
        notes = sorted({int(p) for p in j["segments"][0]["note_pitch"].split() if int(p) > 0})
        f0, vf, _ = librosa.pyin(y.astype(np.float32), fmin=70, fmax=1000, sr=sr)
        m = librosa.hz_to_midi(f0[~np.isnan(f0)])
        if not len(m):
            bad.append((jid, 0.0)); continue
        d = np.min(np.abs(m[:, None] - np.array(notes)[None, :]), axis=1)
        d = np.minimum(d, np.abs(d - 12))
        ok = int((d <= 0.5).sum())
        ok_all += ok; tot_all += len(m)
        share = ok / len(m)
        if share < 0.7:
            bad.append((jid, share))
    print(f"frames within 1/2 semitone: {ok_all / max(1, tot_all):.1%} over {len(jobs)} phrases")
    for jid, s in sorted(bad, key=lambda x: x[1]):
        print(f"  low: {jid} {s:.0%}")


if __name__ == "__main__":
    main()

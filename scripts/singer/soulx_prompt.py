"""Build a SoulX-Singer voice prompt from a sung clip whose word timings are known.

    python scripts/singer/soulx_prompt.py <vocals.wav> <words.json> <start_s> <end_s> <out_dir>

words.json: [{"word": "...", "start_s": 1.2, "end_s": 1.5}, ...] (Suno's lyric alignment gives
exactly this). Writes <out_dir>/prompt.wav (24 kHz mono) and <out_dir>/prompt.json (the model's
metadata: words, phonemes, one note per steady pitch inside each word, and the f0 track).

Needs SOULX_ROOT pointing at the SoulX-Singer checkout (for the RMVPE pitch tracker).
"""
import json, os, re, sys
import numpy as np
import soundfile as sf
import librosa

ROOT = os.environ.get("SOULX_ROOT", "D:/plajah-tmp/soulx/SoulX-Singer")
sys.path.insert(0, ROOT)
from g2p_en import G2p  # noqa: E402

SR, HOP = 24000, 480


def midi_of(f):
    return 69 + 12 * np.log2(f / 440.0)


def main(wav, words_path, t0, t1, out):
    os.makedirs(out, exist_ok=True)
    y, sr = sf.read(wav, always_2d=True)
    y = y.mean(axis=1)
    y = y[int(t0 * sr):int(t1 * sr)]
    y = librosa.resample(y, orig_sr=sr, target_sr=SR)
    y = y / (np.abs(y).max() + 1e-9) * 0.9
    pw = os.path.join(out, "prompt.wav")
    sf.write(pw, y, SR)

    from preprocess.tools.f0_extraction import F0Extractor
    fx = F0Extractor(os.path.join(ROOT, "pretrained_models/SoulX-Singer-Preprocess/rmvpe/rmvpe.pt"), device="cuda")
    f0 = np.asarray(fx.process(pw), dtype=np.float32)
    n_frames = int(np.ceil(len(y) / HOP))
    f0 = np.pad(f0, (0, max(0, n_frames - len(f0))))[:n_frames]

    # words inside the window; Suno splits some words ("lam","p","s") and carries newlines/commas
    raw = json.load(open(words_path, encoding="utf-8"))
    words = []
    for w in raw:
        txt = re.sub(r"[^A-Za-z']", "", w["word"])
        if not txt or w["end_s"] <= t0 or w["start_s"] >= t1:
            continue
        glued = w["word"][:1].isalpha() and words and abs((w["start_s"] - t0) - words[-1]["e"]) < 0.03
        if glued:
            words[-1]["w"] += txt
            words[-1]["e"] = w["end_s"] - t0
        else:
            words.append({"w": txt, "s": max(0.0, w["start_s"] - t0), "e": min(t1, w["end_s"]) - t0})
    # aligned word ends are short on held notes: extend each word while the voice keeps sounding
    voiced = f0 > 0
    for i, w in enumerate(words):
        limit = words[i + 1]["s"] if i + 1 < len(words) else (t1 - t0)
        k = int(w["e"] * SR / HOP)
        while k < len(voiced) and voiced[k] and (k + 1) * HOP / SR < limit:
            k += 1
        w["e"] = max(w["e"], k * HOP / SR)

    g2p = G2p()
    dur, text, phon, pitch, ntype = [], [], [], [], []
    cursor = 0.0

    def rest(until):
        nonlocal cursor
        if until - cursor > 0.02:
            dur.append(until - cursor); text.append("<SP>"); phon.append("<SP>"); pitch.append(0); ntype.append(1)
        cursor = max(cursor, until)

    for w in words:
        rest(w["s"])
        ph = "en_" + "-".join(p for p in g2p(w["w"].lower()) if p.strip() and p not in ("'",))
        a, b = int(w["s"] * SR / HOP), max(int(w["s"] * SR / HOP) + 1, int(w["e"] * SR / HOP))
        seg = f0[a:b]
        # split the word into notes where its pitch settles on a new semitone for 120 ms or more
        m = np.where(seg > 0, np.round(midi_of(np.maximum(seg, 1e-3))), 0)
        notes, start = [], 0
        for k in range(1, len(m) + 1):
            if k == len(m) or (m[k] != m[start] and m[k] > 0):
                if notes and (k - start) * HOP / SR < 0.12:
                    notes[-1][1] = k
                else:
                    notes.append([start, k])
                start = k
        if not notes:
            notes = [[0, len(m)]]
        for j, (s, e) in enumerate(notes):
            v = seg[s:e][seg[s:e] > 0]
            p = int(round(np.median(midi_of(v)))) if len(v) else (pitch[-1] if pitch and pitch[-1] else 60)
            end_t = w["s"] + e * HOP / SR if j < len(notes) - 1 else w["e"]
            dur.append(end_t - cursor); text.append(w["w"]); phon.append(ph); pitch.append(p); ntype.append(2 if j == 0 else 3)
            cursor = end_t
    rest(len(y) / SR)

    meta = [{
        "index": "prompt",
        "language": "English",
        "time": [0, int(round(len(y) / SR * 1000))],
        "duration": " ".join(f"{d:.3f}" for d in dur),
        "text": " ".join(text),
        "phoneme": " ".join(phon),
        "note_pitch": " ".join(map(str, pitch)),
        "note_type": " ".join(map(str, ntype)),
        "f0": " ".join(f"{x:.1f}" for x in f0),
    }]
    json.dump(meta, open(os.path.join(out, "prompt.json"), "w", encoding="utf-8"), indent=1)
    print(f"prompt {len(y)/SR:.2f}s, {len(words)} words, {sum(1 for t in ntype if t != 1)} notes")
    print(" ".join(f"{t}:{p}" for t, p in zip(text, pitch) if t != "<SP>"))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), sys.argv[5])

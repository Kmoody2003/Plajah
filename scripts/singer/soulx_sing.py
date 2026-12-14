"""Sing a score with SoulX-Singer in a prompt voice.

    python scripts/singer/soulx_sing.py <prompt_dir> <score.json> <out.wav> [--pitch-shift N]

<prompt_dir> holds prompt.wav + prompt.json (scripts/singer/soulx_prompt.py). <score.json> is the
list of segments services/singer/soulxScore.ts writes (no phonemes; English g2p happens here).
Loads the model once and renders segment by segment onto one 24 kHz track, so a whole song is one
short GPU job rather than a batch. Needs SOULX_ROOT (the SoulX-Singer checkout).
"""
import argparse, json, os, re, sys, time
import numpy as np
import soundfile as sf

ROOT = os.environ.get("SOULX_ROOT", "D:/plajah-tmp/soulx/SoulX-Singer")
sys.path.insert(0, ROOT)
os.chdir(ROOT)

import torch  # noqa: E402
from g2p_en import G2p  # noqa: E402
from soulxsinger.utils.file_utils import load_config  # noqa: E402
from soulxsinger.utils.data_processor import DataProcessor  # noqa: E402
from cli.inference import build_model  # noqa: E402


# Words the dictionary gets wrong for a singer. "bass" is the music, never the fish.
FIXED = {"bass": "B EY1 S", "bassline": "B EY1 S L AY2 N",
         # wordless backing syllables
         "ooh": "UW1", "ah": "AA1", "oh": "OW1", "yeah": "Y EH1", "mm": "M"}
# Heteronyms g2p can't tell apart even in context: decided by the word before.
CONTEXT = [
    ("live", {"i", "you", "we", "they", "to", "still", "who", "can", "will", "would"}, "L IH1 V"),
    ("wind", {"the", "a", "of", "on", "in", "cold", "north", "winter"}, "W IH1 N D"),
]


def _key(w):
    return re.sub(r"[^a-z']", "", w.lower())


def add_phonemes(seg, g2p, cache):
    """Phonemes per note token. The words are read as a sentence (so g2p's tagger can tell "close
    my eyes" from "close to me"), then the fixed and context table override the few it can't."""
    toks = seg["text"].split()
    types = seg.get("note_type", "").split() or ["2"] * len(toks)
    words = [(i, _key(w)) for i, (w, t) in enumerate(zip(toks, types)) if w != "<SP>" and t != "3"]
    sent = [w for _, w in words if w]
    groups, cur = [], []
    for p in g2p(" ".join(sent)):
        if p == " ":
            if cur: groups.append(cur); cur = []
        elif p.strip() and p not in ("'", ",", ".", "!", "?"):
            cur.append(p)
    if cur: groups.append(cur)
    by_word = {}
    if len(groups) == len(sent):
        for k, ((i, w), g) in enumerate(zip([x for x in words if x[1]], groups)):
            ph = "-".join(g)
            prev = sent[k - 1] if k > 0 else ""
            if w in FIXED: ph = FIXED[w].replace(" ", "-")
            for word, before, fixed in CONTEXT:
                if w == word and prev in before: ph = fixed.replace(" ", "-")
            by_word[i] = "en_" + ph
    out, last = [], None
    for i, (w, t) in enumerate(zip(toks, types)):
        if w == "<SP>":
            out.append("<SP>"); continue
        if t == "3" and last is not None:
            out.append(last); continue
        if i in by_word:
            last = by_word[i]
        else:
            key = _key(w)
            if key not in cache:
                cache[key] = "en_" + (FIXED[key].replace(" ", "-") if key in FIXED else "-".join(p for p in g2p(key) if p.strip() and p != "'"))
            last = cache[key]
        out.append(last)
    seg = dict(seg)
    seg["phoneme"] = " ".join(out)
    return seg


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("prompt_dir"); ap.add_argument("score"); ap.add_argument("out")
    ap.add_argument("--also", nargs="*", default=[], help="more score/out pairs sung with the same loaded model")
    ap.add_argument("--pitch-shift", type=int, default=0)
    ap.add_argument("--steps", type=int, default=0)
    a = ap.parse_args()
    pairs = [(a.score, a.out)] + list(zip(a.also[0::2], a.also[1::2]))

    cfg = load_config("soulxsinger/config/soulxsinger.yaml")
    steps = a.steps or cfg.infer.n_steps
    model = build_model("pretrained_models/SoulX-Singer/model.pt", cfg, device="cuda", use_fp16=True)
    dp = DataProcessor(hop_size=cfg.audio.hop_size, sample_rate=cfg.audio.sample_rate,
                       phoneset_path="soulxsinger/utils/phoneme/phone_set.json", device="cuda")
    prompt_meta = json.load(open(os.path.join(a.prompt_dir, "prompt.json"), encoding="utf-8"))[0]
    prompt = dp.process(prompt_meta, os.path.join(a.prompt_dir, "prompt.wav"))
    g2p, cache = G2p(), {}
    sr = cfg.audio.sample_rate

    for score, out in pairs:
        segs = [add_phonemes(s, g2p, cache) for s in json.load(open(score, encoding="utf-8"))]
        if not segs:
            continue
        track = np.zeros(int(segs[-1]["time"][1] / 1000 * sr) + sr, dtype=np.float32)
        t_start = time.time()
        for i, seg in enumerate(segs):
            s0 = int(seg["time"][0] / 1000 * sr)
            target = dp.process(seg, None)
            with torch.no_grad():
                wav = model.infer({"prompt": prompt, "target": target}, auto_shift=False, pitch_shift=a.pitch_shift,
                                  n_steps=steps, cfg=cfg.infer.cfg, control="score", use_fp16=True)
            wav = wav.squeeze().float().cpu().numpy()
            n = min(len(wav), len(track) - s0)
            # short fades so segment edges never click
            f = min(240, n // 4)
            wav[:f] *= np.linspace(0, 1, f); wav[n - f:n] *= np.linspace(1, 0, f)
            track[s0:s0 + n] += wav[:n]
            print(f"[{i + 1}/{len(segs)}] {seg['time'][0] / 1000:.1f}s  {seg['text'].replace('<SP>', '').strip()[:60]}", flush=True)
            torch.cuda.empty_cache()
        sf.write(out, track, sr)
        print(f"sang {len(track) / sr:.1f}s of track in {time.time() - t_start:.1f}s -> {out}")


if __name__ == "__main__":
    main()

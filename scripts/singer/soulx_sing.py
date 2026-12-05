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


def add_phonemes(seg, g2p, cache):
    out = []
    for w in seg["text"].split():
        if w == "<SP>":
            out.append("<SP>"); continue
        key = re.sub(r"[^a-z']", "", w.lower())
        if key not in cache:
            cache[key] = "en_" + "-".join(p for p in g2p(key) if p.strip() and p != "'")
        out.append(cache[key])
    seg = dict(seg)
    seg["phoneme"] = " ".join(out)
    return seg


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("prompt_dir"); ap.add_argument("score"); ap.add_argument("out")
    ap.add_argument("--pitch-shift", type=int, default=0)
    ap.add_argument("--steps", type=int, default=0)
    a = ap.parse_args()

    cfg = load_config("soulxsinger/config/soulxsinger.yaml")
    steps = a.steps or cfg.infer.n_steps
    model = build_model("pretrained_models/SoulX-Singer/model.pt", cfg, device="cuda", use_fp16=True)
    dp = DataProcessor(hop_size=cfg.audio.hop_size, sample_rate=cfg.audio.sample_rate,
                       phoneset_path="soulxsinger/utils/phoneme/phone_set.json", device="cuda")
    prompt_meta = json.load(open(os.path.join(a.prompt_dir, "prompt.json"), encoding="utf-8"))[0]
    prompt = dp.process(prompt_meta, os.path.join(a.prompt_dir, "prompt.wav"))

    g2p, cache = G2p(), {}
    segs = [add_phonemes(s, g2p, cache) for s in json.load(open(a.score, encoding="utf-8"))]
    sr = cfg.audio.sample_rate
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
    sf.write(a.out, track, sr)
    took = time.time() - t_start
    print(f"sang {len(track) / sr:.1f}s of track in {took:.1f}s -> {a.out}")


if __name__ == "__main__":
    main()

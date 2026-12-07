"""Sing the Endless Hour vocal stems with SoulX-Singer: one model load, one stem at a time.

    python scripts/singer/soulx_stems.py <jobs.json> [--max-temp 85] [--cool-to 76] [--cool-wait 600]

<jobs.json> (written by scripts/singer/renderStems.ts):
    [{"id": "om-c-6", "prompt_dir": "D:/.../voice-monk", "segments": [...], "out": "D:/.../om-c-6.wav"}, ...]

The RTX 4070 laptop runs hot, so this never batches: stems render strictly in order, and before
each one the GPU temperature is read. At or above --max-temp it waits (idle) for the card to cool
to --cool-to; if it hasn't within --cool-wait seconds it stops with exit code 3 and the stems
already written stay on disk (re-running skips them). Never uses auto_shift (it changes key).
"""
import argparse, json, os, re, subprocess, sys, time
import numpy as np
import soundfile as sf

ROOT = os.environ.get("SOULX_ROOT", "D:/plajah-tmp/soulx/SoulX-Singer")
sys.path.insert(0, ROOT)
os.chdir(ROOT)


def gpu_temp():
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=temperature.gpu", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=10).stdout
        return int(out.strip().splitlines()[0])
    except Exception:
        return -1


def wait_cool(max_temp, cool_to, cool_wait):
    t = gpu_temp()
    if t < max_temp:
        return t
    print(f"  GPU {t} C >= {max_temp} C: pausing until it is {cool_to} C", flush=True)
    t0 = time.time()
    while time.time() - t0 < cool_wait:
        time.sleep(15)
        t = gpu_temp()
        if t <= cool_to:
            print(f"  GPU cooled to {t} C", flush=True)
            return t
    print(f"  GPU still {t} C after {cool_wait}s: stopping", flush=True)
    sys.exit(3)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("jobs")
    ap.add_argument("--max-temp", type=int, default=85)
    ap.add_argument("--cool-to", type=int, default=76)
    ap.add_argument("--cool-wait", type=int, default=600)
    ap.add_argument("--steps", type=int, default=0)
    a = ap.parse_args()
    jobs = [j for j in json.load(open(a.jobs, encoding="utf-8")) if not os.path.exists(j["out"])]
    if not jobs:
        print("nothing to sing: every stem is already on disk"); return
    wait_cool(a.max_temp, a.cool_to, a.cool_wait)

    import torch  # noqa: E402
    from g2p_en import G2p  # noqa: E402
    from soulxsinger.utils.file_utils import load_config  # noqa: E402
    from soulxsinger.utils.data_processor import DataProcessor  # noqa: E402
    from cli.inference import build_model  # noqa: E402

    cfg = load_config("soulxsinger/config/soulxsinger.yaml")
    steps = a.steps or cfg.infer.n_steps
    model = build_model("pretrained_models/SoulX-Singer/model.pt", cfg, device="cuda", use_fp16=True)
    dp = DataProcessor(hop_size=cfg.audio.hop_size, sample_rate=cfg.audio.sample_rate,
                       phoneset_path="soulxsinger/utils/phoneme/phone_set.json", device="cuda")
    sr = cfg.audio.sample_rate
    g2p, cache, prompts = G2p(), {}, {}

    def phonemes(seg):
        out = []
        for w in seg["text"].split():
            if w == "<SP>":
                out.append("<SP>"); continue
            key = re.sub(r"[^a-z']", "", w.lower())
            if key not in cache:
                cache[key] = "en_" + "-".join(p for p in g2p(key) if p.strip() and p != "'")
            out.append(cache[key])
        return dict(seg, phoneme=" ".join(out))

    for k, job in enumerate(jobs):
        temp = wait_cool(a.max_temp, a.cool_to, a.cool_wait)
        pd = job["prompt_dir"]
        if pd not in prompts:
            meta = json.load(open(os.path.join(pd, "prompt.json"), encoding="utf-8"))[0]
            prompts[pd] = dp.process(meta, os.path.join(pd, "prompt.wav"))
        segs = [phonemes(s) for s in job["segments"]]
        track = np.zeros(int(segs[-1]["time"][1] / 1000 * sr) + sr, dtype=np.float32)
        t0 = time.time()
        for seg in segs:
            s0 = int(seg["time"][0] / 1000 * sr)
            target = dp.process(seg, None)
            with torch.no_grad():
                wav = model.infer({"prompt": prompts[pd], "target": target}, auto_shift=False, pitch_shift=0,
                                  n_steps=steps, cfg=cfg.infer.cfg, control="score", use_fp16=True)
            wav = wav.squeeze().float().cpu().numpy()
            n = min(len(wav), len(track) - s0)
            f = min(240, n // 4)
            wav[:f] *= np.linspace(0, 1, f); wav[n - f:n] *= np.linspace(1, 0, f)
            track[s0:s0 + n] += wav[:n]
            torch.cuda.empty_cache()
        os.makedirs(os.path.dirname(job["out"]), exist_ok=True)
        tmp = job["out"] + ".tmp.wav"
        sf.write(tmp, track, sr)
        os.replace(tmp, job["out"])
        print(f"[{k + 1}/{len(jobs)}] {job['id']}  {len(track) / sr:.1f}s in {time.time() - t0:.1f}s  (GPU {temp} C before)", flush=True)
    print("done")


if __name__ == "__main__":
    main()

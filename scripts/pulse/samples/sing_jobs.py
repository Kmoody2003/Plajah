"""Sing Pulse sample jobs with SoulX-Singer: one model load, one job at a time, never batched.

    python scripts/pulse/samples/sing_jobs.py <jobs.json> [--max-minutes 6] [--max-temp 84] [--cool-to 74]

Adapted from scripts/singer/soulx_stems.py (same GPU-temperature gate) plus: a phoneme override
for wordless syllables ("mm" hums), a wall-clock cap so one run stays a short GPU job, and a hard
stop on the first error (exit 4) instead of retrying. Jobs already on disk are skipped, so a later
run picks up where this one stopped. Never uses auto_shift (it changes key).
"""
import argparse, json, os, re, subprocess, sys, time
import numpy as np
import soundfile as sf

ROOT = os.environ.get("SOULX_ROOT", "D:/plajah-tmp/soulx/SoulX-Singer")
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ROOT)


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
    ap.add_argument("--max-temp", type=int, default=84)
    ap.add_argument("--cool-to", type=int, default=74)
    ap.add_argument("--cool-wait", type=int, default=600)
    ap.add_argument("--max-minutes", type=float, default=6.0)
    ap.add_argument("--steps", type=int, default=0)
    a = ap.parse_args()
    overrides = json.load(open(os.path.join(HERE, "phrases.json"), encoding="utf-8")).get("phonemeOverride", {})
    jobs = [j for j in json.load(open(a.jobs, encoding="utf-8")) if not os.path.exists(j["out"])]
    if not jobs:
        print("nothing to sing: every job is already on disk"); return
    os.chdir(ROOT)
    wait_cool(a.max_temp, a.cool_to, a.cool_wait)

    import torch  # noqa: E402
    from g2p_en import G2p  # noqa: E402
    from soulxsinger.utils.file_utils import load_config  # noqa: E402
    from soulxsinger.utils.data_processor import DataProcessor  # noqa: E402
    from cli.inference import build_model  # noqa: E402

    t_run = time.time()
    cfg = load_config("soulxsinger/config/soulxsinger.yaml")
    steps = a.steps or cfg.infer.n_steps
    model = build_model("pretrained_models/SoulX-Singer/model.pt", cfg, device="cuda", use_fp16=True)
    dp = DataProcessor(hop_size=cfg.audio.hop_size, sample_rate=cfg.audio.sample_rate,
                       phoneset_path="soulxsinger/utils/phoneme/phone_set.json", device="cuda")
    sr = cfg.audio.sample_rate
    g2p, cache, prompts = G2p(), {}, {}
    print(f"model loaded in {time.time() - t_run:.1f}s", flush=True)

    def phonemes(seg):
        out = []
        for w in seg["text"].split():
            if w == "<SP>":
                out.append("<SP>"); continue
            key = re.sub(r"[^a-z']", "", w.lower())
            if key not in cache:
                cache[key] = overrides.get(key) or ("en_" + "-".join(p for p in g2p(key) if p.strip() and p != "'"))
            out.append(cache[key])
        return dict(seg, phoneme=" ".join(out))

    done = 0
    for k, job in enumerate(jobs):
        if (time.time() - t_run) / 60 > a.max_minutes:
            print(f"time cap {a.max_minutes} min reached after {done} jobs: stopping cleanly", flush=True)
            break
        temp = wait_cool(a.max_temp, a.cool_to, a.cool_wait)
        try:
            pd = job["prompt_dir"]
            if pd not in prompts:
                meta = json.load(open(os.path.join(pd, "prompt.json"), encoding="utf-8"))[0]
                prompts[pd] = dp.process(meta, os.path.join(pd, "prompt.wav"))
            segs = [phonemes(s) for s in job["segments"]]
            track = np.zeros(int(segs[-1]["time"][1] / 1000 * sr) + sr // 2, dtype=np.float32)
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
        except Exception as e:  # stop the GPU work, never loop
            print(f"FAILED on {job['id']}: {e!r}: stopping", flush=True)
            sys.exit(4)
        os.makedirs(os.path.dirname(job["out"]), exist_ok=True)
        tmp = job["out"] + ".tmp.wav"
        sf.write(tmp, track, sr)
        os.replace(tmp, job["out"])
        done += 1
        print(f"[{k + 1}/{len(jobs)}] {job['id']}  {len(track) / sr:.1f}s in {time.time() - t0:.1f}s  (GPU {temp} C)", flush=True)
    print(f"sang {done} jobs in {(time.time() - t_run) / 60:.2f} min")


if __name__ == "__main__":
    main()

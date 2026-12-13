"""Pack many short phrase jobs into ~11 s SoulX segments, and unpack the renders afterwards.

    python scripts/pulse/samples/pack_jobs.py pack   <work_dir> [--max-sec 11]
    python scripts/pulse/samples/pack_jobs.py unpack <work_dir>

Why: every SoulX inference also re-processes the ~12 s voice prompt, so a 2 s phrase costs about
the same GPU time as a 10 s one (~13 s each on the RTX 4070 laptop). Packing phrases of the same
voice into one segment, separated by an extra 0.5 s rest, cuts the GPU time ~4x. Each phrase keeps
its own 0.25 s pads, so unpack cuts back exactly the window a single-phrase render would have had
and writes <work>/wav/<id>.wav for finish_soulx.py. Phrases already in wav/ are not packed again.
"""
import argparse, json, os
import numpy as np
import soundfile as sf

GAP = 0.5


def seg_len(seg):
    return sum(float(d) for d in seg["duration"].split())


def pack(work, max_sec):
    jobs = json.load(open(os.path.join(work, "jobs.json"), encoding="utf-8"))
    todo = [j for j in jobs if not os.path.exists(j["out"])]
    packs, pmap = [], {}
    by_voice = {}
    for j in todo:
        by_voice.setdefault(j["prompt_dir"], []).append(j)
    for pd, js in by_voice.items():
        cur, t = [], 0.0
        groups = []
        for j in js:
            L = seg_len(j["segments"][0])
            if cur and t + GAP + L > max_sec:
                groups.append(cur); cur, t = [], 0.0
            cur.append(j); t += (GAP if len(cur) > 1 else 0) + L
        if cur:
            groups.append(cur)
        for g in groups:
            pid = f"pack-{len(packs):03d}"
            dur, text, pitch, ntype, t = [], [], [], [], 0.0
            for k, j in enumerate(g):
                s = j["segments"][0]
                if k:
                    dur.append(f"{GAP:.3f}"); text.append("<SP>"); pitch.append("0"); ntype.append("1"); t += GAP
                L = seg_len(s)
                pmap[j["id"]] = {"pack": pid, "start": t, "end": t + L, "out": j["out"]}
                dur += s["duration"].split(); text += s["text"].split()
                pitch += s["note_pitch"].split(); ntype += s["note_type"].split()
                t += L
            seg = {"index": f"vocal_0_{round(t * 1000)}", "language": "English", "time": [0, round(t * 1000)],
                   "duration": " ".join(dur), "text": " ".join(text), "note_pitch": " ".join(pitch),
                   "note_type": " ".join(ntype)}
            packs.append({"id": pid, "prompt_dir": pd, "segments": [seg],
                          "out": os.path.join(work, "packs", pid + ".wav").replace("\\", "/")})
    os.makedirs(os.path.join(work, "packs"), exist_ok=True)
    json.dump(packs, open(os.path.join(work, "packs.json"), "w", encoding="utf-8"), indent=1)
    json.dump(pmap, open(os.path.join(work, "packmap.json"), "w", encoding="utf-8"), indent=1)
    total = sum(p["segments"][0]["time"][1] for p in packs) / 1000
    print(f"{len(todo)} phrases -> {len(packs)} packs, {total:.0f}s of score")


def unpack(work):
    pmap = json.load(open(os.path.join(work, "packmap.json"), encoding="utf-8"))
    n = 0
    for jid, m in pmap.items():
        src = os.path.join(work, "packs", m["pack"] + ".wav")
        if os.path.exists(m["out"]) or not os.path.exists(src):
            continue
        y, sr = sf.read(src)
        a, b = int(m["start"] * sr), min(len(y), int(m["end"] * sr))
        sf.write(m["out"], y[a:b].astype(np.float32), sr)
        n += 1
    print(f"unpacked {n} phrases")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["pack", "unpack"]); ap.add_argument("work")
    ap.add_argument("--max-sec", type=float, default=11.0)
    a = ap.parse_args()
    pack(a.work, a.max_sec) if a.cmd == "pack" else unpack(a.work)


if __name__ == "__main__":
    main()

"""Finish the SoulX-Singer renders (Vesper Hale) into the v1 library (CPU only).

    python scripts/pulse/samples/finish_soulx.py [--work D:/plajah-tmp/pulse-samples/work] [--out D:/plajah-tmp/pulse-samples/v1]

Reads <work>/meta.json (build_jobs.py) and every wav sing_jobs.py has written so far; skips jobs
not yet sung. Dry-ish chain (high-pass, gentle 2:1, light de-ess, a little air; no reverb), trim to
<= 5 ms pre-roll, tempo-locked hooks cut to exactly their bar length, peak -1 dBFS, Ogg Opus.
Writes <out>/parts/soulx.json and re-merges <out>/manifest.json.
"""
import argparse, json, os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import samplelib as L  # noqa: E402
from chop_magnific import merge_manifest  # noqa: E402

LICENSE = ("Plajah-owned: SoulX-Singer (Apache-2.0 code + weights) singing Plajah's original phrases in the "
           "Vesper Hale voice (prompt clips from Plajah's own original Suno takes).")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", default="D:/plajah-tmp/pulse-samples/work")
    ap.add_argument("--out", default="D:/plajah-tmp/pulse-samples/v1")
    a = ap.parse_args()
    meta = json.load(open(os.path.join(a.work, "meta.json"), encoding="utf-8"))
    os.makedirs(os.path.join(a.out, "vox"), exist_ok=True)
    os.makedirs(os.path.join(a.out, "parts"), exist_ok=True)
    entries, missing = [], 0
    for m in meta:
        if not os.path.exists(m["wav"]):
            missing += 1; continue
        y = L.load(m["wav"], mono=True)
        y = L.vocal_polish(y, hpf=100 if m["voice_id"] == "day" else 90, air=0.12)
        fixed = m["beats"] * 60 / m["bpm"] if m.get("bpm") and m.get("beats") else None
        seg, onset = L.trim(y, onset_db=-40, end_db=-55, fade_out=0.03, fixed_len=fixed)
        seg = L.normalise(seg)
        cid = "female-" + m["id"]
        rel = f"vox/{cid}.ogg"
        L.write_opus(os.path.join(a.out, rel), seg)
        tone = f" chord tone {m['tone']} of the tonic;" if m.get("tone") else ""
        entries.append({
            "id": cid, "file": rel, "kind": m["kind"], "voice": "female", "lyric": m["lyric"],
            "keyPc": m["keyPc"], "mode": m["mode"], "rootMidi": m["rootMidi"], "bpm": m.get("bpm"),
            "beats": m.get("beats"), "lengthSec": round(seg.shape[1] / L.SR, 3), "onsetSec": round(onset, 4),
            "source": m["source"], "license": LICENSE,
            "notes": f"Vesper Hale ({m['voice_id']}); phrase {m['phrase']};{tone} pentatonic degrees from "
                     f"scripts/pulse/samples/phrases.json; dry, mono" + ("; beat 1 = onset" if fixed else "; free time"),
        })
    json.dump(entries, open(os.path.join(a.out, "parts", "soulx.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"finished {len(entries)} SoulX phrases ({missing} not sung yet)")
    merge_manifest(a.out)


if __name__ == "__main__":
    main()

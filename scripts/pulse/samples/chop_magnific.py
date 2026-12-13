"""Chop and finish the Magnific downloads into the v1 library (CPU only).

    python scripts/pulse/samples/chop_magnific.py [--raw D:/plajah-tmp/pulse-samples/raw] [--out D:/plajah-tmp/pulse-samples/v1]

Vocal takes are split at silences into phrases (magnific_takes.json says how), pitch-tracked
(pyin) for each phrase's first held note, and given the take's key (Krumhansl-Schmuckler over the
whole take). FX are trimmed and normalised as they are. Writes <out>/parts/magnific.json, then
merges every part into <out>/manifest.json.
"""
import argparse, json, os, sys
import numpy as np
import librosa

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import samplelib as L  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))


def regions(y, db_thr, gap, min_len=0.2):
    hop = 480
    mono = y.mean(axis=0)
    rms = librosa.feature.rms(y=mono, frame_length=1920, hop_length=hop)[0]
    db = 20 * np.log10(rms / (rms.max() + 1e-12) + 1e-12)
    on = db > db_thr
    out, start, last = [], None, None
    for i, v in enumerate(on):
        t = i * hop / L.SR
        if v:
            if start is None:
                start = t
            last = t
        elif start is not None and t - last >= gap:
            if last - start >= min_len:
                out.append((start, last + hop / L.SR))
            start = None
    if start is not None and last - start >= min_len:
        out.append((start, last + hop / L.SR))
    return out


def merge_manifest(out_dir):
    parts_dir = os.path.join(out_dir, "parts")
    entries = []
    for fn in sorted(os.listdir(parts_dir)):
        if fn.endswith(".json"):
            entries += json.load(open(os.path.join(parts_dir, fn), encoding="utf-8"))
    entries.sort(key=lambda e: e["file"])
    json.dump(entries, open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    print(f"manifest: {len(entries)} entries -> {os.path.join(out_dir, 'manifest.json')}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default="D:/plajah-tmp/pulse-samples/raw")
    ap.add_argument("--out", default="D:/plajah-tmp/pulse-samples/v1")
    ap.add_argument("--takes", default="magnific_takes.json")
    ap.add_argument("--part", default="magnific")
    a = ap.parse_args()
    cfg = json.load(open(os.path.join(HERE, a.takes), encoding="utf-8"))
    lic = cfg["license"]
    os.makedirs(os.path.join(a.out, "vox"), exist_ok=True)
    os.makedirs(os.path.join(a.out, "fx"), exist_ok=True)
    os.makedirs(os.path.join(a.out, "parts"), exist_ok=True)
    entries = []

    for take in cfg["vocals"]:
        y = L.load(os.path.join(a.raw, take["file"]), mono=True)
        regs = regions(y, take["split"]["db"], take["split"]["gap"], take["split"].get("minLen", 0.2))
        regs = [r for k, r in enumerate(regs) if k not in set(take.get("skip", []))]  # non-vocal hits (kick/bass)
        lyr = take["lyrics"]
        if len(regs) != len(lyr):
            print(f"  note: {take['file']} has {len(regs)} phrases for {len(lyr)} prompted lyrics; lyrics left null")
        chops, all_midi = [], []
        for i, (t0, t1) in enumerate(regs):
            s0 = max(0, int((t0 - 0.05) * L.SR)); s1 = min(y.shape[1], int((t1 + 0.15) * L.SR))
            seg = L.vocal_polish(y[:, s0:s1], hpf=80, air=0.06)
            seg, onset = L.trim(seg, onset_db=-40, end_db=-55, fade_out=0.03)
            seg = L.normalise(seg)
            root = None
            if not take.get("unpitched"):
                f0, vf = L.pitch_track(seg, 60, 700)
                good = f0[~np.isnan(f0)]
                all_midi += list(np.round(librosa.hz_to_midi(good)).astype(int))
                root = L.first_stable_midi(f0)
            chops.append((i, seg, onset, root))
        pc, mode, score = L.estimate_key(all_midi) if not take.get("unpitched") else (None, None, 0)
        for i, seg, onset, root in chops:
            cid = f"{take['prefix']}-{i + 1:02d}"
            rel = f"vox/{cid}.ogg"
            L.write_opus(os.path.join(a.out, rel), seg)
            lyric = lyr[i] if len(regs) == len(lyr) else None
            kind = take["kinds"][i] if take.get("kinds") and len(take["kinds"]) == len(regs) else take["kind"]
            entries.append({
                "id": cid, "file": rel, "kind": kind, "voice": take.get("voice", "male"), "lyric": lyric,
                "keyPc": pc, "mode": mode, "rootMidi": root, "bpm": None, "beats": None,
                "lengthSec": round(seg.shape[1] / L.SR, 3), "onsetSec": round(onset, 4),
                "source": take["source"], "license": lic,
                "notes": (f"Magnific creation {take['creation']}; take key estimated {L.NAMES[pc]} {mode} (KS r={score:.2f}); "
                          if pc is not None else f"Magnific creation {take['creation']}; {take.get('unpitchedNote', 'shouted/unpitched')}; ")
                         + take.get("lyricNote", "lyric = prompted word in prompt order (not transcribed)") + "; free time; dry, mono",
            })
        print(f"{take['file']}: {len(chops)} phrases, key {L.NAMES[pc] + ' ' + mode if pc is not None else '-'}")

    for fxrow in cfg["fx"]:
        name, kind, creation, note = fxrow[:4]
        bars = None
        if len(fxrow) > 4 and fxrow[4]:
            bars = fxrow[4]
        y = L.load(os.path.join(a.raw, name + ".mp3"))
        tail_peak = kind in ("riser", "reverse")
        seg, onset = L.trim(y, onset_db=-50 if tail_peak else -40, end_db=-60, keep_end=tail_peak, fade_out=0.05)
        bpm = beats = None
        if bars:
            # tonal riser: time-stretch so the peak lands exactly on the bar line at 124 BPM
            beats = bars * 4; bpm = 124
            target = beats * 60 / bpm
            seg = np.array([librosa.effects.time_stretch(ch.astype(np.float32), rate=seg.shape[1] / L.SR / target) for ch in seg])
            n = int(round(target * L.SR)); seg = seg[:, :n] if seg.shape[1] >= n else np.pad(seg, ((0, 0), (0, n - seg.shape[1])))
            f = int(0.004 * L.SR); seg[:, -f:] *= np.linspace(1, 0, f)
        seg = L.normalise(seg)
        rel = f"fx/{name}.ogg"
        L.write_opus(os.path.join(a.out, rel), seg)
        entries.append({
            "id": name, "file": rel, "kind": kind, "voice": None, "lyric": None, "keyPc": None, "mode": None,
            "rootMidi": None, "bpm": bpm, "beats": beats, "lengthSec": round(seg.shape[1] / L.SR, 3),
            "onsetSec": round(onset, 4), "source": "magnific-elevenlabs-sfx", "license": lic,
            "notes": f"{note}; Magnific creation {creation}; " + (f"time-stretched to {bars} bars at 124 BPM, peak on the next downbeat" if bars else "free time") + ", stereo",
        })
    print(f"fx: {len(cfg['fx'])} files")
    json.dump(entries, open(os.path.join(a.out, "parts", a.part + ".json"), "w", encoding="utf-8"), indent=1, ensure_ascii=False)
    merge_manifest(a.out)


if __name__ == "__main__":
    main()

"""Turn scripts/pulse/samples/phrases.json into SoulX-Singer jobs (no GPU here).

    python scripts/pulse/samples/build_jobs.py <out_dir> [--only ids,comma] [--tonics C,Eb,F#,A]

Writes <out_dir>/jobs.json (read by sing_jobs.py) and <out_dir>/meta.json (one entry per job with
key, mode, root, bpm, beats for the manifest). Every phrase is one short segment, so one model load
sings them all. Pentatonic degrees become MIDI on the minor or major pentatonic of each tonic; the
octave is picked so the phrase sits around the voice's centre.
"""
import argparse, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
PAD = 0.25  # seconds of silence before and after each phrase


def deg_to_semi(d, scale):
    octave, idx = divmod(d, 5)
    return octave * 12 + scale[idx]


def pick_root(tonic_pc, rel, centre):
    mid = (min(rel) + max(rel)) / 2
    best = None
    for k in range(2, 7):
        root = tonic_pc + 12 * k
        score = abs(root + mid - centre)
        if best is None or score < best[0] - 1e-9 or (abs(score - best[0]) < 1e-9 and root > best[1]):
            best = (score, root)
    return best[1]


def segment(notes, word_pitch_len, overrides):
    """notes: list of (word, midi or None for rest, seconds, onset bool)."""
    dur, text, pitch, ntype = [PAD], ["<SP>"], [0], [1]
    t = PAD
    for word, midi, sec, onset in notes:
        dur.append(sec); t += sec
        if midi is None:
            text.append("<SP>"); pitch.append(0); ntype.append(1)
        else:
            text.append(word); pitch.append(midi); ntype.append(2 if onset else 3)
    dur.append(PAD); text.append("<SP>"); pitch.append(0); ntype.append(1)
    t += PAD
    seg = {
        "index": "vocal_0_%d" % round(t * 1000), "language": "English", "time": [0, round(t * 1000)],
        "duration": " ".join(f"{d:.3f}" for d in dur), "text": " ".join(text),
        "note_pitch": " ".join(str(p) for p in pitch), "note_type": " ".join(str(x) for x in ntype),
    }
    return seg


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out_dir")
    ap.add_argument("--only", default="")
    ap.add_argument("--tonics", default="C,Eb,F#,A")
    ap.add_argument("--voices", default="smoke,day")
    a = ap.parse_args()
    cfg = json.load(open(os.path.join(HERE, "phrases.json"), encoding="utf-8"))
    only = set(x for x in a.only.split(",") if x)
    tonics = a.tonics.split(",")
    voices_ok = set(a.voices.split(","))
    wav_dir = os.path.join(a.out_dir, "wav")
    jobs, meta = [], []

    def add(job_id, voice, notes, info):
        v = cfg["voices"][voice]
        jobs.append({"id": job_id, "prompt_dir": v["promptDir"], "segments": [segment(notes, None, None)],
                     "out": os.path.join(wav_dir, job_id + ".wav").replace("\\", "/")})
        meta.append(dict(info, id=job_id, voice_id=voice, source=v["source"], wav=jobs[-1]["out"], padSec=PAD))

    for st in cfg["stacks"]:
        if only and st["id"] not in only:
            continue
        if st["voice"] not in voices_ok:
            continue
        centre = cfg["voices"][st["voice"]]["centre"]
        for tn in tonics:
            pc = cfg["tonics"][tn]
            root = pick_root(pc, [0, 7], centre)
            for tone, (semi, mode) in st["tones"].items():
                jid = f"{st['voice']}-{st['id']}-{tone}-{tn.replace('#', 's')}"
                add(jid, st["voice"], [(st["word"], root + semi, st["sec"], True)],
                    {"phrase": st["id"], "kind": st["kind"], "lyric": st["word"], "keyPc": pc, "mode": mode,
                     "rootMidi": root + semi, "tone": tone, "bpm": None, "beats": None})

    for ph in cfg["phrases"]:
        if only and ph["id"] not in only:
            continue
        voices = ["smoke", "day"] if ph["voice"] == "both" else [ph["voice"]]
        bpm = ph.get("bpm")
        for voice in voices:
            if voice not in voices_ok:
                continue
            centre = cfg["voices"][voice]["centre"]
            for mode in ph["modes"]:
                scale = cfg["pentatonic"]["minor" if mode == "neutral" else mode]
                rel = [deg_to_semi(n[1], scale) for n in ph["notes"] if n[0] != ""]
                for tn in tonics:
                    pc = cfg["tonics"][tn]
                    root = pick_root(pc, rel, centre)
                    notes = []
                    for w, d, ln in ph["notes"]:
                        sec = ln * 60 / bpm if bpm else ln
                        if w == "":
                            notes.append(("", None, sec, False))
                        elif w == "-":
                            prev = next(x for x in reversed(notes) if x[1] is not None)
                            notes.append((prev[0], root + deg_to_semi(d, scale), sec, False))
                        else:
                            notes.append((w, root + deg_to_semi(d, scale), sec, True))
                    # trailing rests are only for timing; keep the length via beats, not silence
                    while notes and notes[-1][1] is None:
                        notes.pop()
                    jid = f"{voice}-{ph['id']}-{mode}-{tn.replace('#', 's')}"
                    first = next(x[1] for x in notes if x[1] is not None)
                    add(jid, voice, notes,
                        {"phrase": ph["id"], "kind": ph["kind"], "lyric": ph["lyric"], "keyPc": pc, "mode": mode,
                         "rootMidi": first, "tonicMidi": root, "bpm": bpm, "beats": ph.get("beats")})

    os.makedirs(wav_dir, exist_ok=True)
    json.dump(jobs, open(os.path.join(a.out_dir, "jobs.json"), "w", encoding="utf-8"), indent=1)
    json.dump(meta, open(os.path.join(a.out_dir, "meta.json"), "w", encoding="utf-8"), indent=1)
    total = sum(j["segments"][0]["time"][1] for j in jobs) / 1000
    print(f"{len(jobs)} jobs, {total:.0f}s of score -> {a.out_dir}")


if __name__ == "__main__":
    main()

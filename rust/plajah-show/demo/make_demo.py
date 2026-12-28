"""Writes a small set to play with: two songs, made from scratch, with stems, spoken section names and MIDI parts.
   python make_demo.py <folder> [windows output name]   (stems need numpy; the voice is Windows' own)"""
import json, os, subprocess, sys, wave
import numpy as np
R = 48000; out = os.path.abspath(sys.argv[1]); dev = sys.argv[2] if len(sys.argv) > 2 else ""
os.makedirs(os.path.join(out, "audio"), exist_ok=True); rng = np.random.default_rng(7)

def save(name, x):
    x = np.asarray(x); x = np.stack([x, x], 1) if x.ndim == 1 else x
    with wave.open(os.path.join(out, "audio", name), "wb") as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(R); w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())
    return "audio/" + name
hz = lambda k: 440 * 2 ** ((k - 69) / 12)
def env(n, a, d, s=0.0, r=0.05):
    t = np.arange(n) / R; e = np.minimum(1, t / a) * (s + (1 - s) * np.exp(-t / d)); k = min(n, int(r * R)); e[-k:] *= np.linspace(1, 0, k); return e
def add(buf, at, x):
    i = int(round(at * R)); n = min(len(x), len(buf) - i)
    if n > 0: buf[i:i + n] += x[:n]
def kick(): t = np.arange(int(.35 * R)) / R; return np.sin(2 * np.pi * (48 * t + 12 * (1 - np.exp(-t / .03)) / 1)) * np.exp(-t / .11)
def snare(): t = np.arange(int(.25 * R)) / R; return .55 * rng.normal(size=t.size) * np.exp(-t / .06) + .5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t / .05)
def hat(): t = np.arange(int(.06 * R)) / R; x = np.diff(rng.normal(size=t.size), prepend=0); return .3 * x * np.exp(-t / .015)
def bass(k, d): n = int(d * R); t = np.arange(n) / R; f = hz(k); return sum(np.sin(2 * np.pi * f * h * t) / h ** 1.6 for h in range(1, 7)) * env(n, .005, .5, .45, .03)
def keys(k, d): n = int(d * R); t = np.arange(n) / R; f = hz(k); return (np.sin(2 * np.pi * f * t + 1.3 * np.exp(-t / .4) * np.sin(2 * np.pi * f * t)) + .15 * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t / .1)) * env(n, .004, 1.4, .15, .12)
def pad(k, d): n = int(d * R); t = np.arange(n) / R; f = hz(k); return sum(np.sin(2 * np.pi * f * h * (1 + c) * t) / h ** 2 for h in (1, 2, 3) for c in (-.002, .002)) * env(n, .5, 9, .9, .5)

CH = {"Em": (40, 55, 59, 64), "C": (36, 55, 60, 64), "G": (43, 55, 59, 62), "D": (38, 57, 62, 66), "Am": (45, 57, 60, 64), "Bm": (47, 54, 59, 62)}
def song(slug, title, bpm, form, tempo=None, patches=None, segue=False):
    bars = [(s, c, i, len(prog)) for s, prog, _ in form for i, c in enumerate(prog)]
    pts = [(0.0, bpm)] + (tempo or [])
    def sec(b):  # steps only
        t = 0
        for i, (at, q) in enumerate(pts):
            end = pts[i + 1][0] if i + 1 < len(pts) else 1e9
            if b <= at: break
            t += (min(b, end) - at) * 60 / q
        return t
    n = int((sec(len(bars) * 4) + 3) * R); st = {k: np.zeros(n) for k in ("drums", "bass", "keys", "pad")}; notes = []
    for b, (name, chord, i, size) in enumerate(bars):
        big = "Chorus" in name; low, *up = CH[chord]; at = lambda x: sec(b * 4 + x); bar = at(4) - at(0)
        if name not in ("Intro", "Bridge"):
            for x in (0, 2.5) if not big else (0, 1.5, 2.5): add(st["drums"], at(x), .8 * kick())
            for x in (1, 3): add(st["drums"], at(x), .6 * snare())
            for x in np.arange(0, 4, .5): add(st["drums"], at(x), (.5 if x % 1 else .8) * hat())
        if i == size - 1:
            for k, x in enumerate((3, 3.25, 3.5, 3.75)): add(st["drums"], at(x), (.3 + .12 * k) * snare())
        if name != "Intro":
            for x, d, k in ((0, 1.4, low), (1.5, .45, low), (2.5, .9, low + (12 if big else 7)), (3.5, .45, low)): add(st["bass"], at(x), .3 * bass(k, (at(x + d) - at(x))))
        for x in ((0, 1.5, 3) if big else (0, 2)):
            for k in up: add(st["keys"], at(x) + rng.uniform(0, .008), .13 * keys(k, at(x + 1.4) - at(x)))
        for k in up: add(st["pad"], at(0), (.07 if big else .045) * pad(k + 12 * big, bar + .4))
        notes += [{"beat": b * 4 + x, "len": .45, "key": k + 12, "vel": 70 + 25 * big} for x, k in zip((0, .5, 1, 1.5, 2, 2.5, 3, 3.5), (up * 3)[:8])]
    names = [f[0] for f in form]
    return dict(slug=slug, json={"title": title, "bpm": bpm, "tempoMap": [{"beat": b, "bpm": q} for b, q in (tempo or [])], "countInBars": 1, "segue": segue,
        "sections": [dict(name=s, bars=len(p), patches=[{"port": "Komplete", "channel": 1, "program": q}] if q else []) for s, p, q in form],
        "stems": [dict(name=k.capitalize(), file=save(f"{slug}-{k}.wav", v * .5), bus="tracks") for k, v in st.items()],
        "cues": {s: f"audio/cue-{s.lower().replace(' ', '-')}.wav" for s in names}, "notes": [{"port": "Komplete", "channel": 1, "notes": notes}]})

A, B, C = ["Em", "C", "G", "D"], ["C", "G", "D", "Em"], ["Am", "C", "D", "D"]
set_ = [song("first-light", "First Light", 96, [("Intro", A, 5), ("Verse", A * 2, None), ("Chorus", B * 2, 12), ("Verse 2", A * 2, 5), ("Bridge", C, 90), ("Final Chorus", B * 2, 12), ("Outro", ["C", "G", "Em", "Em"], 5)]),
        song("long-way-home", "Long Way Home", 124, [("Intro", B, 3), ("Verse", A * 2, None), ("Chorus", B * 2, 18), ("Bridge", C, 90), ("Outro", ["G", "D", "Em", "Em"], 3)], tempo=[(64.0, 128)])]
say = sorted({s["name"] for x in set_ for s in x["json"]["sections"]})
ps = "Add-Type -AssemblyName System.Speech; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SelectVoice('Microsoft Zira Desktop'); $s.Rate=2; $f=New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000,'Sixteen','Mono');" + "".join(f"$s.SetOutputToWaveFile('{out}\\audio\\cue-{n.lower().replace(' ', '-')}.wav',$f); $s.Speak('{n}');" for n in say) + "$s.Dispose()"
subprocess.run(["powershell", "-NoProfile", "-Command", ps], check=True)
for n in say:  # the voice starts with a little silence: the name should land on the beat
    p = os.path.join(out, "audio", f"cue-{n.lower().replace(' ', '-')}.wav")
    with wave.open(p) as w: x = np.frombuffer(w.readframes(w.getnframes()), "<i2").astype(float) / 32768
    k = np.flatnonzero(np.abs(x) > .02); x = x[max(0, k[0] - 240):k[-1] + 2400]; save(os.path.basename(p), x / np.abs(x).max() * .7)
for x in set_: json.dump(x["json"], open(os.path.join(out, x["slug"] + ".json"), "w"), indent=1)
# On a stereo output: the tracks on the left, click and cues on the right, as bands do with a laptop and a splitter.
json.dump({"name": "Demo set", "rate": 48000, "device": {"kind": "wasapi", "name": dev, "buffer": 0},
    "buses": [{"name": "tracks", "out": [1]}, {"name": "click", "out": [2], "gainDb": -8}, {"name": "cues", "out": [2]}],
    "midi": [{"name": "Komplete", "device": "Komplete Kontrol - 1", "clock": True}], "songs": [x["slug"] + ".json" for x in set_]}, open(os.path.join(out, "show.json"), "w"), indent=1)
print("wrote", out)

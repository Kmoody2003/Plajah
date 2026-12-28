"""Play the set over and over and check every sample.  python endure.py <exe> <folder> [minutes]"""
import sys; from hear import *
r = Rig(sys.argv[1], sys.argv[2]); mins = float(sys.argv[3]) if len(sys.argv) > 3 else 120; end = time.time() + mins * 60; songs = []
for s in r.show["songs"]: j = json.load(open(r.d + "/" + s)); songs.append((j["title"], j["bpm"], sum(r.read(x["file"]) for x in j["stems"]) * r.gain))
h0 = r.call("/state")["health"]; t0 = time.time(); bad = passes = 0; heard = 0.0
while time.time() < end:
    for i, (title, bpm, want) in enumerate(songs):
        r.do(do="stop"); time.sleep(.3); r.do(do="song", song=i); time.sleep(.8); secs = len(want) / R + 240 / bpm + 2; p = subprocess.Popen([r.exe, "tap", str(secs), r.tap, r.show["device"]["name"]], stdout=subprocess.PIPE, text=True); time.sleep(.8); r.do(do="play")
        while p.poll() is None: r.call("/state"); time.sleep(.2)
        r.want = want; r.heard(); v = r.slips(); passes += 1; heard += len(want) / R; n = p.stdout.read().strip()
        if v or n: bad += bool(v); print(f"{(time.time() - t0) / 60:.1f} min, {title}: {[tuple(round(q, 2) for q in k) for k in v]} {n}", flush=True)
r.do(do="stop"); h = r.call("/state")["health"]
print(f"{(time.time() - t0) / 60:.0f} minutes, {passes} passes, {heard / 60:.0f} minutes of music checked, {bad} passes with a fault;", {k: h[k] - h0[k] for k in ("blocks", "gaps", "slips", "late", "skips", "restarts")}, "slowest block us", h["worstUs"], flush=True)

"""Do the outputs stay apart, and do jumps land on the bar?  python split.py <exe> <folder>   (25 s)"""
import sys; from hear import *
r = Rig(sys.argv[1], sys.argv[2]); B = 240 / r.song["bpm"]; at = {}; n = 0
for s in r.song["sections"]: at[s["name"]] = n; n += s["bars"]
names = [s["name"] for s in r.song["sections"]]; J = lambda x: r.do(do="jump", section=names.index(x), when="bar")
r.do(do="bus", bus=2, mute=True); p = r.record(22); r.do(do="play"); t0 = time.time()
time.sleep(B + 1); J("Chorus"); time.sleep(2 * B); J("Outro"); p.wait(); s = r.call("/state"); r.do(do="stop"); r.do(do="bus", bus=2, mute=False)
b = open(r.tap, "rb").read(); x = np.frombuffer(b[44:], "<f4").reshape(-1, b[22]).astype(float).copy(); x[:R // 2] = 0; L, C = x[:, 0], x[:, 1]
on = [i for i in np.flatnonzero(np.abs(C) > .1 * np.abs(C).max())]; hits = [on[0]] + [b for a, b in zip(on, on[1:]) if b - a > R // 10]; d = np.diff(hits) / R * 1000
print(r.show["device"]["name"], f"| {len(hits)} clicks, {d.min():.2f} to {d.max():.2f} ms apart (should be {B * 250:.2f})")
z = hits[0] + round(B * R); jumps = [(0, "Intro", 1), (1, "Chorus", 2), (3, "Outro", 3)]
for bar, name, n in jumps:  # skip the crossfade at each start
    i = z + round(bar * B * R) + R // 20; m = round(n * B * R) - R // 10; best = min(range(-60, 61), key=lambda o: np.abs(L[i:i + m:97] - r.want[round(at[name] * B * R) + R // 20 + o:][:m:97]).max())
    print(f"  bar {bar + 1}: {name}, off by {best} samples, largest difference {np.abs(L[i:i + m] - r.want[round(at[name] * B * R) + R // 20 + best:][:m]).max():.5f}")
print("  tracks heard on the click output:", f"{np.abs(np.dot(L, C)) / np.sqrt(np.dot(L, L) * np.dot(C, C)):.4f} alike;", "between clicks", f"{np.abs(C[hits[4] + R // 5:hits[5] - R // 50]).max():.6f}")

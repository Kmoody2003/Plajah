"""Breaks a running show and measures what was heard.  python chaos.py <exe> <folder>   (half a minute)
Use a Windows output nobody is listening to."""
import ctypes, sys, threading; from hear import *
k32, nt = ctypes.windll.kernel32, ctypes.windll.ntdll; r = Rig(sys.argv[1], sys.argv[2])
def to(pid, f): h = k32.OpenProcess(0x1F0FFF, False, pid); f(h); k32.CloseHandle(h)
kill = lambda h: k32.TerminateProcess(h, 1); H = lambda: r.call("/state")["health"]
def flood():
    end = time.time() + 4
    while time.time() < end:
        try: r.call("/state")
        except Exception: pass
rec = r.record(30); h0 = H(); r.do(do="play"); t0 = time.time(); did = []; seen = []
for t, n, f in [(6, "player killed", lambda: to(H()["pid"], kill)), (12, "player frozen", lambda: to(H()["pid"], nt.NtSuspendProcess)), (18, "watchdog killed", lambda: to(H()["watchdogPid"], kill)), (22, "controls hammered", lambda: [threading.Thread(target=flood).start() for _ in range(12)])]:
    time.sleep(max(0, t0 + t - time.time())); seen.append(H()); did.append((time.time() - t0, n)); f()
time.sleep(max(0, t0 + 27 - time.time())); h = H(); rec.wait(); r.do(do="stop"); r.heard(); bar = 240 / r.song["bpm"]
print(r.show["device"]["name"], "| broken at song second", [(round(t - bar, 1), n) for t, n in did])
for a, b, c in r.slips(): print(f"  {a:6.2f} s: {b:.1f} ms wrong, {c:+.2f} ms in all")
print("  standby ready each time:", all(s["standby"] for s in seen), {k: h[k] - h0[k] for k in ("restarts", "gaps", "slips", "late", "skips", "skippedMs", "midiLate", "midiLost")}, "midi worst us", h["midiWorstUs"])

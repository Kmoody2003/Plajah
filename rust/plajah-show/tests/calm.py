"""Nothing is broken: is every sample the song's?  python calm.py <exe> <folder> [seconds]"""
import sys, time; from hear import *
r = Rig(sys.argv[1], sys.argv[2]); n = int(sys.argv[3]) if len(sys.argv) > 3 else 25; p = r.record(n); h0 = r.call("/state")["health"]; r.do(do="play"); p.wait(); h = r.call("/state")["health"]; r.do(do="stop"); r.heard(); v = r.slips()
print(r.show["device"]["name"], "| every sample right" if not v else "", *[f"\n  {a:.2f} s: {b:.1f} ms wrong, {c:+.2f} ms in all" for a, b, c in v], "\n ", {k: h[k] - h0[k] for k in ("gaps", "late", "skips", "midiSent", "midiLate")}, "midi worst us", h["midiWorstUs"])

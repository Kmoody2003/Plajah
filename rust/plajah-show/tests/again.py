"""Kill the player again and again: does the song stay where it was?  python again.py <exe> <folder>   (half a minute)"""
import ctypes, sys; from hear import *
k32 = ctypes.windll.kernel32; r = Rig(sys.argv[1], sys.argv[2]); rec = r.record(31); r.do(do="play"); t0 = time.time(); bar = 240 / r.song["bpm"]
for i in range(6):
    time.sleep(max(0, t0 + 4 + i * 4 - time.time())); s = [r.call("/state")["health"] for _ in range(40)]
    print(f"  kill at {time.time() - t0 - bar:.2f}: standby {s[-1]['standby']}, computed ahead of the speaker {np.mean([x['aheadMs'] for x in s]):.1f} ms"); h = k32.OpenProcess(1, False, s[-1]["pid"]); k32.TerminateProcess(h, 1); k32.CloseHandle(h)
rec.wait(); r.do(do="stop"); r.heard(); print(r.show["device"]["name"])
for a, b, c in r.slips(): print(f"  {a:6.2f} s: {b:.1f} ms wrong, {c:+.2f} ms in all")

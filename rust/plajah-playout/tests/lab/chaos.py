"""Break a running channel on purpose and measure what a viewer would have seen.
   chaos.py <server.exe> <clips folder: hd60.mp4 hd30.mp4 uhd60.mp4 with burned-in frame numbers> <ffmpeg.exe> <work folder>
A small window that never takes the keyboard. Only the strip of screen under it is recorded."""
import sys, os, json, time, subprocess as sp, threading, shutil
exe0, clips, ff, work = [os.path.abspath(a) for a in sys.argv[1:5]]
X, Y, W, H = 60, 60, 640, 360
ch = os.path.join(work, 'channel'); shutil.rmtree(ch, ignore_errors=True); os.makedirs(ch)
exe = os.path.join(work, 'plajah-playout-server.exe'); shutil.copy(exe0, exe)
C = lambda n: os.path.join(clips, n)
bad = os.path.join(ch, 'cut-off.mp4'); open(bad, 'wb').write(open(C('hd60.mp4'), 'rb').read()[:200000])
def rundown(tag=''):
    it = lambda i, p, s, start=0: dict(id=i + tag, title=i, path=p, start=start, frames=int(s * 60))
    return dict(rate=[60, 1], begins=int((time.time() - 1) * 1000), repeat=True, filler=C('hd30.mp4'), items=[it('one', C('hd60.mp4'), 9), it('two', C('uhd60.mp4'), 9, 60), it('missing', os.path.join(ch, 'nothing.mp4'), 4), it('three', C('hd60.mp4'), 9, 120), it('damaged', bad, 4)])
def put(name, text):
    t = os.path.join(ch, name + '.tmp'); open(t, 'w').write(text); os.replace(t, os.path.join(ch, name))
put('output.json', json.dumps(dict(x=X, y=Y, w=W, h=H, hz=60, name='PlajahChaos', lab=True, sound='file:' + os.path.join(ch, 'heard-{player}.raw')))); rd0 = rundown(); first = rd0['begins'] / 1000; put('rundown.json', json.dumps(rd0))
NW = 0x08000000
run = lambda *a: sp.run([exe, *map(str, a)], capture_output=True, text=True, creationflags=NW).stdout
status = lambda: json.loads(run('status', ch))
sp.Popen([exe, 'run', ch], creationflags=NW)
t = time.time()
while time.time() - t < 20 and not all(p['ready'] for p in status()['players']): time.sleep(.1)
print(f'both players ready after {time.time() - t:.1f} s')
cw, chh = 288, 16
cap = sp.Popen([ff, '-v', 'error', '-f', 'lavfi', '-i', f'ddagrab=output_idx=0:framerate=60:draw_mouse=0:offset_x={X}:offset_y={Y}:video_size={cw}x{chh}', '-vf', 'hwdownload,format=bgra,format=gray', '-f', 'rawvideo', '-'], stdout=sp.PIPE, creationflags=NW)
seen = []; covered = {}
import ctypes; from ctypes import wintypes; u = ctypes.windll.user32; u.WindowFromPoint.restype = wintypes.HWND; u.GetAncestor.restype = wintypes.HWND
u.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
# Whose window is on top where we record? Something else passing over the channel is not the channel's fault.
def top():
    h = u.GetAncestor(wintypes.HWND(u.WindowFromPoint(wintypes.POINT(X + 100, Y + 8))), 2); b = ctypes.create_unicode_buffer(80); u.GetClassNameW(wintypes.HWND(h), b, 80); return b.value
def reader():
    n = cw * chh
    while True:
        d = cap.stdout.read(n)
        if len(d) < n: return
        r = d[8 * cw:9 * cw]; b = [r[int((k + .5) * 16)] for k in range(18)]
        ok = b[0] > 128 and b[1] < 128
        if not ok: w = top(); covered[w] = covered.get(w, 0) + 1
        seen.append((time.time(), sum((v > 128) << (15 - k) for k, v in enumerate(b[2:])) if ok else ('dark' if max(b) < 6 else 'slate' if max(b) < 60 else 'other')))
threading.Thread(target=reader, daemon=True).start()
def kill(pid): sp.run(['taskkill', '/F', '/PID', str(pid)], capture_output=True, creationflags=NW)
front = lambda: status()['players'][status()['front']]['pid']
marks = []
def step(name, f, wait=6.5): marks.append((time.time(), name)); f(); time.sleep(wait)
time.sleep(2)
step('nothing broken', lambda: None)
step('front player killed', lambda: kill(front()))
step('front player aborts', lambda: run('break', ch, 'front', 3))
step('program error in the front player', lambda: run('break', ch, 'front', 6))
step('front player freezes', lambda: run('break', ch, 'front', 4))
step('graphics output lost', lambda: run('break', ch, 'front', 2))
step('front decoders jam for good', lambda: run('break', ch, 'front', 1), 8)
step('watchdog killed, then the front player', lambda: (kill(status()['watchdog']), time.sleep(2.5), kill(front())), 5)
step('damaged rundown handed in', lambda: put('rundown.json', '{"rate": [60, 1], "items": [{'), 4)
step('new rundown on air', lambda: put('rundown.json', json.dumps(rundown('b'))), 6)
marks.append((time.time(), None)); st = status(); cap.kill()
run('stop', ch); time.sleep(2.5); left = [p['pid'] for p in status()['players'] if p['beat_ms'] < 1000]
import glob, numpy as np
# Everything the players put out, laid on one time line. A steady 200 Hz tone runs under every clip, with a pip on each whole second.
R = 48000; files = [np.fromfile(p, np.uint8) for p in glob.glob(os.path.join(ch, 'heard-*.raw'))]
parts = [(np.frombuffer(f[:8].tobytes(), 'd')[0], np.frombuffer(f[8:8 + (len(f) - 8) // 8 * 8].tobytes(), 'f4').reshape(-1, 2)[:, 0]) for f in files if len(f) > 5000]
z = min(p[0] for p in parts); snd = np.zeros(int((max(p[0] + len(p[1]) / R for p in parts) - z) * R) + 9)
for t, d in parts: i = int(round((t - z) * R)); snd[i:i + len(d)] += d
off = time.time() - time.perf_counter(); loud = lambda a, b: snd[max(0, int((a - off - z) * R)):max(0, int((b - off - z) * R))]
def silent(a, b):
    x = loud(a, b); n = len(x) // 240; e = np.abs(x[:n * 240].reshape(n, 240)).max(1); m = r = 0
    for v in e: r = r + 1 if v < .02 else 0; m = max(m, r)
    return m * 5
x = loud(marks[0][0], marks[0][0] + 5); w = np.exp(-2j * np.pi * 2000 * np.arange(len(x)) / R) * x; env = np.abs(np.convolve(w, np.ones(96) / 96, 'same'))
on = [i for i in range(480, len(env)) if env[i] > .1 and env[i - 480:i].max() < .1]
print('pips against the schedule:', [round(((marks[0][0] + i / R - first) % 1) * 1000 - 1000 * (((marks[0][0] + i / R - first) % 1) > .5)) for i in on], 'ms (33 expected: the picture is seen two refreshes after it is chosen)')
print('restarts', st['restarts'], '| still running after stop:', left)
print(f"{'':42}{'longest still':>14}{'dark/slate':>12}{'recorded':>10}{'silence':>9}")
for (a, n), (b, _) in zip(marks, marks[1:]):
    s = [x for x in seen if a <= x[0] < b]; d = [round(x[0] - a, 2) for x in s if x[1] in ('dark', 'slate')]; still = run_ = 0; c0 = None; t0 = a
    for tt, v in s:
        if v != c0: c0, t0 = v, tt
        still = max(still, tt - t0)
    print(f"{n:42}{still * 1000:11.0f} ms{sum(isinstance(v, str) and v in ('dark', 'slate') for _, v in s):8} fr{len(s) / (b - a):7.0f}/s{silent(a, b):6} ms", sorted({v for _, v in s if isinstance(v, str)}), (d[0], d[-1]) if d else '')
print('windows on top while the picture was not ours:', covered or 'none')

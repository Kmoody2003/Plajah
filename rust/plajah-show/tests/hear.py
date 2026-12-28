"""Shared by the lab scripts: play a show, record the output, and find the song in the recording."""
import json, subprocess, time, urllib.request, wave
import numpy as np
R = 48000
class Rig:
    def __init__(s, exe, d):
        s.exe, s.d = exe, d; s.show = json.load(open(d + "/show.json")); s.song = json.load(open(d + "/" + s.show["songs"][0])); s.gain = 10 ** (s.show["buses"][0].get("gainDb", 0) / 20)
        s.want = sum(s.read(x["file"]) for x in s.song["stems"]) * s.gain; s.tap = d + "/tap.wav"
    def read(s, f):
        with wave.open(s.d + "/" + f) as w: return np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, w.getnchannels())[:, 0] / 32768
    def call(s, path, body=None):
        l = json.load(open(s.d + "/link.json")); r = urllib.request.Request(f"http://127.0.0.1:{l['port']}{path}", data=json.dumps(body).encode() if body else None, headers={"x-key": l["key"]}); return json.loads(urllib.request.urlopen(r, timeout=2).read())
    def do(s, **b): return s.call("/do", b)
    def record(s, secs):
        s.do(do="stop"); time.sleep(.3); s.do(do="song", song=0); time.sleep(.7); p = subprocess.Popen([s.exe, "tap", str(secs), s.tap, s.show["device"]["name"]]); time.sleep(1); return p
    def heard(s):
        b = open(s.tap, "rb").read(); x = np.frombuffer(b[44:], "<f4").reshape(-1, b[22])[:, 0].astype(float); x[:R // 2] = 0  # what was left in the device
        s.x, s.i0 = x, int(np.flatnonzero(np.abs(x) > 1e-3 * s.gain)[0]); s.i0 = -s.lag(s.i0 + R // 2, -s.i0)[0]; return x
    def lag(s, i, near, n=R // 2, span=R // 8):
        a = s.x[i:i + n]; lo = max(i + near - span, 0); w = s.want[lo:lo + n + 2 * span]; m = 1 << 17
        c = np.fft.irfft(np.fft.rfft(w, m) * np.conj(np.fft.rfft(a, m)), m)[:2 * span + 1]; e = np.concatenate([[0], np.cumsum(w * w)]); e = e[n:n + 2 * span + 1] - e[:2 * span + 1]; c = c / np.sqrt(e * (a @ a) + 1e-20); k = int(np.argmax(c)); return lo + k - i, float(c[k])
    def slips(s):
        """Every place the recording leaves the song: (second, ms of wrong sound, ms moved in all)."""
        out, g, i, e = [], -s.i0, s.i0 + R // 20, .004 * s.gain + 2e-5
        while i < len(s.x) - R:
            n = min(len(s.x) - R // 2, len(s.want) - g) - i
            if n <= 0: break
            b = np.flatnonzero(np.abs(s.x[i:i + n] - s.want[i + g:i + g + n]) > e)
            if not len(b): break
            p = i + b[0]; q = p
            while q < len(s.x) - R:  # when is it right again?
                q += R // 50; k, m = s.lag(q, g)
                if m > .9995: break
            j = p; k_ = np.flatnonzero(np.abs(s.x[p:q] - s.want[np.clip(np.arange(p, q) + k, 0, len(s.want) - 1)]) > e); z = p + (k_[-1] if len(k_) else 0)
            out.append(((p - s.i0) / R, (z - p) / R * 1000, (k + s.i0) / R * 1000)); g = k; i = max(q, z + 1)
        return out

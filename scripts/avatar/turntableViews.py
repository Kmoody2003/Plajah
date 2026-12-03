"""turntableViews.py — DEVELOPMENT-ONLY: front / left / back / right head views from a head-and-face-builder turntable.

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/avatar/turntableViews.py <clip.mp4> <look>

The clips show the textured head on the left half of the frame and a grey sculpt on the right half. The sculpt is
NOT used: these are generated videos, so the sculpt doesn't turn in step with the head and is sometimes a generic
base head rather than the person. The views come from the textured head, timed by its landmarks
(scripts/avatar/turntableYaw.py, run in the system Python, which has MediaPipe):
  front         the most frontal frame
  back          the middle of the longest run of frames with no face found
  left / right  the last face before that run and the first after it, named by which way the face points in the
                image (Hunyuan3D-2mv: "left" = face toward image left); a clip that swings out and back gives one side
All four share one crop size and top (the turntable's pivot doesn't move), are enlarged ×4 (RealESRGAN), cut out
(rembg) and centred on 768 px like headCrops.py. Writes heads/<look>-tt-<view>.png, <look>-tt.json and
<look>-tt-sheet.jpg (the four side by side, for checking by eye).
"""
import json
import os
import subprocess
import sys

import cv2
import numpy as np
from PIL import Image

os.environ.setdefault("U2NET_HOME", r"D:\Plajah Models\u2net")
import rembg  # noqa: E402
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from upscale import upscale4  # noqa: E402

HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
# the Python with MediaPipe (the tela3d one has rembg + torch but not MediaPipe)
LANDMARK_PY = os.environ.get("LANDMARK_PY", os.path.expandvars(
    r"%LOCALAPPDATA%\Microsoft\WindowsApps\PythonSoftwareFoundation.Python.3.11_qbz5n2kfra8p0\python.exe"))
clip, look = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(__file__))
yaw = json.loads(subprocess.run([LANDMARK_PY, "-P", os.path.join(here, "turntableYaw.py"), clip, "2"],
                                capture_output=True, text=True, check=True).stdout.strip().splitlines()[-1])
W, H = yaw["w"], yaw["h"]
faces = [s for s in yaw["samples"] if s["yaw"] is not None]
if not faces:
    sys.exit("no face in the clip")
front = min(faces, key=lambda s: abs(s["yaw"]))
f0 = front["i"]
# the views come from the face losing and finding the landmarks: the longest faceless run is the back of the head,
# the last face before it is one profile, the first face after it is the other (if the sign flipped: a full turn)
# or the same side again (a swing out and back, as some clips do)
samples = yaw["samples"]
runs, start = [], None
for k, smp in enumerate(samples):
    if smp["yaw"] is None and start is None:
        start = k
    if (smp["yaw"] is not None or k == len(samples) - 1) and start is not None:
        runs.append((start, k if smp["yaw"] is not None else k + 1))
        start = None
views = {"front": f0}
if runs:
    g0, g1 = max(runs, key=lambda r: r[1] - r[0])
    views["back"] = samples[(g0 + g1) // 2]["i"]
    side = lambda smp: "right" if smp["yaw"] > 0 else "left"   # nose right of the eyes: the face points image right
    if g0 > 0:
        views[side(samples[g0 - 1])] = samples[g0 - 1]["i"]
    if g1 < len(samples):
        views.setdefault(side(samples[g1]), samples[g1]["i"])

session = rembg.new_session("u2net", providers=["CPUExecutionProvider"])
cap = cv2.VideoCapture(clip)


def frame(i):
    """the textured head (left half): the person themself; the grey sculpt on the right isn't always theirs"""
    cap.set(cv2.CAP_PROP_POS_FRAMES, i)
    ok, bgr = cap.read()
    return cv2.cvtColor(bgr[:, : W // 2], cv2.COLOR_BGR2RGB) if ok else None


def head_mask(rgb):
    a = np.asarray(rembg.remove(Image.fromarray(rgb), session=session))[:, :, 3] > 128
    n, lab, st, _ = cv2.connectedComponentsWithStats(a.astype(np.uint8))
    if n < 2:
        return a
    k = 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))
    return lab == k


m0 = head_mask(frame(f0))
ys = np.where(m0.any(1))[0]
top, chin = int(ys.min()), int(front["chin"])
band = slice(top, chin)


def band_centre(m):
    xs = np.where(m[band].any(0))[0]
    return float((xs.max() + xs.min()) / 2) if len(xs) else W / 4


s = (chin - top) * 1.3
info = {"clip": os.path.basename(clip), "frames": views, "top": top, "chin": chin, "side": round(s)}
tiles = []
for name, i in views.items():
    rgb = frame(i)
    cx = band_centre(head_mask(rgb))
    box = (int(cx - s / 2), int(top - s * 0.08), int(cx + s / 2), int(top - s * 0.08 + s))
    # ×4 from 320 px: sharp at 1280 without the multi-GB buffers a full-size crop would need
    big = upscale4(Image.fromarray(rgb).crop(box).resize((320, 320), Image.LANCZOS))
    cut = rembg.remove(big, session=session).resize((640, 640), Image.LANCZOS)
    canvas = Image.new("RGBA", (768, 768), (0, 0, 0, 0))
    canvas.paste(cut, (64, 64), cut)
    canvas.save(os.path.join(HEADS, f"{look}-tt-{name}.png"))
    tile = Image.new("RGB", (768, 768), (40, 40, 40))
    tile.paste(canvas, (0, 0), canvas)
    tiles.append(np.asarray(tile.resize((384, 384))))
json.dump(info, open(os.path.join(HEADS, f"{look}-tt.json"), "w"), indent=1)
Image.fromarray(np.hstack(tiles)).save(os.path.join(HEADS, f"{look}-tt-sheet.jpg"), quality=88)
print(json.dumps(info))

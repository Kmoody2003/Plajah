"""turntableYaw.py — DEVELOPMENT-ONLY: the face's yaw through a turntable clip (landmarks on the textured left half).

    python -P scripts/avatar/turntableYaw.py <clip.mp4> [step]

Prints JSON: {frames, fps, w, h, samples: [{i, yaw, chin, top}]}. yaw = (nose − eye midpoint) / eye span in image x,
signed: < 0 the face turns toward image left. null when no face is found (profile and back views).
chin / top: landmark 152 and 10 y in pixels, for framing.
"""
import json
import os
import sys

import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

DEV = r"D:\Plajah Models\dev-only"
lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=os.path.join(DEV, "face_landmarker.task")), num_faces=1))

clip = sys.argv[1]
step = int(sys.argv[2]) if len(sys.argv) > 2 else 2
cap = cv2.VideoCapture(clip)
n, fps = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)), cap.get(cv2.CAP_PROP_FPS)
w, h = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
out = []
i = 0
while True:
    ok, bgr = cap.read()
    if not ok:
        break
    if i % step == 0:
        half = cv2.cvtColor(bgr[:, : w // 2], cv2.COLOR_BGR2RGB)
        r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=half.copy()))
        s = {"i": i, "yaw": None}
        if r.face_landmarks:
            p = r.face_landmarks[0]
            ex = ((p[33].x + p[133].x) / 2 + (p[362].x + p[263].x) / 2) / 2
            span = abs((p[362].x + p[263].x) / 2 - (p[33].x + p[133].x) / 2)
            if span * w / 2 > 8:
                s.update(yaw=round((p[1].x - ex) / span, 4), chin=round(p[152].y * h, 1), top=round(p[10].y * h, 1))
        out.append(s)
    i += 1
print(json.dumps({"frames": n, "fps": fps, "w": w, "h": h, "samples": out}))

"""expressionTrack.py — DEVELOPMENT: 2D face-landmark tracks through a look's expression clip.

    python -P scripts/avatar/expressionTrack.py <look> [<look> …]      (no look = every look that has a clip)

An expression clip is the same person as a look's turntable, facing the camera and moving through expressions. Only
the 478 points' 2D positions are kept, frame by frame; what the face is doing is solved from them against the look's
own rig by scripts/avatar/solveExpressions.ts (our solver — the landmarker's own expression scores are not used).

Writes heads/<look>-expr-lm.json: {clip, fps, w, h, frames: [frame index…], xy: [[x, y] × 478 per frame] in pixels}.
The tracker is the development-only face landmarker, the same one the turntable scripts use.
"""
import glob
import json
import os
import sys

import cv2
import mediapipe as mp
import numpy as np
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

DEV = r"D:\Plajah Models\dev-only"
HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
CLIPS = r"D:\plajah game assets deign from promtps\racer\head and face builder"
# the look whose turntable each expression clip was paired with (turntablePair.py: same person at 0.48–0.69)
EXPRESSION_CLIPS = {
    "biker": "80ee3897", "elder-gent": "7bafa319", "outdoorsman": "f521a7a5", "grandmother": "1446fa3f",
    "maker": "577006ef", "suit": "41201102", "weekend-dad": "8940bf44", "counsel": "4c661685", "trainer": "59a8cc86",
}


def track(look):
    hits = glob.glob(os.path.join(CLIPS, f"*{EXPRESSION_CLIPS[look]}.mp4"))
    if not hits:
        print(f"{look}: no clip *{EXPRESSION_CLIPS[look]}.mp4"); return
    lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
        base_options=mp_python.BaseOptions(model_asset_path=os.path.join(DEV, "face_landmarker.task")), num_faces=1))
    cap = cv2.VideoCapture(hits[0])
    w, h, fps = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)), cap.get(cv2.CAP_PROP_FPS)
    frames, xy, i = [], [], 0
    while True:
        ok, bgr = cap.read()
        if not ok:
            break
        r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)))
        if r.face_landmarks:
            frames.append(i)
            xy.append(np.round(np.array([[q.x * w, q.y * h] for q in r.face_landmarks[0]]), 1).tolist())
        i += 1
    out = os.path.join(HEADS, f"{look}-expr-lm.json")
    with open(out, "w") as f:
        json.dump({"clip": os.path.basename(hits[0]), "fps": fps, "w": w, "h": h, "frames": frames, "xy": xy}, f)
    print(f"{look}: {len(frames)}/{i} frames tracked -> {out}")


if __name__ == "__main__":
    for look in (sys.argv[1:] or list(EXPRESSION_CLIPS)):
        track(look)

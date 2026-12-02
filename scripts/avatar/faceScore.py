"""faceScore.py — DEVELOPMENT-ONLY likeness score: does each avatar look like its reference person?

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/avatar/faceScore.py

Identity vectors from InsightFace's ArcFace (w600k_r50, buffalo_l) — pretrained weights licensed for NON-COMMERCIAL
research only, kept in D:\\Plajah Models\\dev-only and never shipped. Faces are aligned the ArcFace way (5 points:
eyes, nose tip, mouth corners, found with MediaPipe) to 112×112.

For every look: the reference face (heads/<look>-face.png, the RealESRGAN copy) against the avatar's rendered face
(fit/<look>-face.jpg, right half). Prints the cosine similarity of each pair and, across all looks, whether each
avatar is closer to its own reference than to anyone else's (rank). Writes fit/face-scores.json.
"""
import glob
import json
import os

import cv2
import mediapipe as mp
import numpy as np
import onnxruntime as ort
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

DEV = r"D:\Plajah Models\dev-only"
FIT = r"D:\Plajah Runtime\avatar\bases\fit"
HEADS = r"D:\Plajah Runtime\avatar\bases\heads"
TEMPLATE = np.array([[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]], np.float32)

lm = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=os.path.join(DEV, "face_landmarker.task")), num_faces=1))
arc = ort.InferenceSession(os.path.join(DEV, "insightface", "w600k_r50.onnx"), providers=["CUDAExecutionProvider", "CPUExecutionProvider"])
arc_in = arc.get_inputs()[0].name


def five(rgb):
    r = lm.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb)))
    if not r.face_landmarks:
        return None
    p = r.face_landmarks[0]
    h, w = rgb.shape[:2]
    pt = lambda i: np.array([p[i].x * w, p[i].y * h], np.float32)
    # subject's right eye appears on the image's left
    return np.stack([(pt(33) + pt(133)) / 2, (pt(362) + pt(263)) / 2, pt(1), pt(61), pt(291)])


def embed(rgb):
    k = five(rgb)
    if k is None:
        return None
    M, _ = cv2.estimateAffinePartial2D(k, TEMPLATE, method=cv2.LMEDS)
    face = cv2.warpAffine(rgb, M, (112, 112), borderValue=(127, 127, 127)).astype(np.float32)
    x = ((face - 127.5) / 127.5).transpose(2, 0, 1)[None]
    v = arc.run(None, {arc_in: x})[0][0]
    return v / np.linalg.norm(v)


def load(path, half=None):
    bgr = cv2.imread(path)
    if bgr is None:
        return None
    if half == "right":
        bgr = bgr[:, bgr.shape[1] // 2:]
    return cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)


def main():
    looks = sorted(os.path.basename(f)[:-9] for f in glob.glob(os.path.join(FIT, "*-face.jpg")))
    refs, avs = {}, {}
    for l in looks:
        r = load(os.path.join(HEADS, f"{l}-face.png"))
        a = load(os.path.join(FIT, f"{l}-face.jpg"), "right")
        if r is not None:
            e = embed(r)
            if e is not None:
                refs[l] = e
        if a is not None:
            e = embed(a)
            if e is not None:
                avs[l] = e
    both = [l for l in looks if l in refs and l in avs]
    out = {}
    for l in both:
        sims = {o: float(avs[l] @ refs[o]) for o in refs}
        order = sorted(sims, key=lambda o: -sims[o])
        out[l] = {"self": round(sims[l], 3), "rank": order.index(l) + 1, "best_other": round(max(v for o, v in sims.items() if o != l), 3)}
        print(f"{l:18s} identity {sims[l]:.3f}  rank {order.index(l) + 1:2d}/{len(refs)}  (closest other {out[l]['best_other']:.3f})")
    missing = [l for l in looks if l not in both]
    if missing:
        print("no face found:", ", ".join(missing))
    if both:
        mean = float(np.mean([out[l]["self"] for l in both]))
        top1 = sum(1 for l in both if out[l]["rank"] == 1)
        print(f"\nmean identity {mean:.3f} · own reference ranked first for {top1}/{len(both)}")
        # what two photos of the same real person typically score with this model, for scale: ~0.5-0.8; strangers ~0-0.2
        out["_summary"] = {"mean": round(mean, 3), "top1": top1, "n": len(both)}
    json.dump(out, open(os.path.join(FIT, "face-scores.json"), "w"), indent=1)


if __name__ == "__main__":
    main()

"""turntablePair.py — DEVELOPMENT-ONLY: which look is each head-and-face-builder clip of?

    "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -I scripts/avatar/turntablePair.py

For every clip in the head and face builder folder: sample frames, take the textured half (turntables show the
textured head on the left and the grey sculpt on the right; expression clips are full frame), keep the most frontal
face, embed it with ArcFace (faceScore.py) and compare it with every look's reference face (heads/<look>-face.png,
else <look>-front.png). Writes heads/turntable-pairs.json: clip → {look, cos, second, frontFrame}.
A clip pairs with a look only when its best score clears 0.35 and beats the runner-up by 0.05.
"""
import glob
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from faceScore import HEADS, embed, five, load  # noqa: E402

CLIPS = r"D:\plajah game assets deign from promtps\racer\head and face builder"


def frontalness(rgb):
    """0 = nose exactly between the eyes; None when no face"""
    k = five(rgb)
    if k is None:
        return None
    le, re, nose = k[0], k[1], k[2]
    span = np.linalg.norm(re - le)
    if span < 20:
        return None
    return abs(nose[0] - (le[0] + re[0]) / 2) / span


def best_front(path, turntable):
    cap = cv2.VideoCapture(path)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    best = (9, None, -1)
    for i in range(0, max(n, 1), max(1, n // 48)):
        cap.set(cv2.CAP_PROP_POS_FRAMES, i)
        ok, bgr = cap.read()
        if not ok:
            continue
        if turntable:
            bgr = bgr[:, : bgr.shape[1] // 2]
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        f = frontalness(rgb)
        if f is not None and f < best[0]:
            best = (f, rgb, i)
    cap.release()
    return best


def main():
    refs = {}
    for f in sorted(glob.glob(os.path.join(HEADS, "*-heads.json"))):
        look = os.path.basename(f)[: -len("-heads.json")]
        for name in (f"{look}-face.png", f"{look}-front.png"):
            r = load(os.path.join(HEADS, name))
            e = embed(r) if r is not None else None
            if e is not None:
                refs[look] = e
                break
    print(f"{len(refs)} look references")
    out = {}
    for clip in sorted(glob.glob(os.path.join(CLIPS, "*.mp4"))):
        name = os.path.basename(clip)
        turntable = not any(w in name.lower() for w in ("facial", "emotion", "expression"))
        f, rgb, idx = best_front(clip, turntable)
        if rgb is None:
            print(f"{name[:48]:48s} no face")
            continue
        e = embed(rgb)
        sims = sorted(((float(e @ v), l) for l, v in refs.items()), reverse=True)
        (c1, l1), (c2, l2) = sims[0], sims[1]
        paired = c1 >= 0.35 and c1 - c2 >= 0.05
        out[name] = {"look": l1 if paired else None, "best": l1, "cos": round(c1, 3), "second": [l2, round(c2, 3)],
                     "frontFrame": idx, "turntable": turntable, "embedding": e.round(5).tolist()}
        print(f"{name[:48]:48s} {'TT ' if turntable else 'EXP'} {l1:16s} {c1:.3f}  (next {l2} {c2:.3f}){'  PAIRED' if paired else ''}")
    # clip ↔ clip: which expression clip shows which turntable person
    names = list(out)
    for a in names:
        if out[a]["turntable"]:
            continue
        ea = np.array(out[a]["embedding"])
        tt = sorted(((float(ea @ np.array(out[b]["embedding"])), b) for b in names if out[b]["turntable"]), reverse=True)
        out[a]["sameAs"] = [tt[0][1], round(tt[0][0], 3)]
        print(f"  {a[:44]:44s} ~ {tt[0][1][:44]} {tt[0][0]:.3f}")
    for v in out.values():
        v.pop("embedding")
    json.dump(out, open(os.path.join(HEADS, "turntable-pairs.json"), "w"), indent=1)


if __name__ == "__main__":
    main()

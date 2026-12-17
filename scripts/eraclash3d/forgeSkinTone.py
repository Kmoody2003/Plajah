"""Body skin that the sheet painted as cloth, refilled with the character's own skin.

skin_painted is the bare body under the clothing meshes, but it is painted from the turnaround, where the clothing
covers it: the collar's colour lands on the neck and the sleeve's on the forearm and hands, and they show wherever
the clothing gives way (Sayo's neck in her kosode's V, her hands below the sleeves). The face is painted from the
sharp portrait, so its skin is the truth: texels of the body far from it in colour (cloth-dark or cloth-hued) are
filled with it, keeping a little of their own light and dark so the fill isn't flat. Near-skin texels (blush, a
tan line, shadow) are left alone, and so is paint or ink that is close to skin in lightness.

usage: forgeSkinTone.py <face_final.jpg> <skin_in.jpg> <skin_out.jpg>
prints {"refilled": share of texels, "skinLab": [...]}
"""
import json
import sys

import cv2
import numpy as np

DAB = 16.0     # a texel this far from the skin's a/b (hue and saturation) is cloth
DL = 28.0      # ...or this much darker than the skin
KEEP_L = 0.35  # the refill keeps this much of the texel's own light/dark, around the skin's lightness
FEATHER = 2.0  # px: the refill's edge


def lab(img):
    return cv2.cvtColor(img, cv2.COLOR_BGR2LAB).astype(np.float32)


def main():
    face_p, skin_in, skin_out = sys.argv[1:4]
    face = cv2.imread(face_p); skin = cv2.imread(skin_in)
    fl = lab(face)
    L, a, b = fl[..., 0] * 100 / 255, fl[..., 1] - 128, fl[..., 2] - 128
    hue = np.degrees(np.arctan2(b, a)); chroma = np.hypot(a, b)
    face_skin = (L > 35) & (L < 92) & (chroma > 10) & (hue > 25) & (hue < 85)
    if face_skin.sum() < 1000:
        print(json.dumps({'refilled': 0.0, 'skipped': 'no skin found on the face'})); cv2.imwrite(skin_out, skin); return
    ref = np.median(fl[face_skin], axis=0)  # in OpenCV's 0..255 Lab

    sl = lab(skin)
    dab = np.hypot(sl[..., 1] - ref[1], sl[..., 2] - ref[2])
    dL = (ref[0] - sl[..., 0]) * 100 / 255
    off = ((dab > DAB) | (dL > DL)).astype(np.float32)
    off = cv2.morphologyEx(off, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    w = np.clip(cv2.GaussianBlur(off, (0, 0), FEATHER) * 1.5, 0, 1)[..., None]

    # the fill: the face's skin, with a little of the texel's own light (folds, the sheet's shading) around it
    own = sl[..., 0] - cv2.GaussianBlur(sl[..., 0], (0, 0), 24)
    fill = np.empty_like(sl)
    fill[..., 0] = ref[0] + KEEP_L * np.clip(own, -30, 30)
    fill[..., 1] = ref[1]; fill[..., 2] = ref[2]
    out = sl * (1 - w) + fill * w
    res = cv2.cvtColor(np.clip(out, 0, 255).astype(np.uint8), cv2.COLOR_LAB2BGR)
    cv2.imwrite(skin_out, res, [cv2.IMWRITE_JPEG_QUALITY, 95])
    print(json.dumps({'refilled': round(float(off.mean()), 3),
                      'skinLab': [round(float(ref[0]) * 100 / 255, 1), round(float(ref[1]) - 128, 1), round(float(ref[2]) - 128, 1)]}))


if __name__ == '__main__':
    main()

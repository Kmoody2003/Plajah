"""
forgeSkinSeam.py — hide where one skin mesh ends over another (the head's neck over the body), by colour.

A Forge head is its own mesh: its neck ends in a row of triangles lying on the body's neck, which has its own texture.
Painted separately, the two never quite agree, and the head's edge shows as a sawtooth of lighter or darker skin. This
finds where material A's surface lies on material B's (within TOUCH_MM), and over BLEND_MM of A's surface from there
fades A's colour into B's colour at the nearest point of B — so at the edge, A is exactly the skin under it.

  python forgeSkinSeam.py <model.glb> <matA> <A.jpg> <matB> <B.jpg> <outA.jpg> [blend_mm=25]

Both materials' base-colour coordinates place their texels on the model (bind space). Run last on the head's picture
(after forgeFaceClean), with B the body's skin as it will ship.
"""
import sys, os, json
import numpy as np, cv2
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from forgeDelight import read_glb  # noqa: E402
from forgeFaceCompose import bake_positions  # noqa: E402
from forgeFaceClean import bleed, fill_gutters  # noqa: E402

TOUCH_MM = 4.0      # A's texels this near B's surface are on it
MAX_BLEND = 0.92    # at the very edge A takes this much of B's colour


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)


def main():
    glb, ma, pa, mb, pb, dst = sys.argv[1:7]
    blend = float(sys.argv[7]) / 1000 if len(sys.argv) > 7 else 0.025
    A = cv2.imread(pa).astype(np.float32); NA = A.shape[0]
    B = cv2.imread(pb).astype(np.float32); NB = B.shape[0]
    FA = min(NA, 2048); FB = min(NB, 2048)
    Pa, Ua, Ia = read_glb(glb, ma, want='POSITION'); Pb, Ub, Ib = read_glb(glb, mb, want='POSITION')
    posA, covA = bake_positions(Pa, Ua, Ia, FA); posB, covB = bake_positions(Pb, Ub, Ib, FB)
    Bs = cv2.resize(B, (FB, FB), interpolation=cv2.INTER_AREA)
    # B's colour, a little smoothed so A takes B's tone, not one texel's noise
    Bs = cv2.GaussianBlur(bleed(Bs / 255, covB, 6), (0, 0), 1.5) * 255
    XA = posA[covA]; tb = cKDTree(posB[covB]); colB = Bs[covB]
    dB, iB = tb.query(XA, k=6, workers=-1)
    wB = 1 / (dB + 0.002); near = (colB[iB] * wB[..., None]).sum(1) / wB.sum(1)[:, None]
    on = dB[:, 0] < TOUCH_MM / 1000
    if on.sum() < 20:
        raise SystemExit(f'{ma} does not lie on {mb} anywhere (nearest {dB[:, 0].min() * 1000:.1f} mm)')
    dEdge = cKDTree(XA[on]).query(XA, k=1, workers=-1)[0]
    w = smooth(blend, 0, dEdge) * MAX_BLEND
    wm = np.zeros((FA, FA), np.float32); wm[covA] = w
    cm = np.zeros((FA, FA, 3), np.float32); cm[covA] = near
    cm = fill_gutters(cm / 255, covA) * 255
    W = cv2.resize(cv2.GaussianBlur(wm, (0, 0), 1.0), (NA, NA), interpolation=cv2.INTER_LINEAR)[..., None]
    C = cv2.resize(cm, (NA, NA), interpolation=cv2.INTER_LINEAR)
    out = A * (1 - W) + C * W
    cv2.imwrite(dst, np.clip(out, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 93])
    print(json.dumps({'a': ma, 'b': mb, 'onB': round(float(on.mean()), 4), 'blended': round(float((w > 0.1).mean()), 4), 'blendMm': blend * 1000}))


if __name__ == '__main__':
    main()

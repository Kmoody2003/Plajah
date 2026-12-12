"""
forgeFaceCompose.py — lay a head's turntable photograph over its Forge paint, without the paint showing through holes.

The turntable texture (scripts/avatar/turntableTexture.py with TT_SEEN_ALPHA=1) marks how well the video saw each
texel. Where it didn't — a triangle the visibility test lost, a fold, under the jaw — the Forge's own paint used to
show, and on a face those are flat shards of a painting in a photograph. Here a small hole is filled from the photo
around it, found across the head's surface in 3D (the texture is cut into many islands, so neighbours in the picture
are not neighbours on the head): the seen texels within FILL_MM, weighted by nearness. Only what is far from anything
seen (the back of the head, under the hair) keeps the paint, toned to the photo so the join doesn't show.

  python forgeFaceCompose.py <model.glb> <material> <photo-rgba.png> <paint.jpg> <out.jpg>
"""
import sys, os
import numpy as np, cv2
from scipy.spatial import cKDTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from forgeDelight import read_glb  # noqa: E402

FILL_MM = 15.0

def bake_positions(P, U, I, N):
    pos = np.zeros((N, N, 3), np.float32); cov = np.zeros((N, N), bool); uv = U * N - 0.5
    for a, b, c in I:
        A, B, C = uv[a], uv[b], uv[c]
        x0, x1 = max(int(np.floor(min(A[0], B[0], C[0]))), 0), min(int(np.ceil(max(A[0], B[0], C[0]))), N - 1)
        y0, y1 = max(int(np.floor(min(A[1], B[1], C[1]))), 0), min(int(np.ceil(max(A[1], B[1], C[1]))), N - 1)
        if x1 < x0 or y1 < y0: continue
        d = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1])
        if abs(d) < 1e-12: continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        l1 = ((B[1] - C[1]) * (xs - C[0]) + (C[0] - B[0]) * (ys - C[1])) / d
        l2 = ((C[1] - A[1]) * (xs - C[0]) + (A[0] - C[0]) * (ys - C[1])) / d
        l3 = 1 - l1 - l2; m = (l1 >= -0.02) & (l2 >= -0.02) & (l3 >= -0.02)
        if not m.any(): continue
        w = np.stack([l1[m], l2[m], l3[m]], 1); pos[ys[m], xs[m]] = w @ P[[a, b, c]]; cov[ys[m], xs[m]] = True
    return pos, cov

def main():
    glb, matname, photo, paint, dst = sys.argv[1:6]
    ph = cv2.imread(photo, cv2.IMREAD_UNCHANGED).astype(np.float32); N = ph.shape[0]
    rgb, a = ph[..., :3], ph[..., 3] / 255
    old = cv2.resize(cv2.imread(paint).astype(np.float32), (N, N), interpolation=cv2.INTER_CUBIC)
    m = a > 0.9
    for c in range(3):  # the paint toned to the photo's broad colour where both exist
        old[..., c] *= np.median(rgb[..., c][m]) / max(1, np.median(old[..., c][m]))
    P, U, I = read_glb(glb, matname, want='POSITION')
    F = N // 2
    pos, cov = bake_positions(P, U, I, F)
    small = cv2.resize(rgb, (F, F), interpolation=cv2.INTER_AREA); sa = cv2.resize(a, (F, F), interpolation=cv2.INTER_AREA)
    seen = cov & (sa > 0.85); hole = cov & (sa <= 0.85)
    tree = cKDTree(pos[seen]); cols = small[seen]
    d, k = tree.query(pos[hole], k=12, distance_upper_bound=FILL_MM / 1000, workers=-1)
    ok = np.isfinite(d); kk = np.where(ok, k, 0); w = np.where(ok, 1 / (d + 0.0015) ** 2, 0)
    ws = w.sum(1); fillc = (cols[kk] * w[..., None]).sum(1) / np.maximum(1e-9, ws)[:, None]
    near = np.where(ok.any(1), np.clip(1 - d[:, 0] / (FILL_MM / 1000), 0, 1), 0) * np.clip(ok.sum(1) / 4, 0, 1)
    fill = np.zeros((F, F, 3), np.float32); fw = np.zeros((F, F), np.float32)
    fill[hole] = fillc; fw[hole] = near ** 0.5
    fill[seen] = small[seen]; fw[seen] = 1
    # into the gutters a little, then up to full size
    for r in (1, 3):
        bl = cv2.GaussianBlur(fill * fw[..., None], (0, 0), r); bw = cv2.GaussianBlur(fw, (0, 0), r)
        g = ~cov & (bw > 1e-3); fill[g] = bl[g] / bw[g][:, None]; fw[g] = np.minimum(1, bw[g] * 2)
    fill = cv2.resize(fill, (N, N), interpolation=cv2.INTER_LINEAR); fw = cv2.resize(fw, (N, N), interpolation=cv2.INTER_LINEAR)
    under = fill * fw[..., None] + old * (1 - fw[..., None])
    a = cv2.GaussianBlur(a, (0, 0), 1.5)[..., None]
    out = rgb * a + under * (1 - a)
    print(f'{matname}: seen {seen.sum() / cov.sum() * 100:.1f}% of texels, holes filled from the photo {(fw[cv2.resize(hole.astype(np.uint8), (N, N), interpolation=cv2.INTER_NEAREST) > 0] > 0.5).mean() * 100:.1f}%, the rest keeps its paint')
    cv2.imwrite(dst, np.clip(out, 0, 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])

if __name__ == '__main__':
    main()

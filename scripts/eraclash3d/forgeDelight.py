"""
forgeDelight.py — take the studio light back out of a head's photo texture, so the game's own light is the only light.

A turntable photo keeps the light the subject was filmed under. The head turns about an upright axis, so whatever
light came from above or below stays in every view: the brow and the top of the nose come out bright, under the
chin and the nose dark, and in the game the face is lit twice. This fits that light — how bright the skin is as a
function of which way it faces (second-order spherical harmonics, in log brightness, on skin-coloured texels only, so
stubble, brows and lips don't count as light) — and divides most of it out. Shine the camera caught (small bright,
whitish spots) is pressed back to the skin around it. Colour is kept: only brightness is changed.

  python forgeDelight.py <model.glb> <material> <in.jpg|png> <out.jpg> [strength=0.8]

The material's base-colour texture coordinates place each texel on the head (bind space; glTF Y up).
"""
import json, struct, sys
import numpy as np, cv2

def read_glb(path, matname, want='NORMAL'):
    b = open(path, 'rb').read(); jl = struct.unpack_from('<I', b, 12)[0]; j = json.loads(b[20:20 + jl]); o = 20 + jl + 8
    NC = {5126: (np.float32, 4), 5123: (np.uint16, 2), 5125: (np.uint32, 4), 5121: (np.uint8, 1)}
    SZ = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; dt, w = NC[a['componentType']]; k = SZ[a['type']]
        st = v.get('byteStride', 0); off = o + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        if st and st != w * k:
            raw = np.frombuffer(b, np.uint8, st * a['count'], off).reshape(a['count'], st)[:, :w * k].copy()
            arr = raw.view(dt).reshape(a['count'], k).astype(np.float64)
        else:
            arr = np.frombuffer(b, dt, a['count'] * k, off).reshape(a['count'], k).astype(np.float64)
        if a.get('normalized') and dt != np.float32: arr /= np.iinfo(dt).max
        return arr
    for m in j['meshes']:
        for p in m['primitives']:
            mat = j['materials'][p['material']]
            if mat['name'] != matname: continue
            tc = mat['pbrMetallicRoughness']['baseColorTexture'].get('texCoord', 0)
            return acc(p['attributes'][want]), acc(p['attributes'][f'TEXCOORD_{tc}']), acc(p['indices']).astype(np.int64).reshape(-1, 3)
    raise SystemExit(f'no material {matname}')

def bake_normals(Nn, U, I, N):
    """per texel: the surface normal (bind space), and whether a triangle covers it"""
    nrm = np.zeros((N, N, 3), np.float32); cov = np.zeros((N, N), bool); uv = U * N - 0.5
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
        l3 = 1 - l1 - l2; m = (l1 >= -1e-4) & (l2 >= -1e-4) & (l3 >= -1e-4)
        if not m.any(): continue
        w = np.stack([l1[m], l2[m], l3[m]], 1); nn = w @ Nn[[a, b, c]]
        nrm[ys[m], xs[m]] = nn / np.maximum(1e-9, np.linalg.norm(nn, axis=1, keepdims=True)); cov[ys[m], xs[m]] = True
    return nrm, cov

def sh9(n):
    x, y, z = n[..., 0], n[..., 1], n[..., 2]
    return np.stack([np.ones_like(x), x, y, z, x * y, y * z, x * z, x * x - y * y, 3 * z * z - 1], -1)

def main():
    glb, matname, src, dst = sys.argv[1:5]; k = float(sys.argv[5]) if len(sys.argv) > 5 else 0.8
    img = cv2.imread(src).astype(np.float32) / 255; N = img.shape[0]
    Nn, U, I = read_glb(glb, matname)
    F = 1024  # the light is smooth: fit and bake it at 1k, then lift to the texture's size
    nrm, cov = bake_normals(Nn, U, I, F)
    small = cv2.resize(img, (F, F), interpolation=cv2.INTER_AREA)
    lin = small ** 2.2; L = lin[..., ::-1] @ np.array([0.2126, 0.7152, 0.0722])
    hsv = cv2.cvtColor((small * 255).astype(np.uint8), cv2.COLOR_BGR2HSV).astype(np.float32)
    h, s = hsv[..., 0] * 2, hsv[..., 1] / 255
    lo, hi = np.percentile(L[cov & (L > 0.003)], [8, 99.5])
    skin = cov & (h > 4) & (h < 40) & (s > 0.18) & (s < 0.75) & (L > lo) & (L < hi)
    A = sh9(nrm[skin]); y = np.log(L[skin]); keep = np.ones(len(y), bool)
    for _ in range(3):  # robust: what the light can't explain (stubble, lips, paint) is let go
        c, *_ = np.linalg.lstsq(A[keep], y[keep], rcond=None); r = y - A @ c; keep = np.abs(r) < 2 * r[keep].std()
    pred = A @ c; r2 = 1 - ((y - pred) ** 2).mean() / y.var()
    ref = np.median(pred)
    logS = np.zeros((F, F), np.float32); logS[cov] = (sh9(nrm[cov]) @ c - ref)
    # spread into the gaps between islands so the lift to full size doesn't drag dark edges in
    wgt = cov.astype(np.float32)
    for r in (2, 6, 18):
        bl = cv2.GaussianBlur(logS * wgt, (0, 0), r); bw = cv2.GaussianBlur(wgt, (0, 0), r)
        fill = (wgt == 0) & (bw > 1e-4); logS[fill] = bl[fill] / bw[fill]; wgt = np.maximum(wgt, fill.astype(np.float32))
    logS = cv2.resize(logS, (N, N), interpolation=cv2.INTER_CUBIC)
    gain = np.clip(np.exp(-k * logS), 0.55, 1.9)
    print(f'light fit on {skin.sum()} skin texels: R2 {r2:.3f}, shading 5-95% {np.exp(np.percentile(pred - ref, 5)):.2f}..{np.exp(np.percentile(pred - ref, 95)):.2f}, strength {k}')

    lin = img ** 2.2 * gain[..., None]
    # shine: small spots brighter than the skin around them and whiter than it
    Lf = lin[..., ::-1] @ np.array([0.2126, 0.7152, 0.0722])
    base = cv2.GaussianBlur(Lf, (0, 0), N / 512)
    sat = (lin.max(-1) - lin.min(-1)) / np.maximum(1e-4, lin.max(-1)); satb = cv2.GaussianBlur(sat, (0, 0), N / 512)
    ratio = Lf / np.maximum(1e-4, base)
    shine = np.clip((ratio - 1.12) / 0.3, 0, 1) * np.clip((satb - sat) / 0.12 + 0.3, 0, 1)
    tgt = base * (1.12 + (ratio - 1.12) * 0.25)
    scale = np.where(shine > 0, 1 + shine * (tgt / np.maximum(1e-4, Lf) - 1), 1)
    print(f'shine pressed on {(shine > 0.2).mean() * 100:.2f}% of texels')
    lin *= scale[..., None]
    out = np.clip(lin, 0, 1) ** (1 / 2.2)
    cv2.imwrite(dst, (out * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])

if __name__ == '__main__':
    main()

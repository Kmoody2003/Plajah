"""Grey-window detector tuned for the Mesa Lights (desert) Flow plates.

The Back Yard detector expects near-neutral grey (S < 38). Desert plates are lit by warm
golden or lamp light, so the blank cards come out warm-tinted (S 44-82), and hazy sunset
sky is just as flat and grey. This detector:
  1. takes very flat pixels (local std small) at mid brightness, with chroma well below the
     wood, rock and sand around them;
  2. groups them into regions and keeps only card-shaped ones (rectangle, quad, oval or
     disc: high solidity and fill), not touching the top edge, not sky-shaped;
  3. fits a quad (minAreaRect / polygon) or ellipse per window.

  python scripts/slideshow/desert_windows.py <folder> <out_dir>      # review sheets
"""
import os, sys, glob, json
import numpy as np
import cv2


def read(p):
    return cv2.imdecode(np.fromfile(p, np.uint8), cv2.IMREAD_COLOR)


def local_sd(g, k=7):
    mu = cv2.blur(g, (k, k))
    return np.sqrt(np.maximum(cv2.blur(g * g, (k, k)) - mu * mu, 0))


def candidate_mask(img):
    H, W = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h = hsv[..., 0].astype(np.float32); s = hsv[..., 1].astype(np.float32); v = hsv[..., 2].astype(np.float32)
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32)
    sd = local_sd(cv2.GaussianBlur(g, (3, 3), 0), 9)
    # chroma relative to the neighbourhood: a card is greyer than the wood/rock/sand around it
    s_ctx = cv2.blur(s, (151, 151))
    warm_or_neutral = (h <= 30) | (h >= 165) | (s < 45)
    m = ((sd < 5.0) & (v > 50) & (v < 225) & (s < 100) & warm_or_neutral &
         ((s < s_ctx - 12) | (s < 40)))
    m = m.astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    return m, s, v


def order_quad(q):
    q = np.asarray(q, np.float32)
    c = q.mean(0)
    ang = np.arctan2(q[:, 1] - c[1], q[:, 0] - c[0])
    q = q[np.argsort(ang)]
    i = int(np.argmin(q.sum(1)))
    return np.roll(q, -i, axis=0)


def _shape(comp, W, H):
    cs, _ = cv2.findContours(comp, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    c = max(cs, key=cv2.contourArea)
    ca = cv2.contourArea(c)
    hull = cv2.convexHull(c); solidity = ca / max(cv2.contourArea(hull), 1)
    rect = cv2.minAreaRect(c); rect_fill = ca / max(rect[1][0] * rect[1][1], 1)
    ell_fill, el = 0, None
    if len(c) >= 5:
        el = cv2.fitEllipse(c); ell_fill = ca / max(np.pi * el[1][0] * el[1][1] / 4, 1)
    aspect = max(rect[1]) / max(min(rect[1]), 1)
    return c, hull, ca, solidity, rect, rect_fill, el, ell_fill, aspect


def detect(img, min_frac=0.0025, max_frac=0.45):
    """Regions closed off by edges (frame, paper border, rock rim) whose inside is flat and
    greyer than what surrounds them."""
    H, W = img.shape[:2]
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h = hsv[..., 0].astype(np.float32); s = hsv[..., 1].astype(np.float32); v = hsv[..., 2].astype(np.float32)
    g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    gb = cv2.GaussianBlur(g, (5, 5), 0)
    sb = cv2.GaussianBlur(hsv[..., 1], (5, 5), 0)
    e = cv2.Canny(gb, 18, 54) | cv2.Canny(sb, 20, 60)
    e = cv2.dilate(e, np.ones((3, 3), np.uint8))
    sd = local_sd(gb.astype(np.float32), 9)
    free = (e == 0).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(free, 4)
    out = []
    keep = np.zeros((H, W), np.uint8)
    for i in range(1, n):
        x, y, w, hh, a = stats[i]
        if a < min_frac * W * H or a > max_frac * W * H:
            continue
        if y <= 2:                                   # touches the top edge: sky, haze, ceiling
            continue
        comp = (lab == i).astype(np.uint8)
        comp = cv2.morphologyEx(comp, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
        sel = comp.astype(bool)
        sv, ss, sh = v[sel], s[sel], h[sel]
        if not (45 < float(np.median(sv)) < 228):
            continue
        sdm = float(np.median(sd[sel]))
        # lit cards fall off smoothly (lamp, sun patch): allow a wide brightness spread when
        # the surface is locally very flat
        if sdm > 4.0 or float(sv.std()) > (28 if sdm < 2.5 else 16):
            continue
        hm = float(np.median(sh)); sm = float(np.median(ss))
        ring = cv2.dilate(comp, np.ones((25, 25), np.uint8)).astype(bool) & ~cv2.dilate(comp, np.ones((7, 7), np.uint8)).astype(bool)
        if not ring.any():
            continue
        s_ring = float(np.median(s[ring]))
        v_ring = float(np.median(v[ring])); vm = float(np.median(sv))
        if vm > 160 and vm - v_ring > 70:            # moon, lamp glow, sun disc: a light, not a card
            continue
        warm = hm <= 30 or hm >= 165
        if not warm and sm > 35:
            # cool tint is fine under moonlight / blue hour, but only if the card is clearly
            # greyer than what surrounds it (sky through a window pane is not)
            if not (sm < 58 and sm < s_ring - 10):
                continue
        if not (sm < 40 or sm < s_ring - 14):
            continue
        c, hull, ca, solidity, rect, rect_fill, el, ell_fill, aspect = _shape(comp, W, H)
        if solidity < 0.9 or aspect > 4.5:
            continue
        poly = cv2.approxPolyDP(hull, 0.02 * cv2.arcLength(hull, True), True).reshape(-1, 2)
        if len(poly) == 4 and rect_fill > 0.8:
            kind, q = 'quad', order_quad(poly)
        elif rect_fill > 0.82:                      # true ellipses sit at ~0.785
            kind, q = 'quad', order_quad(cv2.boxPoints(rect))
        elif el is not None and ell_fill > 0.9:
            kind, q = 'ellipse', order_quad(cv2.boxPoints(el))
        else:
            continue
        keep |= comp
        out.append({'q': q, 'kind': kind, 'area': ca / (W * H), 'lum': float(np.median(sv) / 255),
                    'sat': sm, 'solidity': round(solidity, 3)})
    return out, keep * 255


def draw(img, dets, m):
    vis = img.copy(); ov = vis.copy(); ov[m > 0] = (255, 0, 255)
    vis = cv2.addWeighted(ov, 0.35, vis, 0.65, 0)
    for d in dets:
        q = np.asarray(d['q'], np.int32)
        col = (0, 255, 0) if d['kind'] == 'quad' else (0, 200, 255)
        cv2.polylines(vis, [q], True, col, 3)
    return vis


def sheet(tiles, path):
    while len(tiles) % 16: tiles.append(np.zeros((270, 480, 3), np.uint8))
    for s in range(0, len(tiles), 16):
        c = tiles[s:s + 16]
        cv2.imwrite(path.replace('#', str(s // 16)), np.vstack([np.hstack(c[r * 4:(r + 1) * 4]) for r in range(4)]),
                    [cv2.IMWRITE_JPEG_QUALITY, 80])


def tile(vis, label):
    t = cv2.resize(vis, (480, 270)); cv2.rectangle(t, (0, 0), (480, 22), (0, 0, 0), -1)
    cv2.putText(t, label, (4, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
    return t


def scan_video(p, fps=4):
    """Run the detector across the clip; returns per-sample window counts and the middle-frame result."""
    cap = cv2.VideoCapture(p)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); vf = cap.get(cv2.CAP_PROP_FPS) or 24
    step = max(1, int(round(vf / fps)))
    counts, areas, mid = [], [], None
    for k in range(0, n, step):
        cap.set(cv2.CAP_PROP_POS_FRAMES, k); ok, f = cap.read()
        if not ok: break
        d, m = detect(f)
        counts.append(len(d)); areas.append(round(sum(x['area'] for x in d), 4))
        if mid is None and k >= n // 2:
            mid = (f, d, m)
    cap.release()
    return counts, areas, mid, n / vf


if __name__ == '__main__':
    SRC, OUT = sys.argv[1], sys.argv[2]
    os.makedirs(OUT, exist_ok=True)
    report = {}
    tiles = []
    for i, p in enumerate(sorted(glob.glob(os.path.join(SRC, '*.jpg')))):
        img = read(p); d, m = detect(img)
        name = os.path.basename(p)
        report[name] = [{'kind': x['kind'], 'quad': np.round(x['q'], 1).tolist(), 'area': round(x['area'], 4)} for x in d]
        tiles.append(tile(draw(img, d, m), f"S{i:02d} n={len(d)} {name[:34]}"))
        print(f"S{i:02d}\t{len(d)}\t{name}")
    sheet(tiles, os.path.join(OUT, 'dsheet_#.jpg'))
    tiles = []
    for i, p in enumerate(sorted(glob.glob(os.path.join(SRC, '*.mp4')))):
        counts, areas, mid, dur = scan_video(p)
        name = os.path.basename(p)
        stable = len(set(counts)) == 1
        report[name] = {'counts': counts, 'duration': round(dur, 2)}
        f, d, m = mid
        tiles.append(tile(draw(f, d, m), f"V{i:02d} {min(counts)}-{max(counts)} {'stable' if stable else 'varies'} {name[:24]}"))
        print(f"V{i:02d}\t{min(counts)}-{max(counts)}\t{'stable' if stable else 'varies'}\t{name}\t{counts}")
    sheet(tiles, os.path.join(OUT, 'dvsheet_#.jpg'))
    with open(os.path.join(OUT, 'windows.json'), 'w') as fh:
        json.dump(report, fh, indent=1)

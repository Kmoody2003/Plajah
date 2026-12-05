"""Build the Mesa Lights (desert) themed-show asset pack.

Curates Kenne's Flow batch into public/slideshow/desert/ and writes manifest.json in the
Back Yard pack format (services/slideshow/themes/backyardPack.ts), so the same planner and
compositor play it. Windows come from scripts/slideshow/desert_windows.py (warm-lit cards,
no sky). Each window also carries:
  ref   - the card's own colour (0..1 rgb): the compositor white-balances against it, so a
          warm lamp-lit card masks as cleanly as Back Yard's neutral grey;
  ring  - the colour just outside the card (rock, wheat): used by the cave and crop-circle
          treatments;
  treat - 'print' | 'tintype' | 'wanted' | 'cave' | 'wheat'.

  python scripts/slideshow/build_desert_theme.py ["D:/Plajah slide show assets/Desert 1/Batch 1"]
"""
import json, os, sys, glob, shutil
import numpy as np
import cv2

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import desert_windows as DW  # noqa: E402

SRC = sys.argv[1] if len(sys.argv) > 1 else r"D:\Plajah slide show assets\Desert 1\Batch 1"
ROOT = os.path.dirname(os.path.dirname(HERE))
OUT = os.path.join(ROOT, 'public', 'slideshow', 'desert')
WEB = '/slideshow/desert'
TRACK_FPS = 6

# Never shipped: design sheets, mood boards, Flow's own crop-circle pattern, garbled headlines.
SKIP = ('Desert_southwest_', 'Tintype_and_frame_design_sheet', 'Tintype_frames_on_wooden_backdrop',
        'Ancient_pictographs_on_sandstone_2f45a6a6', 'Aerial_shot_of_desert_crop_33b2b1a0',
        'Poster_on_wooden_wall_7bd88b8d',        # "WARINTED"
        'Vintage_poster_on_plank_wall_d7053bd1',  # "WANT NIED"
        )

# Videos without windows, by role.
VIDEO_ROLES = [
    ('Drone_gliding_over_canyon', 'opening'), ('Drone_skimming_over_red_desert', 'opening'),
    ('Lone_highway_toward_distant_mesa', 'opening'),
    ('Lights_rising_above_desert_mesa', 'closing'), ('Lone_horse_looking_at_sky', 'closing'),
    ('Milky_Way_over_desert', 'bokeh'), ('Desert_heat_shimmer', 'bokeh'), ('Clouds_racing_over_mesa', 'bokeh'),
    ('Campfire_embers_rising', 'bokeh'), ('Dust_drifting_in_slot_canyon', 'bokeh'),
    ('Dust_drifting_through_sunlit_grotto', 'bokeh'), ('Lights_drifting_over_desert_ridge', 'bokeh'),
    ('Walking_through_slot_canyon', 'bokeh'),
]
# Stills without windows: soft backdrops (graphics sit on these) and closings.
STILL_ROLES = [
    ('Mesas_and_buttes_at_sunset', 'soft'), ('Abandoned_frontier_', 'soft'), ('Glowing_orbs_over_desert_landscape', 'soft'),
    ('Blue_hour_wheat_field_aerial', 'soft'), ('Aerial_view_of_wheat_field_5ca9d7bb', 'soft'),
    ('Ghost_town_', 'closing'),
]


TREAT_OVERRIDES = {'Light_orb_near_sandstone_spire': 'tintype'}  # a leather case on a sill, not a cave wall


def treat_for(name):
    for k, t in TREAT_OVERRIDES.items():
        if name.startswith(k):
            return t
    n = name.lower()
    if 'wheat' in n or 'crop' in n:
        return 'wheat'
    if any(k in n for k in ('cave', 'pictograph', 'rock_art', 'grotto', 'cave_rock', 'sandstone', 'illuminates_deep')):
        return 'cave'
    if any(k in n for k in ('wanted', 'poster', 'ufo_hovering', 'glowing_orb_streak', 'glowing_sphere_hovering_over_ridge', 'glowing_light_orb_over_cactus', 'tumbleweed')):
        return 'wanted'
    if any(k in n for k in ('tintype', 'cabinet', 'locket', 'leather_case', 'tin_photo')):
        return 'tintype'
    return 'print'


def colours(img, q):
    H, W = img.shape[:2]
    m = np.zeros((H, W), np.uint8)
    cv2.fillConvexPoly(m, np.asarray(q, np.int32), 1)
    inner = cv2.erode(m, np.ones((9, 9), np.uint8)).astype(bool)
    ring = cv2.dilate(m, np.ones((41, 41), np.uint8)).astype(bool) & ~cv2.dilate(m, np.ones((9, 9), np.uint8)).astype(bool)
    f = lambda sel: [round(float(c) / 255, 4) for c in np.median(img[sel], axis=0)[::-1]] if sel.any() else [0.5, 0.5, 0.5]
    return f(inner if inner.any() else m.astype(bool)), f(ring)


def window_entry(i, d, img):
    H, W = img.shape[:2]
    q = np.asarray(d['q'], np.float32)
    xs, ys = q[:, 0], q[:, 1]
    edge = bool(xs.min() < 3 or ys.min() < 3 or xs.max() > W - 4 or ys.max() > H - 4)
    hgt = float((ys.max() - ys.min()) / H)
    ref, ring = colours(img, q)
    return {'id': i, 'quad': [round(float(v), 5) for p in q for v in (p[0] / W, p[1] / H)],
            'lum': round(d['lum'], 4), 'edge': edge, 'partial': False, 'height': round(hgt, 4),
            'feature': bool(not edge and hgt > 0.12), 'kind': d['kind'], 'ref': ref, 'ring': ring}


def sort_lr(dets):
    return sorted(dets, key=lambda d: (float(np.mean(np.asarray(d['q'])[:, 0]))))


def track_loop(path):
    """Desert detector on every sampled frame, matched into stable window ids; gaps are
    interpolated, ends held. Windows seen in under 40% of frames are dropped."""
    cap = cv2.VideoCapture(path)
    n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT)); vf = cap.get(cv2.CAP_PROP_FPS) or 24
    W, H = int(cap.get(3)), int(cap.get(4))
    dur = n / vf
    frames = int(dur * TRACK_FPS)
    tracks = []  # {quads: [None|arr], lum, last}
    best_frame = None
    for k in range(frames):
        cap.set(cv2.CAP_PROP_POS_FRAMES, min(n - 1, int(k / TRACK_FPS * vf)))
        ok, f = cap.read()
        if not ok:
            break
        dets, _ = DW.detect(f)
        if best_frame is None or len(dets) > best_frame[1]:
            best_frame = (f, len(dets), dets)
        taken = set()
        for d in dets:
            c = np.asarray(d['q']).mean(0)
            bi, bd = -1, 1e9
            for ti, t in enumerate(tracks):
                if ti in taken or t['last'] is None:
                    continue
                dd = float(np.linalg.norm(c - t['last']))
                if dd < bd:
                    bi, bd = ti, dd
            if bi < 0 or bd > 0.12 * W:
                tracks.append({'quads': [None] * frames, 'lum': [], 'last': None, 'd': d}); bi = len(tracks) - 1
            t = tracks[bi]; taken.add(bi)
            t['quads'][k] = np.asarray(d['q'], np.float32); t['lum'].append(d['lum']); t['last'] = c
    cap.release()
    out = []
    for t in tracks:
        have = [i for i, q in enumerate(t['quads']) if q is not None]
        if len(have) < 0.4 * frames:
            continue
        qs = []
        for i in range(frames):
            if t['quads'][i] is not None:
                q = t['quads'][i]
            else:
                a = max([h for h in have if h < i], default=None); b = min([h for h in have if h > i], default=None)
                if a is None: q = t['quads'][b]
                elif b is None: q = t['quads'][a]
                else:
                    k = (i - a) / (b - a); q = t['quads'][a] * (1 - k) + t['quads'][b] * k
            qs.extend([round(float(v), 5) for p in q for v in (p[0] / W, p[1] / H)])
        ys = np.array(qs[1::2])
        out.append({'lum': round(float(np.median(t['lum'])), 4), 'edge': False,
                    'height': round(float(np.median([max(ys[j*4:(j+1)*4]) - min(ys[j*4:(j+1)*4]) for j in range(frames)])), 4),
                    'quads': qs, 'q0': t['d']['q']})
    out.sort(key=lambda w: np.mean(w['quads'][0:8:2]))
    # colour refs from the frame that showed the most windows
    f = best_frame[0] if best_frame else None
    for i, w in enumerate(out):
        w['id'] = i
        ref, ring = colours(f, w.pop('q0')) if f is not None else ([0.5] * 3, [0.5] * 3)
        w['ref'], w['ring'] = ref, ring
    return {'fps': TRACK_FPS, 'frames': frames, 'duration': round(dur, 3), 'width': W, 'height': H, 'windows': out}


def short_id(name, used):
    base = os.path.splitext(name)[0]
    stem = base.rsplit('_', 1)[0].replace('\u2026', '').lower()
    words = [w for w in stem.replace('-', '_').split('_') if w and w not in ('on', 'in', 'at', 'the', 'of', 'a', 'with', 'over', 'above', 'near', 'to', 'into', 'past')]
    sid = 'ml-' + '-'.join(words[:3])
    k, out = 2, sid
    while out in used:
        out = f'{sid}-{k}'; k += 1
    used.add(out)
    return out


def main():
    os.makedirs(OUT, exist_ok=True)
    manifest = {'version': 1, 'theme': 'mesa-lights', 'assets': []}
    used = set()
    files = sorted(glob.glob(os.path.join(SRC, '*')))
    for src in files:
        name = os.path.basename(src)
        ext = os.path.splitext(name)[1].lower()
        if ext not in ('.jpg', '.mp4') or name.startswith(SKIP):
            continue
        aid = short_id(name, used)
        entry = {'id': aid, 'src': f'{WEB}/{aid}{ext}', 'from': name, 'treat': treat_for(name)}
        if ext == '.jpg':
            img = DW.read(src); H, W = img.shape[:2]
            dets, m = DW.detect(img)
            entry.update({'kind': 'image', 'width': W, 'height': H})
            if dets:
                entry['role'] = 'plate'
                entry['windows'] = [window_entry(i, d, img) for i, d in enumerate(sort_lr(dets))]
            else:
                role = next((r for k, r in STILL_ROLES if name.startswith(k)), None)
                if not role:
                    continue
                entry['role'] = role
        else:
            cap = cv2.VideoCapture(src)
            fps = cap.get(cv2.CAP_PROP_FPS) or 24; n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            entry.update({'kind': 'video', 'width': int(cap.get(3)), 'height': int(cap.get(4)), 'duration': round(n / fps, 3)})
            cap.release()
            role = next((r for k, r in VIDEO_ROLES if name.startswith(k)), None)
            if role:
                entry['role'] = role
            else:
                tpath = os.path.join(OUT, aid + '.tracks.json')
                if os.path.exists(tpath) and os.path.getmtime(tpath) > max(os.path.getmtime(DW.__file__), os.path.getmtime(__file__), os.path.getmtime(src)):
                    tr = json.load(open(tpath))
                else:
                    tr = track_loop(src)
                    json.dump(tr, open(tpath, 'w'), separators=(',', ':'))
                if not tr['windows']:
                    print('no stable windows, skipped', name); os.remove(tpath); continue
                entry['role'] = 'plateLoop'
                entry['tracks'] = f'{WEB}/{aid}.tracks.json'
                entry['windowCount'] = len(tr['windows'])
                entry['windowRefs'] = [{'id': w['id'], 'ref': w['ref'], 'ring': w['ring']} for w in tr['windows']]
        shutil.copyfile(src, os.path.join(OUT, aid + ext))
        manifest['assets'].append(entry)
        wc = len(entry.get('windows', [])) or entry.get('windowCount', 0)
        print(f"{entry['role']:9s} {aid:34s} {wc:2d} win  {entry['treat']}")
    json.dump(manifest, open(os.path.join(OUT, 'manifest.json'), 'w'), indent=1)
    json.dump(manifest, open(os.path.join(ROOT, 'services', 'slideshow', 'themes', 'desert.manifest.json'), 'w'), separators=(',', ':'))
    roles = {}
    for a in manifest['assets']:
        roles[a['role']] = roles.get(a['role'], 0) + 1
    print('wrote', len(manifest['assets']), 'assets', roles)


if __name__ == '__main__':
    main()

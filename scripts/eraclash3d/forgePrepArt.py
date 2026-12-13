"""Prepare a creator's turnaround sheet for the Forge (any character, any source).

  python scripts/eraclash3d/forgePrepArt.py <sheet in> <sheet.png out> [--side-faces right|left] [--views 3]

The Forge reads a sheet as front, side and back figures left to right on a plain ground, the side view facing the
viewer's LEFT (so it shows the character's left side, where the scabbard hangs). Image generators and artists often
draw the profile facing right. This step:
  - finds the figures as runs of columns that differ from the ground (the corner colour), as forge intake does;
  - mirrors the side figure inside its own columns when it faces right (`--side-faces right`; `auto` guesses from
    which way the figure's head mass leans: a face sticks out further than the back of the skull);
  - flattens the ground to its median colour, so stray texture and vignetting don't read as figure.
Writes a PNG beside nothing else; the spec's `art.turnaround` points at the output.
"""
import argparse

import numpy as np
from PIL import Image


def runs(mask_cols, min_w):
    out, start = [], None
    for x, on in enumerate(list(mask_cols) + [False]):
        if on and start is None:
            start = x
        elif not on and start is not None:
            if x - start >= min_w:
                out.append([start, x])
            start = None
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('dst')
    ap.add_argument('--side-faces', default='left', choices=['auto', 'left', 'right'])
    ap.add_argument('--views', type=int, default=3)
    a = ap.parse_args()
    im = np.asarray(Image.open(a.src).convert('RGB')).astype(np.float32)
    H, W, _ = im.shape
    corners = np.concatenate([im[:12, :12].reshape(-1, 3), im[:12, -12:].reshape(-1, 3), im[-12:, :12].reshape(-1, 3), im[-12:, -12:].reshape(-1, 3)])
    ground = np.median(corners, axis=0)
    diff = np.abs(im - ground).max(axis=2)
    fig = diff > 28
    # the ground drifts (vignetting): judge each pixel against the median of its own row's outer margins too
    edge = np.concatenate([im[:, :int(W * 0.03)], im[:, -int(W * 0.03):]], axis=1)
    row_ground = np.median(edge, axis=1)
    fig &= np.abs(im - row_ground[:, None, :]).max(axis=2) > 28
    cols = fig.sum(axis=0) > H * 0.01
    rs = runs(cols, int(W * 0.04))
    rs = sorted(sorted(rs, key=lambda r: r[1] - r[0], reverse=True)[:a.views])
    if len(rs) != a.views:
        raise SystemExit(f'found {len(rs)} figures, expected {a.views}')
    out = im.copy()
    # flatten the ground: everything not figure (dilated a little) to the ground colour
    from scipy.ndimage import binary_dilation, binary_fill_holes
    keep = binary_dilation(binary_fill_holes(fig), iterations=6)
    out[~keep] = ground
    if a.views >= 2:
        x0, x1 = rs[1]
        x0, x1 = max(0, x0 - 20), min(W, x1 + 20)
        faces = a.side_faces
        if faces == 'auto':
            # the head: the top 12% of the figure's height; its mass leans toward where the face points
            ys = np.nonzero(fig[:, x0:x1].any(axis=1))[0]
            top, bot = ys.min(), ys.max()
            head = fig[top:top + int((bot - top) * 0.12), x0:x1]
            xs = np.nonzero(head)[1]
            cx = (xs.min() + xs.max()) / 2
            faces = 'right' if xs.mean() > cx else 'left'
        if faces == 'right':
            out[:, x0:x1] = out[:, x0:x1][:, ::-1]
        print(f'side view {x0}-{x1}: faces {faces}{" -> mirrored to face left" if faces == "right" else ""}')
    Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(a.dst)
    print(f'views {rs}; ground {ground.round().tolist()} -> {a.dst}')


if __name__ == '__main__':
    main()

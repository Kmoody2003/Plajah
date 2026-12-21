"""Convert a fitted multi-view race car shell (fitted_video.glb) + orthographic reference
cutouts into a complete, game-ready Apex Elohim scan car:

  1. Measure wheel centres & radii from the mesh + side silhouette, and cut smooth
     circular wheel openings (closed-wheel) or outer tyre volumes (open-wheel).
  2. Build 3 clean decimated LODs (lod0/lod1/lod2) with crease-preserving Taubin
     smoothing and bilateral normal fairing.
  3. Unwrap a deterministic 6-chart orthographic UV atlas (identical across all LODs)
     and project 2048/1024 PBR maps (base, nrm, mr + KTX2 twins) from the car's
     cleaned orthographic sheet & turntable cutouts with island padding.
  4. Cut crisp material zones (glass, tail, head, chrome, paint, trim) via iso-line
     splitting and write public/games/apex/car/<id>_hy/zones/lod{0,1,2}.glb + spec.json.

Usage:
  "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -u games/apex/car/build_race_asset.py vesper_51
  "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" -u games/apex/car/build_race_asset.py --all
"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import cv2 as cv
import numpy as np
import trimesh
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).parent))
from car_zones import (  # noqa: E402
    box_gate,
    cut_iso,
    face_vertex_normals,
    fair_normals,
    smooth_field,
    smooth_positions,
    weld,
)
from game_ready import ktx_encode, pad_islands  # noqa: E402
from score_shell import load_mesh  # noqa: E402

REPO = Path(__file__).resolve().parents[3]
CAR_DIR = REPO / "games" / "apex" / "car"
PUB_CAR = REPO / "public" / "games" / "apex" / "car"
SRC_DIR = Path(r"D:\plajah game assets deign from promtps\racer\Race Car Assets")


# Authoritative per-car build profiles grounded in each vehicle's production asset sheet.
# Box gates use normalised car-frame fractions of (halfW, H, halfL) so every zone adapts
# cleanly to the measured fitted_video.glb bounds.
PROFILES = {
    "vesper_51": {
        "name": "Vesper 51 Prototype",
        "cardSource": "Hypercar_prototype_race_car_show…_d6866c38.jpg",
        "paint": "0x0e5e3b",
        "accent": "0x9be319",
        "openWheel": False,
        "wheelStyle": "forged-dark",
        "paintMatch": {"mode": "hsv", "hue": 148, "hueTol": 32, "satMin": 0.24, "valMin": 0.14, "valMax": 0.72},
        "glassBox": {"x": [0.0, 0.56], "y": [0.50, 0.92], "z": [-0.26, 0.36]},
        "headBox": {"x": [0.56, 0.98], "y": [0.16, 0.56], "z": [0.78, 1.02]},
        "tailBox": {"x": [0.0, 0.98], "y": [0.28, 0.56], "z": [-1.02, -0.82]},
        "engine": {"z": -0.75, "layout": "mid-v8", "arch": "v8-tt", "texUrl": "/games/apex/tex/engines/hypercar_tt_v8.jpg"},
        "exhaust": {"z": -2.06, "y": 0.42, "xs": [-0.11, 0.11]},
        "cabin": {"xOffset": -0.24, "yOffset": -0.22, "zOffset": 0.26},
        "lamps": {"head": {"x": 0.74, "y": 0.35, "w": 0.18, "h": 0.28, "style": "blade"},
                  "tail": {"x": 0.55, "y": 0.48, "len": 0.72, "style": "full-blade"}},
        "wheelHint": {"fZFrac": 0.60, "rZFrac": -0.64, "rFrac": 0.305, "xInset": 0.13},
        "lods": [70000, 26000, 9000],
    },
    "vortex_f27": {
        "name": "Vortex F1-27 Grand Prix",
        "cardSource": "Formula_1_car_parked_on_3e5491cb.jpg",
        "paint": "0xe6ebf0",
        "accent": "0x0c7a6e",
        "openWheel": True,
        "wheelStyle": "forged-dark",
        "paintMatch": {"mode": "lab", "rgb": [230, 235, 240], "dist": 26, "satMax": 0.16, "valMin": 0.68},
        "glassBox": None,
        "headBox": None,
        "tailBox": {"x": [0.0, 0.16], "y": [0.22, 0.52], "z": [-1.02, -0.78]},
        "engine": {"z": -0.90, "layout": "mid-v8", "arch": "v12", "texUrl": "/games/apex/tex/engines/supercar_v12.jpg"},
        "exhaust": {"z": -2.40, "y": 0.42, "xs": [0.0]},
        "cabin": {"xOffset": -0.40, "yOffset": -0.38, "zOffset": 0.30},
        "lamps": {"tail": {"x": 0.0, "y": 0.34, "len": 0.12, "style": "twin-bar"}},
        "wheelHint": {"fZFrac": 0.56, "rZFrac": -0.66, "rFrac": 0.315, "xInset": 0.16},
        "lods": [72000, 28000, 9500],
    },
    "vortex_gt42": {
        "name": "Vortex 42 Trans-Am GT",
        "cardSource": "Muscle_race_car_in_studio_f0661843.jpg",
        "paint": "0x183050",
        "accent": "0xf09a18",
        "openWheel": False,
        "wheelStyle": "forged-dark",
        "paintMatch": {"mode": "hsv", "hue": 214, "hueTol": 26, "satMin": 0.25, "valMin": 0.12, "valMax": 0.58},
        "glassBox": {"x": [0.0, 0.78], "y": [0.58, 0.94], "z": [-0.62, 0.36]},
        "headBox": {"x": [0.46, 0.94], "y": [0.38, 0.58], "z": [0.78, 1.02]},
        "tailBox": {"x": [0.34, 0.92], "y": [0.44, 0.65], "z": [-1.02, -0.82]},
        "engine": {"z": 1.30, "layout": "front-v8", "arch": "v8-na", "texUrl": "/games/apex/tex/engines/muscle_v8.jpg"},
        "exhaust": {"z": -2.30, "y": 0.22, "xs": [-0.55, 0.55]},
        "cabin": {"yOffset": -0.10, "zOffset": -0.06},
        "lamps": {"head": {"x": 0.68, "y": 0.66, "w": 0.32, "h": 0.09, "style": "swept"},
                  "tail": {"x": 0.62, "y": 0.76, "len": 0.38, "style": "twin-bar"}},
        "wheelHint": {"fZFrac": 0.62, "rZFrac": -0.58, "rFrac": 0.260, "xInset": 0.13},
        "lods": [70000, 26000, 9000],
    },
    "apex_sw08": {
        "name": "Apex 08 Speedway",
        "cardSource": "Race_car_in_studio_d251cbd7.jpg",
        "paint": "0x0e54a8",
        "accent": "0xf56614",
        "openWheel": True,
        "wheelStyle": "forged-dark",
        "paintMatch": {"mode": "hsv", "hue": 212, "hueTol": 26, "satMin": 0.35, "valMin": 0.18, "valMax": 0.85},
        "glassBox": {"x": [0.0, 0.36], "y": [0.48, 0.84], "z": [-0.08, 0.42]},
        "headBox": None,
        "tailBox": {"x": [0.0, 0.16], "y": [0.22, 0.52], "z": [-1.02, -0.78]},
        "engine": {"z": -0.85, "layout": "mid-v8", "arch": "v6-tt", "texUrl": "/games/apex/tex/engines/v6_suv_sport.jpg"},
        "exhaust": {"z": -2.30, "y": 0.34, "xs": [0.0]},
        "cabin": {"xOffset": -0.40, "yOffset": -0.34, "zOffset": 0.32},
        "lamps": {"tail": {"x": 0.0, "y": 0.34, "len": 0.12, "style": "twin-bar"}},
        "wheelHint": {"fZFrac": 0.50, "rZFrac": -0.66, "rFrac": 0.295, "xInset": 0.16},
        "lods": [72000, 28000, 9500],
    },
    "kinetix_r33": {
        "name": "Kinetix Spec-33 Road Racer",
        "cardSource": "Race_car_parked_on_asphalt_ace80259.jpg",
        "paint": "0xb5bbc2",
        "accent": "0xc49532",
        "openWheel": True,
        "wheelStyle": "forged-dark",
        "paintMatch": {"mode": "lab", "rgb": [181, 187, 194], "dist": 28, "satMax": 0.16, "valMin": 0.52},
        "glassBox": {"x": [0.0, 0.36], "y": [0.48, 0.84], "z": [-0.08, 0.42]},
        "headBox": None,
        "tailBox": {"x": [0.0, 0.16], "y": [0.22, 0.52], "z": [-1.02, -0.78]},
        "engine": {"z": -0.85, "layout": "mid-v8", "arch": "v10", "texUrl": "/games/apex/tex/engines/supercar_v10.jpg"},
        "exhaust": {"z": -2.28, "y": 0.34, "xs": [0.0]},
        "cabin": {"xOffset": -0.40, "yOffset": -0.36, "zOffset": 0.32},
        "lamps": {"tail": {"x": 0.0, "y": 0.34, "len": 0.12, "style": "twin-bar"}},
        "wheelHint": {"fZFrac": 0.52, "rZFrac": -0.66, "rFrac": 0.305, "xInset": 0.16},
        "lods": [72000, 28000, 9500],
    },
    "transam_19": {
        "name": "Meridian 19 Classic Trans-Am",
        "cardSource": "Race_car_parked_on_asphalt_a2f75591.jpg",
        "paint": "0xe5decb",
        "accent": "0x661e28",
        "openWheel": False,
        "wheelStyle": "classic",
        "paintMatch": {"mode": "lab", "rgb": [229, 222, 203], "dist": 30, "satMax": 0.24, "valMin": 0.62},
        "glassBox": {"x": [0.0, 0.78], "y": [0.58, 0.94], "z": [-0.56, 0.34]},
        "headBox": {"x": [0.44, 0.92], "y": [0.38, 0.58], "z": [0.78, 1.02]},
        "tailBox": {"x": [0.42, 0.90], "y": [0.40, 0.60], "z": [-1.02, -0.82]},
        "engine": {"z": 1.28, "layout": "front-v8", "arch": "v8-na", "texUrl": "/games/apex/tex/engines/muscle_v8.jpg"},
        "exhaust": {"z": -2.24, "y": 0.22, "xs": [-0.46, 0.46]},
        "cabin": {"yOffset": -0.08, "zOffset": -0.06},
        "lamps": {"head": {"x": 0.66, "y": 0.65, "w": 0.30, "h": 0.10, "style": "u-drl"},
                  "tail": {"x": 0.64, "y": 0.68, "len": 0.30, "style": "double-u"}},
        "wheelHint": {"fZFrac": 0.60, "rZFrac": -0.58, "rFrac": 0.255, "xInset": 0.12},
        "lods": [70000, 26000, 9000],
    },
    "kronos_88": {
        "name": "Kronos 88 Group-B Coupe",
        "cardSource": "Rally_coupe_parked_in_forest_b5dbc305.jpg",
        "paint": "0xe88b1e",
        "accent": "0xf2efe9",
        "openWheel": False,
        "wheelStyle": "forged",
        "paintMatch": {"mode": "hsv", "hue": 32, "hueTol": 22, "satMin": 0.45, "valMin": 0.35, "valMax": 0.98},
        "glassBox": {"x": [0.0, 0.80], "y": [0.58, 0.92], "z": [-0.62, 0.40]},
        "headBox": {"x": [0.16, 0.90], "y": [0.34, 0.58], "z": [0.78, 1.02]},
        "tailBox": {"x": [0.34, 0.92], "y": [0.40, 0.62], "z": [-1.02, -0.82]},
        "engine": {"z": 1.15, "layout": "front-v8", "arch": "i5-turbo", "texUrl": "/games/apex/tex/engines/turbo_i5.jpg"},
        "exhaust": {"z": -2.04, "y": 0.24, "xs": [-0.36]},
        "cabin": {"yOffset": 0.02, "zOffset": -0.08},
        "lamps": {"head": {"x": 0.55, "y": 0.66, "w": 0.42, "h": 0.14, "style": "u-drl"},
                  "tail": {"x": 0.62, "y": 0.72, "len": 0.36, "style": "twin-bar"}},
        "wheelHint": {"fZFrac": 0.60, "rZFrac": -0.54, "rFrac": 0.235, "xInset": 0.13},
        "lods": [70000, 26000, 9000],
    },
    "vortex_wrc05": {
        "name": "Vortex AWD-05 Rally Hatch",
        "cardSource": "Rally_hatchback_race_car_showcase_ab138966.jpg",
        "paint": "0xeef2f6",
        "accent": "0x0ca6d8",
        "openWheel": False,
        "wheelStyle": "forged",
        "paintMatch": {"mode": "lab", "rgb": [238, 242, 246], "dist": 24, "satMax": 0.14, "valMin": 0.72},
        "glassBox": {"x": [0.0, 0.80], "y": [0.58, 0.92], "z": [-0.72, 0.44]},
        "headBox": {"x": [0.18, 0.90], "y": [0.36, 0.62], "z": [0.78, 1.02]},
        "tailBox": {"x": [0.38, 0.92], "y": [0.46, 0.68], "z": [-1.02, -0.82]},
        "engine": {"z": 1.18, "layout": "front-v8", "arch": "i5-turbo", "texUrl": "/games/apex/tex/engines/turbo_i5.jpg"},
        "exhaust": {"z": -2.02, "y": 0.24, "xs": [-0.46, 0.46]},
        "cabin": {"yOffset": 0.04, "zOffset": -0.08},
        "lamps": {"head": {"x": 0.58, "y": 0.72, "w": 0.36, "h": 0.14, "style": "u-drl"},
                  "tail": {"x": 0.64, "y": 0.84, "len": 0.32, "style": "double-u"}},
        "wheelHint": {"fZFrac": 0.62, "rZFrac": -0.58, "rFrac": 0.235, "xInset": 0.13},
        "lods": [70000, 26000, 9000],
    },
}


def load_cutout_filled(path: Path, flip_x: bool = False, strip_white_holes: bool = False) -> np.ndarray:
    """Load an RGBA cutout, optionally punch out trapped interior white blueprint paper holes
    (like gaps under rear wings on non-white cars), tightly crop to solid silhouette, erode 3px
    edge fringe, and dilate valid interior RGB pixels outward so texture projection never pulls halo."""
    im = cv.imread(str(path), cv.IMREAD_UNCHANGED)
    if im is None:
        raise FileNotFoundError(path)
    if flip_x:
        im = cv.flip(im, 1)
    if im.shape[2] == 4:
        alpha = im[:, :, 3] > 128
        rgb = cv.cvtColor(im[:, :, :3], cv.COLOR_BGR2RGB)
    else:
        alpha = np.ones(im.shape[:2], bool)
        rgb = cv.cvtColor(im, cv.COLOR_BGR2RGB)

    if strip_white_holes:
        # Remove trapped pure-paper-white blueprint holes surrounded by dark carbon/wing struts
        # (protects white race numerals because numerals sit inside saturated/bright livery boxes).
        rf = rgb.astype(np.float32) / 255.0
        mx, mn = rf.max(2), rf.min(2)
        sat = (mx - mn) / np.maximum(mx, 1e-6)
        paper = alpha & (mx > 0.80) & (sat < 0.08)
        nlab, labels, stats, _ = cv.connectedComponentsWithStats(paper.astype(np.uint8), connectivity=8)
        for cid in range(1, nlab):
            if stats[cid, cv.CC_STAT_AREA] < 100:
                continue
            comp = labels == cid
            ring = ndimage.binary_dilation(comp, iterations=4) & (~comp) & alpha
            if ring.sum() < 20:
                continue
            # Dark low-sat surrounding ring (carbon wing endplates/deck) => blueprint background hole
            if float(np.median(mx[ring])) < 0.44 and float(np.median(sat[ring])) < 0.28:
                alpha[comp] = False

    # Compute tight crop bbox from a 7px-opened mask so thin callout pointers or radio
    # antennae sticking past the bodywork never shift UV projection coordinates.
    solid = ndimage.binary_opening(alpha, structure=np.ones((7, 7), bool))
    ys, xs = np.nonzero(solid if solid.sum() > 200 else alpha)
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    rgb = rgb[y0:y1, x0:x1]
    alpha = alpha[y0:y1, x0:x1]
    # Erode 3px to drop anti-aliased light blueprint fringe, then fill outside by nearest valid interior pixel.
    inner = ndimage.binary_erosion(alpha, iterations=3)
    if inner.sum() < 200:
        inner = ndimage.binary_erosion(alpha, iterations=2)
    if inner.sum() < 100:
        inner = alpha
    _, (iy, ix) = ndimage.distance_transform_edt(~inner, return_indices=True)
    return rgb[iy, ix]


def write_card_jpg(cid: str, prof: dict, out_dir: Path) -> bool:
    """Write a crisp 16:9 960x540 garage/showroom card thumbnail from the car's showcase render."""
    src_name = prof.get("cardSource")
    src = SRC_DIR / src_name if src_name else None
    if not src or not src.is_file():
        return False
    im = Image.open(src).convert("RGB")
    tw, th = 960, 540
    w, h = im.size
    target_ratio = tw / th
    cur_ratio = w / max(h, 1)
    if cur_ratio > target_ratio:
        nw = int(round(h * target_ratio))
        x0 = (w - nw) // 2
        im = im.crop((x0, 0, x0 + nw, h))
    elif cur_ratio < target_ratio:
        nh = int(round(w / target_ratio))
        y0 = (h - nh) // 2
        im = im.crop((0, y0, w, y0 + nh))
    im = im.resize((tw, th), Image.Resampling.LANCZOS)
    im.save(out_dir / "card.jpg", quality=88, optimize=True)
    return True


def measure_wheels(v: np.ndarray, prof: dict) -> dict:
    """Measure front & rear axle positions and tyre radii directly from the fitted mesh,
    guided by ground-contact lobes so front splitters/wings and rear diffusers never skew Z."""
    bmin, bmax = v.min(0), v.max(0)
    halfW = float(max(abs(bmin[0]), abs(bmax[0])))
    H = float(bmax[1] - bmin[1])
    halfL = float(max(abs(bmin[2]), abs(bmax[2])))
    hint = prof["wheelHint"]
    r_nom = float(np.clip(hint["rFrac"] * H, 0.30, 0.40))
    open_w = bool(prof["openWheel"])

    out = {}
    for end, frac in (("front", hint["fZFrac"]), ("rear", hint["rZFrac"])):
        z_guess = frac * halfL
        if open_w:
            # Open-wheel: at mid-tyre height (0.24..0.58 m) and outboard (>74% halfW), the ONLY
            # geometry present is the exposed tyre itself — immune to wings, floor and sidepods!
            mid = v[
                (np.abs(v[:, 0]) > halfW * 0.74)
                & (np.abs(v[:, 2] - z_guess) < 0.58)
                & (v[:, 1] > 0.24)
                & (v[:, 1] < 0.58)
            ]
            if len(mid) >= 20:
                z_lo, z_hi = float(np.percentile(mid[:, 2], 1)), float(np.percentile(mid[:, 2], 99))
                zc = (z_lo + z_hi) * 0.5
                zr = (z_hi - z_lo) * 0.5
                outer_x = float(np.percentile(np.abs(mid[:, 0]), 98))
                half_tyre = 0.195 if end == "rear" else 0.170
                xc = outer_x - half_tyre
                ty = v[
                    (np.abs(v[:, 0]) > halfW * 0.74)
                    & (np.abs(v[:, 2] - zc) < 0.14)
                    & (v[:, 1] < 0.88)
                ]
                r_est = float(np.clip((ty[:, 1].max() - ty[:, 1].min()) * 0.5, 0.32, 0.39)) if len(ty) >= 15 else r_nom
            else:
                zc, zr, xc, r_est = z_guess, r_nom * 1.2, halfW - hint["xInset"], r_nom
            out[end] = {"z": round(zc, 3), "x": round(xc, 3), "r": round(r_est, 3), "zr": round(zr, 3)}
            continue

        # Closed-wheel: look for lowest-Y vertices near the outer flanks within ±0.42 m of z_guess.
        band = v[
            (np.abs(v[:, 0]) > halfW * 0.58)
            & (np.abs(v[:, 2] - z_guess) < 0.42)
            & (v[:, 1] < 0.14)
        ]
        if len(band) >= 20:
            y_cut = np.percentile(band[:, 1], 18) + 0.03
            low = band[band[:, 1] <= y_cut]
            zc = float(np.median(low[:, 2]))
            outer_x = float(np.percentile(np.abs(band[:, 0]), 92))
            xc = outer_x - 0.135
        else:
            zc = z_guess
            xc = halfW - hint["xInset"]
        out[end] = {"z": round(zc, 3), "x": round(xc, 3), "r": round(r_nom, 3), "zr": round(r_nom, 3)}

    r_avg = round((out["front"]["r"] + out["rear"]["r"]) * 0.5, 3)
    # Give open-wheel slicks a realistic full-profile stance (+4% over baked rim height)
    r_wheel = round(r_avg * (1.05 if open_w else 1.0), 3)
    scale = round(r_wheel / 0.355, 3)
    return {
        "frontZ": out["front"]["z"],
        "rearZ": out["rear"]["z"],
        "frontX": out["front"]["x"],
        "rearX": out["rear"]["x"],
        "scale": scale,
        "discardR": round(r_wheel * 1.05, 3),
        "centreY": r_wheel,
        "tyreR": r_wheel,
        "rimR": round(r_wheel * 0.70, 3),
        "style": prof["wheelStyle"],
        "_frontZr": out["front"]["zr"],
        "_rearZr": out["rear"]["zr"],
    }


def cut_wheels(v: np.ndarray, f: np.ndarray, W: dict, open_wheel: bool):
    """Remove baked wheels cleanly along smooth iso-lines so real spinning Apex wheels mount
    with crisp wheel arches (closed-wheel) or intact wishbones & zero tyre remnants (open-wheel)."""
    v = v.astype(np.float64)
    f = f.astype(np.int64)
    halfW = float(np.abs(v[:, 0]).max())
    for end, az, ax, azr in (
        ("front", W["frontZ"], W["frontX"], W.get("_frontZr", W["tyreR"])),
        ("rear", W["rearZ"], W["rearX"], W.get("_rearZr", W["tyreR"])),
    ):
        if open_wheel:
            # Elliptical tyre volume covering the entire baked open-wheel tyre drum + inner brake rim,
            # while preserving front wing, rear wing, sidepods and inboard wishbone roots cleanly.
            rz = max(azr, W["tyreR"]) + (0.085 if end == "rear" else 0.055)
            ry = W["tyreR"] * 1.20
            x_in = halfW * (0.50 if end == "rear" else 0.54)
            d_ell = np.hypot((v[:, 2] - az) / rz, (v[:, 1] - W["centreY"]) / ry)
            in_x = np.clip((np.abs(v[:, 0]) - (x_in - 0.03)) / 0.06, 0.0, 1.0)
            in_r = np.clip((1.05 - d_ell) / 0.08, 0.0, 1.0)
            s = np.minimum(in_x, in_r)
        else:
            r_cut = W["tyreR"] * 1.06
            x_in = ax - 0.21
            d = np.hypot(v[:, 2] - az, v[:, 1] - W["centreY"])
            in_x = np.clip((np.abs(v[:, 0]) - (x_in - 0.04)) / 0.08, 0.0, 1.0)
            in_r = np.clip(((r_cut + 0.03) - d) / 0.06, 0.0, 1.0)
            s = np.minimum(in_x, in_r)
        sel = np.ones(len(f), bool)
        v, s, f, _, inside = cut_iso(v, f, s, sel)
        f = f[~inside]
        used, inv = np.unique(f, return_inverse=True)
        v = v[used]
        f = inv.reshape(-1, 3)

    # Keep only meaningful connected components (drop tiny floating wheel slivers < 0.3% of faces)
    m = trimesh.Trimesh(vertices=v, faces=f, process=False)
    parts = m.split(only_watertight=False)
    if len(parts) > 1:
        total = len(f)
        keep = [p for p in parts if len(p.faces) >= max(40, int(total * 0.0025))]
        if keep:
            m = trimesh.util.concatenate(keep)
    return np.asarray(m.vertices, np.float64), np.asarray(m.faces, np.int64)


def decimate_mesh(v: np.ndarray, f: np.ndarray, target_faces: int):
    """Quadric edge collapse via pymeshlab (preserves sharp creases & silhouette cleanly)."""
    if len(f) <= target_faces:
        return v.copy(), f.copy()
    import pymeshlab

    ms = pymeshlab.MeshSet()
    ms.add_mesh(pymeshlab.Mesh(v, f))
    ms.meshing_decimation_quadric_edge_collapse(
        targetfacenum=target_faces,
        preserveboundary=True,
        preservenormal=True,
        preservetopology=False,
        planarquadric=True,
        optimalplacement=True,
    )
    out = ms.current_mesh()
    return np.asarray(out.vertex_matrix(), np.float64), np.asarray(out.face_matrix(), np.int64)


# 6 non-overlapping orthographic UV charts in [0, 1]^2 (v=1 is image TOP, matching scancar.ts!)
# Each entry: (u0, u1, v0, v1)
CHARTS = {
    0: (0.015, 0.485, 0.515, 0.985),  # top (+Y)
    1: (0.515, 0.985, 0.675, 0.985),  # left flank (+X, nose left -> right_fsheet)
    2: (0.515, 0.985, 0.345, 0.655),  # right flank (-X, nose right -> flipped right_fsheet or cut1)
    3: (0.015, 0.485, 0.265, 0.485),  # front (+Z)
    4: (0.015, 0.485, 0.015, 0.235),  # back (-Z)
    5: (0.515, 0.985, 0.015, 0.315),  # underbody (-Y)
}


def build_visibility_buffers(v: np.ndarray, f: np.ndarray, bounds: tuple, res: int = 256) -> dict:
    """Build 5 orthographic frontmost-depth Z-buffers from the dense pre-decimation mesh so
    UV chart projection never shoots front headlights onto recessed sidepods/rear fenders or
    tail lamps onto forward-occluded surfaces."""
    bmin, bmax = bounds
    ext = np.maximum(bmax - bmin, 1e-6)
    v0, v1, v2 = v[f[:, 0]], v[f[:, 1]], v[f[:, 2]]
    pts = np.vstack([
        v0, v1, v2,
        (v0 + v1) * 0.5, (v1 + v2) * 0.5, (v2 + v0) * 0.5,
        (v0 + v1 + v2) / 3.0,
    ])
    ix = np.clip(((pts[:, 0] - bmin[0]) / ext[0] * (res - 1)).astype(np.int32), 0, res - 1)
    iy = np.clip(((pts[:, 1] - bmin[1]) / ext[1] * (res - 1)).astype(np.int32), 0, res - 1)
    iz = np.clip(((pts[:, 2] - bmin[2]) / ext[2] * (res - 1)).astype(np.int32), 0, res - 1)

    def make_buf(a: np.ndarray, b: np.ndarray, depth: np.ndarray) -> np.ndarray:
        buf = np.full((res, res), -1e9, np.float32)
        np.maximum.at(buf, (a, b), depth.astype(np.float32))
        # Take local 3x3 min over VALID neighbours so slanted silhouette edges never false-occlude.
        valid = buf > -1e8
        padded = np.where(valid, buf, 1e9)
        mn = ndimage.minimum_filter(padded, size=3)
        return np.where(valid, np.minimum(buf, mn), -1e9)

    return {
        "res": res,
        0: make_buf(iz, ix, pts[:, 1]),    # top (+Y)
        1: make_buf(iy, iz, pts[:, 0]),    # left (+X)
        2: make_buf(iy, iz, -pts[:, 0]),   # right (-X)
        3: make_buf(iy, ix, pts[:, 2]),    # front (+Z)
        4: make_buf(iy, ix, -pts[:, 2]),   # back (-Z)
    }


def assign_charts_and_uvs(v: np.ndarray, f: np.ndarray, bounds: tuple, zbufs: dict, open_wheel: bool = False, W: dict | None = None):
    """Assign each triangle to one of 6 clean orthographic charts gated by real 3D Z-buffer
    visibility from the PRE-CUT mesh (so tyres/fenders naturally occlude surfaces behind them!)
    and compute per-corner UVs strictly from normalised car-frame coordinates."""
    bmin, bmax = bounds
    ext = np.maximum(bmax - bmin, 1e-6)
    halfW = float(max(abs(bmin[0]), abs(bmax[0])))
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    fn = fn / np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    fc = v[f].mean(1)
    res = zbufs["res"]
    fx = np.clip(((fc[:, 0] - bmin[0]) / ext[0] * (res - 1)).astype(np.int32), 0, res - 1)
    fy = np.clip(((fc[:, 1] - bmin[1]) / ext[1] * (res - 1)).astype(np.int32), 0, res - 1)
    fz = np.clip(((fc[:, 2] - bmin[2]) / ext[2] * (res - 1)).astype(np.int32), 0, res - 1)

    vis_top = fc[:, 1] >= zbufs[0][fz, fx] - 0.09
    vis_left = fc[:, 0] >= zbufs[1][fy, fz] - 0.09
    vis_right = (-fc[:, 0]) >= zbufs[2][fy, fz] - 0.09
    vis_front = fc[:, 2] >= zbufs[3][fy, fx] - 0.08
    vis_back = (-fc[:, 2]) >= zbufs[4][fy, fx] - 0.08

    # Open-wheel protection: exposed front/rear tyres sit directly in front of the nose cone,
    # wishbones and rear coke-bottle bodywork in side/front/back photos. Never project 2D tyres
    # onto the chassis behind the removed wheels!
    in_wheel_side = np.zeros(len(f), bool)
    wishbone = np.zeros(len(f), bool)
    if open_wheel and W:
        cy = float(W["centreY"])
        ry = float(W["tyreR"]) * 1.18
        rz = float(W["tyreR"]) * 1.26
        for az in (W["frontZ"], W["rearZ"]):
            in_disk = np.hypot((fc[:, 2] - az) / rz, (fc[:, 1] - cy) / ry) < 1.0
            in_wheel_side |= in_disk
        # Mask side photos completely inside the front & rear wheel zones
        vis_left = vis_left & (~in_wheel_side)
        vis_right = vis_right & (~in_wheel_side)
        # Mask front/back photos on outboard regions behind the front/rear wheels (sidepod leading/trailing edges)
        vis_front = vis_front & ~((np.abs(fc[:, 0]) > halfW * 0.42) & (fc[:, 2] < W["frontZ"] + 0.15))
        vis_back = vis_back & ~((np.abs(fc[:, 0]) > halfW * 0.42) & (fc[:, 2] > W["rearZ"] - 0.15))
        # Outboard suspension arms/wishbones next to the wheels -> crisp dark satin carbon
        wishbone = in_wheel_side & (np.abs(fc[:, 0]) > halfW * 0.34) & (fc[:, 1] < cy * 1.85)

    nx, ny, nz = fn[:, 0], fn[:, 1], fn[:, 2]
    # Score each camera by normal alignment * visibility; slight bonus for top & flanks over nose/tail
    top_score = np.where(vis_top & (ny > 0.15), ny * 1.06, -1.0)
    if open_wheel and W:
        # On the nose cone & coke-bottle engine cover hidden behind open wheels, let the unobstructed
        # top view wrap smoothly down onto the vertical chassis sides so livery colours match seamlessly!
        nose_or_cover = in_wheel_side & (~wishbone) & (np.abs(fc[:, 0]) <= halfW * 0.44) & (ny > -0.28)
        top_score = np.where(nose_or_cover, np.maximum(top_score, 0.42 + ny * 0.45), top_score)

    scores = np.stack([
        top_score,
        np.where(vis_left & (nx > 0.15), nx * 1.02, -1.0),
        np.where(vis_right & (-nx > 0.15), -nx * 1.02, -1.0),
        np.where(vis_front & (nz > 0.25), nz * 0.96, -1.0),
        np.where(vis_back & (-nz > 0.25), -nz * 0.96, -1.0),
    ], axis=1)

    best_score = scores.max(axis=1)
    chart = scores.argmax(axis=1).astype(np.int32)
    under = ((ny < -0.50) & (fc[:, 1] < bmin[1] + 0.36 * ext[1])) | (best_score < 0.14) | wishbone
    chart[under] = 5

    # One pass of face-adjacency majority smoothing to clean isolated 1-triangle speckles on curved fillets
    edges = np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]])
    edges = np.sort(edges, axis=1)
    fid = np.tile(np.arange(len(f), dtype=np.int32), 3)
    order = np.lexsort((edges[:, 1], edges[:, 0]))
    es, fs = edges[order], fid[order]
    same = (es[:-1, 0] == es[1:, 0]) & (es[:-1, 1] == es[1:, 1])
    fa, fb = fs[:-1][same], fs[1:][same]
    votes = np.zeros((len(f), 6), np.int32)
    np.add.at(votes, (fa, chart[fb]), 1)
    np.add.at(votes, (fb, chart[fa]), 1)
    maj = votes.argmax(axis=1)
    # Only flip an isolated triangle when >= 2 of its 3 neighbours agree on a chart that is valid for it
    maj_cnt = votes[np.arange(len(f)), maj]
    isolated = (votes[np.arange(len(f)), chart] == 0) & (maj_cnt >= 2)
    valid_maj = np.where(maj < 5, scores[np.arange(len(f)), np.minimum(maj, 4)] > 0.05, True)
    chart = np.where(isolated & valid_maj, maj, chart)

    # Split vertices per chart so seam edges never interpolate across charts
    nv = len(v)
    out_v = []
    out_uv = []
    out_f = np.zeros_like(f)
    out_n = []
    vn = face_vertex_normals(v, f)

    cursor = 0
    for cid in range(6):
        mask = chart == cid
        if not mask.any():
            continue
        sub_f = f[mask]
        used, inv = np.unique(sub_f, return_inverse=True)
        pts = v[used]
        nrm = vn[used]
        u0, u1, v0, v1 = CHARTS[cid]
        # Normalised [0, 1] coordinates in car bounding box
        tx = np.clip((pts[:, 0] - bmin[0]) / ext[0], 0.0, 1.0)  # 0 = -X (right), 1 = +X (left)
        ty = np.clip((pts[:, 1] - bmin[1]) / ext[1], 0.0, 1.0)  # 0 = ground,     1 = roof
        tz = np.clip((pts[:, 2] - bmin[2]) / ext[2], 0.0, 1.0)  # 0 = tail (-Z),  1 = nose (+Z)

        # Remember: v_uv = 1 -> image TOP (row 0); v_uv = 0 -> image BOTTOM (row H-1).
        if cid == 0:  # top_fsheet: nose (+Z) at BOTTOM (v=v0), tail (-Z) at TOP (v=v1), +X at RIGHT (u=u1)
            lu = tx
            lv = 1.0 - tz
        elif cid == 1:  # left flank (+X, looking -X): nose (+Z) at LEFT (u=u0), +Y at TOP (v=v1)
            lu = 1.0 - tz
            lv = ty
        elif cid == 2:  # right flank (-X, looking +X): nose (+Z) at RIGHT (u=u1), +Y at TOP (v=v1)
            lu = tz
            lv = ty
        elif cid == 3:  # front (+Z, looking -Z): +X at RIGHT (u=u1), +Y at TOP (v=v1)
            lu = tx
            lv = ty
        elif cid == 4:  # back (-Z, looking +Z): +X at LEFT (u=u0), +Y at TOP (v=v1)
            lu = 1.0 - tx
            lv = ty
        else:  # underbody: dark carbon slab
            lu = tx
            lv = tz

        uv = np.stack([u0 + lu * (u1 - u0), v0 + lv * (v1 - v0)], axis=1)
        out_v.append(pts)
        out_n.append(nrm)
        out_uv.append(uv)
        out_f[mask] = inv.reshape(-1, 3) + cursor
        cursor += len(used)

    return (
        np.vstack(out_v),
        np.vstack(out_n),
        np.vstack(out_uv),
        out_f,
    )


def bake_atlas(folder: Path, prof: dict, size: int = 2048):
    """Bake 2048x2048 base, mr (glTF G=roughness, B=metalness), and flat nrm maps directly
    from the car's crisp orthographic sheet cutouts (plus un-mirrored right-flank turntable
    cutout when available and clean)."""
    views = folder / "views"
    strip_wh = prof["paintMatch"]["mode"] == "hsv"
    top_img = load_cutout_filled(views / "top_fsheet.png", strip_white_holes=strip_wh)
    left_img = load_cutout_filled(views / "right_fsheet.png", strip_white_holes=strip_wh)  # nose left = car's +X left flank!
    front_img = load_cutout_filled(views / "front_fsheet.png", strip_white_holes=strip_wh)
    back_img = load_cutout_filled(views / "back_fsheet.png", strip_white_holes=strip_wh)

    # For the right flank (-X, nose pointing right): if an un-mirrored turntable left cutout
    # exists, we can optionally blend or use flipped right_fsheet. Check turntable.json:
    # Blueprint right_fsheet is 100% orthographic and matches top/front/back lighting identically;
    # for cars with asymmetric side numbers we prefer un-mirrored turntable cut1 if available
    # and color-normalised to right_fsheet so numbers read forward on BOTH sides!
    tt_json = folder / "turntable.json"
    use_tt_right = False
    right_img = load_cutout_filled(views / "right_fsheet.png", flip_x=True, strip_white_holes=strip_wh)
    if tt_json.is_file():
        tt = json.loads(tt_json.read_text())
        if "left" in tt.get("frames", {}) and "left" not in tt.get("mirror", {}):
            cut1 = views / f"cut{tt['indices']['left']}.png"
            if cut1.is_file():
                cand = load_cutout_filled(cut1, strip_white_holes=strip_wh)
                # Match global colour mean/std gently to left_img so both flanks shade identically
                l_f = left_img.astype(np.float32)
                c_f = cand.astype(np.float32)
                lm, ls = l_f.mean((0, 1)), np.maximum(l_f.std((0, 1)), 12.0)
                cm, cs = c_f.mean((0, 1)), np.maximum(c_f.std((0, 1)), 12.0)
                matched = np.clip((c_f - cm) * (ls / cs) + lm, 0, 255).astype(np.uint8)
                right_img = matched
                use_tt_right = True

    base = np.full((size, size, 3), 26, np.uint8)
    mask = np.zeros((size, size), bool)

    def place(cid: int, img: np.ndarray):
        u0, u1, v0, v1 = CHARTS[cid]
        # v_uv = 1 is row 0 (top); v_uv = 0 is row size-1 (bottom).
        x0 = int(round(u0 * size))
        x1 = int(round(u1 * size))
        y0 = int(round((1.0 - v1) * size))
        y1 = int(round((1.0 - v0) * size))
        rz = cv.resize(img, (x1 - x0, y1 - y0), interpolation=cv.INTER_AREA)
        base[y0:y1, x0:x1] = rz
        mask[y0:y1, x0:x1] = True

    place(0, top_img)
    place(1, left_img)
    place(2, right_img)
    place(3, front_img)
    place(4, back_img)
    # Chart 5 (underbody): dark satin carbon floor
    u0, u1, v0, v1 = CHARTS[5]
    x0, x1 = int(round(u0 * size)), int(round(u1 * size))
    y0, y1 = int(round((1.0 - v1) * size)), int(round((1.0 - v0) * size))
    base[y0:y1, x0:x1] = (20, 22, 26)
    mask[y0:y1, x0:x1] = True

    # Build physical metallic-roughness map (glTF: R=AO/unused, G=roughness, B=metalness)
    # Glossy painted stripes/numbers: rough ~0.24, metal ~0.30
    # Dark carbon/aero/grilles: rough ~0.42..0.68, metal ~0.18..0.32
    fbase = base.astype(np.float32) / 255.0
    mx = fbase.max(2)
    mn = fbase.min(2)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    # Painted livery graphics have either high value or high saturation
    glossy = np.clip((mx - 0.22) * 2.5 + sat * 1.4, 0.0, 1.0)
    rough = np.where(mx < 0.14, 0.68, 0.44 - 0.20 * glossy)  # 0.24 glossy graphics, 0.44 satin carbon, 0.68 deep matte vents
    metal = np.where(mx < 0.14, 0.10, 0.24 + 0.14 * glossy)
    mr = np.zeros((size, size, 3), np.uint8)
    mr[:, :, 0] = 255
    mr[:, :, 1] = np.clip(rough * 255, 45, 210).astype(np.uint8)
    mr[:, :, 2] = np.clip(metal * 255, 15, 130).astype(np.uint8)

    # Pad rectangular chart gutters cleanly via exact nearest-pixel EDT (fast & low-RAM, zero mip bleed!)
    _, (iy, ix) = ndimage.distance_transform_edt(~mask, return_indices=True)
    base = base[iy, ix]
    mr = mr[iy, ix]
    nrm = np.full((size, size, 3), (128, 128, 255), np.uint8)
    return base, nrm, mr, use_tt_right


def compute_zone_masks(base: np.ndarray, prof: dict) -> dict:
    """Compute smooth float zone masks in UV atlas space for paint, glass-dark, bright LEDs, and red lamps."""
    a = base.astype(np.float32) / 255.0
    r, g, b = a[:, :, 0], a[:, :, 1], a[:, :, 2]
    mx, mn = a.max(2), a.min(2)
    sat = (mx - mn) / np.maximum(mx, 1e-6)
    hue = (np.degrees(np.arctan2(np.sqrt(3.0) * (g - b), 2.0 * r - g - b)) + 360.0) % 360.0

    pm = prof["paintMatch"]
    if pm["mode"] == "hsv":
        dh = np.abs(((hue - pm["hue"] + 180.0) % 360.0) - 180.0)
        paint = (dh < pm["hueTol"]) & (sat > pm["satMin"]) & (mx > pm["valMin"]) & (mx < pm.get("valMax", 1.0))
    else:
        target = np.array(pm["rgb"], np.float32)
        dist = np.linalg.norm(base.astype(np.float32) - target, axis=2)
        paint = (dist < pm["dist"]) & (sat < pm.get("satMax", 0.25)) & (mx > pm.get("valMin", 0.45))

    # Clean tiny paint noise specks, and keep high-contrast lettering/stripes on textured trim
    # (edges with strong local luminance gradient stay on trim so race numbers remain razor-sharp!)
    gray = 0.299 * r + 0.587 * g + 0.114 * b
    gx = cv.Sobel(gray, cv.CV_32F, 1, 0, ksize=3)
    gy = cv.Sobel(gray, cv.CV_32F, 0, 1, ksize=3)
    grad = np.hypot(gx, gy)
    busy = ndimage.binary_dilation(grad > 0.35, iterations=3)
    paint = paint & (~busy)
    paint = ndimage.binary_opening(paint, iterations=2)
    paint = ndimage.binary_closing(paint, iterations=2)

    # Low-sat dark OR studio-reflected window texels inside glassBox (paint_f excluded later)
    glass_vmax = 0.84 if pm["mode"] == "hsv" else 0.54
    dark_glass = (mx < glass_vmax) & (sat < 0.22)
    # Bright white/cool LEDs (headlamp candidate)
    bright = (mx > 0.62) & (sat < 0.32)
    # Red tail lamps
    red = ((((hue + 18.0) % 360.0) < 38.0) & (sat > 0.38) & (mx > 0.18))
    red = ndimage.binary_closing(red, iterations=3)

    blur = lambda m: ndimage.gaussian_filter(m.astype(np.float32), 1.4)
    return {
        "paint": blur(paint),
        "dark": blur(dark_glass),
        "bright": blur(bright),
        "red": blur(red),
    }


def sample_bilinear(img: np.ndarray, uv: np.ndarray) -> np.ndarray:
    """Sample float HxW image at Three.js/scancar UVs where v=1 is row 0 (top)."""
    h, w = img.shape
    x = np.clip(uv[:, 0] * (w - 1), 0.0, w - 1.0)
    y = np.clip((1.0 - uv[:, 1]) * (h - 1), 0.0, h - 1.0)
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    fx, fy = x - x0, y - y0
    return (
        img[y0, x0] * (1 - fx) * (1 - fy)
        + img[y0, x1] * fx * (1 - fy)
        + img[y1, x0] * (1 - fx) * fy
        + img[y1, x1] * fx * fy
    )


def norm_box_gate(P: np.ndarray, box_frac: dict | None, bounds: tuple) -> np.ndarray:
    if not box_frac:
        return np.zeros(len(P), bool)
    bmin, bmax = bounds
    halfW = max(abs(bmin[0]), abs(bmax[0]))
    H = bmax[1] - bmin[1]
    halfL = max(abs(bmin[2]), abs(bmax[2]))
    box = {}
    if "x" in box_frac:
        box["x"] = [box_frac["x"][0] * halfW, box_frac["x"][1] * halfW]
    if "y" in box_frac:
        box["y"] = [bmin[1] + box_frac["y"][0] * H, bmin[1] + box_frac["y"][1] * H]
    if "z" in box_frac:
        box["z"] = [box_frac["z"][0] * halfL, box_frac["z"][1] * halfL]
    return box_gate(P, box)


def write_zoned_glb(path: Path, prims: dict):
    """Write a clean multi-node GLB (one node/mesh per zone: paint, trim, glass, head, tail, chrome)
    matching scancar.ts loadTexturedScanCar expectations."""
    doc = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": []}],
        "nodes": [],
        "meshes": [],
        "accessors": [],
        "bufferViews": [],
        "buffers": [],
    }
    chunks = []
    byte_off = 0

    def append_arr(arr: np.ndarray, comp_type: int, acc_type: str, minmax: bool = False) -> int:
        nonlocal byte_off
        raw = np.ascontiguousarray(arr).tobytes()
        bv = len(doc["bufferViews"])
        doc["bufferViews"].append({"buffer": 0, "byteOffset": byte_off, "byteLength": len(raw)})
        chunks.append(raw)
        byte_off += len(raw)
        acc = {"bufferView": bv, "componentType": comp_type, "count": len(arr), "type": acc_type}
        if minmax:
            acc["min"] = [float(x) for x in arr.min(0)]
            acc["max"] = [float(x) for x in arr.max(0)]
        doc["accessors"].append(acc)
        return len(doc["accessors"]) - 1

    for name, (pv, pn, puv, pf) in prims.items():
        if len(pf) == 0:
            continue
        pos_acc = append_arr(pv.astype(np.float32), 5126, "VEC3", minmax=True)
        nrm_acc = append_arr(pn.astype(np.float32), 5126, "VEC3")
        uv_acc = append_arr(puv.astype(np.float32), 5126, "VEC2")
        idx_acc = append_arr(pf.reshape(-1).astype(np.uint32), 5125, "SCALAR")
        m_idx = len(doc["meshes"])
        doc["meshes"].append({
            "name": name,
            "primitives": [{"attributes": {"POSITION": pos_acc, "NORMAL": nrm_acc, "TEXCOORD_0": uv_acc}, "indices": idx_acc}],
        })
        n_idx = len(doc["nodes"])
        doc["nodes"].append({"name": name, "mesh": m_idx})
        doc["scenes"][0]["nodes"].append(n_idx)

    doc["buffers"].append({"byteLength": byte_off})
    js = json.dumps(doc, separators=(",", ":")).encode("utf-8")
    while len(js) % 4:
        js += b" "
    bin_bytes = b"".join(chunks)
    while len(bin_bytes) % 4:
        bin_bytes += b"\x00"
    total = 12 + 8 + len(js) + 8 + len(bin_bytes)
    import struct
    header = struct.pack("<III", 0x46546C67, 2, total)
    c0 = struct.pack("<II", len(js), 0x4E4F534A) + js
    c1 = struct.pack("<II", len(bin_bytes), 0x004E4942) + bin_bytes
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(header + c0 + c1)


def zone_and_fair_lod(v_in: np.ndarray, f_in: np.ndarray, masks: dict, prof: dict, bounds: tuple, zbufs: dict, W: dict, lod_idx: int) -> dict:
    """Apply 6-chart UVs, Taubin skin smoothing, bilateral normal fairing, and iso-line zone cuts."""
    v, n_init, uv, f = assign_charts_and_uvs(v_in, f_in, bounds, zbufs, open_wheel=bool(prof["openWheel"]), W=W)
    first, inv = weld(v)
    P, F, nW = v[first], inv[f], len(first)
    n0 = face_vertex_normals(P, F)

    # Sample atlas zone masks averaged over UV seam twins
    cnt = np.bincount(inv, minlength=nW).astype(np.float64)
    fld = {}
    for k, img in masks.items():
        acc = np.zeros(nW, np.float64)
        np.add.at(acc, inv, sample_bilinear(img, uv))
        fld[k] = smooth_field(acc / np.maximum(cnt, 1.0), F, nW, 1)

    paint_f = fld["paint"]
    glass_gate = norm_box_gate(P, prof.get("glassBox"), bounds) & (n0[:, 1] > -0.15)
    head_gate = norm_box_gate(P, prof.get("headBox"), bounds) & (n0[:, 2] > 0.25)
    tail_gate = norm_box_gate(P, prof.get("tailBox"), bounds) & (n0[:, 2] < -0.25)

    # Glass: dark/tinted greenhouse surfaces inside glassBox (excluding painted pillars/roof stripes)
    glass_f = smooth_field((glass_gate * np.clip(fld["dark"] * 1.4, 0, 1) * (1.0 - paint_f)).astype(np.float64), F, nW, 1)
    head_f = smooth_field((head_gate * np.clip(fld["bright"] * 1.6, 0, 1) * (1.0 - paint_f)).astype(np.float64), F, nW, 1)
    tail_f = smooth_field((tail_gate * np.clip(fld["red"] * 1.8, 0, 1)).astype(np.float64), F, nW, 1)

    # Chrome exhaust tip rings on rear
    ch = np.zeros(nW, np.float64)
    ex = prof.get("exhaust")
    if ex and ex.get("xs"):
        for ex_x in ex["xs"]:
            d = np.hypot(P[:, 0] - ex_x, P[:, 1] - ex["y"])
            ch = np.maximum(ch, ((d > 0.035) & (d < 0.075) & (P[:, 2] < ex["z"] + 0.14)).astype(np.float64))
    chrome_f = smooth_field(ch, F, nW, 1)

    # Class-A Taubin smoothing on paint + glass skin (eliminates Hunyuan clay facets while locking creases)
    skin = np.maximum(paint_f, glass_f)
    el = float(np.linalg.norm(P[F[:, 0]] - P[F[:, 1]], axis=1).mean())
    iters = max(4, min(14, int(round(10 * (0.025 / max(el, 0.01)) ** 2))))
    if (skin >= 0.5).sum() > 50:
        P2, _ = smooth_positions(P, F, n0, skin, iters, cap=0.009)
        moved = np.linalg.norm(P2 - P, axis=1) > 1e-6
        P = P2
        v = P[inv]
        nb = np.where(moved[:, None], face_vertex_normals(P, F), n0)
    else:
        nb = n0

    # Bilateral normal fairing: heavy on smooth skin, crisp on carbon/aero trim
    passes = max(3, min(16, int(round(10 * (0.025 / max(el, 0.01)) ** 2))))
    heavy = fair_normals(P, F, nb, passes, cos_t=0.74)
    light = fair_normals(P, F, n0, 2, cos_t=0.78)

    zones = ["glass", "tail", "head", "chrome", "paint"]
    fields = {"glass": glass_f, "tail": tail_f, "head": head_f, "chrome": chrome_f, "paint": paint_f}
    A = np.concatenate([v, uv, heavy[inv], light[inv]] + [fields[k][inv][:, None] for k in zones], axis=1)
    z_of = np.full(len(f), "trim", dtype=object)
    for zi, zk in enumerate(zones):
        col = 11 + zi
        sel = z_of == "trim"
        A, _, f, parent, side = cut_iso(A, f, A[:, col], sel)
        z_of = z_of[parent]
        z_of[side] = zk

    prims = {}
    for zk in ["paint", "trim", "glass", "head", "tail", "chrome"]:
        m = z_of == zk
        if not m.any():
            continue
        sf = f[m]
        used, uinv = np.unique(sf, return_inverse=True)
        pv = A[used, 0:3]
        puv = A[used, 3:5]
        # Paint, glass, chrome get liquid-smooth faired normals; trim/aero keeps crisp normals
        pn = A[used, 5:8] if zk in ("paint", "glass", "chrome") else A[used, 8:11]
        pn = pn / np.maximum(np.linalg.norm(pn, axis=1, keepdims=True), 1e-12)
        prims[zk] = (pv, pn, puv, uinv.reshape(-1, 3))
    return prims


def write_spec(cid: str, prof: dict, W: dict, bounds: tuple, use_tt_right: bool):
    bmin, bmax = bounds
    L = round(float(bmax[2] - bmin[2]), 3)
    Wd = round(float(bmax[0] - bmin[0]), 3)
    H = round(float(bmax[1] - bmin[1]), 3)
    spec_wheels = {k: v for k, v in W.items() if not k.startswith("_")}
    spec = {
        "id": cid,
        "name": prof["name"],
        "glb": f"/games/apex/car/{cid}_hy/zones/lod0.glb",
        "paint": prof["paint"],
        "accent": prof["accent"],
        "openWheel": bool(prof["openWheel"]),
        "cuts": False,
        "frame": "car frame: x across (+left), y up from ground, z along (+nose), metres, origin centred on x/z",
        "measuredFrom": f"Multi-view Hunyuan3D-2mv shell (fitted_video.glb, L={L}m W={Wd}m H={H}m, rightFlank={'turntable' if use_tt_right else 'sheet'})",
        "wheels": spec_wheels,
        "panels": {},
        "glass": {
            "belt": round(H * 0.62, 3),
            "roofEdge": round(H * 0.92, 3),
            "pillarBase": round(L * 0.18, 3),
            "pillarTop": round(L * 0.04, 3),
            "doorFront": round(L * 0.18, 3),
            "doorRear": round(-L * 0.18, 3),
            "windBase": round(L * 0.18, 3),
            "windTop": round(L * 0.04, 3),
            "rearTop": round(-L * 0.18, 3),
            "rearBase": round(-L * 0.34, 3),
            "rearBase2": round(-L * 0.32, 3),
            "sideWindow": [[-0.5, round(H * 0.65, 3)], [0.4, round(H * 0.65, 3)], [0.2, round(H * 0.90, 3)], [-0.4, round(H * 0.90, 3)]],
            "handle": [-0.2, round(H * 0.55, 3)],
        },
        "front": {"openings": []},
        "engine": prof["engine"],
        "trunk": False,
        "cabin": prof["cabin"],
        "exhaust": prof["exhaust"],
        "lamps": prof["lamps"],
        "textured": {
            "dir": f"/games/apex/car/{cid}_hy/",
            "lods": [[0, "lod0"], [16, "lod1"], [48, "lod2"]],
            "zones": "zones/",
            "liveryAtlas": True,
            "roughnessScale": 1.0,
        },
    }
    if prof["openWheel"]:
        spec["kit"] = {"cockpit": False}
    (CAR_DIR / cid / "spec.json").write_text(json.dumps(spec, indent=2) + "\n", encoding="utf-8")


def build_one(cid: str):
    t0 = time.time()
    prof = PROFILES[cid]
    folder = CAR_DIR / cid
    src_glb = folder / "fitted_video.glb"
    if not src_glb.is_file():
        raise FileNotFoundError(f"Missing {src_glb}")

    print(f"\n=== [{cid}] Building game-ready race car asset ===", flush=True)
    m = load_mesh(src_glb)
    v0 = np.asarray(m.vertices, np.float64)
    f0 = np.asarray(m.faces, np.int64)
    bounds = (v0.min(0).copy(), v0.max(0).copy())
    print(f"  source: {len(v0)} verts, {len(f0)} faces, ext={(bounds[1]-bounds[0]).round(3).tolist()}", flush=True)

    # 1. Measure & cut wheels cleanly
    W = measure_wheels(v0, prof)
    print(f"  wheels: {W}", flush=True)
    vc, fc = cut_wheels(v0, f0, W, prof["openWheel"])
    print(f"  after wheel cut: {len(vc)} verts, {len(fc)} faces", flush=True)

    # 2. Bake 2048 & 1024 PBR texture maps + KTX2 twins
    out_dir = PUB_CAR / f"{cid}_hy"
    zones_dir = out_dir / "zones"
    zones_dir.mkdir(parents=True, exist_ok=True)

    base2k, nrm2k, mr2k, use_tt_right = bake_atlas(folder, prof, size=2048)
    masks = compute_zone_masks(base2k, prof)

    from concurrent.futures import ThreadPoolExecutor

    def encode_one(task):
        size, name, arr, is_color = task
        img = arr if size == 2048 else cv.resize(arr, (size, size), interpolation=cv.INTER_AREA)
        jpg = out_dir / f"{name}_{size}.jpg"
        Image.fromarray(img).save(jpg, quality=92 if is_color else 90, subsampling=0 if not is_color else 2)
        png = out_dir / f"_tmp_{name}_{size}.png"
        Image.fromarray(img).save(png)
        status = ktx_encode(png, is_color)
        if png.with_suffix(".ktx2").is_file():
            dst_ktx = jpg.with_suffix(".ktx2")
            if dst_ktx.is_file():
                dst_ktx.unlink()
            png.with_suffix(".ktx2").rename(dst_ktx)
        png.unlink(missing_ok=True)
        return f"{name}_{size}", status

    tasks = [
        (size, name, arr, is_color)
        for size in (2048, 1024)
        for name, arr, is_color in (("base", base2k, True), ("nrm", nrm2k, False), ("mr", mr2k, False))
    ]
    with ThreadPoolExecutor(max_workers=2) as pool:
        ktx_status = dict(pool.map(encode_one, tasks))
    print(f"  textures & ktx2: {ktx_status}", flush=True)
    del base2k, nrm2k, mr2k

    # 3. Build 3 zoned & faired LODs using dense 5-camera Z-buffer visibility from the PRE-CUT mesh
    # (so tyres/fenders in the reference photos naturally occlude chassis/wishbones behind them!)
    zbufs = build_visibility_buffers(v0, f0, bounds, res=256)
    lod_stats = {}
    for li, target in enumerate(prof["lods"]):
        vl, fl = decimate_mesh(vc, fc, target)
        prims = zone_and_fair_lod(vl, fl, masks, prof, bounds, zbufs, W, li)
        glb_path = zones_dir / f"lod{li}.glb"
        write_zoned_glb(glb_path, prims)
        lod_stats[f"lod{li}"] = {k: int(len(pf)) for k, (_, _, _, pf) in prims.items()}
        print(f"  lod{li}: {lod_stats[f'lod{li}']} ({glb_path.stat().st_size // 1024} KiB)", flush=True)

    # 4. Write showroom card.jpg, spec.json & report.json
    card_ok = write_card_jpg(cid, prof, out_dir)
    write_spec(cid, prof, W, bounds, use_tt_right)
    rep = {
        "id": cid,
        "bounds": [bounds[0].round(3).tolist(), bounds[1].round(3).tolist()],
        "wheels": W,
        "lods": lod_stats,
        "ktx": ktx_status,
        "card": card_ok,
        "elapsedSec": round(time.time() - t0, 1),
    }
    (out_dir / "report.json").write_text(json.dumps(rep, indent=2) + "\n", encoding="utf-8")
    print(f"=== [{cid}] DONE in {rep['elapsedSec']} s ===", flush=True)
    import gc
    gc.collect()


def main():
    args = sys.argv[1:]
    if not args or "--all" in args:
        ids = list(PROFILES.keys())
    else:
        ids = args
    for cid in ids:
        build_one(cid)


if __name__ == "__main__":
    main()

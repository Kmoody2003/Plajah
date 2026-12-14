"""
See-through 2D Multi-Layer Character Decomposition adapter -> `plajah.rig2d/1` layers.

Target VRAM: ~6.2 GB FP16 (strict single-slot on 8 GB RTX 4070).
Decomposes a single illustration or photo into depth-ordered RGBA layers (`back_hair`, `legs`,
`back_arm`, `torso`, `head`, `front_arm`, `front_hair`) consumable by Puppet2D and Fabula Anima.
"""

import gc
import os
import sys
import time
import torch


CANONICAL_LAYER_ORDER = [
    ("back_hair", 10, "head", 0.15),
    ("legs", 20, "hips", 0.45),
    ("back_arm", 25, "rightUpperArm", 0.38),
    ("torso", 30, "chest", 0.58),
    ("head", 40, "head", 0.78),
    ("front_arm", 50, "leftUpperArm", 0.70),
    ("front_hair", 60, "head", 0.90),
]


def run(image, checkpoint_path: str, device: str = "cuda", options: dict | None = None) -> dict:
    src_root = os.environ.get("TELA3D_SRC", r"D:\Plajah Runtime\tela3d-src")
    st_repo = os.path.join(src_root, "See-through")
    if not os.path.isdir(st_repo):
        raise RuntimeError(
            f"See-through repository not found at {st_repo}. Clone ByteDance See-through into {st_repo} "
            f"for neural 2D layer inpainting (otherwise Plajah calibrated 2D puppet layers are used)."
        )
    if st_repo not in sys.path:
        sys.path.insert(0, st_repo)

    out_dir = os.path.join(os.environ.get("PLAJAH_RIG2D_CACHE", r"D:\Plajah Runtime\cache\rig2d"), str(int(time.time() * 1000)))
    os.makedirs(out_dir, exist_ok=True)

    pipe = None
    try:
        from seethrough.pipeline import SeeThroughPipeline  # type: ignore

        pipe = SeeThroughPipeline.from_pretrained(os.path.dirname(checkpoint_path), torch_dtype=torch.float16).to(device)
        with torch.inference_mode():
            layers_rgba = pipe(image.convert("RGBA")).layers

        exported = []
        for idx, (role, z_order, bone, depth) in enumerate(CANONICAL_LAYER_ORDER):
            if idx >= len(layers_rgba):
                break
            path = os.path.join(out_dir, f"{role}.png")
            layers_rgba[idx].save(path)
            exported.append({
                "id": role,
                "role": role,
                "zOrder": z_order,
                "bone": bone,
                "pseudoDepth": depth,
                "assetRef": path,
            })
        return {"layers": exported, "outputDir": out_dir}
    finally:
        del pipe
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()

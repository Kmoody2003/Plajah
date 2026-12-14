"""
LHM++ / LHM-1B Feed-Forward 3D Gaussian Splatting (3DGS) Human Avatar adapter.

Target VRAM: ~7.3 GB FP16 (strict single-slot on 8 GB RTX 4070; tela3d_runtime calls `_free()` before/after).
Writes an animatable `.ply` splat into the local Plajah cache directory and returns `splatRef`.
"""

import gc
import os
import sys
import time
import torch


def run(image, checkpoint_path: str, device: str = "cuda", options: dict | None = None) -> dict:
    src_root = os.environ.get("TELA3D_SRC", r"D:\Plajah Runtime\tela3d-src")
    lhm_repo = os.path.join(src_root, "LHM")
    if not os.path.isdir(lhm_repo):
        raise RuntimeError(
            f"LHM++ source repository not found at {lhm_repo}. Clone https://github.com/aigc3d/LHM "
            f"into {lhm_repo} to execute feed-forward 3DGS splat reconstruction."
        )
    if lhm_repo not in sys.path:
        sys.path.insert(0, lhm_repo)

    out_dir = os.environ.get("PLAJAH_SPLAT_CACHE", r"D:\Plajah Runtime\cache\splats")
    os.makedirs(out_dir, exist_ok=True)
    out_ply = os.path.join(out_dir, f"lhm_{int(time.time() * 1000)}.ply")

    model = None
    try:
        # Upstream LHM inference entry point (loaded strictly offline from checkpoint_path's parent dir)
        from LHM.runners.infer.human_lrm import HumanLRMInferrer  # type: ignore

        model = HumanLRMInferrer.from_pretrained(os.path.dirname(checkpoint_path))
        if device == "cuda":
            model = model.to(device=device, dtype=torch.float16)
        with torch.inference_mode(), torch.autocast("cuda", dtype=torch.float16, enabled=device == "cuda"):
            model.infer_single_image(image.convert("RGBA"), output_ply=out_ply)
        return {"splatRef": out_ply, "format": "3dgs_ply", "backend": "lhm_pp"}
    finally:
        del model
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()

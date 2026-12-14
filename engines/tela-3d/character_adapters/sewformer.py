"""
SewFormer 2D Garment Sewing-Pattern -> Plajah Build (`services/soft/patterns.ts`) adapter.

Target VRAM: ~2.5 GB FP16. Translates inferred 2D garment panel specifications directly into
Plajah Build apparel template IDs (`tee`, `hoodie`, `trousers`, `skirt`, `dress`, `leggings`)
so `services/soft/drape/characterBridge.ts` simulates real KES-calibrated cloth.
"""

import gc
import os
import sys
import torch


PANEL_TO_BUILD_TEMPLATE = {
    "tee": "tee",
    "shirt": "tee",
    "top": "tee",
    "hoodie": "hoodie",
    "jacket": "hoodie",
    "coat": "hoodie",
    "pants": "trousers",
    "trousers": "trousers",
    "leggings": "leggings",
    "skirt": "skirt",
    "dress": "dress",
    "jumpsuit": "dress",
}


def map_panels_to_build_templates(panel_labels: list[str]) -> list[str]:
    found = []
    for raw in panel_labels:
        low = str(raw).lower()
        for key, tpl in PANEL_TO_BUILD_TEMPLATE.items():
            if key in low and tpl not in found:
                found.append(tpl)
                break
    return found or ["tee", "trousers"]


def run(image, checkpoint_path: str, device: str = "cuda", options: dict | None = None) -> dict:
    src_root = os.environ.get("TELA3D_SRC", r"D:\Plajah Runtime\tela3d-src")
    sew_repo = os.path.join(src_root, "SewFormer")
    if not os.path.isdir(sew_repo):
        raise RuntimeError(
            f"SewFormer repository not found at {sew_repo}. Clone SewFormer into {sew_repo} "
            f"to run neural 2D pattern prediction (otherwise Plajah Build parametric inference is used)."
        )
    if sew_repo not in sys.path:
        sys.path.insert(0, sew_repo)

    model = None
    try:
        from sewformer.inference import predict_pattern  # type: ignore

        with torch.inference_mode():
            pred = predict_pattern(image.convert("RGB"), checkpoint_path, device=device)
        labels = list(pred.get("panel_names") or [])
        return {
            "panelCount": len(labels),
            "panelNames": labels,
            "buildTemplateIds": map_panels_to_build_templates(labels),
            "rawSpec": pred.get("spec") if isinstance(pred, dict) else None,
        }
    finally:
        del model
        gc.collect()
        if device == "cuda":
            torch.cuda.empty_cache()

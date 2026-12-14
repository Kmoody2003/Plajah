"""
Plajah Holistic Character Rigger — strict 1-slot RTX burst adapters (`engines/tela-3d/character_adapters`).

Each adapter exposes:
    run(image: PIL.Image.Image, checkpoint_path: str, device: str = "cuda", options: dict | None = None) -> dict

House rules enforced by every adapter:
  - Offline-only (never triggers remote Hugging Face downloads).
  - Frees all GPU tensors/sessions in `finally` before returning so 8 GB RTX 4070 laptops never stack models.
  - Honest errors: if an upstream inference repo is missing under `TELA3D_SRC`, raises RuntimeError clearly
    rather than fabricating fake outputs under a model's name.
"""

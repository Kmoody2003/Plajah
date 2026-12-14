"""
Meta SAM 3D Body (MHR — Momentum Human Rig) adapter for Plajah Character Rigger.

Target VRAM: ~2.2–2.4 GB (INT8/FP16 ONNX) — safe single-slot burst on 8 GB RTX 4070.
Returns canonical MHR joint/shape parameters mapped toward `playkit/avatar/rigMaps.json` (`mhr` family)
and `HumanTuneParams`.
"""

import gc
import os
import numpy as np


def run(image, checkpoint_path: str, device: str = "cuda", options: dict | None = None) -> dict:
    if not os.path.isfile(checkpoint_path):
        raise RuntimeError(f"SAM 3D Body checkpoint missing: {checkpoint_path}")

    if checkpoint_path.lower().endswith(".onnx"):
        import onnxruntime as ort

        providers = (
            ["CUDAExecutionProvider", "CPUExecutionProvider"]
            if device == "cuda"
            else ["CPUExecutionProvider"]
        )
        sess = ort.InferenceSession(checkpoint_path, providers=providers)
        try:
            inp = sess.get_inputs()[0]
            shape = inp.shape
            h = int(shape[2]) if len(shape) == 4 and isinstance(shape[2], int) else 512
            w = int(shape[3]) if len(shape) == 4 and isinstance(shape[3], int) else 512
            rgb = np.asarray(image.convert("RGB").resize((w, h)), dtype=np.float32) / 255.0
            mean = np.array([0.485, 0.456, 0.406], dtype=np.float32)
            std = np.array([0.229, 0.224, 0.225], dtype=np.float32)
            tensor = np.transpose((rgb - mean) / std, (2, 0, 1))[None, ...]
            outputs = sess.run(None, {inp.name: tensor})
            names = [o.name for o in sess.get_outputs()]
            parsed = {n: np.asarray(v).tolist() for n, v in zip(names, outputs) if np.asarray(v).size <= 512}
            return {
                "rigFamily": "mhr",
                "outputNames": names,
                "mhrParams": parsed,
                "provider": sess.get_providers()[0] if sess.get_providers() else "CPU",
            }
        finally:
            del sess
            gc.collect()

    raise RuntimeError(
        "SAM 3D Body PyTorch checkpoint requires exporting `model_int8_fp16.onnx` or installing the "
        "official `sam-3d-body` package under TELA3D_SRC."
    )

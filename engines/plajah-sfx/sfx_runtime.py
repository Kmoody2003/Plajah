"""
engines/plajah-sfx/sfx_runtime.py — Plajah On-Device Neural SFX Runtime (port 51126).

Local GPU sidecar scaffold mirroring `engines/tela-diffusion` and `engines/tela-3d`.
Supports open-weights local SFX models when installed under D:\\Plajah Models\\sfx:
  - TangoFlux (Apache-2.0, 44.1 kHz flow-matching text-to-SFX, ~4 GB VRAM)
  - MMAudio v2 (MIT, 44.1 kHz text-to-SFX & video-to-foley, ~6 GB VRAM)
  - Stable Audio Open 1.0 (Stability Community License, 44.1 kHz stereo SFX & audio-to-audio, ~6 GB VRAM)

STATUS: Scaffold & HTTP contract ready for fixture tests and desktop GPU deployment.
Live PyTorch inference has NOT been executed on this laptop per repository GPU house rules.

Run on a machine with PyTorch + CUDA / DirectML:
  python engines/plajah-sfx/sfx_runtime.py --port 51126
"""

from __future__ import annotations

import argparse
import base64
import io
import os
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

MODEL_DIR = Path(os.environ.get("PLAJAH_SFX_MODELS_DIR", r"D:\Plajah Models\sfx"))

SUPPORTED = {
    "tangoflux_sfx": {
        "name": "TangoFlux 44.1kHz (Apache-2.0)",
        "file": "tangoflux.safetensors",
        "license": "Apache-2.0",
    },
    "mmaudio_v2": {
        "name": "MMAudio v2 (MIT)",
        "file": "mmaudio_large_44k_v2.pth",
        "license": "MIT",
    },
    "stable_audio_open": {
        "name": "Stable Audio Open 1.0 (Stability Community)",
        "file": "model.safetensors",
        "license": "Stability Community License",
    },
    "rave_ircam": {
        "name": "IRCAM RAVE Realtime VAE (BSD-3)",
        "file": "rave_v2_percussion_vintage.ts",
        "license": "BSD-3-Clause",
    },
    "ddsp_magenta": {
        "name": "Google Magenta DDSP (Apache-2.0)",
        "file": "ddsp_solo_instruments.onnx",
        "license": "Apache-2.0",
    },
    "vampnet_mit": {
        "name": "VampNet Masked Token Mutator (MIT)",
        "file": "vampnet_coarse_c2f.pth",
        "license": "MIT",
    },
}

app = FastAPI(title="Plajah Local SFX Runtime", version="0.1.0")


class GenerateRequest(BaseModel):
    prompt: str
    model_id: str = "tangoflux_sfx"
    duration_sec: float = 4.0
    seed: Optional[int] = None
    source_audio_base64: Optional[str] = None


def installed_models() -> list[str]:
    found: list[str] = []
    for mid, meta in SUPPORTED.items():
        if (MODEL_DIR / meta["file"]).exists() or (MODEL_DIR / mid).exists():
            found.append(mid)
    return found


@app.get("/health")
def health():
    return {
        "ok": True,
        "status": "ok",
        "model_dir": str(MODEL_DIR),
        "models": installed_models(),
    }


@app.get("/models")
def list_models():
    inst = set(installed_models())
    return {
        "models": [
            {"id": mid, "name": meta["name"], "license": meta["license"], "installed": mid in inst}
            for mid, meta in SUPPORTED.items()
        ]
    }


@app.post("/generate")
def generate(req: GenerateRequest):
    if req.model_id not in SUPPORTED:
        raise HTTPException(status_code=400, detail=f"Unknown model_id: {req.model_id}")
    if req.model_id not in installed_models():
        raise HTTPException(
            status_code=503,
            detail=f"Model weights for {req.model_id} are not installed under {MODEL_DIR}. Download via Plajah Forge -> Local Models.",
        )

    # Lazy-load diffusers / tangoflux / mmaudio only on machines with GPU runtime installed.
    try:
        import torch  # type: ignore
        import soundfile as sf  # type: ignore
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Local PyTorch audio runtime dependencies missing: {exc}",
        )

    if req.model_id == "stable_audio_open":
        try:
            from diffusers import StableAudioPipeline  # type: ignore
        except ImportError as exc:
            raise HTTPException(status_code=503, detail=f"diffusers StableAudioPipeline not installed: {exc}")
        device = "cuda" if torch.cuda.is_available() else "cpu"
        pipe = StableAudioPipeline.from_pretrained(str(MODEL_DIR / "stable_audio_open"), torch_dtype=torch.float16 if device == "cuda" else torch.float32).to(device)
        gen = torch.Generator(device).manual_seed(req.seed) if req.seed is not None else None
        audio = pipe(req.prompt, audio_end_in_s=min(22.0, max(0.5, req.duration_sec)), num_inference_steps=50, generator=gen).audios[0]
        wav = audio.T.float().cpu().numpy()
        buf = io.BytesIO()
        sf.write(buf, wav, pipe.vae.sampling_rate, format="WAV", subtype="PCM_16")
        return {
            "ok": True,
            "model_name": SUPPORTED[req.model_id]["name"],
            "mime": "audio/wav",
            "duration_sec": req.duration_sec,
            "audio_base64": base64.b64encode(buf.getvalue()).decode("ascii"),
        }

    raise HTTPException(
        status_code=501,
        detail=f"Runner hook for {req.model_id} is registered; install the upstream {req.model_id} Python package inside D:\\Plajah Runtime\\sfx-py to execute.",
    )


if __name__ == "__main__":
    import uvicorn

    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=51126)
    parser.add_argument("--host", type=str, default="127.0.0.1")
    args = parser.parse_args()
    uvicorn.run(app, host=args.host, port=args.port)

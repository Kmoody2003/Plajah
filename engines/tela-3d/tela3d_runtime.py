"""
Tela 3D Runtime — Plajah's own on-device image-to-3D engine. No ComfyUI, no cloud credits.

Plain PyTorch in its own env (D:\\Plajah Runtime\\tela3d-py), serving image → GLB over HTTP on 127.0.0.1:51124.
The model code is the official open-source repos cloned under D:\\Plajah Runtime\\tela3d-src; the weights live
under D:\\Plajah Models\\hf and are NEVER fetched by this process (HF_HUB_OFFLINE) — they are downloaded on purpose,
one by one, with engines/tela-3d/fetch_weights.py.

Backends (one resident at a time on the 8 GB 4070):
  sf3d          Stable Fast 3D       textured GLB with UVs, ~1-3 s. Stability AI Community License (free < $1M/yr).
  triposr       TripoSR              vertex-coloured mesh, ~1 s. MIT.
  hunyuan_mini  Hunyuan3D-2mini      the most detailed geometry, untextured (its texture painter needs 12+ GB).
                (turbo, shape only)  Tencent Hunyuan Community License: not licensed in the EU, UK or South Korea.
  hunyuan_mv    Hunyuan3D-2mv        shape from several views (front/left/back/right): no guessed far side. Same licence.
                (turbo, shape only)  POST /tela3d/multiview-to-mesh {views: {front?, left?, back?, right?}, options}

Run:  "D:\\Plajah Runtime\\tela3d-py\\Scripts\\python.exe" engines/tela-3d/tela3d_runtime.py [--port 51124]
"""

import argparse
import base64
import gc
import io
import json
import os
import sys
import threading
import time
import traceback
import types
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

os.environ.setdefault("HF_HUB_OFFLINE", "1")
os.environ.setdefault("TRANSFORMERS_OFFLINE", "1")

MODELS_ROOT = os.environ.get("PLAJAH_MODELS_ROOT", r"D:\Plajah Models")
HF_ROOT = os.path.join(MODELS_ROOT, "hf")
SRC_ROOT = os.environ.get("TELA3D_SRC", r"D:\Plajah Runtime\tela3d-src")
os.environ.setdefault("U2NET_HOME", os.path.join(MODELS_ROOT, "u2net"))
os.environ.setdefault("HY3DGEN_MODELS", os.path.join(HF_ROOT, "hy3dgen"))
for repo in ("stable-fast-3d", "TripoSR", "Hunyuan3D-2"):
    p = os.path.join(SRC_ROOT, repo)
    if os.path.isdir(p) and p not in sys.path:
        sys.path.insert(0, p)

import numpy as np
import torch
import trimesh
from PIL import Image

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
# Refuse new jobs above this: the laptop has bugchecked under sustained GPU load at 87-89 °C.
MAX_GPU_TEMP_C = int(os.environ.get("TELA3D_MAX_GPU_TEMP", 86))

BACKENDS = {
    "sf3d": {
        "label": "Stable Fast 3D", "dir": "stable-fast-3d", "files": ("config.yaml", "model.safetensors"),
        "textured": True, "license": "Stability AI Community License (free under $1M annual revenue)",
    },
    "triposr": {
        "label": "TripoSR", "dir": "TripoSR", "files": ("config.yaml", "model.ckpt"),
        "textured": True, "license": "MIT",
    },
    "hunyuan_mini": {
        "label": "Hunyuan3D-2mini (shape)", "dir": os.path.join("hy3dgen", "tencent", "Hunyuan3D-2mini", "hunyuan3d-dit-v2-mini-turbo"),
        "files": ("config.yaml", "model.fp16.safetensors"),
        "textured": False, "license": "Tencent Hunyuan Community License (not licensed in the EU, UK or South Korea)",
    },
    "hunyuan_mv": {
        "label": "Hunyuan3D-2mv (multi-view shape)", "dir": os.path.join("hy3dgen", "tencent", "Hunyuan3D-2mv", "hunyuan3d-dit-v2-mv-turbo"),
        "files": ("config.yaml", "model.fp16.safetensors"), "multiview": True,
        "textured": False, "license": "Tencent Hunyuan Community License (not licensed in the EU, UK or South Korea)",
    },
}

# Holistic Character Rigger burst registry (strictly 1-slot sequential on 8 GB RTX 4070; never auto-fetched).
CHARACTER_PIPELINES = {
    "sam3d_body": {
        "label": "Meta SAM 3D Body (MHR INT8/FP16)", "stage": "body_mhr", "peakVramMb": 2400,
        "path": os.path.join(MODELS_ROOT, "sam-3d-body", "model_int8_fp16.onnx"),
        "license": "Meta SAM 3D License",
    },
    "lhm_pp": {
        "label": "LHM++ Feed-Forward 3DGS Avatar", "stage": "splat_oracle", "peakVramMb": 7400,
        "path": os.path.join(MODELS_ROOT, "lhm-plusplus", "model.safetensors"),
        "license": "Apache-2.0 / Check Checkpoint",
    },
    "sewformer": {
        "label": "SewFormer 2D Pattern Inference -> Plajah Build XPBD", "stage": "garment_pattern", "peakVramMb": 2500,
        "path": os.path.join(MODELS_ROOT, "sewformer", "sewformer.pt"),
        "license": "Apache-2.0",
    },
    "hairstep": {
        "label": "HairStep Strand Orientation & Guides", "stage": "hair_strands", "peakVramMb": 2200,
        "path": os.path.join(MODELS_ROOT, "hairstep", "strand_net.pt"),
        "license": "MIT / Research",
    },
    "unirig": {
        "label": "UniRig / SkinTokens Auto-Rigger", "stage": "auto_rig", "peakVramMb": 6400,
        "path": os.path.join(MODELS_ROOT, "unirig", "skeleton.safetensors"),
        "license": "MIT",
    },
    "seethrough_2d": {
        "label": "See-through 2D Layer Decomposition", "stage": "rig2d_layers", "peakVramMb": 6200,
        "path": os.path.join(MODELS_ROOT, "see-through", "layerdiff.safetensors"),
        "license": "Apache-2.0",
    },
    "audio2face_3d": {
        "label": "NVIDIA Audio2Face-3D v3.0 (TRT ARKit)", "stage": "face_voice", "peakVramMb": 4000,
        "path": os.path.join(MODELS_ROOT, "audio2face-3d", "a2f_v3.engine"),
        "license": "NVIDIA Open Model License (SDK MIT)",
    },
}


def character_pipelines_report():
    return [{
        "id": cid, "label": spec["label"], "stage": spec["stage"], "peakVramMb": spec["peakVramMb"],
        "installed": os.path.isfile(spec["path"]), "license": spec["license"],
    } for cid, spec in CHARACTER_PIPELINES.items()]
AUTO_ORDER = {"fast": ["sf3d", "triposr", "hunyuan_mini"], "detail": ["hunyuan_mini", "sf3d", "triposr"]}


def backend_dir(bid):
    return os.path.join(HF_ROOT, BACKENDS[bid]["dir"])


def backend_available(bid):
    root = backend_dir(bid)
    # Hunyuan's turbo (FlashVDM) path swaps in its own VAE: mini's from a sibling folder, the multi-view DiT decodes
    # with Hunyuan3D-2's turbo VAE (hy3dgen enable_flashvdm's own mapping)
    vae_dir = {"hunyuan_mini": os.path.join(os.path.dirname(root), "hunyuan3d-vae-v2-mini-turbo"),
               "hunyuan_mv": os.path.join(HF_ROOT, "hy3dgen", "tencent", "Hunyuan3D-2", "hunyuan3d-vae-v2-0-turbo")}.get(bid)
    vae_ok = vae_dir is None or os.path.isdir(vae_dir)
    src = {"sf3d": "stable-fast-3d", "triposr": "TripoSR", "hunyuan_mini": "Hunyuan3D-2", "hunyuan_mv": "Hunyuan3D-2"}[bid]
    return vae_ok and all(os.path.isfile(os.path.join(root, f)) for f in BACKENDS[bid]["files"]) and os.path.isdir(os.path.join(SRC_ROOT, src))


def rembg_available():
    return os.path.isfile(os.path.join(os.environ["U2NET_HOME"], "u2net.onnx"))


def resolve_backend(requested, quality="fast"):
    rid = str(requested or "auto").lower()
    if rid in BACKENDS:
        if BACKENDS[rid].get("multiview"):
            raise RuntimeError(f"{BACKENDS[rid]['label']} takes several views: use /tela3d/multiview-to-mesh")
        if not backend_available(rid):
            raise RuntimeError(f"{BACKENDS[rid]['label']} weights are not installed under {backend_dir(rid)}")
        return rid
    for bid in AUTO_ORDER.get(quality, AUTO_ORDER["fast"]):
        if backend_available(bid):
            return bid
    raise RuntimeError(f"No image-to-3D weights installed under {HF_ROOT} — run engines/tela-3d/fetch_weights.py")


# ── TripoSR wants torchmcubes (a CUDA/CMake build). skimage's marching cubes gives the same surface. ──────────────
def _install_torchmcubes_shim():
    if "torchmcubes" in sys.modules:
        return
    from skimage.measure import marching_cubes as sk_mc

    def marching_cubes(vol, level):
        v, f, _n, _vals = sk_mc(vol.detach().float().cpu().numpy(), level=level)
        # torchmcubes reports (x, y, z) with x along the LAST axis; TripoSR swaps back to index order.
        v = np.ascontiguousarray(v[:, ::-1])
        return torch.from_numpy(v.copy()).float(), torch.from_numpy(f.astype(np.int64))

    mod = types.ModuleType("torchmcubes")
    mod.marching_cubes = marching_cubes
    sys.modules["torchmcubes"] = mod


def _sf3d_offline_encoders():
    """SF3D builds DINOv2 and CLIP from their hub weights, then overwrites them with its own checkpoint (a strict
    load, so every encoder weight is in model.safetensors). Build both empty instead: no 1.8 GB of extra downloads."""
    import open_clip
    from sf3d.models.tokenizers import dinov2
    from transformers.models.dinov2.configuration_dinov2 import Dinov2Config
    if getattr(dinov2.Dinov2Model, "_tela3d_offline", False):
        return
    dinov2.Dinov2Model.from_pretrained = classmethod(lambda cls, name, *a, **k: cls(Dinov2Config.from_pretrained(name)))
    dinov2.Dinov2Model._tela3d_offline = True
    create = open_clip.create_model_and_transforms
    open_clip.create_model_and_transforms = lambda name, *a, **k: create(name, **{**k, "pretrained": None})


_ST_DTYPES = {"F32": torch.float32, "F16": torch.float16, "BF16": torch.bfloat16, "I64": torch.int64,
              "I32": torch.int32, "U8": torch.uint8, "BOOL": torch.bool}


def _read_safetensors(path, device):
    """Read a .safetensors file one tensor at a time with plain reads. safetensors' own loader memory-maps the
    whole file, and Windows charges that 4 GB view against a commit limit this laptop is already near."""
    out = {}
    with open(path, "rb") as f:
        n = int.from_bytes(f.read(8), "little")
        header = json.loads(f.read(n))
        base = 8 + n
        for name, meta in header.items():
            if name == "__metadata__":
                continue
            start, end = meta["data_offsets"]
            f.seek(base + start)
            buf = bytearray(f.read(end - start))
            t = torch.frombuffer(buf, dtype=_ST_DTYPES[meta["dtype"]]) if buf else torch.empty(0, dtype=_ST_DTYPES[meta["dtype"]])
            out[name] = t.reshape(meta["shape"]).to(device)
    return out


# ── one model on the card at a time ────────────────────────────────────────────────────────────────────────────────
_RESIDENT = {"id": None, "model": None}
_REMBG = {"session": None}
_GPU_LOCK = threading.Lock()


def _free():
    _RESIDENT.update(id=None, model=None)
    gc.collect()
    if DEVICE == "cuda":
        torch.cuda.empty_cache()


def get_model(bid):
    if _RESIDENT["id"] == bid:
        return _RESIDENT["model"]
    _free()
    root = backend_dir(bid)
    if bid == "sf3d":
        _sf3d_offline_encoders()
        from uv_raster import patch_texture_baker
        patch_texture_baker()
        from omegaconf import OmegaConf
        from sf3d.system import SF3D
        # SF3D.from_pretrained builds the 1B-param model in RAM, then reads a second 4 GB copy of the weights: ~9 GB
        # of commit on a laptop whose page file sits on a full C:. Build it on the GPU and stream the weights there.
        cfg = OmegaConf.load(os.path.join(root, "config.yaml"))
        OmegaConf.resolve(cfg)
        with torch.device(DEVICE):
            model = SF3D(cfg)
        model.to(DEVICE)  # open_clip builds its CLIP on the CPU whatever the default device
        sd = _read_safetensors(os.path.join(root, "model.safetensors"), DEVICE)
        missing, unexpected = model.load_state_dict(sd, strict=False)
        # The ada-norm modulations are registered twice (on the DINO layers and in a ModuleList); the file stores
        # each tensor once, like safetensors' own loader expects. Only those shared aliases may be "missing".
        params = model.state_dict()
        loaded = {params[k].data_ptr() for k in sd if k in params}
        really_missing = [k for k in missing if params[k].data_ptr() not in loaded]
        if really_missing or unexpected:
            raise RuntimeError(f"SF3D checkpoint mismatch: missing {really_missing[:5]}, unexpected {unexpected[:5]}")
        del sd
        model.eval()
    elif bid == "triposr":
        _install_torchmcubes_shim()
        from tsr.system import TSR
        model = TSR.from_pretrained(root, config_name="config.yaml", weight_name="model.ckpt")
        model.renderer.set_chunk_size(8192)
        model.to(DEVICE)
    else:
        import safetensors.torch
        from hy3dgen.shapegen import Hunyuan3DDiTFlowMatchingPipeline
        # Same trap as SF3D: its loader maps 3.8 GB and builds a second full-precision copy in RAM, and that build dies
        # in native code when commit runs short. Build on the GPU at the file's own precision and read the weights plainly.
        mapped = safetensors.torch.load_file
        safetensors.torch.load_file = lambda path, device="cpu": _read_safetensors(path, device)
        torch.set_default_dtype(torch.float16)
        try:
            with torch.device(DEVICE):
                repo, sub = (("tencent/Hunyuan3D-2mv", "hunyuan3d-dit-v2-mv-turbo") if bid == "hunyuan_mv"
                             else ("tencent/Hunyuan3D-2mini", "hunyuan3d-dit-v2-mini-turbo"))
                model = Hunyuan3DDiTFlowMatchingPipeline.from_pretrained(repo, subfolder=sub, use_safetensors=True, device=DEVICE)
        finally:
            torch.set_default_dtype(torch.float32)
            safetensors.torch.load_file = mapped
        gc.collect()
        model.enable_flashvdm(mc_algo="mc")
    _RESIDENT.update(id=bid, model=model)
    return model


# ── input image → RGBA cut-out ─────────────────────────────────────────────────────────────────────────────────────
def decode_image(data):
    if not data:
        raise ValueError("image is required (data URL or base64)")
    if data.startswith("data:"):
        data = data.split(",", 1)[1]
    return Image.open(io.BytesIO(base64.b64decode(data))).convert("RGBA")


def cut_out(img):
    """Use the image's own transparency when it has some; otherwise remove the background with rembg (u2net)."""
    alpha = np.asarray(img)[:, :, 3]
    if (alpha < 250).mean() > 0.02:
        return img, "alpha"
    if not rembg_available():
        raise RuntimeError("This image has no transparent background and the background-removal weights (u2net) "
                           "are not installed — use a transparent PNG or run fetch_weights.py rembg")
    import rembg
    if _REMBG["session"] is None:
        _REMBG["session"] = rembg.new_session("u2net", providers=["CPUExecutionProvider"])
    cut = np.asarray(rembg.remove(img, session=_REMBG["session"]).convert("RGBA")).copy()
    # Faint haze counts as object to the framing and to the generators: it built a flat sheet behind a plane.
    k = np.clip((cut[:, :, 3].astype(np.float32) / 255 - 0.35) / 0.3, 0, 1)
    cut[:, :, 3] = (k * k * (3 - 2 * k) * 255).astype(np.uint8)
    return Image.fromarray(cut, "RGBA"), "rembg"


def frame_object(img, ratio):
    """Crop to the object and pad it square so it fills `ratio` of the frame (what every model was trained on)."""
    arr = np.asarray(img)
    ys, xs = np.nonzero(arr[:, :, 3] > 8)
    if len(xs) == 0:
        raise ValueError("No object found in the image")
    crop = arr[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    h, w = crop.shape[:2]
    side = int(max(h, w) / ratio)
    out = np.zeros((side, side, 4), dtype=np.uint8)
    y0, x0 = (side - h) // 2, (side - w) // 2
    out[y0:y0 + h, x0:x0 + w] = crop
    return Image.fromarray(out, "RGBA")


def on_grey(img):
    a = np.asarray(img).astype(np.float32) / 255.0
    rgb = a[:, :, :3] * a[:, :, 3:4] + (1 - a[:, :, 3:4]) * 0.5
    return Image.fromarray((rgb * 255).astype(np.uint8), "RGB")


# ── generation ─────────────────────────────────────────────────────────────────────────────────────────────────────
def gpu_temp():
    if DEVICE != "cuda":
        return None
    try:
        return int(torch.cuda.temperature())
    except Exception:
        return None


def run_sf3d(img, opts):
    model = get_model("sf3d")
    framed = frame_object(img, float(opts.get("foregroundRatio") or 0.85))
    with torch.no_grad(), torch.autocast(device_type=DEVICE, dtype=torch.bfloat16, enabled=DEVICE == "cuda"):
        mesh, _glob = model.run_image(
            framed, bake_resolution=int(opts.get("textureResolution") or 1024),
            remesh=str(opts.get("remesh") or "none"), vertex_count=int(opts.get("vertexCount") or -1))
    # SF3D's GLBs face -Z; the drop-in contract (and the other backends) face +Z.
    mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi, [0, 1, 0]))
    return mesh


def run_triposr(img, opts):
    model = get_model("triposr")
    framed = on_grey(frame_object(img, float(opts.get("foregroundRatio") or 0.85)))
    with torch.no_grad():
        codes = model([framed], device=DEVICE)
        mesh = model.extract_mesh(codes, has_vertex_color=True, resolution=int(opts.get("mcResolution") or 256))[0]
    # TripoSR is Z-up; GLB is Y-up, facing +Z (their own viewer applies the same turn).
    mesh.apply_transform(trimesh.transformations.rotation_matrix(-np.pi / 2, [1, 0, 0]))
    mesh.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [0, 1, 0]))
    return mesh


_STEPS = {}


def run_hunyuan_mini(img, opts):
    from hy3dgen.shapegen import DegenerateFaceRemover, FaceReducer, FloaterRemover
    t0 = time.time()
    pipe = get_model("hunyuan_mini")
    _STEPS["load"] = round(time.time() - t0, 1)
    framed = frame_object(img, float(opts.get("foregroundRatio") or 0.9))
    seed = int(opts.get("seed") or 0) or int(time.time() * 1000) % 2147483647
    t0 = time.time()
    with torch.no_grad():
        mesh = pipe(image=framed, num_inference_steps=int(opts.get("steps") or 5),
                    octree_resolution=int(opts.get("octreeResolution") or 256), num_chunks=20000,
                    generator=torch.manual_seed(seed), output_type="trimesh")[0]
    _STEPS["generate"] = round(time.time() - t0, 1)
    _STEPS["rawFaces"] = int(len(mesh.faces))
    t0 = time.time()
    mesh = FloaterRemover()(mesh)
    _STEPS["floaters"] = round(time.time() - t0, 1)
    t0 = time.time()
    mesh = DegenerateFaceRemover()(mesh)
    _STEPS["degenerate"] = round(time.time() - t0, 1)
    t0 = time.time()
    mesh = FaceReducer()(mesh, max_facenum=int(opts.get("faceLimit") or 60000))
    _STEPS["reduce"] = round(time.time() - t0, 1)
    return mesh


def _hunyuan_clean(mesh, opts):
    from hy3dgen.shapegen import DegenerateFaceRemover, FaceReducer, FloaterRemover
    t0 = time.time()
    mesh = DegenerateFaceRemover()(FloaterRemover()(mesh))
    mesh = FaceReducer()(mesh, max_facenum=int(opts.get("faceLimit") or 60000))
    _STEPS["clean"] = round(time.time() - t0, 1)
    return mesh


def run_hunyuan_mv(views, opts):
    """views: {"front"|"left"|"back"|"right": RGBA cut-out}. The pipeline frames each view itself (its MV processor)."""
    t0 = time.time()
    pipe = get_model("hunyuan_mv")
    _STEPS["load"] = round(time.time() - t0, 1)
    seed = int(opts.get("seed") or 0) or int(time.time() * 1000) % 2147483647
    t0 = time.time()
    with torch.no_grad():
        mesh = pipe(image=views, num_inference_steps=int(opts.get("steps") or 10),
                    octree_resolution=int(opts.get("octreeResolution") or 380), num_chunks=20000,
                    generator=torch.manual_seed(seed), output_type="trimesh")[0]
    _STEPS["generate"] = round(time.time() - t0, 1)
    _STEPS["rawFaces"] = int(len(mesh.faces))
    _STEPS["seed"] = seed
    return _hunyuan_clean(mesh, opts)


def multiview_to_mesh(task):
    """task: {views: {front?, left?, back?, right?: data URL}, options?} -> GLB. Views follow Hunyuan's order:
    front, then the camera turned 90° clockwise round the object (left), back, 270° (right)."""
    t0 = time.time()
    temp = gpu_temp()
    if temp is not None and temp >= MAX_GPU_TEMP_C:
        raise RuntimeError(f"GPU is at {temp} °C — let it cool below {MAX_GPU_TEMP_C} °C before generating")
    if not backend_available("hunyuan_mv"):
        raise RuntimeError(f"Hunyuan3D-2mv weights are not installed — run engines/tela-3d/fetch_weights.py hunyuan_mv")
    opts = task.get("options") or {}
    raw = task.get("views") or {}
    bad = [k for k in raw if k not in ("front", "left", "back", "right")]
    if bad or not raw:
        raise ValueError(f"views must be some of front/left/back/right (got {list(raw) or 'none'})")
    _STEPS.clear()
    started = time.time()
    views, cuts = {}, {}
    for tag in ("front", "left", "back", "right"):
        if tag in raw:
            img = decode_image(raw[tag])
            views[tag], cuts[tag] = (img, "given") if opts.get("alreadyCut") else cut_out(img)
    _STEPS["cutOut"] = round(time.time() - started, 1)
    mesh = run_hunyuan_mv(views, opts)
    if isinstance(mesh, trimesh.Scene):
        mesh = mesh.dump(concatenate=True)
    if mesh.is_volume and mesh.volume < 0:
        mesh.invert()
    glb = mesh.export(file_type="glb")
    peak = torch.cuda.max_memory_allocated() // 2 ** 20 if DEVICE == "cuda" else 0
    return {
        "success": True, "glbBase64": base64.b64encode(glb).decode("ascii"), "format": "glb",
        "backendUsed": "hunyuan_mv", "backendLabel": BACKENDS["hunyuan_mv"]["label"], "textured": False,
        "views": sorted(views), "cutout": cuts, "vertices": int(len(mesh.vertices)), "faces": int(len(mesh.faces)),
        "executionTimeMs": int((time.time() - t0) * 1000), "steps": dict(_STEPS), "vramPeakMb": int(peak),
        "gpuTempC": gpu_temp(), "hardwareBackend": "TELA3D_TORCH_CUDA" if DEVICE == "cuda" else "TELA3D_TORCH_CPU",
    }


RUNNERS = {"sf3d": run_sf3d, "triposr": run_triposr, "hunyuan_mini": run_hunyuan_mini}


def image_to_mesh(task):
    t0 = time.time()
    temp = gpu_temp()
    if temp is not None and temp >= MAX_GPU_TEMP_C:
        raise RuntimeError(f"GPU is at {temp} °C — let it cool below {MAX_GPU_TEMP_C} °C before generating")
    opts = task.get("options") or {}
    bid = resolve_backend(task.get("backend"), str(task.get("quality") or "fast"))
    _STEPS.clear()
    started = time.time()
    img, cut = cut_out(decode_image(task.get("image") or task.get("imageDataUrl")))
    _STEPS["cutOut"] = round(time.time() - started, 1)
    mesh = RUNNERS[bid](img, opts)
    if isinstance(mesh, trimesh.Scene):
        mesh = mesh.dump(concatenate=True)
    if mesh.is_volume and mesh.volume < 0:
        mesh.invert()
    if opts.get("keepLargest"):
        pieces = mesh.split(only_watertight=False)
        if len(pieces) > 1:
            mesh = max(pieces, key=lambda m: len(m.faces))
    glb = mesh.export(file_type="glb")
    peak = torch.cuda.max_memory_allocated() // 2 ** 20 if DEVICE == "cuda" else 0
    return {
        "success": True, "glbBase64": base64.b64encode(glb).decode("ascii"), "format": "glb",
        "backendUsed": bid, "backendLabel": BACKENDS[bid]["label"], "textured": BACKENDS[bid]["textured"],
        "vertices": int(len(mesh.vertices)), "faces": int(len(mesh.faces)), "cutout": cut,
        "executionTimeMs": int((time.time() - t0) * 1000), "steps": dict(_STEPS), "vramPeakMb": int(peak),
        "gpuTempC": gpu_temp(), "hardwareBackend": "TELA3D_TORCH_CUDA" if DEVICE == "cuda" else "TELA3D_TORCH_CPU",
    }


def paint_views(task):
    """Paint a mesh from several views of the art (a character / prop sheet, or frames of a motion video).
    task: {mesh: glb base64, views: {"front": data URL, "back": ..., "left": ..., "right": ..., "yaw:<deg>": ...},
           faces?, res?, minFacing?, recenter?} -> {glbBase64, painted}"""
    import tempfile, io, contextlib
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import paint_from_views
    t0 = time.time()
    with tempfile.TemporaryDirectory() as tmp:
        mesh_path = os.path.join(tmp, "in.glb")
        with open(mesh_path, "wb") as f:
            f.write(base64.b64decode(task["mesh"].split(",")[-1]))
        views = {}
        for name, data in (task.get("views") or {}).items():
            path = os.path.join(tmp, name.replace(":", "_") + ".png")
            decode_image(data).save(path)
            views[name] = path
        if not views:
            raise ValueError("paint-views needs at least one view")
        out = os.path.join(tmp, "out.glb")
        log = io.StringIO()
        with contextlib.redirect_stdout(log):
            paint_from_views.paint(mesh_path, views, out, faces=int(task.get("faces") or 60000), res=int(task.get("res") or 2048),
                                   recenter=task.get("recenter", True), min_facing=float(task.get("minFacing") or 0))
        lines = log.getvalue().splitlines()
        painted = next((l for l in lines if "painted" in l), "")
        overlap = {}
        for l in lines:
            if "silhouette overlap" in l:
                name, val = l.replace("[paint]", "").split(": silhouette overlap")
                overlap[name.strip()] = float(val)
        with open(out, "rb") as f:
            glb = f.read()
    return {"success": True, "glbBase64": base64.b64encode(glb).decode("ascii"), "painted": painted.strip(), "overlap": overlap,
            "executionTimeMs": int((time.time() - t0) * 1000)}


def reshape_views(task):
    """Geometry from the art (art_geometry.py): depth re-proportioned from the side and plan views, carved to the
    outlines by vote, grown into parts the outlines show, raised to the drawn surface where the generator left it sunken,
    then carved / extruded by each view's relief as Depth Anything reads it; the generator's own surface is kept where
    nothing changed. task: {mesh: glb base64, views: {front|back|left|right|top: data URL}, outlineOnly?: [names],
    shapeFrom?, res?, faces?, grow?, relief?, fillToArt?, minOverlap?, depth?} -> {glbBase64, report}"""
    import tempfile, io, contextlib
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import art_geometry
    t0 = time.time()
    with tempfile.TemporaryDirectory() as tmp:
        mesh_path = os.path.join(tmp, "in.glb")
        with open(mesh_path, "wb") as f:
            f.write(base64.b64decode(task["mesh"].split(",")[-1]))
        views = {}
        for name, data in (task.get("views") or {}).items():
            path = os.path.join(tmp, name.replace(":", "_") + ".png")
            decode_image(data).save(path)
            views[name] = path
        if not views:
            raise ValueError("reshape-views needs at least one view")
        out = os.path.join(tmp, "out.glb")
        log = io.StringIO()
        with contextlib.redirect_stdout(log):
            report = art_geometry.reshape(mesh_path, views, out, res=int(task.get("res") or 288), faces=int(task.get("faces") or 200000),
                                          grow=float(task.get("grow", 0.04)), relief=float(task.get("relief", 0.02)),
                                          fill_to_art=float(task.get("fillToArt", 0.3)), min_overlap=float(task.get("minOverlap", 0.6)),
                                          use_depth=task.get("depth", True), outline_only=tuple(task.get("outlineOnly") or ()),
                                          shape_from=str(task.get("shapeFrom") or "front"))
        with open(out, "rb") as f:
            glb = f.read()
    print(log.getvalue(), flush=True)
    return {"success": True, "glbBase64": base64.b64encode(glb).decode("ascii"), "report": report, "log": log.getvalue().splitlines(),
            "executionTimeMs": int((time.time() - t0) * 1000)}


def release(task):
    """Let go of the resident model and its memory after a batch. With {exit: true} the engine also shuts down
    (the app or the lab starts it again on demand): Windows keeps the commit of a big weights load until the process ends."""
    _free()
    if task.get("exit"):
        import threading
        threading.Timer(0.5, lambda: os._exit(0)).start()
    return {"success": True, "released": True, "exiting": bool(task.get("exit"))}


def character_extract(task):
    """Strict 1-slot sequential Holistic Character Rigger burst runner (8 GB RTX 4070 safe).
    Checks GPU temperature (< MAX_GPU_TEMP_C = 86 °C) and calls _free() between every stage so
    no two multi-GB checkpoints ever share VRAM. Stages without local weights installed are cleanly
    reported as skipped so the frontend falls back to Arc/NPU + Plajah Build parametric fitting."""
    requested = task.get("stages") or ["sam3d_body", "lhm_pp", "sewformer", "hairstep", "seethrough_2d"]
    img = decode_image(task.get("image")).convert("RGBA") if task.get("image") else None
    raw_views = task.get("views") or {}
    decoded_views = {}
    if isinstance(raw_views, dict):
        for vname, vdata in raw_views.items():
            if isinstance(vdata, str) and vdata:
                try:
                    decoded_views[str(vname)] = decode_image(vdata).convert("RGBA")
                except Exception:
                    pass
    if img is None and decoded_views:
        img = decoded_views.get("front") or next(iter(decoded_views.values()))
    raw_video_frames = task.get("videoFrames") or []
    decoded_video_frames = []
    if isinstance(raw_video_frames, list):
        for vf in raw_video_frames[:24]:
            if isinstance(vf, dict) and isinstance(vf.get("image"), str) and vf.get("image"):
                try:
                    decoded_video_frames.append({
                        "yawDeg": vf.get("yawDeg"),
                        "expression": vf.get("expression"),
                        "image": decode_image(vf["image"]).convert("RGBA"),
                    })
                except Exception:
                    pass
    base_options = dict(task.get("options") or {})
    if decoded_views:
        base_options["views"] = decoded_views
    if decoded_video_frames:
        base_options["videoFrames"] = decoded_video_frames
    temp = gpu_temp()
    if temp and temp >= MAX_GPU_TEMP_C:
        return {
            "success": False,
            "thermalPaused": True,
            "gpuTempC": temp,
            "stages": [],
            "error": f"GPU temperature {temp}°C >= {MAX_GPU_TEMP_C}°C thermal guard",
        }

    repo_adapters_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "character_adapters")
    ext_adapters_dir = os.path.join(SRC_ROOT, "character_adapters")
    for adir in (ext_adapters_dir, repo_adapters_dir):
        if os.path.isdir(adir) and adir not in sys.path:
            sys.path.insert(0, adir)

    reports = []
    for cid in requested:
        spec = CHARACTER_PIPELINES.get(cid)
        if not spec:
            reports.append({"id": cid, "stage": "unknown", "installed": False, "executed": False, "skippedReason": "unknown pipeline id"})
            continue

        cur_temp = gpu_temp()
        if cur_temp and cur_temp >= MAX_GPU_TEMP_C:
            reports.append({
                "id": cid, "stage": spec["stage"], "installed": os.path.isfile(spec["path"]),
                "executed": False, "skippedReason": f"thermal guard paused at {cur_temp}°C",
            })
            break

        installed = os.path.isfile(spec["path"])
        if not installed:
            reports.append({
                "id": cid, "stage": spec["stage"], "installed": False, "executed": False,
                "skippedReason": f"weights not installed at {spec['path']} (opt-in via engines/tela-3d/fetch_weights.py {cid})",
            })
            continue

        # Enforce strict 1-slot VRAM hygiene before loading the next stage.
        _free()
        t0 = time.time()
        try:
            adapter_file = next(
                (p for p in (os.path.join(ext_adapters_dir, f"{cid}.py"), os.path.join(repo_adapters_dir, f"{cid}.py")) if os.path.isfile(p)),
                None,
            )
            if adapter_file and img is not None:
                import importlib.util
                mod_spec = importlib.util.spec_from_file_location(f"plajah_char_adapter_{cid}", adapter_file)
                mod = importlib.util.module_from_spec(mod_spec)
                mod_spec.loader.exec_module(mod)
                with torch.inference_mode():
                    out = mod.run(img, spec["path"], device=DEVICE, options=base_options)
                reports.append({
                    "id": cid, "stage": spec["stage"], "installed": True, "executed": True,
                    "seconds": round(time.time() - t0, 2), "output": out if isinstance(out, dict) else {},
                })
            else:
                reports.append({
                    "id": cid, "stage": spec["stage"], "installed": True, "executed": False,
                    "skippedReason": f"checkpoint present; install adapter at {os.path.join(repo_adapters_dir, f'{cid}.py')} to execute {cid}",
                })
        except Exception as exc:
            reports.append({
                "id": cid, "stage": spec["stage"], "installed": True, "executed": False,
                "skippedReason": f"{type(exc).__name__}: {exc}",
            })
        finally:
            _free()

    return {"success": True, "thermalPaused": False, "gpuTempC": gpu_temp(), "stages": reports}


SAM_CHECKPOINT = os.path.join(MODELS_ROOT, "sam2", "sam2.1_hiera_small.pt")
SAM_SRC = os.path.join(SRC_ROOT, "sam2")
PART_MASK_SIDE = 512
SAM_NEEDS_MB = 2500


def sam_available():
    return os.path.isfile(SAM_CHECKPOINT) and os.path.isdir(SAM_SRC)


def run_lengths(mask):
    """Row by row, starting with a run of zeros: a part is a few hundred numbers rather than a quarter megabyte."""
    flat = mask.ravel().astype(np.uint8)
    edges = np.flatnonzero(flat[1:] != flat[:-1]) + 1
    bounds = np.concatenate(([0], edges, [flat.size]))
    runs = np.diff(bounds).tolist()
    return ([0] + runs) if flat[0] else runs


def find_parts(task):
    """Every region SAM finds in a picture, whole things and the pieces inside them alike. Naming them is the page's job."""
    if not sam_available():
        raise RuntimeError("Finding parts needs the SAM 2.1 model, which isn't installed")
    if gpu_temp() and gpu_temp() >= MAX_GPU_TEMP_C:
        raise RuntimeError("GPU is too hot right now. Give it a minute.")
    if SAM_SRC not in sys.path:
        sys.path.insert(0, SAM_SRC)
    from sam2.build_sam import build_sam2
    from sam2.automatic_mask_generator import SAM2AutomaticMaskGenerator
    started = time.time()
    # Reloading a generator costs far more than SAM itself, so one stays resident as long as SAM still fits beside it.
    if DEVICE == "cuda":
        # What PyTorch keeps cached counts as used until it's released.
        torch.cuda.empty_cache()
        if torch.cuda.mem_get_info()[0] < SAM_NEEDS_MB * 2 ** 20:
            _free()
    image = np.asarray(decode_image(task.get("image")).convert("RGB"))
    model = build_sam2("configs/sam2.1/sam2.1_hiera_s.yaml", SAM_CHECKPOINT, device=DEVICE)
    try:
        settings = {"points_per_side": 32, "points_per_batch": 32, "pred_iou_thresh": 0.6, "stability_score_thresh": 0.8, "box_nms_thresh": 0.7}
        settings.update(task.get("settings") or {})
        generator = SAM2AutomaticMaskGenerator(model, **settings)
        with torch.inference_mode(), torch.autocast("cuda", dtype=torch.float16, enabled=DEVICE == "cuda"):
            found = generator.generate(image)
    finally:
        del model
        gc.collect()
        if DEVICE == "cuda":
            torch.cuda.empty_cache()
    H, W = image.shape[:2]
    k = PART_MASK_SIDE / max(W, H)
    w, h = max(1, round(W * k)), max(1, round(H * k))
    xs = np.minimum((np.arange(w) / k).astype(int), W - 1)
    ys = np.minimum((np.arange(h) / k).astype(int), H - 1)
    parts = [{"runs": run_lengths(f["segmentation"][ys][:, xs]), "score": round(float(f["predicted_iou"]), 3),
              "stability": round(float(f["stability_score"]), 3)} for f in found]
    return {"success": True, "width": w, "height": h, "parts": parts, "seconds": round(time.time() - started, 1)}


def backends_report():
    return [{"id": bid, "label": s["label"], "installed": backend_available(bid), "textured": s["textured"],
             "license": s["license"]} for bid, s in BACKENDS.items()]


class Handler(BaseHTTPRequestHandler):
    def _send(self, code, payload):
        data = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, fmt, *args):
        pass

    def do_OPTIONS(self):
        self._send(204, {})

    def do_GET(self):
        if self.path in ("/health", "/api/health"):
            free = total = 0
            if DEVICE == "cuda":
                free, total = torch.cuda.mem_get_info()
            self._send(200, {"ok": True, "engine": "tela-3d", "comfyui": False, "device": DEVICE,
                             "vramFreeMb": free // 2 ** 20, "vramTotalMb": total // 2 ** 20, "gpuTempC": gpu_temp(),
                             "maxGpuTempC": MAX_GPU_TEMP_C, "resident": _RESIDENT["id"], "busy": _GPU_LOCK.locked(),
                             "backgroundRemoval": rembg_available(), "parts": sam_available(), "backends": backends_report(),
                             "characterPipelines": character_pipelines_report()})
        elif self.path in ("/backends", "/api/backends"):
            self._send(200, {"backends": backends_report(), "characterPipelines": character_pipelines_report()})
        elif self.path in ("/tela3d/character-plan", "/api/tela3d/character-plan"):
            free = total = 0
            if DEVICE == "cuda":
                free, total = torch.cuda.mem_get_info()
            temp = gpu_temp()
            self._send(200, {
                "ok": True, "device": DEVICE, "vramFreeMb": free // 2 ** 20, "vramTotalMb": total // 2 ** 20,
                "gpuTempC": temp, "thermalPaused": bool(temp and temp >= MAX_GPU_TEMP_C),
                "strictSingleSlot": (total // 2 ** 20) <= 9000,
                "characterPipelines": character_pipelines_report(),
            })
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length") or 0)
            body = json.loads(self.rfile.read(length) or b"{}")
            routes = {"/tela3d/image-to-mesh": image_to_mesh, "/api/tela3d/image-to-mesh": image_to_mesh, "/tela3d/parts": find_parts,
                      "/tela3d/paint-views": paint_views, "/tela3d/multiview-to-mesh": multiview_to_mesh, "/tela3d/reshape-views": reshape_views,
                      "/tela3d/character-extract": character_extract, "/api/tela3d/character-extract": character_extract, "/tela3d/release": release}
            if self.path not in routes:
                return self._send(404, {"error": "not found"})
            # One job at a time: a queue of GPU jobs is what overheated the laptop before.
            if not _GPU_LOCK.acquire(blocking=False):
                return self._send(429, {"success": False, "error": "A 3D generation is already running"})
            try:
                result = routes[self.path](body.get("task") or body)
            finally:
                _GPU_LOCK.release()
            self._send(200, result)
        except Exception as e:
            traceback.print_exc()
            if DEVICE == "cuda":
                torch.cuda.empty_cache()
            self._send(500, {"success": False, "error": f"{type(e).__name__}: {e}"})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=int(os.environ.get("TELA3D_RUNTIME_PORT", 51124)))
    a = ap.parse_args()
    print(f"[Tela3D] runtime on 127.0.0.1:{a.port} · {DEVICE} · backends: "
          + (", ".join(b["id"] for b in backends_report() if b["installed"]) or "none installed"), flush=True)
    ThreadingHTTPServer(("127.0.0.1", a.port), Handler).serve_forever()


if __name__ == "__main__":
    sys.exit(main())

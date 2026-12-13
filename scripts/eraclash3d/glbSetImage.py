"""glbSetImage.py — DEVELOPMENT: replace one material's base-colour picture inside a GLB, everything else kept as it is.

    python -I scripts/eraclash3d/glbSetImage.py <in.glb> <material> <picture.jpg|png> [out.glb]

The picture's bytes replace the image's buffer view; every later view slides along, the binary chunk is rewritten.
Used after forgeHeadPhoto.py + turntableTexture.py to put a character's photographed face into its model.
"""
import json
import struct
import sys

src, mat_name, pic = sys.argv[1], sys.argv[2], sys.argv[3]
dst = sys.argv[4] if len(sys.argv) > 4 else src
b = open(src, "rb").read()
jl = struct.unpack_from("<I", b, 12)[0]
j = json.loads(b[20:20 + jl])
bin_off = 20 + jl + 8
bin_len = struct.unpack_from("<I", b, 20 + jl)[0]
data = b[bin_off:bin_off + bin_len]

mat = next(m for m in j["materials"] if m["name"] == mat_name)
img_i = j["textures"][mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]]["source"]
users = sum(1 for m in j["materials"] for t in [m.get("pbrMetallicRoughness", {}).get("baseColorTexture")] if t and j["textures"][t["index"]]["source"] == img_i)
if users > 1:
    sys.exit(f"image {img_i} is shared by {users} materials: not replacing it")
new = open(pic, "rb").read()
img = j["images"][img_i]
vi = img["bufferView"]
img["mimeType"] = "image/png" if new[:4] == b"\x89PNG" else "image/jpeg"

# rebuild the binary chunk view by view, in their original order of offset
order = sorted(range(len(j["bufferViews"])), key=lambda i: j["bufferViews"][i].get("byteOffset", 0))
out, off = bytearray(), 0
for i in order:
    v = j["bufferViews"][i]
    chunk = new if i == vi else data[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]]
    pad = (4 - off % 4) % 4
    out += b"\0" * pad; off += pad
    v["byteOffset"] = off; v["byteLength"] = len(chunk)
    out += chunk; off += len(chunk)
out += b"\0" * ((4 - len(out) % 4) % 4)
j["buffers"][0]["byteLength"] = len(out)
js = json.dumps(j, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
glb = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(out)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(out), 0x004E4942) + bytes(out)
# temp + rename: a game server that served the GLB may hold it open, and a plain write onto it then fails on Windows
import os, time
open(dst + ".tmp-forge", "wb").write(glb)
for attempt in range(121):
    try:
        os.replace(dst + ".tmp-forge", dst); break
    except PermissionError:
        if attempt == 6 and os.path.exists(dst):
            # Windows won't replace an open file but lets it be renamed away (forgeIo.ts writeShipped does the same)
            aside = f"{dst}.old-forge-{os.getpid()}"
            try:
                os.rename(dst, aside); os.replace(dst + ".tmp-forge", dst)
                try:
                    os.remove(aside)
                except OSError:
                    pass
                break
            except OSError:
                pass
        if attempt == 120: raise
        time.sleep(0.5)
print(f"{mat_name}: image {img_i} -> {len(new)} bytes; {dst} {len(glb) / 1e6:.1f} MB")

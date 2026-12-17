"""
forgeFace.py — the Forge's face stage: a character's face and neck painted from its sharp front portrait, in one go.

Runs the portrait face steps in their order on a painted Forge GLB (forge.ts 'face', after 'paint'):
  1. forgeFaceProject.py on face_painted (and on skin_painted: the neck and the chest's V) — the portrait projected
     through the camera solved from the head's own landmarks;
  2. forgeFaceClean.py --no-mirror --protect <face>.painted.png — cloth under the chin, stray hair and gutters;
  3. forgeSkinSeam.py — the seam where the head's neck lies on the body's skin;
  4. glbSetImage.py — both pictures back into the GLB (temp file + rename: a game server may hold it open).

  python scripts/eraclash3d/forgeFace.py <model.glb> <portrait.jpg|png> <work dir>

The portrait's landmarks are found once and kept beside it (<portrait>.landmarks.json). Every intermediate picture
stays in <work dir>/face/ for review. A model without a painted face (face_painted) is left as it is.
"""
import json
import os
import struct
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def images(glb):
    """name -> (bytes, mime) of each material's base-colour picture."""
    b = open(glb, 'rb').read()
    jl = struct.unpack_from('<I', b, 12)[0]
    j = json.loads(b[20:20 + jl])
    data = b[20 + jl + 8:]
    out = {}
    for m in j.get('materials', []):
        t = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if not t:
            continue
        img = j['images'][j['textures'][t['index']]['source']]
        v = j['bufferViews'][img['bufferView']]
        o = v.get('byteOffset', 0)
        out[m['name']] = (data[o:o + v['byteLength']], img.get('mimeType', 'image/png'))
    return out


def run(*a, optional=False):
    print('>', ' '.join(os.path.basename(x) if os.path.isabs(x) else x for x in a[:2]), flush=True)
    r = subprocess.run([sys.executable, *a], capture_output=True, text=True)
    sys.stdout.write(r.stdout[-1500:])
    if r.returncode:
        sys.stderr.write(r.stderr[-3000:])
        if optional:
            print(f'face: {os.path.basename(a[0])} on {a[2]} skipped ({(r.stderr.strip().splitlines() or ["?"])[-1][:160]})')
            return False
        sys.exit(f'face: {os.path.basename(a[0])} failed (exit {r.returncode})')
    return True


def main():
    glb, portrait, work = sys.argv[1:4]
    d = os.path.join(work, 'face')
    os.makedirs(d, exist_ok=True)
    imgs = images(glb)
    if 'face_painted' not in imgs:
        print('face: no face_painted material (paint has not run): nothing to do')
        return
    base = {}
    for mat in ('face_painted', 'skin_painted'):
        if mat in imgs:
            data, mime = imgs[mat]
            p = os.path.join(d, f'{mat}.base.{"png" if "png" in mime else "jpg"}')
            open(p, 'wb').write(data)
            base[mat] = p
    lm = os.path.splitext(portrait)[0] + '.landmarks.json'
    S = lambda n: os.path.join(HERE, n)  # noqa: E731
    face_proj = os.path.join(d, 'face_proj.jpg')
    run(S('forgeFaceProject.py'), glb, 'face_painted', portrait, base['face_painted'], face_proj, '--landmarks', lm)
    skin_out = None
    if 'skin_painted' in base:
        # the body skin (neck, the chest's V) is a bonus: a collar, a fur mantle or a beard can leave the portrait none
        skin_out = os.path.join(d, 'skin_proj.jpg')
        if not run(S('forgeFaceProject.py'), glb, 'skin_painted', portrait, base['skin_painted'], skin_out, '--landmarks', lm, optional=True):
            skin_out = None
    face_clean = os.path.join(d, 'face_clean.jpg')
    run(S('forgeFaceClean.py'), glb, 'face_painted', face_proj, face_clean, '--no-mirror', '--protect', os.path.splitext(face_proj)[0] + '.painted.png')
    face_final = face_clean
    if 'skin_painted' in base:
        # the body skin the sheet painted as cloth (collar on the neck, sleeve on the hands) → the face's own skin
        toned = os.path.join(d, 'skin_toned.jpg')
        if run(S('forgeSkinTone.py'), face_clean, skin_out or base['skin_painted'], toned, optional=True):
            skin_out = toned
    if skin_out:
        face_final = os.path.join(d, 'face_final.jpg')
        run(S('forgeSkinSeam.py'), glb, 'face_painted', face_clean, 'skin_painted', skin_out, face_final)
    run(S('glbSetImage.py'), glb, 'face_painted', face_final)
    if skin_out:
        run(S('glbSetImage.py'), glb, 'skin_painted', skin_out)
    print(f'face: painted from {os.path.basename(portrait)}; pictures in {d}')


if __name__ == '__main__':
    main()

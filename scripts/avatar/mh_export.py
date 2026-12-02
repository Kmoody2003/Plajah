"""mh_export.py — make one MakeHuman base body that meets the Plajah body contract.

Placeholder bodies only: our own code-built body replaces these later (playkit/avatar/bodyContract.ts says why that is
cheap). Runs in Blender-as-a-module (pip `bpy`) with the MPFB2 extension installed (scripts/avatar/mh_setup.py).

    python scripts/avatar/mh_export.py <job.json>

job.json (written by scripts/avatar/makeBases.ts):
    { "id": "f-young", "makehuman": { "macrodetails/Gender": 0.0, ... }, "outDir": "D:/Plajah Runtime/avatar/bases/f-young" }

Writes into outDir:
    body.glb          skinned mesh on the contract skeleton, T-pose, metres, +Y up, facing +Z
    body.sample.json  rest positions + dominant bone per vertex + bone heads/parents (read by bodyMeasure.ts)
    export.json       what was done, and any warnings

Licence note: only CC0 MakeHuman assets (base mesh, targets, rig) end up in the GLB. MPFB's own code (GPL) never
ships in Plajah; it runs here, offline, as a tool.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
RIG_MAPS = os.path.join(HERE, '..', '..', 'playkit', 'avatar', 'rigMaps.json')
warnings: list[str] = []
KEEP_HELPERS = ('helper-upper-teeth', 'helper-lower-teeth', 'helper-tongue')
MPFB_UNITS = None  # set in make_human: MPFB's data/targets/expression/units


# ── MPFB access ──────────────────────────────────────────────────────────────────────────────────────────────────
def mpfb_module(sub: str):
    """Import an MPFB submodule wherever the extension was installed (bl_ext.<repo>.mpfb or a legacy add-on)."""
    import importlib
    import addon_utils
    names = [m.__name__ for m in addon_utils.modules() if m.__name__.split('.')[-1] == 'mpfb']
    if not names:
        sys.exit('MPFB2 is not installed: run scripts/avatar/mh_setup.py first')
    root = names[0]
    addon_utils.enable(root, default_set=True)
    return importlib.import_module(f'{root}.{sub}')


def macro_dict(mh: dict) -> dict:
    """Plajah's MakeHuman modifier values → MPFB's macro detail dict."""
    def g(k, d=0.5):
        return float(mh.get(k, d))
    return {
        'gender': g('macrodetails/Gender'),
        'age': g('macrodetails/Age'),
        'muscle': g('macrodetails-universal/Muscle'),
        'weight': g('macrodetails-universal/Weight'),
        'height': g('macrodetails-height/Height'),
        'proportions': g('macrodetails-proportions/BodyProportions'),
        'cupsize': 0.5,
        'firmness': 0.5,
        'race': {
            'african': g('macrodetails/African', 1 / 3),
            'asian': g('macrodetails/Asian', 1 / 3),
            'caucasian': g('macrodetails/Caucasian', 1 / 3),
        },
    }


def make_human(mh: dict):
    HumanService = mpfb_module('services.humanservice').HumanService
    basemesh = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True,
                                         feet_on_ground=True, scale=0.1, macro_detail_dict=macro_dict(mh))
    armature = HumanService.add_builtin_rig(basemesh, 'game_engine', import_weights=True)
    # Expression units are indexed by MakeHuman's base-mesh vertex numbers; remember them before helpers are deleted.
    attr = basemesh.data.attributes.new('mh_index', 'INT', 'POINT')
    attr.data.foreach_set('value', list(range(len(basemesh.data.vertices))))
    global MPFB_UNITS
    import importlib
    mpfb_root = importlib.import_module(HumanService.__module__.rsplit('.services', 1)[0])
    MPFB_UNITS = os.path.join(os.path.dirname(mpfb_root.__file__), 'data', 'targets', 'expression', 'units')
    if armature is None:
        sys.exit('MPFB did not return the game_engine rig')
    return basemesh, armature


# ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────────────
def gl(v) -> list:
    """Blender (Z up, facing −Y) → glTF / contract axes (Y up, facing +Z)."""
    return [round(v[0], 5), round(v[2], 5), round(-v[1], 5)]


def activate(obj, mode='OBJECT'):
    if bpy.context.object and bpy.context.object.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    if mode != 'OBJECT':
        bpy.ops.object.mode_set(mode=mode)


def group_centroid(mesh_obj, pred):
    idx = [g.index for g in mesh_obj.vertex_groups if pred(g.name)]
    if not idx:
        return None
    pts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices if any(e.group in idx and e.weight > 0.5 for e in v.groups)]
    if not pts:
        return None
    return sum(pts, Vector()) / len(pts)


# ── steps ────────────────────────────────────────────────────────────────────────────────────────────────────────
def bake_shape_keys(mesh_obj):
    if mesh_obj.data.shape_keys:
        activate(mesh_obj)
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)


def face_points(mesh_obj):
    """Eye centres + radius and a jaw pivot from MakeHuman's helper geometry, before the helpers are deleted."""
    eyes = [group_centroid(mesh_obj, lambda n, s=s: n == f'helper-{s}-eye') for s in ('l', 'r')]
    eyes = [e for e in eyes if e is not None]
    eye_r = 0.012
    if len(eyes) == 2:
        eyes.sort(key=lambda e: -e.x)  # character's left is +X in both Blender and glTF
        g = mesh_obj.vertex_groups['helper-l-eye'].index
        pts = [mesh_obj.matrix_world @ v.co for v in mesh_obj.data.vertices if any(e.group == g and e.weight > 0.5 for e in v.groups)]
        eye_r = max((q - eyes[0]).length for q in pts)
    else:
        warnings.append('eye helpers not found: eye bones placed by proportion')
        eyes = None
    teeth = group_centroid(mesh_obj, lambda n: n == 'helper-lower-teeth')
    return eyes, teeth, eye_r


def delete_helpers(mesh_obj):
    body = mesh_obj.vertex_groups.get('body')
    if body is None:
        warnings.append("no 'body' vertex group: helpers left in")
        return
    activate(mesh_obj, 'EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    # Keep the body, and MakeHuman's teeth and tongue (the expression units move them with the jaw).
    for name in ('body', *KEEP_HELPERS):
        g = mesh_obj.vertex_groups.get(name)
        if g is not None:
            mesh_obj.vertex_groups.active_index = g.index
            bpy.ops.object.vertex_group_deselect()
    bpy.ops.mesh.delete(type='VERT')
    bpy.ops.object.mode_set(mode='OBJECT')
    for m in list(mesh_obj.modifiers):
        if m.type == 'MASK':
            mesh_obj.modifiers.remove(m)


def to_contract_skeleton(mesh_obj, arm_obj, bone_map: dict):
    """Rename mapped bones; merge every unmapped bone's weights into its nearest mapped ancestor, then delete it."""
    bones = arm_obj.data.bones

    def target(b):
        while b is not None and b.name not in bone_map:
            b = b.parent
        return b.name if b is not None else None

    merge = {b.name: target(b.parent) for b in bones if b.name not in bone_map}
    vg = mesh_obj.vertex_groups
    for src, dst in merge.items():
        if src not in vg:
            continue
        if dst is None:
            warnings.append(f'{src} has no mapped ancestor: its weights are dropped')
            vg.remove(vg[src])
            continue
        g_src, g_dst = vg[src], vg.get(dst) or vg.new(name=dst)
        for v in mesh_obj.data.vertices:
            for e in v.groups:
                if e.group == g_src.index and e.weight > 0:
                    g_dst.add([v.index], e.weight, 'ADD')
        vg.remove(g_src)

    activate(arm_obj, 'EDIT')
    eb = arm_obj.data.edit_bones
    for name in merge:
        b = eb.get(name)
        if b is None:
            continue
        for c in b.children:
            c.parent = b.parent
        eb.remove(b)
    bpy.ops.object.mode_set(mode='OBJECT')
    for b in arm_obj.data.bones:
        new = bone_map[b.name]
        if new in vg and b.name != new:
            warnings.append(f'vertex group {new} already existed')
        g = vg.get(b.name)
        b.name = new  # Blender renames the matching vertex group with the bone
        if g is not None and g.name != new:
            g.name = new


def add_face_bones(arm_obj, eyes, teeth):
    activate(arm_obj, 'EDIT')
    eb = arm_obj.data.edit_bones
    head = eb['head']
    h0 = head.head.copy()
    if eyes is None:
        eyes = [h0 + Vector((s * 0.032, -0.08, 0.09)) for s in (1, -1)]
    for name, c in (('leftEye', eyes[0]), ('rightEye', eyes[1])):
        b = eb.new(name)
        # Point up and share the head's roll, so the eye's local axes match the head's: VRM gaze turns the eye bone about
        # its local up axis, and a forward-pointing bone would just spin the eyeball about its line of sight.
        b.head, b.tail, b.parent = c, c + Vector((0, 0, 0.02)), head
        b.roll = head.roll
    jaw = eb.new('jaw')
    pivot = h0 + Vector((0, -0.01, 0.02))
    chin = teeth + Vector((0, -0.02, -0.02)) if teeth is not None else pivot + Vector((0, -0.08, -0.04))
    jaw.head, jaw.tail, jaw.parent = pivot, chin, head
    bpy.ops.object.mode_set(mode='OBJECT')


def t_pose(mesh_obj, arm_obj):
    """Swing arms out level and legs straight down, then make that the rest pose (skin follows)."""
    activate(arm_obj, 'POSE')
    pb = arm_obj.pose.bones

    def aim(bone, tip_name, want: Vector):
        b = pb[bone]
        tip = pb[tip_name].head if tip_name else b.tail
        d = (tip - b.head).normalized()
        q = d.rotation_difference(want.normalized())
        R = Matrix.Translation(b.head) @ q.to_matrix().to_4x4() @ Matrix.Translation(-b.head)
        b.matrix = R @ b.matrix
        bpy.context.view_layer.update()

    for side, sx in (('left', 1), ('right', -1)):
        x = Vector((sx, 0, 0))
        aim(f'{side}UpperArm', f'{side}LowerArm', x)
        aim(f'{side}LowerArm', f'{side}Hand', x)
        aim(f'{side}Hand', f'{side}MiddleProximal', x)
        aim(f'{side}UpperLeg', f'{side}LowerLeg', Vector((0, 0, -1)))
        aim(f'{side}LowerLeg', f'{side}Foot', Vector((0, 0, -1)))
    bpy.ops.object.mode_set(mode='OBJECT')

    mod = next((m for m in mesh_obj.modifiers if m.type == 'ARMATURE'), None)
    if mod is None:
        sys.exit('mesh has no armature modifier')
    activate(mesh_obj)
    name = mod.name
    bpy.ops.object.modifier_apply(modifier=name)
    m = mesh_obj.modifiers.new(name, 'ARMATURE')
    m.object = arm_obj
    activate(arm_obj, 'POSE')
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode='OBJECT')


def ground_and_centre(mesh_obj, arm_obj):
    zs = [(mesh_obj.matrix_world @ v.co).z for v in mesh_obj.data.vertices]
    hips = arm_obj.matrix_world @ arm_obj.data.bones['hips'].head_local
    shift = Vector((-hips.x, -hips.y, -min(zs)))
    for o in (arm_obj, mesh_obj):
        if o.parent is None:
            o.location += shift
    bpy.context.view_layer.update()
    for o in (arm_obj, mesh_obj):
        activate(o)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def write_sample(mesh_obj, arm_obj, path):
    bones = [b.name for b in arm_obj.data.bones]
    gi = {g.index: g.name for g in mesh_obj.vertex_groups}
    positions, vbone = [], []
    for v in mesh_obj.data.vertices:
        positions += gl(mesh_obj.matrix_world @ v.co)
        best = max(((e.weight, gi.get(e.group)) for e in v.groups if gi.get(e.group) in bones), default=(0, None))
        vbone.append(bones.index(best[1]) if best[1] else 65535)
    heads = {b.name: gl(arm_obj.matrix_world @ b.head_local) for b in arm_obj.data.bones}
    parents = {b.name: (b.parent.name if b.parent else None) for b in arm_obj.data.bones}
    with open(path, 'w') as f:
        json.dump({'positions': positions, 'vertexBone': vbone, 'boneNames': bones, 'boneHeads': heads,
                   'boneParents': parents,
                   'faceChannels': [k.name for k in mesh_obj.data.shape_keys.key_blocks[1:] if not k.name.startswith('body_')]
                   if mesh_obj.data.shape_keys else []}, f)


# â”€â”€ face: ARKit shapes from MakeHuman's expression units â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
# (unit, factor, region). Region: None = whole unit; L / R = the subject's left / right half (smooth across the
# midline); U / D = above / below the mouth line. Units are CC0 MakeHuman targets, one set per appearance base.
ARKIT_FROM_UNITS = {
    'eyeBlinkLeft': [('eye-left-closure', 1, None)], 'eyeBlinkRight': [('eye-right-closure', 1, None)],
    'eyeWideLeft': [('eye-left-opened-up', 1, None)], 'eyeWideRight': [('eye-right-opened-up', 1, None)],
    'eyeSquintLeft': [('eye-left-slit', 1, None)], 'eyeSquintRight': [('eye-right-slit', 1, None)],
    'browDownLeft': [('eyebrows-left-down', 1, None)], 'browDownRight': [('eyebrows-right-down', 1, None)],
    'browOuterUpLeft': [('eyebrows-left-extern-up', 1, None)], 'browOuterUpRight': [('eyebrows-right-extern-up', 1, None)],
    'browInnerUp': [('eyebrows-left-inner-up', 1, None), ('eyebrows-right-inner-up', 1, None)],
    'jawOpen': [('mouth-open', 1, None)],
    'mouthSmileLeft': [('mouth-corner-puller', 1, 'L')], 'mouthSmileRight': [('mouth-corner-puller', 1, 'R')],
    'mouthFrownLeft': [('mouth-depression', 1, 'L')], 'mouthFrownRight': [('mouth-depression', 1, 'R')],
    'mouthPucker': [('mouth-pursing', 1, None)],
    'mouthFunnel': [('mouth-protusion', 1, None)],
    'mouthPressLeft': [('mouth-compression', 1, 'L')], 'mouthPressRight': [('mouth-compression', 1, 'R')],
    'mouthStretchLeft': [('mouth-retraction', 1, 'L')], 'mouthStretchRight': [('mouth-retraction', 1, 'R')],
    'mouthDimpleLeft': [('mouth-retraction', 0.5, 'L')], 'mouthDimpleRight': [('mouth-retraction', 0.5, 'R')],
    'mouthUpperUpLeft': [('mouth-elevation', 1, 'L')], 'mouthUpperUpRight': [('mouth-elevation', 1, 'R')],
    'mouthLowerDownLeft': [('mouth-depression-retraction', 1, 'L')], 'mouthLowerDownRight': [('mouth-depression-retraction', 1, 'R')],
    'mouthRollUpper': [('mouth-eversion', -0.8, 'U')], 'mouthRollLower': [('mouth-eversion', -0.8, 'D')],
    'mouthShrugUpper': [('mouth-elevation', 0.5, None)], 'mouthShrugLower': [('mouth-protusion', 0.5, 'D')],
    'mouthClose': [('mouth-open', -0.6, 'D')],
    'noseSneerLeft': [('nose-left-elevation', 1, None)], 'noseSneerRight': [('nose-right-elevation', 1, None)],
    'cheekSquintLeft': [('eye-left-slit', 0.4, None), ('mouth-upward-retraction', 0.3, 'L')],
    'cheekSquintRight': [('eye-right-slit', 0.4, None), ('mouth-upward-retraction', 0.3, 'R')],
}
# Built from a unit that is only near the meaning (to refine by eye against the read-back sheet).
ARKIT_APPROX = {'mouthDimpleLeft', 'mouthDimpleRight', 'mouthRollUpper', 'mouthRollLower', 'mouthShrugUpper',
                'mouthShrugLower', 'mouthClose', 'cheekSquintLeft', 'cheekSquintRight', 'mouthFunnel'}


def read_unit(name: str, mh: dict) -> dict:
    """One expression unit, blended over the three appearance bases by the body's blend weights: {mh index: Vector}."""
    import gzip
    blend = {'african': float(mh.get('macrodetails/African', 1 / 3)), 'asian': float(mh.get('macrodetails/Asian', 1 / 3)),
             'caucasian': float(mh.get('macrodetails/Caucasian', 1 / 3))}
    total = sum(blend.values()) or 1
    out: dict = {}
    for base, w in blend.items():
        if w <= 0:
            continue
        for line in gzip.open(os.path.join(MPFB_UNITS, base, f'{name}.target.gz'), 'rt').read().splitlines():
            parts = line.split()
            if len(parts) < 4 or line.startswith('#'):
                continue
            i, x, y, z = int(parts[0]), float(parts[1]), float(parts[2]), float(parts[3])
            # MakeHuman (x, y up, z front, decimetres) â†’ Blender (x, âˆ’z, y), metres at scale 0.1 â€” as MPFB does.
            out[i] = out.get(i, Vector()) + Vector((x, -z, y)) * (0.1 * w / total)
    return out


def add_expression_shapes(mesh_obj, mh: dict) -> dict:
    me = mesh_obj.data
    n = len(me.vertices)
    idx = [0] * n
    me.attributes['mh_index'].data.foreach_get('value', idx)
    where = {mi: vi for vi, mi in enumerate(idx)}
    co = [mesh_obj.matrix_world @ v.co for v in me.vertices]
    lips = mesh_obj.vertex_groups.get('lips')
    mouth_z = None
    if lips is not None:
        zs = [co[v.index].z for v in me.vertices if any(e.group == lips.index and e.weight > 0.5 for e in v.groups)]
        mouth_z = sum(zs) / len(zs) if zs else None
    if mouth_z is None:
        warnings.append("no 'lips' group: upper/lower lip split skipped")

    def region_w(vi: int, region):
        p = co[vi]
        if region == 'L':
            return min(1.0, max(0.0, 0.5 + p.x / 0.012))
        if region == 'R':
            return min(1.0, max(0.0, 0.5 - p.x / 0.012))
        if region in ('U', 'D') and mouth_z is not None:
            t = min(1.0, max(0.0, 0.5 + (p.z - mouth_z) / 0.004))
            return t if region == 'U' else 1 - t
        return 1.0

    table = dict(ARKIT_FROM_UNITS)
    # MakeHuman's "left" must be the subject's left (+X); check once on the closure unit.
    xs = [co[where[i]].x for i in read_unit('eye-left-closure', mh) if i in where]
    if xs and sum(xs) / len(xs) < 0:
        warnings.append("MakeHuman 'left' units sit on -X: swapped left/right")
        sw = lambda u: u.replace('-left', '-TMP').replace('-right', '-left').replace('-TMP', '-right')
        table = {k: [(sw(u), f, r) for u, f, r in v] for k, v in table.items()}

    if me.shape_keys is None:
        mesh_obj.shape_key_add(name='Basis', from_mix=False)
    inv = mesh_obj.matrix_world.inverted().to_3x3()
    cache: dict = {}
    built = []
    for channel, parts in table.items():
        delta = {}
        for unit, factor, region in parts:
            if unit not in cache:
                cache[unit] = read_unit(unit, mh)
            for mi, d in cache[unit].items():
                vi = where.get(mi)
                if vi is None:
                    continue
                w = factor * region_w(vi, region)
                if w:
                    delta[vi] = delta.get(vi, Vector()) + d * w
        if not delta:
            warnings.append(f'{channel}: its units touch no kept vertex')
            continue
        key = mesh_obj.shape_key_add(name=channel, from_mix=False)
        for vi, d in delta.items():
            key.data[vi].co = key.data[vi].co + inv @ d
        built.append(channel)
    no_source = ['cheekPuff', 'jawForward', 'jawLeft', 'jawRight', 'mouthLeft', 'mouthRight']
    return {'built': built, 'approx': sorted(ARKIT_APPROX & set(built)), 'missing': no_source}


def iris_colours(obj, forward: Vector, iris_rgb):
    """Per-vertex sclera / iris / pupil colour by angle from the eye's forward axis (glTF COLOR_0)."""
    me = obj.data
    col = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    centre = sum((v.co for v in me.vertices), Vector()) / len(me.vertices)
    for v in me.vertices:
        a = math.degrees((v.co - centre).angle(forward, 0))
        # a human iris spans about 11.7 of the eyeball's 24 mm: ~29 degrees from the axis
        if a < 11:
            c = (0.02, 0.02, 0.02, 1)
        elif a < 29:
            k = 0.7 + 0.5 * (a - 11) / 18
            c = (iris_rgb[0] * k, iris_rgb[1] * k, iris_rgb[2] * k, 1)
        elif a < 32:
            c = (0.12, 0.09, 0.08, 1)  # limbal ring
        else:
            k = min(1.0, (a - 32) / 40)
            c = (0.80 - 0.08 * k, 0.76 - 0.1 * k, 0.72 - 0.1 * k, 1)  # warm sclera, darker toward the corners
        col.data[v.index].color = c
    me.color_attributes.active_color = col


def add_eyeballs(arm_obj, r: float, iris_rgb) -> list:
    """Smooth eyeballs at the eye bones (MakeHuman's helper eyes are 72-vertex proxies), skinned to the eye bones."""
    out = []
    mat = bpy.data.materials.new('Eyes')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.2
    for name, bone in (('EyeLeft', 'leftEye'), ('EyeRight', 'rightEye')):
        c = arm_obj.matrix_world @ arm_obj.data.bones[bone].head_local
        activate(arm_obj)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=r, location=c)
        eye = bpy.context.object
        eye.name = name
        bpy.ops.object.shade_smooth()
        iris_colours(eye, Vector((0, -1, 0)), iris_rgb)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        eye.data.materials.append(mat)
        g = eye.vertex_groups.new(name=bone)
        g.add(list(range(len(eye.data.vertices))), 1.0, 'REPLACE')
        eye.parent = arm_obj
        m = eye.modifiers.new('Armature', 'ARMATURE')
        m.object = arm_obj
        out.append(eye)
    return out


def add_shape_kit(mesh_obj, eyeballs, arm_obj, kit: dict):
    """Body-shape blend shapes for the live Character Designer: for each slider extreme, the difference between that
    body (same MakeHuman topology, exported earlier: its body.sample.json) and this neutral body. The eyeballs get the
    matching move of their eye bone. Named body_<slider>_<min|max>; faceChannels skips them."""
    me = mesh_obj.data
    if me.shape_keys is None:
        mesh_obj.shape_key_add(name='Basis', from_mix=False)
    to_b = lambda g: Vector((g[0], -g[2], g[1]))  # contract / glTF axes → Blender
    for eye in eyeballs:
        if eye.data.shape_keys is None:
            eye.shape_key_add(name='Basis', from_mix=False)
    mine = {b.name: arm_obj.matrix_world @ b.head_local for b in arm_obj.data.bones}
    for name, path in kit.items():
        smp = json.load(open(path))
        pos = smp['positions']
        if len(pos) != len(me.vertices) * 3:
            warnings.append(f'shape kit {name}: {len(pos) // 3} vertices, body has {len(me.vertices)}: skipped')
            continue
        key = mesh_obj.shape_key_add(name=f'body_{name}', from_mix=False)
        inv = mesh_obj.matrix_world.inverted()
        for i in range(len(me.vertices)):
            key.data[i].co = inv @ to_b(pos[i * 3:i * 3 + 3])
        for eye, bone in zip(eyeballs, ('leftEye', 'rightEye')):
            d = to_b(smp['boneHeads'][bone]) - mine[bone]
            ek = eye.shape_key_add(name=f'body_{name}', from_mix=False)
            for v in ek.data:
                v.co = v.co + d


# ── body regions: what an outfit / hair / mouth paint keys on (glTF custom attribute _region) ─────────────────────
# Codes are fixed (playkit/avatar/outfits.ts REGION): skin 0, scalp 1, torso 2, pelvis 3, upper arm 4, forearm 5,
# hand 6, thigh 7, shin 8, foot 9, lips 10, nails 11, teeth 12, tongue 13, neck 14.
REGION_BY_BONE = [
    (('upperChest', 'chest', 'spine'), 2), (('hips',), 3), (('Shoulder', 'UpperArm'), 4), (('LowerArm',), 5),
    (('Hand', 'Thumb', 'Index', 'Middle', 'Ring', 'Little'), 6), (('UpperLeg',), 7), (('LowerLeg',), 8),
    (('Foot', 'Toes'), 9), (('neck',), 14),
]
REGION_BY_GROUP = [('scalp', 1), ('lips', 10), ('fingernails', 11), ('toenails', 11),
                   ('helper-upper-teeth', 12), ('helper-lower-teeth', 12), ('helper-tongue', 13)]


def add_regions(mesh_obj, arm_obj):
    bones = {b.name for b in arm_obj.data.bones}
    gname = {g.index: g.name for g in mesh_obj.vertex_groups}
    def bone_region(name):
        for keys, code in REGION_BY_BONE:
            if any(name == k or name.endswith(k) or (k[0].isupper() and k in name) for k in keys):
                return code
        return 0
    attr = mesh_obj.data.attributes.new('_region', 'FLOAT', 'POINT')
    vals = []
    for v in mesh_obj.data.vertices:
        groups = {gname.get(e.group): e.weight for e in v.groups}
        code = None
        for g, c in REGION_BY_GROUP:
            if groups.get(g, 0) > 0.5:
                code = c
                break
        if code is None:
            best = max(((w, n) for n, w in groups.items() if n in bones), default=(0, None))
            code = bone_region(best[1]) if best[1] else 0
        vals.append(float(code))
    attr.data.foreach_set('value', vals)


def read_target(rel: str) -> dict:
    """A MakeHuman detail target (data/targets/<cat>/<name>.target.gz): {mh index: Vector} in Blender metres."""
    import gzip
    targets = os.path.dirname(os.path.dirname(MPFB_UNITS))          # …/data/targets (MPFB_UNITS = …/targets/expression/units)
    path = os.path.join(targets, rel + '.target.gz')
    out = {}
    for line in gzip.open(path, 'rt').read().splitlines():
        parts = line.split()
        if len(parts) < 4 or line.startswith('#'):
            continue
        i, x, y, z = int(parts[0]), float(parts[1]), float(parts[2]), float(parts[3])
        out[i] = out.get(i, Vector()) + Vector((x, -z, y)) * 0.1
    return out


def add_sculpt(mesh_obj, eyeballs, arm_obj, channels: list):
    """Face and body sculpt channels (playkit/avatar/sculpt.ts) as blend shapes sculpt_<id>_min / _max. The eyeballs
    follow their eye bone's move (the eye socket's centre) so eye size / spacing / height carry them along."""
    me = mesh_obj.data
    idx = [0] * len(me.vertices)
    me.attributes['mh_index'].data.foreach_get('value', idx)
    where = {mi: vi for vi, mi in enumerate(idx)}
    inv = mesh_obj.matrix_world.inverted().to_3x3()
    if me.shape_keys is None:
        mesh_obj.shape_key_add(name='Basis', from_mix=False)
    for eye in eyeballs:
        if eye.data.shape_keys is None:
            eye.shape_key_add(name='Basis', from_mix=False)
    eye_c = {}
    for eye, bone in zip(eyeballs, ('leftEye', 'rightEye')):
        eye_c[eye.name] = arm_obj.matrix_world @ arm_obj.data.bones[bone].head_local
    co = [mesh_obj.matrix_world @ v.co for v in me.vertices]
    made = 0
    for ch in channels:
        for end in ('min', 'max'):
            delta = {}
            for rel in ch[end]:
                try:
                    t = read_target(rel)
                except FileNotFoundError:
                    warnings.append(f'sculpt {ch["id"]}: no target {rel}')
                    continue
                for mi, d in t.items():
                    vi = where.get(mi)
                    if vi is not None:
                        delta[vi] = delta.get(vi, Vector()) + d
            if not delta:
                continue
            key = mesh_obj.shape_key_add(name=f'sculpt_{ch["id"]}_{end}', from_mix=False)
            for vi, d in delta.items():
                key.data[vi].co = key.data[vi].co + inv @ d
            made += 1
            # eyeballs: move with the mean delta of the body vertices around their socket
            for eye in eyeballs:
                c = eye_c[eye.name]
                near = [d for vi, d in delta.items() if (co[vi] - c).length < 0.025]
                ek = eye.shape_key_add(name=f'sculpt_{ch["id"]}_{end}', from_mix=False)
                if near:
                    m = sum(near, Vector()) / len(near)
                    for v in ek.data:
                        v.co = v.co + m
    print(f'[mh_export] sculpt: {made} shapes')


def main():
    job = json.load(open(sys.argv[-1]))
    out = job['outDir']
    os.makedirs(out, exist_ok=True)
    bone_map = json.load(open(RIG_MAPS))['makehuman_game_engine']

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh_obj, arm_obj = make_human(job['makehuman'])
    bake_shape_keys(mesh_obj)
    eyes, teeth, eye_r = face_points(mesh_obj)
    delete_helpers(mesh_obj)
    to_contract_skeleton(mesh_obj, arm_obj, bone_map)
    add_face_bones(arm_obj, eyes, teeth)
    t_pose(mesh_obj, arm_obj)
    ground_and_centre(mesh_obj, arm_obj)
    face = add_expression_shapes(mesh_obj, job['makehuman'])
    add_regions(mesh_obj, arm_obj)
    eyeballs = add_eyeballs(arm_obj, eye_r, job.get('irisColor', [0.29, 0.18, 0.1]))
    if job.get('shapeKit'):
        add_shape_kit(mesh_obj, eyeballs, arm_obj, job['shapeKit'])
    if job.get('sculpt'):
        add_sculpt(mesh_obj, eyeballs, arm_obj, job['sculpt'])
    mesh_obj.name, arm_obj.name = 'Body', 'Armature'

    # Every blend shape starts at weight 0 in the file (glTF mesh.weights come from the shape key values).
    for o in (mesh_obj, *eyeballs):
        for k in (o.data.shape_keys.key_blocks[1:] if o.data.shape_keys else []):
            k.value = 0.0
    bpy.ops.object.select_all(action='DESELECT')
    for o in (mesh_obj, arm_obj, *eyeballs):
        o.select_set(True)
    glb = os.path.join(out, 'body.glb')
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_skins=True,
                              export_yup=True, export_animations=False, export_extras=True, export_morph=True,
                              export_morph_normal=False, export_vertex_color='ACTIVE', export_attributes=True,
                              export_try_sparse_sk=True)
    write_sample(mesh_obj, arm_obj, os.path.join(out, 'body.sample.json'))
    json.dump({'id': job['id'], 'glb': glb, 'vertices': len(mesh_obj.data.vertices),
               'bones': len(arm_obj.data.bones), 'face': face, 'warnings': warnings}, open(os.path.join(out, 'export.json'), 'w'), indent=1)
    print(f"[mh_export] {job['id']}: {len(mesh_obj.data.vertices)} verts, {len(arm_obj.data.bones)} bones, {len(warnings)} warnings")


if __name__ == '__main__':
    main()

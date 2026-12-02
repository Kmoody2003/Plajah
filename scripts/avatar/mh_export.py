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
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
RIG_MAPS = os.path.join(HERE, '..', '..', 'playkit', 'avatar', 'rigMaps.json')
warnings: list[str] = []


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
    """Eye centres and a jaw pivot from MakeHuman's helper geometry, before the helpers are deleted."""
    eyes = [group_centroid(mesh_obj, lambda n, s=s: 'eye' in n.lower() and 'helper' in n.lower() and f'-{s}-' in n.lower()) for s in ('l', 'r')]
    eyes = [e for e in eyes if e is not None]
    if len(eyes) == 2:
        eyes.sort(key=lambda e: -e.x)  # character's left is +X in both Blender and glTF
    else:
        warnings.append('eye helpers not found: eye bones placed by proportion')
        eyes = None
    teeth = group_centroid(mesh_obj, lambda n: 'lower-teeth' in n.lower())
    return eyes, teeth


def delete_helpers(mesh_obj):
    body = mesh_obj.vertex_groups.get('body')
    if body is None:
        warnings.append("no 'body' vertex group: helpers left in")
        return
    activate(mesh_obj, 'EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    mesh_obj.vertex_groups.active_index = body.index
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
        b.head, b.tail, b.parent = c, c + Vector((0, -0.02, 0)), head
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
                   'boneParents': parents, 'faceChannels': []}, f)


def main():
    job = json.load(open(sys.argv[-1]))
    out = job['outDir']
    os.makedirs(out, exist_ok=True)
    bone_map = json.load(open(RIG_MAPS))['makehuman_game_engine']

    bpy.ops.wm.read_factory_settings(use_empty=True)
    mesh_obj, arm_obj = make_human(job['makehuman'])
    bake_shape_keys(mesh_obj)
    eyes, teeth = face_points(mesh_obj)
    delete_helpers(mesh_obj)
    to_contract_skeleton(mesh_obj, arm_obj, bone_map)
    add_face_bones(arm_obj, eyes, teeth)
    t_pose(mesh_obj, arm_obj)
    ground_and_centre(mesh_obj, arm_obj)
    mesh_obj.name, arm_obj.name = 'Body', 'Armature'

    bpy.ops.object.select_all(action='DESELECT')
    for o in (mesh_obj, arm_obj):
        o.select_set(True)
    glb = os.path.join(out, 'body.glb')
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_skins=True,
                              export_yup=True, export_animations=False, export_extras=True)
    write_sample(mesh_obj, arm_obj, os.path.join(out, 'body.sample.json'))
    json.dump({'id': job['id'], 'glb': glb, 'vertices': len(mesh_obj.data.vertices),
               'bones': len(arm_obj.data.bones), 'warnings': warnings}, open(os.path.join(out, 'export.json'), 'w'), indent=1)
    print(f"[mh_export] {job['id']}: {len(mesh_obj.data.vertices)} verts, {len(arm_obj.data.bones)} bones, {len(warnings)} warnings")


if __name__ == '__main__':
    main()

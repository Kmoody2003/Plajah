"""Path-traces the light of the station's own fixtures (Blender's Cycles, the bpy module) through the kit that tools/subway/export.ts wrote.

  python tools/subway/bake.py <kit dir> <out dir> [light|room|view]

light: light.npy, what every light-map texel receives (radiance off a white surface). room: room.npy, the side wall, ceiling and floor seen square on, for the
reflections in the glaze. view: a reference picture. pack.py turns the arrays into the game's textures.
"""
import bpy, sys, json, time
import numpy as np
kit, out, mode = sys.argv[1], sys.argv[2], sys.argv[3]
SIZE = 2048
ALB = dict(tile=(.80,.79,.74), frieze=(.30,.26,.16), cove=(.03,.03,.035), platform=(.30,.285,.265), tactile=(.62,.42,.05), concrete=(.42,.41,.385), bed=(.09,.085,.08),
           steel=(.045,.13,.09), stainless=(.45,.45,.44), rail=(.25,.24,.23), rubber=(.03,.03,.03), wood=(.25,.15,.08), yellow=(.60,.42,.05), sign=(.25,.25,.25), art=(.35,.30,.22), bronze=(.34,.20,.09))
LAMP = (1.0, .945, .83)
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; S.render.engine = 'CYCLES'
P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices()
for d in P.devices: d.use = d.type == 'OPTIX'
C = S.cycles; C.device = 'GPU'; C.max_bounces = 10; C.diffuse_bounces = 8; C.glossy_bounces = 2; C.caustics_reflective = False; C.caustics_refractive = False; C.sample_clamp_indirect = 6; C.use_auto_tile = False
S.world = bpy.data.worlds.new('w'); S.world.use_nodes = True; S.world.node_tree.nodes['Background'].inputs[1].default_value = 0
img = bpy.data.images.new('lm', SIZE, SIZE, alpha=True, float_buffer=True); img.colorspace_settings.name = 'Non-Color'

def material(n):
    m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); o = t.nodes.new('ShaderNodeOutputMaterial')
    if n in ('lamp', 'lampFar', 'screen', 'sconce'):
        e = t.nodes.new('ShaderNodeEmission'); e.inputs[0].default_value = dict(screen=(.3, .6, 1, 1), sconce=(1, .75, .44, 1)).get(n, (*LAMP, 1)); e.inputs[1].default_value = dict(screen=1.2, sconce=2.6).get(n, 10)
        t.links.new(e.outputs[0], o.inputs[0])
    else:
        b = t.nodes.new('ShaderNodeBsdfDiffuse'); b.inputs[0].default_value = (*ALB[n], 1); t.links.new(b.outputs[0], o.inputs[0])
        i = t.nodes.new('ShaderNodeTexImage'); i.image = img; i.select = True; t.nodes.active = i
    return m
meta = json.load(open(kit + '/meta.json')); mats, objs = {}, {}
for e in meta['mats']:
    n, side = e['name'], e['side']
    if n == 'glass': continue
    f = f'{kit}/{n}-{side}'; pos = np.fromfile(f + '.pos', 'f4').reshape(-1, 3); idx = np.fromfile(f + '.idx', 'u4').reshape(-1, 3); luv = np.fromfile(f + '.luv', 'f4').reshape(-1, 2)
    me = bpy.data.meshes.new(n + side); me.vertices.add(len(pos)); me.vertices.foreach_set('co', pos.ravel()); me.loops.add(idx.size); me.loops.foreach_set('vertex_index', idx.ravel().astype('i4'))
    me.polygons.add(len(idx)); me.polygons.foreach_set('loop_start', np.arange(0, idx.size, 3, dtype='i4'))
    uv = me.uv_layers.new(name='lm'); uv.data.foreach_set('uv', luv[idx.ravel()].ravel()); me.update(calc_edges=True)
    if n not in mats: mats[n] = material(n)
    me.materials.append(mats[n]); o = bpy.data.objects.new(n + side, me); S.collection.objects.link(o); objs[n + side] = o
print('scene', round(time.time() - t0, 1), flush=True)

def render(w, h, path, samples):
    S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = w, h, 100
    C.samples = samples; C.use_adaptive_sampling = False; C.use_denoising = True; C.denoiser = 'OPENIMAGEDENOISE'
    S.view_settings.view_transform = 'Raw'; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.filepath = path
    bpy.ops.render.render(write_still=True); im = bpy.data.images.load(path); a = np.empty(w * h * im.channels, 'f4'); im.pixels.foreach_get(a); return a.reshape(h, w, -1)[..., :3]
from mathutils import Matrix, Vector
def camera(at, right, upv, back, ortho=None, lens=None, start=.01):
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); S.collection.objects.link(o); S.camera = o; c.clip_start = start; c.clip_end = 300
    o.matrix_world = Matrix.Translation(at) @ Matrix((right, upv, back)).transposed().to_4x4()
    if ortho: c.type = 'ORTHO'; c.ortho_scale = ortho
    else: c.lens = lens
if mode == 'light':
    baked = [objs[k] for k in objs if k.endswith('R') and k[:-1] not in ('lamp', 'lampFar', 'screen', 'sconce')]
    bpy.ops.object.select_all(action='DESELECT')
    for o in baked: o.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]; bpy.ops.object.join(); o = bpy.context.view_layer.objects.active
    C.samples = int(sys.argv[4]) if len(sys.argv) > 4 else 512; C.use_adaptive_sampling = False
    B = S.render.bake; B.use_pass_direct = True; B.use_pass_indirect = True; B.use_pass_color = False; B.margin = 2; B.margin_type = 'EXTEND'; B.use_clear = True
    bpy.ops.object.bake(type='DIFFUSE'); a = np.empty(SIZE * SIZE * 4, 'f4'); img.pixels.foreach_get(a); a = a.reshape(SIZE, SIZE, 4)
    np.save(out + '/light.npy', a[..., :3]); v = a[..., :3][a[..., :3].sum(-1) > 0]; print('light mean', v.mean(0), 'p99.9', np.percentile(v, 99.9), 'max', v.max())
elif mode == 'room':
    for s in 'RL': objs['lamp' + s].visible_camera = False
    # each: 100 m of station across 2048 pixels; rows bottom to top
    k = 100 / 2048; rows = {}
    for n, at, r, u, b, w in [('wall', (5.95, None, 0), (0, 0, 1), (0, 1, 0), (-1, 0, 0), (-.3, 7.38)), ('ceil', (None, 6.3, 0), (0, 0, 1), (1, 0, 0), None, (0, 9.28)), ('floor', (None, 4.5, 0), (0, 0, 1), (1, 0, 0), None, (0, 9.28))]:
        h = round((w[1] - w[0]) / k); mid = (w[0] + w[1]) / 2; at = tuple(mid if q is None else q for q in at)
        r = Vector(r); u = Vector(u); back = Vector(b) if b else r.cross(u)
        # a camera looks along -back; right x up = back: flip `right` where that would look the wrong way, and the picture with it
        want = Vector((-1, 0, 0)) if n == 'wall' else Vector((0, -1, 0)) if n == 'ceil' else Vector((0, 1, 0)); flip = r.cross(u).dot(want) < 0
        camera(at, -r if flip else r, u, want, ortho=100); a = render(2048, h, f'{out}/{n}.exr', 128); rows[n] = a[:, ::-1] if flip else a
    np.savez(out + '/room.npz', **rows); print({n: (a.shape, float(a.mean()), float(a.max())) for n, a in rows.items()})
else:
    V = {'a': ((5.0, 2.75, 30), (6.6, 2.6, 0)), 'b': ((5.6, 2.7, 22), (8.4, 3.0, 5)), 'c': ((4.7, 2.7, -14), (8.4, 2.6, -7)), 'd': ((0.5, 6.7, 1.5), (9, 6.2, -1.2)), 'e': ((0, 3.2, 40), (0, 2.6, 0))}
    for v in sys.argv[4]:
        at, to = map(Vector, V[v]); back = (at - to).normalized(); r = Vector((0, 1, 0)).cross(back).normalized(); camera(at, r, back.cross(r), back, lens=20)
        a = render(960, 540, f'{out}/view-{v}.exr', 96); x = a * 1.05; x = np.clip((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2)
        from PIL import Image; Image.fromarray((x[::-1] * 255).astype('u1')).save(f'{out}/view-{v}.png')
print('done', round(time.time() - t0, 1))

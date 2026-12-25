"""Path-traces the light of Apex's observation car (Blender's Cycles, the bpy module) through the model tools/coach/export.ts wrote.

  python tools/coach/bake.py <kit dir> <out dir> lamps|day|view [samples | views]

lamps: what every light-map texel receives from the coach's own lamps, and env-lamps.npy, the coach seen all round from the player's eye by them.
day: the same from an even sky of brightness 1 through the windows (ground at a third of it), and env-day.npy.   view: reference pictures.
"""
import bpy, sys, json, time, math, os
import numpy as np
from mathutils import Matrix, Vector
kit, out, mode = sys.argv[1:4]; os.makedirs(out, exist_ok=True); SIZE = 2048; t0 = time.time()
OWN = dict(chevron=(.26, .21, .12), mirror=(.72, .72, .70), carpet=(.13, .035, .04), poster=(.38, .32, .24)); MEAN = .8
EMIT = dict(neon=5.0, amber=9.0)
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; S.render.engine = 'CYCLES'
P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices()
for d in P.devices: d.use = d.type == 'OPTIX'
C = S.cycles; C.device = 'GPU'; C.max_bounces = 10; C.diffuse_bounces = 8; C.glossy_bounces = 3; C.caustics_reflective = False; C.caustics_refractive = False; C.sample_clamp_indirect = 8; C.use_auto_tile = False
S.world = bpy.data.worlds.new('w'); S.world.use_nodes = True; W = S.world.node_tree; bg = W.nodes['Background']
def sky(k):
    """an even sky over a ground a third as bright"""
    bg.inputs[1].default_value = k
    if not k: return
    g = W.nodes.new('ShaderNodeNewGeometry'); s = W.nodes.new('ShaderNodeSeparateXYZ'); r = W.nodes.new('ShaderNodeValToRGB')
    W.links.new(g.outputs['Incoming'], s.inputs[0]); m = W.nodes.new('ShaderNodeMapRange'); m.inputs[1].default_value = .06; m.inputs[2].default_value = -.06   # Incoming points back at the eye
    W.links.new(s.outputs[2], m.inputs[0]); W.links.new(m.outputs[0], r.inputs[0]); r.color_ramp.elements[0].color = (.33, .33, .33, 1); r.color_ramp.elements[1].color = (1, 1, 1, 1); W.links.new(r.outputs[0], bg.inputs[0])
sky(1 if mode == 'day' else float(os.environ.get('SKY', '1.2')) if mode == 'view' else 0)
img = bpy.data.images.new('lm', SIZE, SIZE, alpha=True, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
meta = json.load(open(kit + '/meta.json')); objs = {}; shiny = {}
for e in meta['mats']:
    n = e['name']; f = f'{kit}/{n}'; pos = np.fromfile(f + '.pos', 'f4').reshape(-1, 3); idx = np.fromfile(f + '.idx', 'u4').reshape(-1, 3); luv = np.fromfile(f + '.luv', 'f4').reshape(-1, 2)
    me = bpy.data.meshes.new(n); me.vertices.add(len(pos)); me.vertices.foreach_set('co', pos.ravel()); me.loops.add(idx.size); me.loops.foreach_set('vertex_index', idx.ravel().astype('i4'))
    me.polygons.add(len(idx)); me.polygons.foreach_set('loop_start', np.arange(0, idx.size, 3, dtype='i4'))
    uv = me.uv_layers.new(name='lm'); uv.data.foreach_set('uv', luv[idx.ravel()].ravel()); me.update(calc_edges=True)
    m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); o = t.nodes.new('ShaderNodeOutputMaterial'); c = OWN.get(n) or tuple(v * MEAN for v in e['tint'])
    if e['emit'] and mode != 'day': s = t.nodes.new('ShaderNodeEmission'); s.inputs[0].default_value = (*e['tint'], 1); s.inputs[1].default_value = EMIT[n]
    else: s = t.nodes.new('ShaderNodeBsdfDiffuse'); s.inputs[0].default_value = ((.6, .5, .38, 1) if e['emit'] else (*c, 1))
    t.links.new(s.outputs[0], o.inputs[0])
    if not e['emit']: i = t.nodes.new('ShaderNodeTexImage'); i.image = img; i.select = True; t.nodes.active = i
    if n in ('mirror', 'brass', 'lacquer', 'tableTop', 'darkWood'):                                          # for the pictures only: the bake wants what a surface receives
        s = t.nodes.new('ShaderNodeBsdfPrincipled'); s.inputs['Base Color'].default_value = (*c, 1); s.inputs['Metallic'].default_value = 1 if n in ('mirror', 'brass') else 0; s.inputs['Roughness'].default_value = dict(mirror=.03, brass=.28, lacquer=.12, tableTop=.16, darkWood=.35)[n]; shiny[n] = (t, s, o)
    me.materials.append(m); ob = bpy.data.objects.new(n, me); S.collection.objects.link(ob); objs[n] = ob
ROT = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))                                     # the model is y up; Blender is z up: (x, -z, y)
for o in objs.values(): o.matrix_world = ROT
V = lambda p: Vector((p[0], -p[2], p[1]))
def shine():
    for t, s, o in shiny.values(): t.links.new(s.outputs[0], o.inputs[0])
def render(w, h, path, samples):
    S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = w, h, 100
    C.samples = samples; C.use_adaptive_sampling = False; C.use_denoising = True; C.denoiser = 'OPENIMAGEDENOISE'
    S.view_settings.view_transform = 'Raw'; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.filepath = path
    bpy.ops.render.render(write_still=True); im = bpy.data.images.load(path); a = np.empty(w * h * im.channels, 'f4'); im.pixels.foreach_get(a); return a.reshape(h, w, -1)[..., :3]
def camera(at, to=None, fov=66, pano=False):
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); S.collection.objects.link(o); S.camera = o; c.clip_start = .02; o.location = V(at)
    if pano: c.type = 'PANO'; c.panorama_type = 'EQUIRECTANGULAR'; o.rotation_euler = (math.pi / 2, 0, 0)
    else: c.sensor_fit = 'VERTICAL'; c.angle = math.radians(fov); o.rotation_euler = (V(to) - V(at)).to_track_quat('-Z', 'Y').to_euler()
if mode in ('lamps', 'day'):
    baked = [objs[e['name']] for e in meta['mats'] if not e['emit']]
    C.samples = int(sys.argv[4]) if len(sys.argv) > 4 else 768; C.use_adaptive_sampling = False
    K = S.render.bake; K.use_pass_direct = True; K.use_pass_indirect = True; K.use_pass_color = False; K.margin = 2; K.margin_type = 'EXTEND'; K.use_clear = True
    bpy.ops.object.select_all(action='DESELECT')
    for o in baked: o.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]; bpy.ops.object.join()
    bpy.ops.object.bake(type='DIFFUSE'); a = np.empty(SIZE * SIZE * 4, 'f4'); img.pixels.foreach_get(a); a = a.reshape(SIZE, SIZE, 4)[..., :3]
    np.save(f'{out}/{mode}.npy', a); v = a[a.sum(-1) > 0]; print(mode, 'mean', v.mean(0), 'p50', np.percentile(v, 50), 'p99.9', np.percentile(v, 99.9), 'max', v.max())
    shine(); camera(meta['eye'], pano=True); a = render(1024, 512, f'{out}/env.exr', 256); np.save(f'{out}/env-{mode}.npy', a); print('env mean', a.mean((0, 1)), 'p99', np.percentile(a, 99))
else:
    from PIL import Image
    shine(); e = meta['eye']
    VIEWS = dict(play=(e, (1.2, .52, 0), 70), out=(e, (1.4, 1.22, .1), 62), down=((-.75, 1.5, -6.6), (.35, 1.05, 3), 62), across=((.3, 1.4, 1.5), (-1.4, 1.1, -1), 70), end=((-.4, 1.5, 4.6), (.1, 1.2, 8.9), 62), table=((-.1, 1.35, 1.1), (1.1, .8, 0), 55))
    for v in (sys.argv[4].split(',') if len(sys.argv) > 4 else VIEWS):
        camera(*VIEWS[v]); a = render(960, 540, f'{out}/view-{v}.exr', 96); x = a * float(os.environ.get('EXPOSE', '.9')); x = np.clip((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0, 1) ** (1 / 2.2)
        Image.fromarray((x[::-1] * 255).astype('u1')).save(f'{out}/view-{v}.png'); print(v, 'mean', a.mean(), flush=True)
print('done', round(time.time() - t0, 1))

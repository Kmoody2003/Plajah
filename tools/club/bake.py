"""Path-traces a Blue Lantern room's own light (Blender's Cycles, the bpy module) through the model that tools/club/export.ts wrote.

  python tools/club/bake.py <kit dir>/<room> <out dir>/<room> house|stage|env|view [samples | views]

house: house.npy, what every light-map texel receives from the room's own fixtures (cove neon, sconces, table lamps, footlights, lanterns), as radiance off a white
surface. stage: stage.npy, the same from the stage's spots alone. env: env.npy, the whole room seen from the middle of the house (2:1 panorama), for reflections.
view: reference pictures. pack.py turns the arrays into the textures the channel and the game load.
"""
import bpy, sys, json, time, math
import numpy as np
from mathutils import Matrix, Vector
kit, out, mode = sys.argv[1], sys.argv[2], sys.argv[3]
import os; os.makedirs(out, exist_ok=True)
SIZE = 2048
OWN = dict(sunburst=(.50, .36, .13), chevron=(.26, .21, .12), mirror=(.72, .72, .70), carpet=(.13, .035, .04), poster=(.38, .32, .24))   # mean colour of the pictures that carry their own
MEAN = .8                                                                                                                                # mean of the pale pictures the tints multiply
EMIT = dict(neon=11.0, amber=15.0, bulb=40.0, lantern=14.0)
t0 = time.time()
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene; S.render.engine = 'CYCLES'
P = bpy.context.preferences.addons['cycles'].preferences; P.compute_device_type = 'OPTIX'; P.get_devices()
for d in P.devices: d.use = d.type == 'OPTIX'
C = S.cycles; C.device = 'GPU'; C.max_bounces = 10; C.diffuse_bounces = 8; C.glossy_bounces = 3; C.caustics_reflective = False; C.caustics_refractive = False; C.sample_clamp_indirect = 8; C.use_auto_tile = False
S.world = bpy.data.worlds.new('w'); S.world.use_nodes = True; S.world.node_tree.nodes['Background'].inputs[1].default_value = 0
img = bpy.data.images.new('lm', SIZE, SIZE, alpha=True, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
meta = json.load(open(kit + '/meta.json')); objs = {}; B = meta['bounds']
lit = mode != 'stage'
for e in meta['mats']:
    n = e['name']; f = f'{kit}/{n}'; pos = np.fromfile(f + '.pos', 'f4').reshape(-1, 3); idx = np.fromfile(f + '.idx', 'u4').reshape(-1, 3); luv = np.fromfile(f + '.luv', 'f4').reshape(-1, 2)
    if e['emit'] and not lit: continue
    me = bpy.data.meshes.new(n); me.vertices.add(len(pos)); me.vertices.foreach_set('co', pos.ravel()); me.loops.add(idx.size); me.loops.foreach_set('vertex_index', idx.ravel().astype('i4'))
    me.polygons.add(len(idx)); me.polygons.foreach_set('loop_start', np.arange(0, idx.size, 3, dtype='i4'))
    uv = me.uv_layers.new(name='lm'); uv.data.foreach_set('uv', luv[idx.ravel()].ravel()); me.update(calc_edges=True)
    m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); o = t.nodes.new('ShaderNodeOutputMaterial')
    if e['emit']:
        s = t.nodes.new('ShaderNodeEmission'); s.inputs[0].default_value = (*e['tint'], 1); s.inputs[1].default_value = EMIT[n]; t.links.new(s.outputs[0], o.inputs[0])
    else:
        c = OWN.get(n) or tuple(v * MEAN for v in e['tint'])
        if mode in ('view', 'env') and n in ('mirror', 'brass', 'lacquer'):                                    # for the pictures only: the bake wants what a surface receives, and these still pass light on
            s = t.nodes.new('ShaderNodeBsdfPrincipled'); s.inputs['Base Color'].default_value = (*c, 1); s.inputs['Metallic'].default_value = 0 if n == 'lacquer' else 1; s.inputs['Roughness'].default_value = dict(mirror=.03, brass=.28, lacquer=.12)[n]
        else: s = t.nodes.new('ShaderNodeBsdfDiffuse'); s.inputs[0].default_value = (*c, 1)
        t.links.new(s.outputs[0], o.inputs[0]); i = t.nodes.new('ShaderNodeTexImage'); i.image = img; i.select = True; t.nodes.active = i
    me.materials.append(m); ob = bpy.data.objects.new(n, me); S.collection.objects.link(ob); objs[n] = ob
# the model's frame is x across, y up, z toward the house; Blender's is z up: lay it over as (x, -z, y)
ROT = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
for o in objs.values(): o.matrix_world = ROT
V = lambda p: Vector((p[0], -p[2], p[1]))
if mode in ('stage', 'view') or (mode == 'env' and len(sys.argv) > 4 and sys.argv[4] == 'show'):
    for k, l in enumerate(meta['lights']):
        d = bpy.data.lights.new(f's{k}', 'SPOT'); d.energy = l['watts'] * 4 * math.pi; d.color = l['color']; d.spot_size = l['angle'] * 2; d.spot_blend = .35; d.shadow_soft_size = .12
        o = bpy.data.objects.new(f's{k}', d); S.collection.objects.link(o); a, b = V(l['from']), V(l['to']); o.location = a; o.rotation_euler = (b - a).to_track_quat('-Z', 'Y').to_euler()
print('scene', round(time.time() - t0, 1), flush=True)

def render(w, h, path, samples):
    S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = w, h, 100
    C.samples = samples; C.use_adaptive_sampling = False; C.use_denoising = True; C.denoiser = 'OPENIMAGEDENOISE'
    S.view_settings.view_transform = 'Raw'; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.filepath = path
    bpy.ops.render.render(write_still=True); im = bpy.data.images.load(path); a = np.empty(w * h * im.channels, 'f4'); im.pixels.foreach_get(a); return a.reshape(h, w, -1)[..., :3]
def camera(at, to=None, lens=18, pano=False):
    c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); S.collection.objects.link(o); S.camera = o; c.clip_start = .02; c.clip_end = 300; o.location = V(at)
    if pano: c.type = 'PANO'; c.panorama_type = 'EQUIRECTANGULAR'; o.rotation_euler = (math.pi / 2, 0, 0)       # looks along +y of Blender = -z of the room (at the band); up is up
    else: c.lens = lens; o.rotation_euler = (V(to) - V(at)).to_track_quat('-Z', 'Y').to_euler()
if mode in ('house', 'stage'):
    baked = [objs[e['name']] for e in meta['mats'] if not e['emit']]
    bpy.ops.object.select_all(action='DESELECT')
    for o in baked: o.select_set(True)
    bpy.context.view_layer.objects.active = baked[0]; bpy.ops.object.join()
    C.samples = int(sys.argv[4]) if len(sys.argv) > 4 else 512; C.use_adaptive_sampling = False
    K = S.render.bake; K.use_pass_direct = True; K.use_pass_indirect = True; K.use_pass_color = False; K.margin = 2; K.margin_type = 'EXTEND'; K.use_clear = True
    bpy.ops.object.bake(type='DIFFUSE'); a = np.empty(SIZE * SIZE * 4, 'f4'); img.pixels.foreach_get(a); a = a.reshape(SIZE, SIZE, 4)[..., :3]
    np.save(f'{out}/{mode}.npy', a); v = a[a.sum(-1) > 0]; print(mode, 'mean', v.mean(0), 'p50', np.percentile(v, 50), 'p99.9', np.percentile(v, 99.9), 'max', v.max())
elif mode == 'env':
    camera(meta['eye'], pano=True); a = render(1024, 512, f'{out}/env.exr', 256); np.save(f'{out}/env.npy', a); print('env mean', a.mean((0, 1)), 'p99', np.percentile(a, 99), 'max', a.max())
else:
    x, zf, zb, H, dk = B['xHalf'], B['zFront'], B['zBack'], B['height'], meta['deckH']; e = meta['entrance']
    VIEWS = {'a': ((e['x'] * .6, 1.6, zf - 1.2), (0, dk + 1.2, -1)), 'b': ((x * .55, 1.25, min(5.5, zf * .35)), (-x * .3, dk + 1.3, -meta['bandD'] * .5)), 'c': ((-x * .2, 1.5, 1.2), (x * .9, 1.3, zf * .6)),
             'd': ((x * .5, 1.5, 2.0), (-x, 1.3, zf - (zf - zb) * .42)), 'e': ((0, dk + 1.6, -1.0), (e['x'], 1.4, zf))}
    for k, q in enumerate(meta.get('booths', [])[:1]): VIEWS['f'] = (q['eye'], (0, dk + .8, -1.5)); VIEWS['g'] = ((q['x'] + 3 * math.cos(q['face']), q['y'] + 1.9, q['z'] + 3 * math.sin(q['face'])), (q['x'], q['y'] + .6, q['z']))
    for v in (sys.argv[4] if len(sys.argv) > 4 else 'abcde'):
        camera(*VIEWS[v]); a = render(960, 540, f'{out}/view-{v}.exr', 128); x_ = a * float(os.environ.get('EXPOSE', '1')); x_ = np.clip((x_ * (2.51 * x_ + .03)) / (x_ * (2.43 * x_ + .59) + .14), 0, 1) ** (1 / 2.2)
        from PIL import Image; Image.fromarray((x_[::-1] * 255).astype('u1')).save(f'{out}/view-{v}.png'); print(v, 'mean', a.mean(), flush=True)
print('done', round(time.time() - t0, 1))

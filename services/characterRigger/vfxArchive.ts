import { strToU8, zipSync } from 'fflate';
import type { HeadSkin } from '../../playkit/avatar/skinMaterial';

// Runs in a fresh Blender process. The source GLB is always kept intact.
export const blenderScript = String.raw`import bpy, sys, json, re
from pathlib import Path

root = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else []
if not bpy.app.background:
    raise RuntimeError("Run in a separate background Blender process")
out = root / "renders"
out.mkdir(exist_ok=False)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(root/"character.glb"))
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.render.fps = 24
meshes = [o for o in scene.objects if o.type == 'MESH']
if not meshes:
    raise RuntimeError("No meshes imported")
report = {"skin": [], "cloth": [], "groom": [], "errors": []}

def detail(mat):
    if not mat.use_nodes:
        return
    tree = mat.node_tree
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not shader:
        return
    for name, value in [('Subsurface Weight',0.13),('Subsurface Radius',(1.0,0.45,0.24)),('Subsurface Scale',0.0014)]:
        if name in shader.inputs:
            shader.inputs[name].default_value = value
    tex = tree.nodes.new('ShaderNodeTexNoise')
    tex.inputs['Scale'].default_value = 2100
    tex.inputs['Detail'].default_value = 3
    coords = tree.nodes.new('ShaderNodeTexCoord')
    tree.links.new(coords.outputs['UV'],tex.inputs['Vector'])
    bump = tree.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.18
    bump.inputs['Distance'].default_value = 0.00008
    if shader.inputs['Normal'].is_linked:
        tree.links.new(shader.inputs['Normal'].links[0].from_socket,bump.inputs['Normal'])
    tree.links.new(tex.outputs['Fac'],bump.inputs['Height'])
    tree.links.new(bump.outputs['Normal'],shader.inputs['Normal'])
    if (root/"face_height.1001.png").exists():
        rect = json.loads((root/"face.json").read_text())["rect"]
        u,v,u1,v1 = rect
        if u1>u and v1>v:
            mapping = tree.nodes.new('ShaderNodeMapping')
            mapping.inputs['Scale'].default_value = (1/(u1-u),1/(v1-v),1)
            mapping.inputs['Location'].default_value = (-u/(u1-u),-(1-v1)/(v1-v),0)
            tree.links.new(coords.outputs['UV'],mapping.inputs['Vector'])
            patch = tree.nodes.new('ShaderNodeTexImage')
            patch.image = bpy.data.images.load(str(root/"face_height.1001.png"),check_existing=True)
            patch.image.colorspace_settings.name='Non-Color'
            patch.extension='EXTEND'
            tree.links.new(mapping.outputs['Vector'],patch.inputs['Vector'])
            pores = tree.nodes.new('ShaderNodeBump')
            pores.inputs['Distance'].default_value = 0.00012
            pores.inputs['Strength'].default_value = 0.28
            tree.links.new(patch.outputs['Color'],pores.inputs['Height'])
            tree.links.new(bump.outputs['Normal'],pores.inputs['Normal'])
            tree.links.new(pores.outputs['Normal'],shader.inputs['Normal'])
    report['skin'].append(mat.name)

seen = set()
for obj in meshes:
    if obj.data.shape_keys:
        for key in obj.data.shape_keys.key_blocks:
            if len(key.data) != len(obj.data.vertices):
                raise RuntimeError("Morph topology mismatch on "+obj.name)
    for slot in obj.material_slots:
        mat = slot.material
        if mat and mat.name not in seen and re.search(r'body|skin|dermis',mat.name,re.I):
            detail(mat)
            seen.add(mat.name)
    if '--cloth' in args:
        if re.search(r'body|skin|torso',obj.name,re.I):
            obj.modifiers.new("Body collision",'COLLISION')
        elif re.search(r'skirt|cape|dress|drape',obj.name,re.I):
            sim = obj.modifiers.new("Fabric",'CLOTH')
            sim.settings.quality = 8
            sim.collision_settings.use_self_collision = True
            sim.collision_settings.distance_min = 0.003
            sim.collision_settings.self_distance_min = 0.003
            pin = obj.vertex_groups.new(name="Upper attachment")
            hi = max(v.co.z for v in obj.data.vertices)
            lo = min(v.co.z for v in obj.data.vertices)
            pin.add([v.index for v in obj.data.vertices if v.co.z >= hi-(hi-lo)*0.06],1.0,'REPLACE')
            sim.settings.vertex_group_mass = pin.name
            report['cloth'].append(obj.name)
    if '--subdivide' in args and re.search(r'head|body|skin',obj.name,re.I):
        sub = obj.modifiers.new("Render subdivision",'SUBSURF')
        sub.levels = 0
        sub.render_levels = 1

# Generate explicit guide curves from disconnected triangular hair cards.
if '--guides' in args:
    for obj in meshes:
        if not re.search(r'hair|groom|braid',obj.name,re.I):
            continue
        vertices = obj.data.vertices
        adj = [set() for v in vertices]
        for edge in obj.data.edges:
            a,b = edge.vertices
            adj[a].add(b)
            adj[b].add(a)
        curves = bpy.data.curves.new(obj.name+"_guides",'CURVE')
        curves.dimensions = '3D'
        curves.bevel_depth = 0.00006
        visited = set()
        for v in vertices:
            if v.index in visited:
                continue
            stack = [v.index]
            group = []
            while stack:
                i = stack.pop()
                if i in visited:
                    continue
                visited.add(i)
                group.append(i)
                stack.extend(adj[i]-visited)
            if len(group)<4 or len(group)>512:
                continue
            start = max(group,key=lambda i: vertices[i].co.z)
            levels,front = [],{start}
            done = set()
            while front:
                points = [vertices[i].co for i in front]
                levels.append(sum(points[1:],points[0].copy())/len(points))
                done.update(front)
                front = set().union(*(adj[i] for i in front))-done
            strand = curves.splines.new('POLY')
            strand.points.add(len(levels)-1)
            for i,p in enumerate(levels):
                strand.points[i].co = (*p,1)
                strand.points[i].radius = 1-0.9*i/max(1,len(levels)-1)
        if curves.splines:
            guides = bpy.data.objects.new(curves.name,curves)
            scene.collection.objects.link(guides)
            guides.matrix_world = obj.matrix_world.copy()
            report["groom"].append([obj.name,len(curves.splines)])

bpy.ops.wm.save_as_mainfile(filepath=str(out/"character.blend"))
frames = [a.frame_range for a in bpy.data.actions]
scene.frame_start = int(min((f[0] for f in frames),default=1))
scene.frame_end = int(max((f[1] for f in frames),default=1))
for kind,operator,kwargs in [
    ('usd', 'usd_export', dict(filepath=str(out/"character.usdc"),export_animation=bool(frames))),
    ('abc', 'alembic_export', dict(filepath=str(out/"character.abc"),start=scene.frame_start,end=scene.frame_end,as_background_job=False))]:
    try:
        if 'FINISHED' not in getattr(bpy.ops.wm,operator)(**kwargs):
            raise RuntimeError("Exporter cancelled")
    except Exception as e:
        report["errors"].append([kind,str(e)])
(out/"report.json").write_text(json.dumps(report,indent=2))
if report["errors"]:
    raise RuntimeError(str(report["errors"]))
`;

import { faceDetail } from '../../playkit/avatar/faceDetail';
export { faceDetail };

export async function faceTiles(head?:HeadSkin|null):Promise<Record<string,Uint8Array>> {
  if(!head?.tex.startsWith('data:image/png;base64,')) return {};
  const im=new Image();
  im.src=head.tex;
  await im.decode();
  const canvas=document.createElement('canvas');
  canvas.width=im.width; canvas.height=im.height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx) throw Error('Cannot prepare face textures');
  ctx.drawImage(im,0,0);
  const image=ctx.getImageData(0,0,im.width,im.height);
  const {map,normals}=faceDetail(image.data,im.width,im.height);
  const encode=async (data:Uint8ClampedArray)=>{
    image.data.set(data); ctx.putImageData(image,0,0);
    const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
    if(!blob) throw Error('Cannot encode face texture');
    return new Uint8Array(await blob.arrayBuffer());
  };
  return {'face_height.1001.png':await encode(map),'face_normal.1001.png':await encode(normals)};
}

export function vfxArchive(glb: Uint8Array, head?: HeadSkin | null, tiles: Record<string,Uint8Array> = {}) {
  const files: Record<string,Uint8Array> = {
    'character.glb':glb, 'convert.py':strToU8(blenderScript),
    'README.txt':strToU8(`Plajah character exchange
Unzip to a new directory. Run from that directory with Blender 4.3+ and USD/Alembic support.
blender --background --factory-startup --python-exit-code 1 --python convert.py -- --guides --subdivide
Optional --cloth adds simulation and upper-edge pinning for named garments. Inspect attachments before animation.
The original GLB includes the editable skin and morph targets supplied by the scene.
The conversion writes a new renders directory. Check report.json for matched materials and objects.
Skin detail uses procedural bump and Cycles scattering. Guides are static starting curves from disconnected hair cards.
Alembic caches evaluated geometry. With no active animation, the cache is a still.
If included, face.1001.png is the projected RGBA patch. face.json gives the patch bounds in the body texture, with a top-left origin. The height and OpenGL normal patches estimate microdetail from image contrast. They are not scans. The head uses a separate tile.`)
  };
  if (head?.tex.startsWith('data:image/png;base64,')) {
    for (const key of ['face_height.1001.png','face_normal.1001.png']) if (tiles[key]) files[key]=tiles[key];
    files['face.1001.png']=Uint8Array.from(atob(head.tex.split(',')[1]),c=>c.charCodeAt(0));
    files['face.json']=strToU8(JSON.stringify({rect:head.rect,tile:1001,origin:'top-left'}));
  }
  return zipSync(files,{level:0});
}

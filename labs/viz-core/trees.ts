// Bakes the landscape trees: each species grown by services/vegetation, drawn from four sides.
//   colour + coverage, and a second sheet: normal x, normal y, openness. Driven by makeTrees.mjs.
import * as THREE from 'three';
import { growTree } from '../../services/vegetation/trees/grow';
import { buildTreeGeometry } from '../../services/vegetation/trees/mesh';
import { FOREST_ASH, GREAT_LAKES_OAK, NORDIC_SPRUCE, PNW_DOUGLAS_FIR, SILVER_BIRCH } from '../../services/vegetation/catalog/photorealForest';
const SPECIES = { fir: PNW_DOUGLAS_FIR, spruce: NORDIC_SPRUCE, birch: SILVER_BIRCH, oak: GREAT_LAKES_OAK, ash: FOREST_ASH } as const;
const load = (u: string) => new Promise<THREE.Texture>((ok, no) => new THREE.TextureLoader().load(u, t => { t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; ok(t); }, undefined, no));
const VS = 'attribute float aCrownAo; varying vec2 vUv; varying vec3 vN, vP; varying float vAo; void main(){ vUv = uv; vN = normalMatrix * normal; vP = (modelMatrix * vec4(position,1.)).xyz; vAo = aCrownAo; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }';
const FS = `uniform sampler2D tMap; uniform vec3 uTint; uniform float uLeaf, uMode, uH, uR; varying vec2 vUv; varying vec3 vN, vP; varying float vAo;
void main(){ vec4 c = texture2D(tMap, vUv); if (uLeaf > .5 && c.a < .38) discard;
  float deep = clamp(length(vP.xz) / (uR * mix(1., .25, clamp(vP.y / uH, 0., 1.))), 0., 1.), open = clamp(vAo, 0., 1.) * (uLeaf > .5 ? mix(.45, 1., deep) : .75);
  vec3 n = normalize(vN); if (!gl_FrontFacing && uLeaf < .5) n = -n; if (n.z < 0. && uLeaf > .5) n.z = -n.z;
  gl_FragColor = uMode < .5 ? vec4(c.rgb * uTint, 1.) : vec4(n.xy * .5 + .5, open, 1.); }`;
Object.assign(window, { ready: true, async tree(name: keyof typeof SPECIES, W = 640, H = 1024) {
  const sp = SPECIES[name], r = new THREE.WebGLRenderer({ alpha: true, preserveDrawingBuffer: true, premultipliedAlpha: false }); r.outputColorSpace = THREE.LinearSRGBColorSpace; r.setSize(W * 4, H, false); r.autoClear = false;
  const leaf = await load(sp.leaves.atlas), bark = await load(sp.bark.map!), out: string[] = [], S = 3, big = new THREE.WebGLRenderTarget(W * S, H * S, { generateMipmaps: false });
  void big; const sheets = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = W * 4; c.height = H; return c; }); r.setSize(W * 2, H * 2, false);
  for (let v = 0; v < 4; v++) {
    const g = buildTreeGeometry(growTree(sp, 11 + (v >> 1) * 13, { scale: 1, detail: 1 }), sp, { radial: 14 });
    // the forest conifers are slimmer and come to a point
    if (name === 'fir' || name === 'spruce') for (const q of [g.wood, g.leaves]) { const a = q.getAttribute('position') as THREE.BufferAttribute, slim = name === 'fir' ? .56 : .62;
      for (let i = 0; i < a.count; i++) { const h = Math.max(0, Math.min(1.05, a.getY(i) / g.height)), t = Math.max(0, h - .5) / .5, k = q === g.wood ? 1 : slim * (1 - .74 * t * t); a.setX(i, a.getX(i) * k); a.setZ(i, a.getZ(i) * k); a.setY(i, a.getY(i) + g.height * .1 * t * t * t * t - (q === g.leaves ? g.height * .1 * Math.max(0, 1 - h / .5) : 0)); } }
    g.leaves.computeBoundingBox(); const bb = g.leaves.boundingBox!, R = Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z), tall = Math.max(g.height * 1.05, bb.max.y * 1.02, R * 2.06 * H / W), wide = tall * W / H;
    const mat = (t: THREE.Texture, tint: number | undefined, l: number) => { const k = new THREE.Color().setHex(tint ?? 0xffffff, THREE.NoColorSpace as never); return new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, side: THREE.DoubleSide, uniforms: { tMap: { value: t }, uTint: { value: k }, uLeaf: { value: l }, uMode: { value: 0 }, uH: { value: g.height }, uR: { value: R } } }); };
    const ms = [mat(bark, sp.bark.tint, 0), mat(leaf, sp.leaves.tint, 1)], sc = new THREE.Scene(), grp = new THREE.Group(); grp.add(new THREE.Mesh(g.wood, ms[0]), new THREE.Mesh(g.leaves, ms[1])); grp.rotation.y = v * 1.9; sc.add(grp);
    const cam = new THREE.OrthographicCamera(-wide / 2, wide / 2, tall, 0, .1, 200); cam.position.set(0, 0, 90); cam.lookAt(0, 0, 0);
    // a slight look down would show the ground plane of the crown; straight on suits cameras at eye height
    for (const m of [0, 1]) { ms.forEach(x => x.uniforms.uMode.value = m); r.setClearColor(m ? 0x8080ff : 0x000000, 0); r.clear(); r.render(sc, cam); const x = sheets[m].getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(r.domElement, 0, 0, W * 2, H * 2, v * W, 0, W, H); }
    if (!v) out.push(`${name}: height ${g.height.toFixed(1)}, crown radius ${R.toFixed(1)}, card ${(tall / g.height).toFixed(3)} x height, ${sp.leaves.atlas}`);
  }
  r.dispose(); r.forceContextLoss(); return { note: out[0], sheets: sheets.map(s => s.toDataURL('image/png')) };
} });

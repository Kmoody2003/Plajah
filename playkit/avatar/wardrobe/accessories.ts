/**
 * accessories.ts — glasses, hats, helmets, watches, chains, earrings, belts and bags, built to this body's landmarks
 * (eyes, ears, crown, wrists, neck, waist) and rigid to the right bone. From the eyewear, headwear, jewellery, bags
 * and workwear reference sheets; no brand marks.
 */
import * as THREE from 'three';
import { REGION, type BodyMap } from './bodyMap';
import { rigidPart } from './garments';
import { fabricMaterial, type FabricSpec } from './fabrics';

export type AccessoryKind = 'glasses' | 'sunglasses' | 'sport' | 'cap' | 'beanie' | 'bucket' | 'fedora' | 'sunhat' | 'helmet' | 'watch' | 'chain' | 'earrings' | 'belt' | 'toolbelt' | 'backpack' | 'lanyard' | 'stethoscope' | 'obi';
export type GearSlot = 'eyes' | 'head' | 'wrist' | 'neck' | 'ears' | 'waist' | 'back';

export interface AccessoryItem {
  id: string;
  name: string;
  kind: AccessoryKind;
  slot: GearSlot;
  /** frame shape for eyewear */
  frame?: 'round' | 'square' | 'aviator' | 'cateye' | 'wayfarer' | 'octagon' | 'wrap' | 'clubmaster';
  color: string;
  color2?: string;
  pattern?: FabricSpec['pattern'];
  metal?: boolean;
  source?: string;
}

const metal = (color: string) => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: 0.25 });
const plastic = (color: string, rough = 0.3) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: 0.6 });
const lens = (tint: string, opacity: number) => new THREE.MeshPhysicalMaterial({ color: tint, roughness: 0.05, transparent: true, opacity, metalness: 0.2, depthWrite: false });

function frameOutline(frame: NonNullable<AccessoryItem['frame']>, w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  const n = 40;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
    let x = c * w / 2, y = sn * h / 2;
    if (frame === 'square' || frame === 'wayfarer' || frame === 'clubmaster') { x = Math.sign(c) * Math.pow(Math.abs(c), 0.35) * w / 2; y = Math.sign(sn) * Math.pow(Math.abs(sn), 0.35) * h / 2; if (frame === 'wayfarer' && sn > 0) x *= 1 + 0.12 * sn; }
    if (frame === 'aviator') { y = sn > 0 ? sn * h * 0.4 : sn * h * 0.62; x = c * w / 2 * (sn < 0 ? 1 - 0.25 * -sn : 1); }
    if (frame === 'cateye') { y = sn * h / 2; x = c * w / 2; if (sn > 0 && c > 0) { y += 0.006 * c; x += 0.004 * c * sn; } }
    if (frame === 'octagon') { const q = Math.round(a / (Math.PI / 4)) * (Math.PI / 4); x = Math.cos(q) * w / 2 * 1.05; y = Math.sin(q) * h / 2 * 1.05; }
    if (k === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  return s;
}

function glasses(map: BodyMap, it: AccessoryItem): THREE.Object3D {
  const H = map.head, g = new THREE.Group();
  const eyeZ = Math.max(H.eyeL.z, H.eyeR.z) + 0.022, y = (H.eyeL.y + H.eyeR.y) / 2;
  const frameMat = it.metal ? metal(it.color) : it.pattern === 'leather' ? plastic(it.color, 0.4) : plastic(it.color);
  const tinted = it.kind !== 'glasses';
  const lensMat = lens(tinted ? (it.color2 ?? '#203020') : '#dfe9f0', tinted ? 0.82 : 0.18);
  if (it.frame === 'wrap' || it.kind === 'sport') {
    // one wrap-around shield
    const shield = new THREE.CylinderGeometry(H.radius + 0.03, H.radius + 0.03, 0.045, 32, 1, true, -1.0, 2.0);
    shield.rotateY(Math.PI).translate(H.centre.x, y + 0.004, H.centre.z);
    g.add(new THREE.Mesh(shield, lens(it.color2 ?? '#3a2a6a', 0.9)));
    const band = new THREE.CylinderGeometry(H.radius + 0.034, H.radius + 0.034, 0.012, 32, 1, true, -1.1, 2.2);
    band.rotateY(Math.PI).translate(H.centre.x, y + 0.026, H.centre.z);
    g.add(new THREE.Mesh(band, plastic(it.color, 0.6)));
  } else {
    const w = it.frame === 'aviator' ? 0.052 : 0.048, h = it.frame === 'round' ? 0.044 : it.frame === 'aviator' ? 0.046 : 0.036;
    for (const eye of [H.eyeL, H.eyeR]) {
      const shape = frameOutline(it.frame ?? 'square', w, h);
      const rim = new THREE.ExtrudeGeometry(shape, { depth: 0.002, bevelEnabled: false });
      const hole = frameOutline(it.frame ?? 'square', w - 0.006, h - 0.006);
      const rimShape = shape.clone(); rimShape.holes.push(new THREE.Path(hole.getPoints()));
      const rimGeo = new THREE.ExtrudeGeometry(rimShape, { depth: it.metal ? 0.0015 : 0.004, bevelEnabled: false });
      rimGeo.translate(eye.x, y, eyeZ);
      g.add(new THREE.Mesh(rimGeo, frameMat));
      rim.translate(eye.x, y, eyeZ - 0.001);
      g.add(new THREE.Mesh(rim, lensMat));
    }
    // bridge and temples back to the ears
    const bridge = new THREE.BoxGeometry(Math.abs(H.eyeL.x - H.eyeR.x) - w + 0.004, 0.003, 0.003).translate((H.eyeL.x + H.eyeR.x) / 2, y + 0.008, eyeZ + 0.002);
    g.add(new THREE.Mesh(bridge, frameMat));
    if (it.frame === 'aviator') g.add(new THREE.Mesh(bridge.clone().translate(0, 0.014, 0), frameMat));
    for (const sgn of [1, -1]) {
      const x = sgn * (Math.abs(H.eyeL.x) + w / 2 - 0.002);
      const len = eyeZ - (H.centre.z - 0.03);
      const temple = new THREE.BoxGeometry(0.003, it.metal ? 0.002 : 0.005, len).translate(H.centre.x + Math.sign(x) * Math.max(Math.abs(x), H.earX - 0.004), y + 0.01, eyeZ - len / 2);
      g.add(new THREE.Mesh(temple, frameMat));
    }
  }
  return g;
}

function hat(map: BodyMap, it: AccessoryItem): THREE.Object3D {
  const H = map.head, g = new THREE.Group();
  const mat = fabricMaterial({ color: it.color, pattern: it.pattern ?? (it.kind === 'beanie' ? 'knit' : it.kind === 'sunhat' ? 'canvas' : 'plain'), color2: it.color2 });
  const R = H.radius + 0.012, cy = H.centre.y, cz = H.centre.z;
  const dome = (r: number, cover: number, sy = 1) => new THREE.SphereGeometry(r, 36, 18, 0, Math.PI * 2, 0, cover).scale(1.02, sy, 1.12).translate(H.centre.x, cy, cz);
  if (it.kind === 'beanie') {
    g.add(new THREE.Mesh(dome(R + 0.006, 1.75, 1.08), mat));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(R * 1.05 + 0.008, R * 1.05 + 0.008, 0.035, 36, 1, true).scale(1.02, 1, 1.12).translate(H.centre.x, cy - 0.005, cz), mat));
    if (it.color2) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12).translate(H.centre.x, H.crown + 0.05, cz), fabricMaterial({ color: it.color2, pattern: 'knit' })));
  } else if (it.kind === 'cap') {
    g.add(new THREE.Mesh(dome(R, 1.45), mat));
    const brim = new THREE.CylinderGeometry(0.085, 0.085, 0.006, 32, 1, false, -Math.PI / 2, Math.PI);
    brim.scale(1, 1, 0.9).rotateY(Math.PI).rotateX(-0.12).translate(H.centre.x, cy + 0.035, cz + R * 1.05);
    g.add(new THREE.Mesh(brim, mat));
  } else if (it.kind === 'bucket') {
    g.add(new THREE.Mesh(dome(R, 1.5), mat));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(R + 0.03, R + 0.065, 0.05, 36, 1, true).scale(1, 1, 1.1).translate(H.centre.x, cy + 0.0, cz), mat));
  } else {
    // fedora / sun hat / straw: a crown and a wide brim with a band
    const brimR = it.kind === 'sunhat' ? 0.2 : 0.15;
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(R * 0.86, R + 0.006, 0.11, 36).scale(1, 1, 1.12).translate(H.centre.x, cy + 0.06, cz), mat));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(brimR, brimR, 0.006, 48).scale(1, 1, 1.05).translate(H.centre.x, cy + 0.01, cz), mat));
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(R + 0.009, R + 0.009, 0.022, 36, 1, true).scale(1, 1, 1.12).translate(H.centre.x, cy + 0.024, cz), fabricMaterial({ color: it.color2 ?? '#1a1a1a' })));
  }
  return g;
}

function helmet(map: BodyMap, it: AccessoryItem): THREE.Object3D {
  const H = map.head, g = new THREE.Group();
  const shell = new THREE.MeshPhysicalMaterial({ color: it.color, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.05 });
  const R = H.radius + 0.045;
  const c = new THREE.Vector3(H.centre.x, H.centre.y - 0.025, H.centre.z + 0.01);
  g.add(new THREE.Mesh(new THREE.SphereGeometry(R, 40, 28).scale(0.94, 1.02, 1.1).translate(c.x, c.y, c.z), shell));
  const visor = new THREE.SphereGeometry(R + 0.004, 32, 16, Math.PI / 2 - 0.95, 1.9, 1.2, 0.5).scale(0.95, 1.02, 1.11).translate(c.x, c.y, c.z);
  g.add(new THREE.Mesh(visor, lens(it.color2 ?? '#0a1018', 0.92)));
  const stripe = new THREE.TorusGeometry(R + 0.002, 0.007, 8, 48, Math.PI).rotateY(Math.PI / 2).rotateZ(Math.PI / 2).scale(0.94, 1.02, 1.1).translate(c.x, c.y, c.z);
  g.add(new THREE.Mesh(stripe, plastic(it.color2 ?? '#d40055')));
  return g;
}

/** Build an accessory as a group of rigid-to-bone skinned meshes. */
export function buildAccessory(map: BodyMap, it: AccessoryItem): THREE.Group {
  const out = new THREE.Group(); out.name = `gear:${it.id}`;
  const J = map.joints;
  const add = (o: THREE.Object3D, bone: string) => o.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.updateMatrixWorld(true);
    const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    out.add(rigidPart(map, geo, bone, mesh.material as THREE.Material, mesh.name || it.kind));
  });
  switch (it.kind) {
    case 'glasses': case 'sunglasses': case 'sport': add(glasses(map, it), 'head'); break;
    case 'cap': case 'beanie': case 'bucket': case 'fedora': case 'sunhat': add(hat(map, it), 'head'); break;
    case 'helmet': add(helmet(map, it), 'head'); break;
    case 'watch': {
      const w = J.leftHand.clone().lerp(J.leftLowerArm, 0.06);
      const strap = new THREE.TorusGeometry(0.03, 0.006, 8, 28).rotateY(Math.PI / 2).translate(w.x, w.y, w.z);
      const face = new THREE.CylinderGeometry(0.017, 0.017, 0.008, 24).translate(w.x, w.y + 0.032, w.z);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(strap, it.pattern === 'leather' ? fabricMaterial({ color: it.color, pattern: 'leather' }) : metal(it.color)));
      g.add(new THREE.Mesh(face, metal(it.color2 ?? '#c8c8cc')));
      add(g, 'leftLowerArm');
      break;
    }
    case 'chain': {
      const n = J.neck, c = J.upperChest;
      const ring = new THREE.TorusGeometry(0.075, 0.003, 6, 48).rotateX(Math.PI / 2 - 0.5).translate(n.x, n.y - 0.03, (n.z + c.z) / 2 + 0.03);
      add(new THREE.Mesh(ring, metal(it.color)), 'upperChest');
      break;
    }
    case 'earrings': {
      const y = map.head.eyeL.y - 0.035;
      const g = new THREE.Group();
      for (const s of [1, -1]) g.add(new THREE.Mesh(new THREE.SphereGeometry(0.0045, 10, 8).translate(s * (map.head.earX - 0.002), y, map.head.centre.z + 0.0), metal(it.color)));
      add(g, 'head');
      break;
    }
    case 'obi': {
      // the kimono sash: a wide band from under the bust to the top of the hips, over the kosode, tied in a flat knot in
      // front (the Sengoku women's obi: narrow by later standards, ~16 cm), girth measured on the body at each height
      const hips = J.hips;
      const band = (h: number) => { let mx = 0, zf = -Infinity, zb = Infinity, my = 0, k = 0;
        for (let i = 0; i < map.count; i++) if ((map.region[i] === REGION.pelvis || map.region[i] === REGION.torso) && Math.abs(map.torsoH[i] - h) < 0.025) { mx = Math.max(mx, Math.abs(map.pos[i * 3] - hips.x)); zf = Math.max(zf, map.pos[i * 3 + 2]); zb = Math.min(zb, map.pos[i * 3 + 2]); my += map.pos[i * 3 + 1]; k++; }
        return k ? { rx: mx, rz: (zf - zb) / 2, zf, zb, y: my / k } : null; };
      const lo = band(0.44), hi = band(0.62);
      if (!lo || !hi) break;
      // the kosode hangs straight down from the bust (garments.ts hang()), so the band is sized from the widest the trunk
      // gets between the waist and the bust, not the waist itself: sized to the waist it sank inside the cloth
      // front and back apart: the trunk is not centred on the hips joint (a centred band gapped at the back and sank in front)
      let RX = 0, ZF = -Infinity, ZB = Infinity;
      for (const h of [0.44, 0.5, 0.56, 0.62, 0.68, 0.74]) { const b = band(h); if (b) { RX = Math.max(RX, b.rx); ZF = Math.max(ZF, b.zf); ZB = Math.min(ZB, b.zb); } }
      const RZ = (ZF - ZB) / 2, ZC = (ZF + ZB) / 2;
      const T = 0.05;                                         // juban + kosode + the kosode's hang ease (measured: 4.4 cm)                                       // over the juban + kosode and their ease
      const geo = new THREE.CylinderGeometry(1, 1, 1, 64, 4, true);
      const p = geo.getAttribute('position') as THREE.BufferAttribute;
      for (let q = 0; q < p.count; q++) {
        const f = p.getY(q) + 0.5;                            // 0 bottom … 1 top
        const rx = RX + T, rz = RZ + T * 0.3;   // the bust already sets the kosode's front: in depth the band needs only the cloth
        p.setXYZ(q, hips.x + p.getX(q) * rx, lo.y + (hi.y - lo.y) * f, ZC + p.getZ(q) * rz);
      }
      geo.computeVertexNormals();
      const mat = fabricMaterial({ color: it.color, pattern: it.pattern ?? 'canvas' });
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, mat));
      // the knot in front: two flat loops either side of a wrapped centre
      const cy = (lo.y + hi.y) / 2, fz = ZC + RZ + T * 0.3;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.036, (hi.y - lo.y) * 0.62, 0.012).translate(hips.x, cy, fz + 0.004), mat));
      for (const sx of [1, -1]) g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10).scale(0.04, (hi.y - lo.y) * 0.26, 0.007).translate(hips.x + sx * 0.04, cy + 0.003, fz + 0.001), mat));
      add(g, 'hips');
      break;
    }
    case 'belt': case 'toolbelt': {
      const hips = J.hips;
      let rx = 0.16, rz = 0.12, y = hips.y + 0.03;
      { let mx = 0, mz = 0, k = 0;
        for (let i = 0; i < map.count; i++) if ((map.region[i] === REGION.pelvis || map.region[i] === REGION.torso) && Math.abs(map.torsoH[i] - 0.36) < 0.03) { mx = Math.max(mx, Math.abs(map.pos[i * 3])); mz = Math.max(mz, Math.abs(map.pos[i * 3 + 2] - hips.z)); y = map.pos[i * 3 + 1]; k++; }
        if (k) { rx = mx + 0.012; rz = mz + 0.014; } }
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.035, 48, 1, true).scale(rx, 1, rz).translate(hips.x, y, hips.z), fabricMaterial({ color: it.color, pattern: 'leather' })));
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.032, 0.01).translate(hips.x, y, hips.z + rz + 0.004), metal(it.color2 ?? '#b8b8bc')));
      if (it.kind === 'toolbelt') for (const s of [1, -1]) g.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.13, 0.05).translate(hips.x + s * rx * 0.8, y - 0.07, hips.z + rz * 0.4), fabricMaterial({ color: it.color, pattern: 'leather' })));
      add(g, 'hips');
      break;
    }
    case 'backpack': {
      const c = J.upperChest;
      let back = c.z - 0.12;
      for (let i = 0; i < map.count; i++) if (map.region[i] === REGION.torso && Math.abs(map.pos[i * 1 * 3 + 1] - c.y) < 0.05 && Math.abs(map.pos[i * 3]) < 0.08) back = Math.min(back, map.pos[i * 3 + 2]);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.14).translate(c.x, c.y - 0.08, back - 0.075), fabricMaterial({ color: it.color, pattern: 'canvas' })));
      add(g, 'upperChest');
      break;
    }
    case 'lanyard': case 'stethoscope': {
      const n = J.neck, c = J.upperChest;
      const g = new THREE.Group();
      const ring = new THREE.TorusGeometry(0.085, it.kind === 'stethoscope' ? 0.004 : 0.003, 6, 48, Math.PI * 1.3).rotateZ(-Math.PI * 0.15 - Math.PI).rotateX(Math.PI / 2 - 0.55).translate(n.x, n.y - 0.045, (n.z + c.z) / 2 + 0.035);
      g.add(new THREE.Mesh(ring, it.kind === 'stethoscope' ? plastic('#1a1a1a') : plastic(it.color)));
      if (it.kind === 'lanyard') g.add(new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.08, 0.004).translate(n.x, c.y - 0.12, c.z + 0.13), plastic('#f4f4f4')));
      else for (const s of [1, -1]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.008, 16).rotateX(Math.PI / 2).translate(n.x + s * 0.06, c.y - 0.05, c.z + 0.13), metal('#c0c4c8')));
      add(g, 'upperChest');
      break;
    }
  }
  return out;
}

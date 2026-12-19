import * as THREE from 'three/webgpu';

// Local +Z faces town. The landmark merger batches these pieces once at load.
export function keepTier(parent: THREE.Group, plaster: THREE.Material, timber: THREE.Material,
  roof: THREE.Material, w: number, d: number, h: number, y: number, e: number, crown = false) {
  const top = y + h;
  const box = (p: THREE.Group, mat: THREE.Material, width: number, height: number, depth: number,
    x: number, b: number, z: number, angle = 0) => {
    const wall = mat === plaster && height === h;
    const geometry = new THREE.BoxGeometry(width, height, depth, 1, wall ? 6 : 1);
    if (wall) {
      // Occlusion under each overhang, also present on tiers without shadow maps.
      const pos = geometry.attributes.position;
      const ao = new Float32Array(pos.count);
      for (let i = 0; i < ao.length; i++) {
        const below = height / 2 - pos.getY(i);
        ao[i] = 1 - .81 * Math.exp(-below / (e * .58));
      }
      geometry.setAttribute('eaveLight', new THREE.BufferAttribute(ao, 1));
    }
    const m = new THREE.Mesh(geometry, mat);
    m.position.set(x, b, z); m.rotation.z = angle; p.add(m);
  };
  box(parent, plaster, w, h, d, 0, y + h / 2, 0);
  box(parent, timber, w + .4, .48, d + .4, 0, top - .24, 0);
  box(parent, timber, w + .22, .28, d + .22, 0, top - 2.6, 0);
  for (let side = 0; side < 4; side++) {
    const face = new THREE.Group();
    face.rotation.y = side * Math.PI / 2; parent.add(face);
    const span = side % 2 ? d : w, depth = side % 2 ? w : d;
    const z = depth / 2, bays = 2 * Math.floor(span / 8) + 1;
    for (const sign of [-1, 1]) {
      box(face, timber, .26, h, .18, sign * (span / 2 - .12), y + h / 2, z);
      // Paired raised ridge ends on the upper roofs.
      if (crown && side === 0) {
        box(face, roof, .34, 1.2, .42, sign*w*.35, top+4.35, 0, -sign*.37);
      }
    }
    for (let i = 0; i < bays; i++) {
      const x = (i - (bays - 1) / 2) * span / bays;
      box(face, timber, 1.56, 1.33, .13, x, top - 1.54, z);
      box(face, timber, 1.92, .14, .44, x, top - .84, z + .14);
      for (const dx of [-.49, 0, .49]) box(face, plaster, .095, 1.31, .14, x + dx, top - 1.54, z + .1);
      box(face, timber, .27, .46, e * .72, x, top - .38, z + e * .33);
      box(face, timber, .43, .26, e * .46, x, top - .68, z + e * .21);
    }
    // Curved hips share identical corner heights. Return the lip underneath
    // so a player on the ramp sees the tiled fascia and shaded soffit.
    const a = span / 2 + e, b = z + e;
    const endX = crown ? (side % 2 ? 0 : span * .32) : span * .31;
    const endZ = crown ? (side % 2 ? depth * .32 : 0) : depth * .31;
    const rise = crown ? 4 : 2.6;
    const vertices: number[] = [], indices: number[] = [];
    for (const [t, drop] of [[0,-.34],[1,-.34],[1,0],[.67,0],[.33,0],[0,0]]) {
      for (let i = 0; i <= 12; i++) {
        const u = i / 6 - 1;
        vertices.push(u * (endX + (a - endX) * t),
          top + rise * (1-t) ** 1.6 + .85 * u ** 4 * t ** 2 + drop, endZ + (b - endZ) * t);
        const k = vertices.length / 3 - 1;
        if (i && k >= 13) indices.push(k-14,k-13,k, k-14,k,k-1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices); geo.computeVertexNormals();
    face.add(new THREE.Mesh(geo, roof));
    if (side % 2 === 0 && !crown) {
      const r = span * .23, peak = Math.min(3.5, r * .66);
      const profile = new THREE.Shape();
      profile.moveTo(-r,0); profile.lineTo(r,0); profile.lineTo(0,peak); profile.closePath();
      const g = new THREE.Mesh(new THREE.ExtrudeGeometry(profile,{depth:e + .5,bevelEnabled:false}),plaster);
      g.position.set(0,top+.16,z-.6); face.add(g);
      for (const sign of [-1,1]) {
        const angle = -sign * Math.atan2(peak,r);
        box(face, roof, Math.hypot(r,peak)+.68,.32,e+1.3,sign*r/2,top+.36+peak/2,z+e/2-.22,angle);
        box(face, timber, Math.hypot(r,peak),.17,.24,sign*r/2,top+.08+peak/2,b-.08,angle);
      }
      box(face,timber,.24,peak,.22,0,top+.14+peak/2,b-.1);
    }
  }
  if (crown) box(parent,roof,w*.73,.52,.54,0,top+4,0);
}

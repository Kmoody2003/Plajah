import { compact, edgeFaces, faceNormal, parseEdge, toTriangles, type PolyMesh } from './polyMesh';

// A separate chart per polygon. Split UV seams without changing the editable topology.
export function atlasMesh(mesh: PolyMesh, flat: boolean, padding = 0.04) {
  const out = toTriangles(mesh, true);
  const smooth = flat ? null : toTriangles(mesh).normals;
  const uvs = new Float32Array(out.positions.length / 3 * 2);
  const cols = Math.max(1, Math.ceil(Math.sqrt(mesh.faces.length)));
  let vertex = 0;
  mesh.faces.forEach((face, index) => {
    const n = faceNormal(mesh, face).map(Math.abs);
    const axis = n.indexOf(Math.max(...n)), x = (axis + 1) % 3, y = (axis + 2) % 3;
    let loX = Infinity, loY = Infinity, hiX = -Infinity, hiY = -Infinity;
    for (const v of face) {
      const p = mesh.verts[v];
      loX = Math.min(loX,p[x]); hiX = Math.max(hiX,p[x]);
      loY = Math.min(loY,p[y]); hiY = Math.max(hiY,p[y]);
    }
    const scale = (1 - 2 * padding) / Math.max(hiX-loX, hiY-loY, 1e-10);
    for (const v of face) {
      const p = mesh.verts[v];
      uvs[vertex*2] = (index % cols + 0.5 + (p[x] - (hiX+loX)/2)*scale) / cols;
      uvs[vertex*2+1] = (Math.floor(index / cols) + 0.5 + (p[y] - (hiY+loY)/2)*scale) / cols;
      if (smooth) out.normals.set(smooth.subarray(v*3,v*3+3),vertex*3);
      vertex++;
    }
  });
  return { ...out, uvs };
}

export function topologyReport(mesh: PolyMesh) {
  let open = 0, nonManifold = 0, flipped = 0;
  for (const [key, faces] of edgeFaces(mesh)) {
    if (faces.length === 1) open++;
    else if (faces.length > 2) nonManifold++;
    else {
      const [a,b] = parseEdge(key);
      if (faces.every(i => {
        const f = mesh.faces[i];
        return f[(f.indexOf(a)+1)%f.length] === b;
      }) || faces.every(i => {
        const f = mesh.faces[i];
        return f[(f.indexOf(b)+1)%f.length] === a;
      })) flipped++;
    }
  }
  return { open, nonManifold, flipped };
}

// Merge only convex, co-oriented triangle pairs. Prefer near-square faces.
export function pairQuads(mesh: PolyMesh) {
  const candidates: {i:number;j:number;quad:number[];score:number}[] = [];
  for (const [key, adjacent] of edgeFaces(mesh)) {
    if (adjacent.length !== 2) continue;
    const [i,j] = adjacent, f = mesh.faces[i], g = mesh.faces[j];
    if (f.length !== 3 || g.length !== 3) continue;
    let [a,b] = parseEdge(key);
    if (f[(f.indexOf(a)+1)%3] !== b) [a,b] = [b,a];
    if (g[(g.indexOf(b)+1)%3] !== a) continue;
    const quad = [a,g[(g.indexOf(a)+1)%3],b,f[(f.indexOf(b)+1)%3]];
    if (new Set(quad).size !== 4) continue;
    const n = faceNormal(mesh,f);
    let score = 1;
    for (let k=0;k<4;k++) {
      const x = quad[k], y = quad[(k+1)%4], z = quad[(k+2)%4];
      const normal = faceNormal(mesh,[x,y,z]);
      if (normal.reduce((t,v,d)=>t+v*n[d],0)<0.97) { score=0; break; }
      const u = mesh.verts[x].map((v,d)=>v-mesh.verts[y][d]);
      const v = mesh.verts[z].map((v,d)=>v-mesh.verts[y][d]);
      score = Math.min(score, 1-Math.abs(u.reduce((t,c,d)=>t+c*v[d],0))/(Math.hypot(...u)*Math.hypot(...v)));
    }
    if (score > 0.22) candidates.push({i,j,quad,score});
  }
  const used = new Set<number>(), faces:number[][] = [];
  for (const {i,j,quad} of candidates.sort((a,b)=>b.score-a.score)) {
    if (used.has(i)||used.has(j)) continue;
    used.add(i); used.add(j); faces.push(quad);
  }
  mesh.faces.forEach((f,i)=>{ if(!used.has(i)) faces.push(f.slice()); });
  return {verts:mesh.verts.map(p=>[...p]),faces} as PolyMesh;
}

export async function reduceMesh(mesh: PolyMesh, ratio: number) {
  const { MeshoptSimplifier: opt } = await import('meshoptimizer');
  await opt.ready;
  const {positions, indices} = toTriangles(mesh);
  if (indices.length < 6) return mesh;
  const [idx] = opt.simplify(indices, positions, 3, Math.max(3, Math.floor(indices.length*ratio/3)*3), 0.02, ['LockBorder']);
  const faces:number[][] = [];
  for (let i=0;i<idx.length;i+=3) faces.push([idx[i],idx[i+1],idx[i+2]]);
  return compact({verts:mesh.verts,faces});
}

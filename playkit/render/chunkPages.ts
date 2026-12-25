// playkit/render/chunkPages.ts
//
// Many static pieces, few render objects. A streamed world is cut into pieces (a city square, a stretch of curb) so each can be culled, and three.js
// pays its whole per-object cost for every piece every frame: sort, bindings, pipeline lookup, one draw. In Apex that was 536 city draws in view for
// 38 materials (2026-12-23), with the graphics card idle.
//
// Here the pieces that draw alike (same material, same shadow setting) are copied into shared "pages": one geometry and one Mesh per page. Each piece
// keeps its own entry in the page's indirect buffer, and every frame the page is handed the list of entries to draw (BufferGeometry.indirectOffset,
// three r184). three sees one object per page; the graphics card still receives only the visible pieces. The material is untouched, so any three
// material works, and the pixels are the same.
//
// WebGPU only (indirect draws). On WebGL keep one Mesh per piece.
//
// Use: const pages = new ChunkPages(material, { castShadow, name }); const piece = pages.add(geometry, sphere);   // the geometry is copied
//      each frame: pages.begin(); pages.show(piece, inView, nearby, castsNow) for each piece; pages.end(mainCamera)
import * as THREE from 'three/webgpu';

export interface ChunkPiece { readonly page: number; /** byte offset of this piece's entry in the page's indirect buffer */ readonly offset: number; readonly sphere: THREE.Sphere; readonly vertices: number }

interface Page {
  mesh: THREE.Mesh; geometry: THREE.BufferGeometry; attrs: Array<{ name: string; attr: THREE.BufferAttribute }>; index: THREE.BufferAttribute; indirect: THREE.IndirectStorageBufferAttribute;
  vertCap: number; idxCap: number; slotCap: number; verts: number; idx: number; slots: number;
  /** entries to draw: by the main camera, by any other camera (probes, mirrors), and into shadow maps */
  view: number[]; near: number[]; shadow: number[]; inShadow: boolean; box: THREE.Box3;
}

export interface ChunkPagesOptions { castShadow?: boolean; receiveShadow?: boolean; name?: string; /** the pieces are line segments, not triangles */ lines?: boolean; /** vertices one page may hold (a page starts small and doubles); default about a million */ maxPageVertices?: number }

export const chunkPagesStats = { pages: 0, pieces: 0, bytes: 0 };

export class ChunkPages {
  readonly meshes: THREE.Mesh[] = [];
  private pages: Page[] = [];
  private mainCamera: THREE.Camera | null = null;
  pieces = 0;
  /** bytes of vertex and index data held (once in memory, once on the graphics card) */
  bytes = 0;
  private count(n: number): void { this.bytes += n; chunkPagesStats.bytes += n; }

  constructor(readonly material: THREE.Material, private readonly opts: ChunkPagesOptions = {}, private readonly onPage: (mesh: THREE.Mesh) => void = () => { /* none */ }) {}

  /** Copy an indexed geometry in as one piece. Every geometry given to one ChunkPages must carry the same attributes. */
  add(g: THREE.BufferGeometry, sphere: THREE.Sphere): ChunkPiece {
    const pos = g.getAttribute('position'), index = g.index;
    if (!index) throw new Error('ChunkPages: the geometry needs an index');
    const nv = pos.count, ni = index.count;
    let p = this.pages[this.pages.length - 1];
    if (!p || p.verts + nv > this.maxVerts) p = this.newPage(g, nv, ni);
    else if (p.verts + nv > p.vertCap || p.idx + ni > p.idxCap || p.slots >= p.slotCap) this.grow(p, nv, ni);
    for (const a of p.attrs) {
      const src = g.getAttribute(a.name);
      if (!src || src.itemSize !== a.attr.itemSize) throw new Error(`ChunkPages: a piece of ${this.opts.name ?? 'this group'} has no matching ${a.name}`);
      (a.attr.array as Float32Array).set(src.array as ArrayLike<number>, p.verts * a.attr.itemSize);
      a.attr.addUpdateRange(p.verts * a.attr.itemSize, nv * a.attr.itemSize); a.attr.needsUpdate = true;
    }
    const dst = p.index.array as Uint32Array, src = index.array as ArrayLike<number>, base = p.verts;
    for (let i = 0; i < ni; i++) dst[p.idx + i] = src[i] + base;
    p.index.addUpdateRange(p.idx, ni); p.index.needsUpdate = true;
    const slot = p.slots++, ind = p.indirect.array as Uint32Array;
    ind.set([ni, 1, p.idx, 0, 0], slot * 5);                        // indexCount, instanceCount, firstIndex, baseVertex, firstInstance
    p.indirect.addUpdateRange(slot * 5, 5); p.indirect.needsUpdate = true;
    p.verts += nv; p.idx += ni;
    p.box.union(sphere.getBoundingBox(new THREE.Box3()));
    p.box.getBoundingSphere(p.geometry.boundingSphere!); p.geometry.boundingBox!.copy(p.box);
    this.pieces++; chunkPagesStats.pieces++;
    return { page: this.pages.length - 1, offset: slot * 20, sphere, vertices: nv };
  }

  private get maxVerts(): number { return this.opts.maxPageVertices ?? 1 << 20; }

  /** A full page gets buffers twice the size (a graphics buffer cannot grow in place), so a group stays in one page until it holds maxPageVertices:
   *  the number of render objects is then about the number of materials. Every vertex is uploaded twice over a page's life, at most. */
  private grow(p: Page, nv: number, ni: number): void {
    // half as much again, and index room in the proportion the page has used so far: doubling left up to half of a multi-gigabyte city as slack
    const vertCap = Math.max(p.verts + nv, Math.min(this.maxVerts, Math.ceil(p.vertCap * 1.5))), idxCap = Math.max(p.idx + ni, Math.ceil(vertCap * ((p.idx + ni) / (p.verts + nv)) * 1.05)), slotCap = p.slots >= p.slotCap ? p.slotCap * 2 : p.slotCap;
    const old = p.geometry, geometry = new THREE.BufferGeometry();
    for (const a of p.attrs) {
      const arr = new Float32Array(vertCap * a.attr.itemSize); arr.set((a.attr.array as Float32Array).subarray(0, p.verts * a.attr.itemSize));
      this.count((vertCap - p.vertCap) * a.attr.itemSize * 4);
      a.attr = new THREE.BufferAttribute(arr, a.attr.itemSize, a.attr.normalized); geometry.setAttribute(a.name, a.attr);
    }
    const idx = new Uint32Array(idxCap); idx.set((p.index.array as Uint32Array).subarray(0, p.idx));
    p.index = new THREE.BufferAttribute(idx, 1); geometry.setIndex(p.index);
    const ind = new Uint32Array(slotCap * 5); ind.set((p.indirect.array as Uint32Array).subarray(0, p.slots * 5));
    p.indirect = new THREE.IndirectStorageBufferAttribute(ind, 5);
    this.count((idxCap - p.idxCap) * 4);
    geometry.boundingBox = old.boundingBox; geometry.boundingSphere = old.boundingSphere;
    geometry.setIndirect(p.indirect, p.view);
    p.geometry = geometry; p.mesh.geometry = geometry; p.vertCap = vertCap; p.idxCap = idxCap; p.slotCap = slotCap;
    old.dispose();
  }

  private newPage(like: THREE.BufferGeometry, nv: number, ni: number): Page {
    const vertCap = Math.min(this.maxVerts, Math.max(nv, 4096)), idxCap = Math.max(ni, Math.ceil(vertCap * (ni / nv) * 1.05)), slotCap = 16;
    const geometry = new THREE.BufferGeometry(), attrs: Page['attrs'] = [];
    for (const name of Object.keys(like.attributes)) {
      const s = like.getAttribute(name);
      if (!(s.array instanceof Float32Array)) throw new Error(`ChunkPages: ${name} must be a Float32Array`);
      const attr = new THREE.BufferAttribute(new Float32Array(vertCap * s.itemSize), s.itemSize, s.normalized);
      geometry.setAttribute(name, attr); attrs.push({ name, attr });
      this.count(vertCap * s.itemSize * 4);
    }
    const index = new THREE.BufferAttribute(new Uint32Array(idxCap), 1); geometry.setIndex(index);
    const indirect = new THREE.IndirectStorageBufferAttribute(new Uint32Array(slotCap * 5), 5);
    this.count(idxCap * 4); chunkPagesStats.pages++;
    geometry.boundingBox = new THREE.Box3(); geometry.boundingSphere = new THREE.Sphere();
    const mesh = this.opts.lines ? new THREE.LineSegments(geometry, this.material) as unknown as THREE.Mesh : new THREE.Mesh(geometry, this.material);
    const page: Page = { mesh, geometry, attrs, index, indirect, vertCap, idxCap, slotCap, verts: 0, idx: 0, slots: 0, view: [], near: [], shadow: [], inShadow: false, box: new THREE.Box3() };
    geometry.setIndirect(indirect, page.view);
    mesh.name = this.opts.name ?? 'chunk-page'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false;
    mesh.castShadow = false; mesh.receiveShadow = this.opts.receiveShadow ?? true;
    // the shadow pass calls onBeforeShadow, then onBeforeRender (through renderObject), then onAfterShadow
    mesh.onBeforeShadow = () => { page.inShadow = true; };
    mesh.onAfterShadow = () => { page.inShadow = false; };
    mesh.onBeforeRender = (_r, _s, camera) => { page.geometry.indirectOffset = page.inShadow ? page.shadow : camera === this.mainCamera ? page.view : page.near; };
    this.pages.push(page); this.meshes.push(mesh); this.onPage(mesh);
    return page;
  }

  begin(): void { for (const p of this.pages) { p.view.length = 0; p.near.length = 0; p.shadow.length = 0; } }

  /** inView: drawn by the main camera. nearby: drawn by every other camera. castsNow: drawn into shadow maps (ignored unless this group casts). */
  show(piece: ChunkPiece, inView: boolean, nearby: boolean, castsNow: boolean): void {
    const p = this.pages[piece.page];
    if (inView) p.view.push(piece.offset);
    if (nearby) p.near.push(piece.offset);
    if (castsNow && this.opts.castShadow) p.shadow.push(piece.offset);
  }

  end(mainCamera: THREE.Camera): void {
    this.mainCamera = mainCamera;
    for (const p of this.pages) { p.mesh.castShadow = p.shadow.length > 0; p.mesh.visible = p.view.length > 0 || p.near.length > 0 || p.shadow.length > 0; }
  }

  dispose(): void {
    for (const p of this.pages) { p.geometry.dispose(); p.mesh.removeFromParent(); chunkPagesStats.pages--; }
    chunkPagesStats.pieces -= this.pieces; chunkPagesStats.bytes -= this.bytes; this.bytes = 0; this.pages = []; this.meshes.length = 0; this.pieces = 0;
  }
}

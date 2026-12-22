import type { GridInput, TerrainGrid } from './terrainGrid';

export async function gridKey(input: GridInput) {
  const {width,height,ox,oz,mpp,exag,heights}=input;
  const hash=await crypto.subtle.digest('SHA-256',heights as Float32Array<ArrayBuffer>);
  const key=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify([1,width,height,ox,oz,mpp,exag,...new Uint8Array(hash)])));
  return Array.from(new Uint8Array(key),b=>b.toString(16).padStart(2,'0')).join('');
}

// A key change (including any user-edited grading) automatically selects the live worker.
export async function readGrid(input: GridInput, get = fetch): Promise<TerrainGrid | null> {
  const key = await gridKey(input);
  const response = await get((/^(127\.0\.0\.1|localhost)$/.test(globalThis.location?.hostname ?? 'localhost')?'':'https://plajahgames.b-cdn.net')+'/games/apex/stream/terrain/'+key+'.grid.gz',{signal:AbortSignal.timeout(3500)});
  if (!response.ok || !response.body || response.headers.get('content-type')?.includes('text/html')) return null;
  const file = new Uint8Array(await response.arrayBuffer());
  if (file.length<34 || file[32]!==31 || file[33]!==139) return null;
  const nx = Math.ceil(input.width/2), ny = Math.ceil(input.height/2), n = nx*ny;
  const bytes = new Uint8Array(n*32);
  const reader = new Blob([file.subarray(32)]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let pos = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    if (next.value.length+pos > bytes.length) { await reader.cancel(); return null; }
    bytes.set(next.value,pos);
    pos+=next.value.length;
  }
  if (pos!==bytes.length) return null;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if (!digest.every((b,i)=>b===file[i])) return null;
  const all = new Float32Array(bytes.buffer);
  return {nx,ny,pos:all.subarray(0,n*3),uv:all.subarray(n*3,n*5),nor:all.subarray(n*5),baked:true};
}

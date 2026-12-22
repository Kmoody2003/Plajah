// UASTC/Zstd and ETC1S KTX2 stores the smallest mips first. Keep DFD/KVD offsets unchanged
// and reindex only complete levels. The initial range also contributes to the final file.
export function mipTail(bytes: Uint8Array, limit = 256): ArrayBuffer | null {
  if (bytes.length < 104) return null;
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const u = (i: number) => v.getUint32(i, true);
  const w = u(20), h = u(24), n = u(40), dfd = u(48);
  const basis = u(44)===1 && bytes[dfd+12]===163;
  const zstd = u(44)===2 && bytes[dfd+12]===166;
  const sgd=u(64), sgdSize=u(72);
  if (basis && (u(68) || sgd < dfd+u(52) || sgdSize < 20+n*20 || sgd+sgdSize > bytes.length)) return null;
  if (u(0) !== 0x58544bab || u(4) !== 0xbb303220 || u(8) !== 0x0a1a0a0d ||
      u(12) || u(28) || u(32) || u(36) !== 1 || (!basis && !zstd) ||
      !w || !h || n < 2 || n > 24 || dfd < 80 + 24*n || dfd+u(52)>bytes.length ||
      u(56)+u(60)>bytes.length || (!basis && sgdSize) || u(76)) return null;
  for (let i=1; i<n; i++) {
    if (Math.max(w,h) >>> i > limit) continue;
    const at = 80+24*i;
    const end = Number(v.getBigUint64(at,true)+v.getBigUint64(at+8,true));
    if (end > bytes.length) continue;
    let boundary = end;
    for (let j=i;j<n;j++) {
      const start = Number(v.getBigUint64(80+j*24,true));
      const len = Number(v.getBigUint64(88+j*24,true));
      if (start < Math.max(dfd+u(52),u(56)+u(60),sgd+sgdSize) || !len || start+len>boundary) return null;
      boundary = start;
    }
    const tail = new Uint8Array(end);
    tail.set(bytes.subarray(0,end));
    tail.copyWithin(80,at,80+24*n);
    tail.fill(0,80+(n-i)*24,80+24*n);
    const view = new DataView(tail.buffer);
    view.setUint32(20,Math.max(1,w>>>i),true);
    view.setUint32(24,Math.max(1,h>>>i),true);
    view.setUint32(40,n-i,true);
    if (basis) {
      // Global dictionary follows one 20-byte image descriptor per level.
      tail.copyWithin(sgd+20,sgd+20+i*20,sgd+sgdSize);
      view.setUint32(72,sgdSize-i*20,true);
    }
    return tail.buffer;
  }
  return null;
}

export async function streamKtx(url: string, preview: (buffer: ArrayBuffer) => Promise<void>, get = fetch): Promise<ArrayBuffer> {
  const first = await get(url,{headers:{Range:'bytes=0-65535'},signal:AbortSignal.timeout(12000)});
  if (!first.ok) throw Error('KTX2 '+first.status);
  if (first.status === 200) return first.arrayBuffer();
  const match = /^bytes 0-(\d+)\/(\d+)$/.exec(first.headers.get('Content-Range') ?? '');
  const prefix = new Uint8Array(await first.arrayBuffer());
  if (!match || prefix.length !== Number(match[1])+1 || prefix.length > 65536) throw Error('Invalid KTX2 prefix');
  const size = Number(match[2]);
  if (size === prefix.length) return prefix.buffer;
  if (size < prefix.length || size > 128*1024*1024) throw Error('Invalid KTX2 length');
  const tail = mipTail(prefix);
  if (tail) await preview(tail);
  const tag = first.headers.get('ETag');
  const validator = tag?.startsWith('"') ? tag : first.headers.get('Last-Modified');
  const headers = new Headers({Range:'bytes='+prefix.length+'-'});
  if (validator) headers.set('If-Range',validator);
  const rest = await get(url,{headers,signal:AbortSignal.timeout(30000)});
  if (rest.status === 200) return rest.arrayBuffer();
  if (rest.status!==206 || rest.headers.get('Content-Range') !== 'bytes '+prefix.length+'-'+(size-1)+'/'+size ||
      (tag && rest.headers.get('ETag')!==tag)) throw Error('KTX2 changed during transfer');
  const body = new Uint8Array(await rest.arrayBuffer());
  if (prefix.length+body.length!==size) throw Error('Short KTX2 body');
  const full = new Uint8Array(size);
  full.set(prefix); full.set(body,prefix.length);
  return full.buffer;
}

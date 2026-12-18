// Three RGB bands (up, ground, horizon) for sky only and sky plus sun.
// 128 is neutral. Sample once at the subject, never per pixel.
export interface StreetGridMeta { version: number; width: number; depth: number; origin: [number,number]; spacing: number }
export class StreetBounce {
  constructor(readonly meta: StreetGridMeta, readonly bytes: Uint8Array) {
    if (meta.version !== 1 || meta.width < 2 || meta.depth < 2 || !(meta.spacing > 0) ||
        bytes.length !== meta.width * meta.depth * 18) throw Error('Invalid street lighting grid');
  }
  static async load(url: string): Promise<StreetBounce> {
    const [meta, data] = await Promise.all([fetch(url+'.json'), fetch(url+'.bin')]);
    if (!meta.ok || !data.ok) throw Error('Street lighting grid unavailable');
    return new StreetBounce(await meta.json(), new Uint8Array(await data.arrayBuffer()));
  }
  sample(x: number, z: number, sun: number, out: Float32Array): boolean {
    const { width, depth, origin, spacing } = this.meta;
    const u = (x-origin[0])/spacing, v = (z-origin[1])/spacing;
    const edge = Math.min(u,v,width-1-u,depth-1-v);
    if (!(edge > 0)) { out.fill(1); return false; }
    const i = Math.floor(u), j = Math.floor(v), a = u-i, b = v-j;
    const offset = (j*width+i)*18, stride = width*18, data = this.bytes;
    const weight = Math.min(1,edge/4)*0.65;
    const k = Math.min(1,Math.max(0,sun));
    for (let n=0;n<9;n++) {
      let value = 0;
      for (let m=0;m<2;m++) {
        const p = offset+n+9*m;
        value += ((1-b)*((1-a)*data[p]+a*data[p+18])+b*((1-a)*data[p+stride]+a*data[p+stride+18]))*(m?k:1-k);
      }
      out[n] = 1+weight*(value/128-1);
    }
    return true;
  }
}

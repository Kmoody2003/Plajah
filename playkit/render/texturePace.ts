// playkit/render/texturePace.ts
// Pictures go to the graphics card a few at a time. three uploads every texture an object uses inside the frame that first draws it, so a scene that comes into view all at
// once uploads all of its pictures in one frame, and each upload waits for a graphics process that is busy with shaders (one 15 s frame in a race intro, 11 s of it uploads,
// 2026-12-26). Here an object about to be drawn for the first time uploads what the frame has room for, and sits out until it has the rest.
// It is asked by whatever holds first draws back for their shaders (a game's deferred builds), so an object waits once, for both.
type AnyObj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface TexturePace {
  /** ms of uploads a frame; Infinity uploads as three does */
  budgetMs: number;
  /** true while this render object still waits for a picture. Its shader must exist already */
  waits(ro: object, frameId: number): boolean;
  stats(): { uploads: number; held: number; maxMs: number };
}
export function createTexturePace(rendererIn: object, clock: () => number = () => performance.now()): TexturePace {
  const textures = (rendererIn as AnyObj)._textures as AnyObj | undefined, st = { uploads: 0, held: 0, maxMs: 0 };
  let frame = -1, spent = 0;
  const api: TexturePace = {
    budgetMs: Infinity, stats: () => ({ ...st }),
    waits(roIn, frameId) {
      if (!textures || api.budgetMs === Infinity) return false;
      if (frameId !== frame) { frame = frameId; spent = 0; }
      for (const group of (roIn as AnyObj).getBindings() as AnyObj[]) for (const b of group.bindings as AnyObj[]) {
        if (!b.isSampledTexture) continue;
        const t = (b.textureNode?.value ?? b.texture) as AnyObj | null;
        // (a picture still on its way from the network has version 0: three draws its placeholder, as ever)
        if (!t || !t.version || t.isRenderTargetTexture || t.isDepthTexture || t.isFramebufferTexture || t.isStorageTexture || t.isVideoTexture || t.isExternalTexture) continue;
        const had = textures.get(t) as AnyObj;
        if (had.initialized === true && had.isDefaultTexture !== true) continue;
        if (spent >= api.budgetMs) { st.held++; return true; }
        const t0 = clock(); textures.updateTexture(t); const ms = clock() - t0;
        spent += ms; st.uploads++; if (ms > st.maxMs) st.maxMs = ms;
      }
      return false;
    },
  };
  return api;
}

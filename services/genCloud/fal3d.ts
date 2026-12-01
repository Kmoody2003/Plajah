// services/genCloud/fal3d.ts — multi-view image → 3D on Plajah's fal account. SERVER ONLY.
//
// Game Studio's "vehicle / prop from views" lane: the same views go to several engines, every result
// is scored, the best is kept (scripts/gamestudio/vehicleBakeoff.ts). Field names were read from each
// model's fal /api page on 2026-12-01; the first run of each engine confirms them (see VERIFIED).
// The key travels only in the Authorization header, never in URLs or logs.

type Fetch = typeof fetch;

/** View tags in the order every multi-view engine understands: the object's front, its left side
 * (camera turned 90° clockwise round it from the front), back, right side, then the front three-quarters. */
export type ViewTag = 'front' | 'left' | 'back' | 'right' | 'left_front' | 'right_front' | 'top';
export type Views = Partial<Record<ViewTag, string>>;            // tag → fal file URL (or data URI)

export interface Engine3d {
  id: string;
  label: string;
  endpoint: string;
  /** rough USD per run with the options below (fal pricing pages, 2026-12-01); the bake-off sums it before running */
  estUsd: number;
  input(v: Views): Record<string, unknown>;
}

const need = (v: Views, ...tags: ViewTag[]): void => {
  const miss = tags.filter((t) => !v[t]);
  if (miss.length) throw new Error(`missing views: ${miss.join(', ')}`);
};
const pick = (v: Views, tags: ViewTag[]): string[] => tags.map((t) => v[t]).filter((x): x is string => !!x);

export const ENGINES_3D: Engine3d[] = [
  {
    id: 'hunyuan31pro', label: 'Hunyuan3D v3.1 Pro', endpoint: 'fal-ai/hunyuan-3d/v3.1/pro/image-to-3d', estUsd: 0.7,
    input: (v) => {
      need(v, 'front');
      return {
        input_image_url: v.front, back_image_url: v.back, left_image_url: v.left, right_image_url: v.right,
        left_front_image_url: v.left_front, right_front_image_url: v.right_front, top_image_url: v.top,
        generate_type: 'Normal', face_count: 800000, enable_pbr: true,
      };
    },
  },
  {
    id: 'tripoh31', label: 'Tripo H3.1 multiview', endpoint: 'tripo3d/h3.1/multiview-to-3d', estUsd: 0.6,
    input: (v) => {
      need(v, 'front');
      return { image_urls: pick(v, ['front', 'left', 'back', 'right']), geometry_quality: 'detailed', texture: true, texture_quality: 'detailed', pbr: true };
    },
  },
  {
    id: 'rodin2', label: 'Hyper3D Rodin Gen-2', endpoint: 'fal-ai/hyper3d/rodin/v2', estUsd: 0.6,
    input: (v) => {
      need(v, 'front');
      return { input_image_urls: pick(v, ['front', 'left', 'back', 'right', 'left_front']).slice(0, 5), quality_mesh_option: '500K Triangle', material: 'PBR', geometry_file_format: 'glb' };
    },
  },
  {
    id: 'trellismulti', label: 'TRELLIS (multi-image)', endpoint: 'fal-ai/trellis/multi', estUsd: 0.05,
    input: (v) => ({ image_urls: pick(v, ['front', 'left', 'back', 'right', 'left_front', 'right_front']), multiimage_algo: 'multidiffusion', texture_size: 2048 }),
  },
];

/** the GLB in an engine's answer: each family names it differently */
export function glbUrlOf(res: any): string | null {
  return res?.model_glb?.url ?? res?.model_urls?.glb?.url ?? res?.model_urls?.glb ?? res?.pbr_model?.url ?? res?.model_mesh?.url ?? res?.base_model?.url ?? null;
}

export function fal3dClient(key: string | undefined, f: Fetch = fetch) {
  if (!key) throw new Error('FAL_KEY is not set');
  const auth = { Authorization: `Key ${key}` };
  const json = async (res: Response, what: string): Promise<any> => {
    const t = await res.text();
    if (!res.ok) throw new Error(`${what} ${res.status}: ${t.slice(0, 400)}`);
    return JSON.parse(t);
  };
  return {
    /** put a file on fal's CDN (what the official client does); fall back to a data URI if storage refuses */
    async upload(bytes: Uint8Array, name: string, mime: string): Promise<string> {
      try {
        const init = await json(await f('https://rest.alpha.fal.ai/storage/upload/initiate?storage_type=fal-cdn-v3', {
          method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ content_type: mime, file_name: name }),
        }), 'fal upload init');
        const put = await f(init.upload_url, { method: 'PUT', headers: { 'Content-Type': mime }, body: bytes });
        if (!put.ok) throw new Error(`fal upload ${put.status}`);
        return init.file_url as string;
      } catch {
        return `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
      }
    },
    async submit(endpoint: string, input: Record<string, unknown>): Promise<{ s: string; r: string }> {
      const body = Object.fromEntries(Object.entries(input).filter(([, x]) => x !== undefined));
      const q = await json(await f(`https://queue.fal.run/${endpoint}`, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), `fal submit ${endpoint}`);
      if (!q.status_url || !q.response_url) throw new Error('fal submit: no queue URLs');
      return { s: q.status_url, r: q.response_url };
    },
    /** wait for a queued job (polls every few seconds); answers the raw result */
    async wait(job: { s: string; r: string }, timeoutMs = 20 * 60_000, onTick?: (status: string) => void): Promise<any> {
      const t0 = Date.now();
      for (;;) {
        const st = await json(await f(job.s, { headers: auth }), 'fal status');
        onTick?.(st.status);
        if (st.status === 'COMPLETED') {
          if (st.error) throw new Error(`fal: ${st.error}`);
          return json(await f(job.r, { headers: auth }), 'fal result');
        }
        if (st.status !== 'IN_QUEUE' && st.status !== 'IN_PROGRESS') throw new Error(`fal: ${st.status} ${st.error ?? ''}`);
        if (Date.now() - t0 > timeoutMs) throw new Error('fal: timed out');
        await new Promise((r) => setTimeout(r, 5000));
      }
    },
    async download(url: string): Promise<Uint8Array> {
      const res = await f(url);
      if (!res.ok) throw new Error(`fal download ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
  };
}

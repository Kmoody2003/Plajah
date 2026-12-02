/**
 * fal lane — server-side calls to fal.ai's hosted generative models, key held on the server (FAL_KEY).
 *
 * Synchronous endpoint: POST https://fal.run/{modelId}  with  Authorization: Key <FAL_KEY>  and the model's JSON
 * input; the answer is the model's JSON output. Image inputs may be passed as data: URIs. Image outputs come back
 * as { images: [{ url, content_type, width, height }] } — we fetch the first one and return its bytes so callers
 * keep a self-contained image (history for conversational edits, Storage upload, Tela).
 *
 * Model ids are configuration, not code: fal's catalogue moves fast, so each feature reads its own env var with a
 * sensible default. Prices are per-image estimates for the cost preview (FAL_PRICE_PER_IMAGE), not billing.
 */

export const falKey = () => process.env.FAL_KEY || process.env.FAL_API_KEY || '';
export const falConfigured = () => !!falKey();

export interface FalImage { mimeType: string; data: string; width?: number; height?: number }
export interface FalResult { image: FalImage; model: string; seconds: number; estUsd: number; raw?: unknown }

/** Per-image price estimate used for the "this will cost about …" preview. */
export const falPricePerImage = () => Number(process.env.FAL_PRICE_PER_IMAGE) || 0.04;

async function falRun(modelId: string, input: Record<string, unknown>, timeoutMs = 150_000): Promise<any> {
  const key = falKey();
  if (!key) throw new Error('fal is not configured on this server (FAL_KEY).');
  if (!/^[\w-]+\/[\w./-]+$/.test(modelId)) throw new Error('Invalid fal model id.');
  const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let r: Response | null = null;
    // Two short retries on overload, like the Gemini lane.
    for (let attempt = 0; ; attempt++) {
      r = await fetch(`https://fal.run/${modelId}`, { method: 'POST', headers: { Authorization: `Key ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal: ctrl.signal });
      if (r.ok || attempt >= 2 || ![429, 500, 502, 503].includes(r.status)) break;
      await new Promise(res => setTimeout(res, 900 * (attempt + 1)));
    }
    const j: any = await r!.json().catch(() => ({}));
    if (!r!.ok) throw new Error(j?.detail?.[0]?.msg || j?.detail || j?.error || `fal returned ${r!.status}`);
    return j;
  } finally { clearTimeout(t); }
}

/** Only fetch result images from fal's own CDN hosts (never an arbitrary URL from a model response). */
const FAL_MEDIA = /^https:\/\/([\w-]+\.)*(fal\.media|fal\.run|fal\.ai)\//;

async function firstImage(j: any): Promise<FalImage> {
  const img = j?.images?.[0] || j?.image;
  const url: string | undefined = img?.url;
  if (!url) throw new Error('fal returned no image (the prompt may have been declined).');
  if (url.startsWith('data:')) { const [, mime, data] = url.match(/^data:([^;]+);base64,(.*)$/) || []; if (data) return { mimeType: mime, data, width: img.width, height: img.height }; }
  if (!FAL_MEDIA.test(url)) throw new Error('Unexpected image host in the fal response.');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not fetch the fal image (${r.status}).`);
  const buf = Buffer.from(await r.arrayBuffer());
  return { mimeType: r.headers.get('content-type') || img.content_type || 'image/png', data: buf.toString('base64'), width: img.width, height: img.height };
}

/**
 * Edit / restyle an image while keeping its layout (instruction-based editing, e.g. FLUX Kontext). Used to decorate
 * the to-scale 3D snapshot and to apply follow-up edits to the previous render.
 */
export async function falEditImage(prompt: string, image: { mimeType: string; data: string }, opts: { model?: string } = {}): Promise<FalResult> {
  const model = opts.model || process.env.FAL_IMAGE_EDIT_MODEL || 'fal-ai/flux-pro/kontext';
  const started = Date.now();
  const j = await falRun(model, { prompt, image_url: `data:${image.mimeType};base64,${image.data}`, output_format: 'jpeg', safety_tolerance: '2' });
  return { image: await firstImage(j), model, seconds: (Date.now() - started) / 1000, estUsd: falPricePerImage() };
}

/** Text-to-image (no reference) — first render when the 3D snapshot isn't available. */
export async function falTextToImage(prompt: string, opts: { model?: string; width?: number; height?: number } = {}): Promise<FalResult> {
  const model = opts.model || process.env.FAL_IMAGE_MODEL || 'fal-ai/flux/dev';
  const started = Date.now();
  const j = await falRun(model, { prompt, image_size: { width: opts.width || 1344, height: opts.height || 768 }, num_images: 1, output_format: 'jpeg' });
  return { image: await firstImage(j), model, seconds: (Date.now() - started) / 1000, estUsd: falPricePerImage() };
}

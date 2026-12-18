// services/genCloud/providers.ts — provider adapters on Plajah's own accounts. SERVER ONLY.
//
// Keys come from server env and travel only in request headers, never in URLs, job records or
// responses. Request/response shapes follow each provider's public docs as of Nov 2026 and are
// UNVERIFIED against the live APIs (no keys were used to build this) — the first staging run of
// each adapter must confirm field names. Every call goes through an injected fetch.

import { getEngine } from './catalog';
import type { GenOutput, GenRequest, ProviderAdapter, ProviderPoll, ProviderRoute, ProviderSubmit } from './types';

type Fetch = typeof fetch;

async function json(res: Response, what: string): Promise<any> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what} ${res.status}: ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { throw new Error(`${what}: not JSON`); }
}

async function bytesOf(res: Response, what: string): Promise<Uint8Array> {
  if (!res.ok) throw new Error(`${what} ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

const b64ToBytes = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));

// ── fal (queue API) ─────────────────────────────────────────────────────────────────────────────
// POST https://queue.fal.run/<model> → { request_id, status_url, response_url }. We keep the two
// URLs fal hands back (as the job id) instead of rebuilding them: fal builds them from owner/app
// only, so a URL rebuilt from the full endpoint path answers 405.
// Input shapes differ per model family (read from each model's /api page, 2026-11-26): FLUX v1.1 and
// schnell take image_size, Kontext takes aspect_ratio, Veo wants duration "8s", Kling/Seedance/Hailuo
// want a bare "5". generate_audio defaults to true on Veo/Kling/Seedance and roughly doubles the price,
// so it is sent explicitly from the engine's audio flag.

const FAL_IMAGE_SIZE: Record<NonNullable<GenRequest['aspect']>, string> = {
  '1:1': 'square_hd', '16:9': 'landscape_16_9', '9:16': 'portrait_16_9', '4:3': 'landscape_4_3', '3:4': 'portrait_4_3',
};

export function falBody(model: string, req: GenRequest, audio = false): Record<string, unknown> {
  if (model.includes('sound-effects')) {
    const body: Record<string, unknown> = { text: req.prompt || req.text || '' };
    if (req.seconds) body.duration_seconds = req.seconds;
    return body;
  }
  if (model.includes('mmaudio')) {
    const body: Record<string, unknown> = { prompt: req.prompt || req.text || '' };
    if (req.seconds) body.duration = req.seconds;
    return body;
  }
  if (model.startsWith('elevenlabs/')) {
    const body: Record<string, unknown> = { text: req.text ?? req.prompt ?? '' };
    // fal takes ElevenLabs voice names ("Rachel"), not raw voice ids; unknown values fall back to fal's default.
    if (req.voiceId && /^[A-Za-z][A-Za-z ]{1,30}$/.test(req.voiceId)) body.voice = req.voiceId;
    return body;
  }
  const body: Record<string, unknown> = { prompt: req.prompt };
  if (req.imageUrl) body.image_url = req.imageUrl;
  if (/\/(flux\/schnell|flux-pro\/v1\.1)/.test(model)) {
    if (req.aspect) body.image_size = FAL_IMAGE_SIZE[req.aspect];
    if (req.count) body.num_images = req.count;
    body.enable_safety_checker = true;
    return body;
  }
  if (model.includes('kontext')) {
    if (req.aspect) body.aspect_ratio = req.aspect;
    if (req.count) body.num_images = req.count;
    return body;
  }
  if (model.includes('clarity-upscaler')) {
    return {
      image_url: req.imageUrl,
      prompt: req.prompt || 'masterpiece, best quality, highres',
      upscale_factor: 2,
      creativity: 0.35,
      resemblance: 0.65,
      enable_safety_checker: true,
    };
  }
  if (model.includes('aura-sr')) {
    return { image_url: req.imageUrl, upscaling_factor: 4 };
  }
  // Video
  const s = req.seconds;
  const aspect = req.aspect;
  if (model.includes('veo3')) {
    if (s) body.duration = `${s}s`;
    if (req.resolution) body.resolution = req.resolution;
    if (aspect === '16:9' || aspect === '9:16') body.aspect_ratio = aspect;
    body.generate_audio = audio;
    return body;
  }
  if (model.includes('hailuo')) {
    if (s) body.duration = s > 6 ? '10' : '6';
    return body;
  }
  if (s) body.duration = String(s);
  if (model.includes('seedance') && req.resolution) body.resolution = req.resolution;
  if (aspect) body.aspect_ratio = aspect;
  body.generate_audio = audio;
  return body;
}

export function falAdapter(key: string | undefined, f: Fetch = fetch, audioFor: (req: GenRequest) => boolean = () => false): ProviderAdapter {
  const headers = () => ({ Authorization: `Key ${key}`, 'Content-Type': 'application/json' });
  return {
    id: 'fal',
    configured: () => !!key,
    async submit(route: ProviderRoute, req: GenRequest): Promise<ProviderSubmit> {
      const body = falBody(route.model, req, audioFor(req));
      const r = await json(await f(`https://queue.fal.run/${route.model}`, { method: 'POST', headers: headers(), body: JSON.stringify(body) }), 'fal submit');
      if (!r.status_url || !r.response_url) throw new Error('fal submit: no queue URLs');
      return { providerJobId: JSON.stringify({ s: r.status_url, r: r.response_url }) };
    },
    async poll(_route: ProviderRoute, id: string): Promise<ProviderPoll> {
      const { s, r } = JSON.parse(id);
      const st = await json(await f(s, { headers: headers() }), 'fal status');
      if (st.status === 'IN_QUEUE') return { status: 'queued' };
      if (st.status === 'IN_PROGRESS') return { status: 'running' };
      if (st.status !== 'COMPLETED') return { status: 'failed', error: String(st.error || st.status) };
      if (st.error) return { status: 'failed', error: String(st.error) };
      const res = await json(await f(r, { headers: headers() }), 'fal result');
      if (Array.isArray(res.has_nsfw_concepts) && res.has_nsfw_concepts.some(Boolean)) return { status: 'failed', error: 'fal: safety filter' };
      const outputs: GenOutput[] = [];
      for (const im of res.images ?? []) outputs.push({ url: im.url, mime: im.content_type || 'image/png', width: im.width, height: im.height });
      if (res.image?.url) outputs.push({ url: res.image.url, mime: res.image.content_type || 'image/png' });
      if (res.video?.url) outputs.push({ url: res.video.url, mime: res.video.content_type || 'video/mp4' });
      if (res.audio?.url) outputs.push({ url: res.audio.url, mime: res.audio.content_type || 'audio/mpeg' });
      return outputs.length ? { status: 'succeeded', outputs } : { status: 'failed', error: 'fal: empty result' };
    },
    async download(url: string) { return bytesOf(await f(url), 'fal download'); },
  };
}

// ── Runware (task API) ──────────────────────────────────────────────────────────────────────────
// POST https://api.runware.ai/v1 with an ARRAY of tasks; answers { data: [...] } or { errors: [...] }.
// Images answer synchronously (outputType URL). Video is deliveryMethod "async" and polled with a
// getResponse task on the same taskUUID. Width/height must be multiples of 64.

const RUNWARE = 'https://api.runware.ai/v1';
const RUNWARE_SIZE: Record<NonNullable<GenRequest['aspect']>, [number, number]> = {
  '1:1': [1024, 1024], '16:9': [1344, 768], '9:16': [768, 1344], '4:3': [1152, 896], '3:4': [896, 1152],
};
const RUNWARE_VIDEO_SIZE: Record<string, Record<string, [number, number]>> = {
  '720p': { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [960, 960] },
  '1080p': { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1440, 1440] },
};

export function runwareAdapter(key: string | undefined, f: Fetch = fetch, uuid: () => string = () => crypto.randomUUID()): ProviderAdapter {
  const call = async (tasks: unknown[], what: string) => {
    const r = await json(await f(RUNWARE, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(tasks) }), what);
    if (Array.isArray(r.errors) && r.errors.length) throw new Error(`${what}: ${String(r.errors[0]?.message || r.errors[0]?.code || 'error').slice(0, 200)}`);
    return Array.isArray(r.data) ? r.data : [];
  };
  return {
    id: 'runware',
    configured: () => !!key,
    async submit(route: ProviderRoute, req: GenRequest): Promise<ProviderSubmit> {
      const taskUUID = uuid();
      if (route.model.startsWith('video:')) {
        const [w, h] = RUNWARE_VIDEO_SIZE[req.resolution ?? '1080p']?.[req.aspect ?? '16:9'] ?? [1920, 1080];
        const task: Record<string, unknown> = {
          taskType: 'videoInference', taskUUID, model: route.model.slice(6), positivePrompt: req.prompt,
          duration: req.seconds ?? 5, width: w, height: h, deliveryMethod: 'async', outputType: 'URL', numberResults: 1,
        };
        if (req.imageUrl) task.frameImages = [{ inputImage: req.imageUrl, frame: 'first' }];
        await call([task], 'runware video submit');
        return { providerJobId: taskUUID };
      }
      const [w, h] = RUNWARE_SIZE[req.aspect ?? '1:1'];
      const task: Record<string, unknown> = {
        taskType: 'imageInference', taskUUID, model: route.model, positivePrompt: req.prompt,
        width: w, height: h, numberResults: req.count ?? 1, outputType: 'URL', outputFormat: 'PNG',
      };
      if (req.imageUrl) { task.seedImage = req.imageUrl; task.strength = 0.7; }
      const data = await call([task], 'runware image');
      const outputs: GenOutput[] = data.filter((d: any) => d.imageURL).map((d: any) => ({ url: d.imageURL, mime: 'image/png', width: w, height: h }));
      if (!outputs.length) throw new Error('runware: no images');
      return { providerJobId: `sync:${taskUUID}`, outputs };
    },
    async poll(_route: ProviderRoute, id: string): Promise<ProviderPoll> {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: 'failed', error: 'bad task id' };
      const data = await call([{ taskType: 'getResponse', taskUUID: id }], 'runware poll');
      const d = data.find((x: any) => x.taskUUID === id) ?? data[0];
      if (!d || d.status === 'processing' || d.status === 'pending') return { status: 'running' };
      if (d.status === 'error' || d.status === 'failed') return { status: 'failed', error: 'runware: generation failed' };
      return d.videoURL ? { status: 'succeeded', outputs: [{ url: d.videoURL, mime: 'video/mp4', seconds: d.duration }] } : { status: 'running' };
    },
    async download(url: string) { return bytesOf(await f(url), 'runware download'); },
  };
}

// ── Google (Gemini API REST: Imagen :predict, Veo :predictLongRunning) ─────────────────────────

const GOOGLE = 'https://generativelanguage.googleapis.com/v1beta';

export function googleAdapter(key: string | undefined, f: Fetch = fetch): ProviderAdapter {
  const headers = () => ({ 'x-goog-api-key': String(key), 'Content-Type': 'application/json' });
  return {
    id: 'google',
    configured: () => !!key,
    async submit(route: ProviderRoute, req: GenRequest): Promise<ProviderSubmit> {
      if (route.model.startsWith('imagen-')) {
        const body = { instances: [{ prompt: req.prompt }], parameters: { sampleCount: req.count ?? 1, ...(req.aspect ? { aspectRatio: req.aspect } : {}) } };
        const r = await json(await f(`${GOOGLE}/models/${route.model}:predict`, { method: 'POST', headers: headers(), body: JSON.stringify(body) }), 'imagen');
        const outputs: GenOutput[] = (r.predictions ?? []).filter((p: any) => p.bytesBase64Encoded)
          .map((p: any) => ({ bytes: b64ToBytes(p.bytesBase64Encoded), mime: p.mimeType || 'image/png' }));
        if (!outputs.length) throw new Error('imagen: no images (blocked or empty)');
        return { providerJobId: `sync:${route.model}`, outputs };
      }
      const params: Record<string, unknown> = {};
      if (req.aspect) params.aspectRatio = req.aspect;
      if (req.resolution) params.resolution = req.resolution;
      if (req.seconds) params.durationSeconds = req.seconds;
      const body = { instances: [{ prompt: req.prompt }], parameters: params };
      const r = await json(await f(`${GOOGLE}/models/${route.model}:predictLongRunning`, { method: 'POST', headers: headers(), body: JSON.stringify(body) }), 'veo');
      if (!r.name) throw new Error('veo: no operation name');
      return { providerJobId: r.name };
    },
    async poll(_route: ProviderRoute, id: string): Promise<ProviderPoll> {
      if (!/^models\/veo-[\w.-]+\/operations\/[\w-]+$/.test(id)) return { status: 'failed', error: 'bad operation id' };
      const op = await json(await f(`${GOOGLE}/${id}`, { headers: headers() }), 'veo poll');
      if (!op.done) return { status: 'running' };
      if (op.error) return { status: 'failed', error: String(op.error.message || 'veo error') };
      const samples = op.response?.generateVideoResponse?.generatedSamples ?? [];
      const outputs: GenOutput[] = samples.filter((s: any) => s.video?.uri).map((s: any) => ({ url: s.video.uri, mime: 'video/mp4' }));
      return outputs.length ? { status: 'succeeded', outputs } : { status: 'failed', error: 'veo: no video (likely filtered)' };
    },
    async download(url: string) { return bytesOf(await f(url, { headers: { 'x-goog-api-key': String(key) } }), 'veo download'); },
  };
}

// ── MiniMax (video_generation task → query → files/retrieve) ───────────────────────────────────

const MINIMAX = 'https://api.minimax.io/v1';

export function minimaxAdapter(key: string | undefined, f: Fetch = fetch): ProviderAdapter {
  const headers = () => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
  return {
    id: 'minimax',
    configured: () => !!key,
    async submit(route: ProviderRoute, req: GenRequest): Promise<ProviderSubmit> {
      const body: Record<string, unknown> = { model: route.model, prompt: req.prompt };
      if (req.seconds) body.duration = req.seconds;
      if (req.resolution) body.resolution = req.resolution === '720p' ? '768P' : '1080P';
      if (req.imageUrl) body.first_frame_image = req.imageUrl;
      const r = await json(await f(`${MINIMAX}/video_generation`, { method: 'POST', headers: headers(), body: JSON.stringify(body) }), 'minimax submit');
      if (r.base_resp && r.base_resp.status_code !== 0) throw new Error(`minimax: ${r.base_resp.status_msg}`);
      if (!r.task_id) throw new Error('minimax: no task id');
      return { providerJobId: String(r.task_id) };
    },
    async poll(_route: ProviderRoute, id: string): Promise<ProviderPoll> {
      const q = await json(await f(`${MINIMAX}/query/video_generation?task_id=${encodeURIComponent(id)}`, { headers: headers() }), 'minimax poll');
      if (q.status === 'Fail') return { status: 'failed', error: 'minimax: generation failed' };
      if (q.status !== 'Success') return { status: q.status === 'Queueing' ? 'queued' : 'running' };
      const file = await json(await f(`${MINIMAX}/files/retrieve?file_id=${encodeURIComponent(q.file_id)}`, { headers: headers() }), 'minimax file');
      const url = file.file?.download_url;
      return url ? { status: 'succeeded', outputs: [{ url, mime: 'video/mp4' }] } : { status: 'failed', error: 'minimax: no download url' };
    },
    async download(url: string) { return bytesOf(await f(url), 'minimax download'); },
  };
}

// ── ElevenLabs (text-to-speech, synchronous) ────────────────────────────────────────────────────

export const DEFAULT_VOICE_ID = process.env.GENCLOUD_DEFAULT_VOICE_ID || '';

export function elevenlabsAdapter(key: string | undefined, f: Fetch = fetch): ProviderAdapter {
  return {
    id: 'elevenlabs',
    configured: () => !!key,
    async submit(route: ProviderRoute, req: GenRequest): Promise<ProviderSubmit> {
      if (route.model === 'sound-generation') {
        const body: Record<string, unknown> = {
          text: (req.prompt || req.text || '').trim(),
          prompt_influence: 0.35,
        };
        if (req.seconds) body.duration_seconds = req.seconds;
        const res = await f('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128', {
          method: 'POST', headers: { 'xi-api-key': String(key), 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        return { providerJobId: `sync:${route.model}`, outputs: [{ bytes: await bytesOf(res, 'elevenlabs-sfx'), mime: 'audio/mpeg', seconds: req.seconds }] };
      }
      const voice = req.voiceId || DEFAULT_VOICE_ID;
      if (!/^[A-Za-z0-9]{8,64}$/.test(voice)) throw new Error('elevenlabs: no valid voice id');
      const res = await f(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
        method: 'POST', headers: { 'xi-api-key': String(key), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: req.text ?? '', model_id: route.model }),
      });
      return { providerJobId: `sync:${route.model}`, outputs: [{ bytes: await bytesOf(res, 'elevenlabs'), mime: 'audio/mpeg' }] };
    },
    async poll() { return { status: 'failed', error: 'elevenlabs is synchronous' }; },
    async download(url: string) { return bytesOf(await f(url), 'elevenlabs download'); },
  };
}

/** Build every adapter from server env. */
export function adaptersFromEnv(env: Record<string, string | undefined>, f: Fetch = fetch) {
  return {
    fal: falAdapter(env.FAL_KEY, f, req => !!getEngine(req.engine)?.audio),
    runware: runwareAdapter(env.RUNWARE_API_KEY, f),
    google: googleAdapter(env.GOOGLE_AI_API_KEY || env.GEMINI_API_KEY, f),
    minimax: minimaxAdapter(env.MINIMAX_API_KEY, f),
    elevenlabs: elevenlabsAdapter(env.ELEVENLABS_API_KEY, f),
  };
}

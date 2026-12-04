/**
 * Opus 8.4 outdoor venue background plates.
 *
 *   node scripts/opus/generateOutdoorPlates.mjs [hallId ...] [--force] [--repack]
 *   (--repack rebuilds the .webp from the saved raw image without generating a new one)
 *
 * One photoreal ultra-wide (21:9) plate per outdoor venue, generated with the Gemini image models
 * on GEMINI_API_KEY (the project's media lane). The stage wraps it on a cylinder behind real 3D
 * ground and trees, and a shader keeps it alive (clouds drift, stars twinkle, far lights flicker).
 *
 * Each plate is written as public/opus/plates/<hallId>.webp plus a quarter-size SKY MASK
 * <hallId>.sky.png (255 = sky, 0 = land), found per column by scanning down a blurred copy for
 * the first strong edge. The shader animates only where alpha says sky, so hills and skylines stay put.
 *
 * The places are invented. Prompts forbid real landmarks, people, text and logos.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { GoogleGenAI } from '@google/genai';

function readEnvKey(name) {
  if (process.env[name]) return process.env[name];
  if (!fs.existsSync('.env.local')) return '';
  const m = fs.readFileSync('.env.local', 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm'));
  return m?.[1]?.trim().replace(/^["']|["']$/g, '') || '';
}

const KEY = readEnvKey('GEMINI_API_KEY');
if (!KEY) throw new Error('GEMINI_API_KEY missing (.env.local)');
const ai = new GoogleGenAI({ apiKey: KEY });

const OUT = path.resolve('public/opus/plates');
const RAW = path.resolve('D:/plajah-tmp/opus-plates-raw');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(RAW, { recursive: true });

const COMMON =
  'Ultra-wide panoramic landscape photograph, taken at eye level from the back of an open-air ' +
  'concert stage looking out over the land beyond it. The horizon sits about one third up from the ' +
  'bottom; the upper two thirds are sky. The lowest strip of the frame is dark, soft ground with no ' +
  'detail. Shot on a full-frame camera, 24mm lens, natural light, gentle atmospheric haze toward the ' +
  'horizon, realistic exposure, rich but natural colour, high dynamic range, fine film grain. ' +
  'Strictly: no people, no animals, no stage, no seats, no lamps or fences in the foreground, no ' +
  'text, no signs, no logos, no watermark, no famous or recognisable landmark or building.';

export const PLATES = {
  'hollywood-bowl-shell': {
    title: 'Solvara Halfmoon Shell · twilight stars',
    prompt:
      'Deep blue hour over soft rolling chaparral hills. A last narrow band of violet and amber glow ' +
      'along the horizon, the sky above turning deep indigo with the first bright stars. A few warm ' +
      'house lights scattered sparsely across the far hillsides, a faint glow of a distant town in a ' +
      'valley. Thin high cirrus catching the last light.',
  },
  'tanglewood-shed-berkshires': {
    title: 'Fernhollow Timber Shed · golden sunset',
    prompt:
      'Golden hour sunset over layered forested hills in a temperate valley, ridge after ridge fading ' +
      'into blue haze. Dense mixed pine and maple forest on the near ridges, a meadow edge in shadow at ' +
      'the bottom. Low sun just above the far ridge with long warm rays, scattered cumulus lit gold and ' +
      'rose from below.',
  },
  'verona-roman-arena': {
    title: 'Castellume Stone Ring · Mediterranean night',
    prompt:
      'Warm Mediterranean summer night. Across a low valley, an invented old hill town of terracotta ' +
      'roofs, stone walls and two slender bell towers, its windows glowing warm amber, softly ' +
      'reflected street-lamp light on old stone. Cypress silhouettes along the ridge. A clear deep ' +
      'navy sky with a low rising moon behind thin clouds and many stars.',
  },
  'red-rocks-canyon': {
    title: 'Ember Mesa Redrock Bowl · canyon alpenglow',
    prompt:
      'Desert alpenglow just after sunset. Towering eroded red sandstone mesas and fins in the middle ' +
      'distance glowing deep orange and rose, a vast dusky plain beyond with the faint twinkling lights ' +
      'of a far-off city spread along the horizon. Sky graded from peach and pink at the horizon to ' +
      'deep violet blue above, a few thin clouds lit pink.',
  },
  'sydney-harbor-pavilion': {
    title: 'Pearlwater Sail Pavilion · moonlit harbor',
    prompt:
      'A wide calm natural harbour at night under a bright moon. Gentle swells catching a long silver ' +
      'moon path on the water. On the far shore an invented modern waterfront city skyline of ordinary ' +
      'towers with warm and cool lit windows, their lights reflected in long streaks on the water, ' +
      'low wooded headlands at either side. Scattered moonlit clouds, a few stars.',
  },
  'waldbuhne-forest-berlin': {
    title: 'Thornwald Forest Stage · forest dusk',
    prompt:
      'Blue-hour dusk seen across a wide, softly misted woodland meadow toward the far edge of an old ' +
      'temperate forest of oak, beech and pale birch, the treeline low and distant on the horizon, ' +
      'gentle wooded hills behind it fading into haze. A pale lemon glow low in the west, deep blue ' +
      'above with the first stars. A few faint warm lantern glows far away at the forest edge.',
  },
};

async function generate(prompt) {
  const attempts = [
    { model: 'gemini-3-pro-image-preview', imageConfig: { aspectRatio: '21:9', imageSize: '2K' } },
    { model: 'gemini-2.5-flash-image', imageConfig: { aspectRatio: '21:9' } },
  ];
  for (const a of attempts) {
    try {
      const resp = await ai.models.generateContent({
        model: a.model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { responseModalities: ['IMAGE'], imageConfig: a.imageConfig },
      });
      for (const part of resp?.candidates?.[0]?.content?.parts ?? []) {
        if (part.inlineData?.data) return { buf: Buffer.from(part.inlineData.data, 'base64'), model: a.model };
      }
      console.warn(`  [${a.model}] no image returned`);
    } catch (err) {
      console.warn(`  [${a.model}] ${String(err?.message || err).slice(0, 160)}`);
    }
  }
  // Fallback, as in scripts/halloween: Magnific (Flux) on MAGNIFIC_API_KEY, widest aspect it offers.
  const mKey = readEnvKey('MAGNIFIC_API_KEY');
  if (mKey) {
    for (const [aspect, resolution] of [['horizontal_2_1', '2k'], ['horizontal_2_1', '1k'], ['widescreen_16_9', '2k']]) {
      try {
        return { buf: await magnific(mKey, prompt, aspect, resolution), model: `flux-2-klein ${aspect} ${resolution}` };
      } catch (err) {
        console.warn(`  [flux-2-klein ${aspect} ${resolution}] ${String(err?.message || err).slice(0, 160)}`);
      }
    }
  }
  throw new Error('no image model returned a plate');
}

async function magnific(key, prompt, aspect_ratio, resolution) {
  const headers = { 'x-magnific-api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' };
  const base = 'https://api.magnific.com/v1/ai/text-to-image/flux-2-klein';
  const create = await fetch(base, { method: 'POST', headers, body: JSON.stringify({ prompt, aspect_ratio, resolution, output_format: 'png' }) });
  const created = await create.json().catch(() => ({}));
  const taskId = created?.data?.task_id;
  if (!create.ok || !taskId) throw new Error(`create ${create.status}: ${JSON.stringify(created).slice(0, 200)}`);
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2500));
    const j = await (await fetch(`${base}/${taskId}`, { headers })).json().catch(() => ({}));
    if (j?.data?.status === 'COMPLETED' && j.data.generated?.[0]) {
      const img = await fetch(j.data.generated[0]);
      if (!img.ok) throw new Error(`download ${img.status}`);
      return Buffer.from(await img.arrayBuffer());
    }
    if (j?.data?.status === 'FAILED') throw new Error(`task ${taskId} failed`);
  }
  throw new Error(`task ${taskId} timed out`);
}

/** Sky mask: per column, sky runs from the top down to the first strong edge in a blurred copy. */
async function skyMask(rgbBuf, w, h) {
  const small = await sharp(rgbBuf, { raw: { width: w, height: h, channels: 3 } })
    .blur(2.2)
    .raw()
    .toBuffer();
  const lum = (x, y) => {
    const i = (y * w + x) * 3;
    return 0.2126 * small[i] + 0.7152 * small[i + 1] + 0.0722 * small[i + 2];
  };
  const horizon = new Float32Array(w);
  const minY = Math.round(h * 0.12);
  const maxY = Math.round(h * 0.92);
  for (let x = 0; x < w; x++) {
    // reference: the median-ish sky brightness near the top of this column
    let edgeY = maxY;
    for (let y = minY; y < maxY; y++) {
      const g = Math.abs(lum(x, y + 2) - lum(x, y - 2));
      // land silhouettes are a sharp step; sky gradients and clouds are soft
      if (g > 26) { edgeY = y; break; }
    }
    horizon[x] = edgeY;
  }
  // smooth the line a little and never let a single column spike
  const sm = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const vals = [];
    for (let k = -6; k <= 6; k++) vals.push(horizon[Math.min(w - 1, Math.max(0, x + k))]);
    vals.sort((a, b) => a - b);
    sm[x] = vals[6];
  }
  const alpha = Buffer.alloc(w * h);
  const feather = Math.max(3, Math.round(h * 0.012));
  for (let x = 0; x < w; x++) {
    const hy = sm[x];
    for (let y = 0; y < h; y++) {
      const t = (hy - feather - y) / feather; // >0 well above the edge
      alpha[y * w + x] = Math.round(255 * Math.max(0, Math.min(1, t)));
    }
  }
  return { alpha, horizonFrac: 1 - [...sm].sort((a, b) => a - b)[Math.floor(w / 2)] / h };
}

async function main() {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const repack = args.includes('--repack');
  const ids = args.filter((a) => !a.startsWith('--'));
  const list = ids.length ? ids : Object.keys(PLATES);
  const manifest = fs.existsSync(path.join(OUT, 'plates.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'plates.json'), 'utf8')) : {};
  for (const id of list) {
    const spec = PLATES[id];
    if (!spec) { console.warn(`unknown hall ${id}`); continue; }
    const outFile = path.join(OUT, `${id}.webp`);
    if (fs.existsSync(outFile) && !force && !repack) { console.log(`skip ${id} (exists)`); continue; }
    console.log(`→ ${spec.title}`);
    const rawFile = path.join(RAW, `${id}.png`);
    let buf;
    let model = manifest[id]?.model ?? 'unknown';
    if (repack && fs.existsSync(rawFile)) {
      buf = fs.readFileSync(rawFile); // re-pack the saved image, no new generation
    } else {
      ({ buf, model } = await generate(`${spec.prompt} ${COMMON}`));
      fs.writeFileSync(rawFile, buf);
    }
    const img = sharp(buf).removeAlpha();
    const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
    const { alpha, horizonFrac } = await skyMask(data, info.width, info.height);
    // Colour and mask as two files: lossy WebP drops the colour wherever alpha is 0 (the land).
    await sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } })
      .webp({ quality: 88 })
      .toFile(outFile);
    await sharp(alpha, { raw: { width: info.width, height: info.height, channels: 1 } })
      .resize(Math.round(info.width / 4), Math.round(info.height / 4))
      .png({ compressionLevel: 9 })
      .toFile(path.join(OUT, `${id}.sky.png`));
    manifest[id] = { file: `${id}.webp`, skyMask: `${id}.sky.png`, width: info.width, height: info.height, horizonFrac: +horizonFrac.toFixed(3), model, generated: new Date().toISOString().slice(0, 10) };
    fs.writeFileSync(path.join(OUT, 'plates.json'), JSON.stringify(manifest, null, 2));
    console.log(`  ${info.width}x${info.height} via ${model}, horizon ${(horizonFrac * 100).toFixed(0)}% up → ${path.relative(process.cwd(), outFile)}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });

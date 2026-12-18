// services/transcriptGraphics/scriptureImagery.ts
// Content-based imagery compiler and generator for Scripture & Transcript graphics.
//
// Reads the ACTUAL verse text and reference to detect landscape, light, nature,
// and symbolic imagery, then either:
//   1. Compiles an art-directed prompt for Plajah Cloud Image Gen (`/api/gen-cloud`), OR
//   2. Synthesizes an instant, high-resolution, painterly scenic backdrop locally on
//      Canvas2D (zero credits, offline-safe, zero CORS taint, dark calm reading zone).

import { genCloud, failed } from '../genCloud/client';
import type { ImageryMood, ImageryStylePreset } from './types';

export interface ScriptureVisualAnalysis {
  mood: ImageryMood;
  label: string;
  motifs: string[];
  palette: [string, string, string, string]; // sky top, sky horizon, land/water, accent light
  prompt: string;
}

interface MoodRule {
  mood: ImageryMood;
  label: string;
  keywords: RegExp;
  palette: [string, string, string, string];
  sceneDescription: string;
}

const MOOD_RULES: MoodRule[] = [
  {
    mood: 'still-waters',
    label: 'Still Waters & Green Pastures',
    keywords: /\b(shepherd|pasture|still waters|green pasture|river|streams? of water|brook|living water|wells?|fountain|psalm 23)\b/i,
    palette: ['#0a1624', '#1b3648', '#152e27', '#e7c47a'],
    sceneDescription: 'serene emerald valley meadows beside mirror-still reflective waters at golden dawn, soft mist drifting over distant hills, warm atmospheric sunbeams',
  },
  {
    mood: 'mountain-eagles',
    label: 'Soaring Above Mountains',
    keywords: /\b(eagle|wings|mountain|mountains|hill|hills|rock|fortress|refuge|high places|cliff|summit|soar|mount up)\b/i,
    palette: ['#0c1220', '#2b2438', '#171922', '#f0b868'],
    sceneDescription: 'majestic sunlit alpine mountain ridges rising above a sea of amber-lit clouds, lone eagle silhouette gliding high in warm golden sky, expansive horizon',
  },
  {
    mood: 'lantern-path',
    label: 'Lamp & Illuminated Path',
    keywords: /\b(lamp|lantern|path|footsteps|feet|walk|narrow way|road|guide|straight paths|valley of the shadow|darkness|way, the truth)\b/i,
    palette: ['#090c18', '#1b2038', '#121015', '#f6c366'],
    sceneDescription: 'ancient winding cobblestone footpath through quiet twilight cypress trees illuminated by a warm golden lantern glow along the trail, tranquil dusk sky',
  },
  {
    mood: 'starry-cosmos',
    label: 'Heavens & Starlight',
    keywords: /\b(heavens?|stars?|firmament|universe|creation|beginning|galax|night sky|moon|constellation|world|eternal|everlasting)\b/i,
    palette: ['#04060f', '#0f1636', '#080a18', '#d9b86c'],
    sceneDescription: 'vast nocturnal firmament filled with delicate warm gold stardust and subtle indigo nebula light arching above a quiet dark earth horizon',
  },
  {
    mood: 'sacred-fire',
    label: 'Refiner’s Flame & Spirit',
    keywords: /\b(fire|flame|burning bush|spirit|wind|pentecost|refiner|gold|furnace|ember|zeal|consuming)\b/i,
    palette: ['#140807', '#3b150e', '#1c0c09', '#ff9d42'],
    sceneDescription: 'warm luminous golden-amber embers and soft chiaroscuro firelight rising gently into deep obsidian shadow, reverent candlelit atmosphere',
  },
  {
    mood: 'storm-light',
    label: 'Light Breaking Through Storm',
    keywords: /\b(storm|tempest|waves|sea|boat|anchor|peace,? be still|tribulation|all things work together|strength|courage|fear not|trouble)\b/i,
    palette: ['#08101c', '#1c2b3d', '#0c1622', '#f2cf84'],
    sceneDescription: 'dramatic twilight ocean clouds parting to reveal radiant shafts of warm golden sunlight touching calm dark waters below, sense of quiet assurance',
  },
  {
    mood: 'living-vine',
    label: 'Vineyard & Harvest Fruit',
    keywords: /\b(vine|branches|fruit|seed|sow|reap|harvest|wheat|field|tree|planted|roots?|olive|fig|mustard|garden|bloom|lily)\b/i,
    palette: ['#0f160e', '#2c301b', '#161b12', '#deb35c'],
    sceneDescription: 'sun-drenched Mediterranean hillside vineyard and ancient olive branches bathed in late afternoon honey-gold light, shallow depth of field, warm botanical tones',
  },
  {
    mood: 'desert-streams',
    label: 'Wilderness & Living Streams',
    keywords: /\b(wilderness|desert|manna|pillar|sinai|canaan|exodus|sand|dry land|thirst|oasis|bread of life)\b/i,
    palette: ['#17100b', '#422819', '#23170f', '#f0b96e'],
    sceneDescription: 'sweeping sandstone desert canyons at sunrise with a shimmering oasis stream reflecting warm amber sky, dramatic silent rock silhouettes',
  },
  {
    mood: 'olive-peace',
    label: 'Dove, Peace & Grace',
    keywords: /\b(peace|grace|mercy|love|beloved|forgive|comfort|rest|gentle|humble|heart|dove|compassion|kindness|joy)\b/i,
    palette: ['#101322', '#262b46', '#161a2c', '#ebd09a'],
    sceneDescription: 'soft luminous morning mist over tranquil terraced hills with gentle silver-gold sunrise light filtering through olive leaves, serene contemplative stillness',
  },
  {
    mood: 'ocean-horizon',
    label: 'Endless Sea & Horizon',
    keywords: /\b(ocean|deep|shore|fishers?|galilee|island|coast|tides?|horizon|depths)\b/i,
    palette: ['#06131f', '#123249', '#081b29', '#7ad8e8'],
    sceneDescription: 'calm glassy expanse of the Sea of Galilee at first light, gentle ripples reflecting pale teal and warm gold dawn clouds, distant misty shoreline',
  },
  {
    mood: 'golden-dawn',
    label: 'Dawn Light & Hope',
    keywords: /\b(light|dawn|morning|sunrise|sun|shine|glory|hope|new mercies|awake|arise|day|bright|kingdom)\b/i,
    palette: ['#140d1e', '#3d2438', '#1a1220', '#f6c76d'],
    sceneDescription: 'radiant golden sunrise breaking softly across a misty valley horizon with delicate rose-violet morning sky and warm volumetric rays',
  },
];

const DEFAULT_ANALYSIS: MoodRule = {
  mood: 'sanctuary-arch',
  label: 'Sacred Sanctuary Light',
  keywords: /.*/,
  palette: ['#0e0a1a', '#241b36', '#110d1b', '#d4af37'],
  sceneDescription: 'quiet ancient stone cathedral nave illuminated by soft golden clerestory sunbeams drifting through subtle dust motes in deep twilight shadow',
};

const STYLE_DIRECTIVES: Record<ImageryStylePreset, string> = {
  'painterly-sacred': 'fine art oil painting, classical chiaroscuro lighting, rich atmospheric brushstrokes, museum-grade composition',
  'cinematic-landscape': 'cinematic 35mm anamorphic photography, natural volumetric light, subtle film grain, deep tonal range',
  'illuminated-fine-art': 'luminous fine-art gouache and gold-leaf atmospheric illustration, reverent classical palette, soft textured depth',
  'minimal-atmospheric': 'minimalist architectural light study, ultra-clean atmospheric gradients, serene negative space, editorial calm',
};

/**
 * Analyze scripture text + reference to derive visual mood, motifs, palette,
 * and an art-directed prompt guaranteed to keep a calm readable center for Stage type.
 */
export function analyzeScriptureVisuals(
  reference: string,
  verseText: string,
  style: ImageryStylePreset = 'painterly-sacred',
  forcedMood?: ImageryMood,
): ScriptureVisualAnalysis {
  const hay = `${reference} ${verseText}`;
  let matched = forcedMood
    ? MOOD_RULES.find((r) => r.mood === forcedMood) || DEFAULT_ANALYSIS
    : MOOD_RULES.find((r) => r.keywords.test(hay)) || DEFAULT_ANALYSIS;

  const motifs: string[] = [];
  for (const r of MOOD_RULES) {
    const m = hay.match(r.keywords);
    if (m && m[0]) {
      const token = m[0].toLowerCase().trim();
      if (!motifs.includes(token)) motifs.push(token);
    }
  }
  if (!motifs.length && reference) motifs.push(reference.split(/\s+\d/)[0] || 'scripture');

  const excerpt = verseText.replace(/\s+/g, ' ').trim().slice(0, 140);
  const prompt = [
    `Visual background inspired by ${reference || 'Scripture'}${excerpt ? ` ("${excerpt}")` : ''}:`,
    `${matched.sceneDescription}.`,
    `${STYLE_DIRECTIVES[style]}.`,
    'Compose with visual weight on the outer thirds and a calm, softly shaded center reading zone for projected scripture typography.',
    'Strictly no text, no letters, no words, no borders, no watermark.',
  ].join(' ');

  return {
    mood: matched.mood,
    label: matched.label,
    motifs: motifs.slice(0, 5),
    palette: matched.palette,
    prompt,
  };
}

export function compileScriptureImagePrompt(
  reference: string,
  verseText: string,
  style: ImageryStylePreset = 'painterly-sacred',
  forcedMood?: ImageryMood,
): string {
  return analyzeScriptureVisuals(reference, verseText, style, forcedMood).prompt;
}

export const IMAGERY_MOODS: Array<{ id: ImageryMood; label: string }> = [
  ...MOOD_RULES.map((r) => ({ id: r.mood, label: r.label })),
  { id: 'sanctuary-arch', label: DEFAULT_ANALYSIS.label },
];

export const IMAGERY_STYLE_PRESETS: Array<{ id: ImageryStylePreset; label: string }> = [
  { id: 'painterly-sacred', label: 'Painterly Sacred' },
  { id: 'cinematic-landscape', label: 'Cinematic Landscape' },
  { id: 'illuminated-fine-art', label: 'Illuminated Fine Art' },
  { id: 'minimal-atmospheric', label: 'Minimal Atmospheric' },
];

// ── Deterministic Procedural Scenic Artwork (Local, Instant, Free) ───────────

function seedFromString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

function prng(seed: number): () => number {
  let x = (seed % 2147483646) + 1;
  return () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
}

function hexToRgba(hex: string, a: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(full, 16) || 0;
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Paint a rich, content-matched scenic artwork backdrop directly to an offscreen canvas
 * and return a PNG data URL. Instant, deterministic, zero CORS taint, zero cloud credits.
 */
export function renderScriptureScenicArtwork(
  reference: string,
  verseText: string,
  opts: {
    width?: number;
    height?: number;
    mood?: ImageryMood;
    style?: ImageryStylePreset;
    accent?: string;
  } = {},
): { dataUrl: string; analysis: ScriptureVisualAnalysis } {
  const W = opts.width ?? 1920;
  const H = opts.height ?? 1080;
  const analysis = analyzeScriptureVisuals(reference, verseText, opts.style ?? 'painterly-sacred', opts.mood);
  const [skyTop, skyMid, groundCol, lightCol] = analysis.palette;
  const accent = opts.accent || lightCol;
  const rand = prng(seedFromString(`${reference}|${verseText}|${analysis.mood}`));

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // 1. Atmospheric sky gradient
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, skyTop);
  sky.addColorStop(0.54, skyMid);
  sky.addColorStop(1, groundCol);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // 2. Solar / Celestial glow positioned off-center for classical balance
  const sunX = W * (0.28 + rand() * 0.44);
  const sunY = analysis.mood === 'starry-cosmos' ? H * 0.34 : H * (0.36 + rand() * 0.16);
  const sunR = Math.max(W, H) * 0.52;
  const glow = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
  glow.addColorStop(0, hexToRgba(lightCol, 0.55));
  glow.addColorStop(0.28, hexToRgba(accent, 0.24));
  glow.addColorStop(0.65, hexToRgba(skyMid, 0.08));
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // 3. Soft volumetric cloud bands / nebulae
  for (let i = 0; i < 9; i++) {
    const cx = rand() * W;
    const cy = H * (0.1 + rand() * 0.45);
    const rx = W * (0.18 + rand() * 0.28);
    const ry = H * (0.04 + rand() * 0.09);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    cg.addColorStop(0, hexToRgba(i % 2 === 0 ? lightCol : '#ffffff', 0.09 + rand() * 0.08));
    cg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = cg;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  // 4. Volumetric light rays (dawn, storm-light, sanctuary-arch, still-waters, mountain-eagles)
  if (['golden-dawn', 'storm-light', 'sanctuary-arch', 'still-waters', 'mountain-eagles', 'olive-peace'].includes(analysis.mood)) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let r = 0; r < 6; r++) {
      const spread = (r - 2.5) * 0.16 + (rand() - 0.5) * 0.04;
      const rayW = W * (0.05 + rand() * 0.06);
      ctx.beginPath();
      ctx.moveTo(sunX - rayW * 0.25, sunY - H * 0.2);
      ctx.lineTo(sunX + rayW * 0.25, sunY - H * 0.2);
      ctx.lineTo(sunX + Math.sin(spread) * H * 1.4 + rayW * 1.8, H * 1.1);
      ctx.lineTo(sunX + Math.sin(spread) * H * 1.4 - rayW * 1.8, H * 1.1);
      ctx.closePath();
      const rg = ctx.createLinearGradient(sunX, sunY, sunX, H);
      rg.addColorStop(0, hexToRgba(lightCol, 0.14));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Mood-specific foreground / mid-ground scenic composition
  const horizonY = H * 0.62;

  if (analysis.mood === 'starry-cosmos') {
    // Rich starfield + subtle Milky Way arc
    for (let i = 0; i < 240; i++) {
      const sx = rand() * W;
      const sy = rand() * H * 0.78;
      const sr = 0.7 + rand() * 2.1;
      ctx.fillStyle = hexToRgba(i % 5 === 0 ? lightCol : '#ffffff', 0.25 + rand() * 0.7);
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (analysis.mood === 'sanctuary-arch') {
    // Subtle monumental vaulted stone arches framing the outer edges
    ctx.save();
    ctx.strokeStyle = hexToRgba(lightCol, 0.2);
    ctx.lineWidth = Math.max(2, H * 0.004);
    for (let k = 0; k < 3; k++) {
      const inset = W * (0.14 + k * 0.06);
      const topY = H * (0.12 + k * 0.05);
      const archW = W - inset * 2;
      ctx.beginPath();
      ctx.moveTo(inset, H);
      ctx.lineTo(inset, topY + archW * 0.22);
      ctx.quadraticCurveTo(W / 2, topY - archW * 0.14, W - inset, topY + archW * 0.22);
      ctx.lineTo(W - inset, H);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (analysis.mood === 'sacred-fire') {
    // Rising luminous embers
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 95; i++) {
      const ex = rand() * W;
      const ey = H * (0.2 + rand() * 0.8);
      const er = 1.5 + rand() * 4.5;
      const eg = ctx.createRadialGradient(ex, ey, 0, ex, ey, er * 3);
      eg.addColorStop(0, hexToRgba('#ffd88a', 0.65));
      eg.addColorStop(0.5, hexToRgba('#ff7a29', 0.22));
      eg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = eg;
      ctx.fillRect(ex - er * 3, ey - er * 3, er * 6, er * 6);
    }
    ctx.restore();
  }

  // Layered distant mountains / hills / dunes
  if (['still-waters', 'mountain-eagles', 'golden-dawn', 'desert-streams', 'olive-peace', 'living-vine', 'lantern-path', 'starry-cosmos'].includes(analysis.mood)) {
    const layers = analysis.mood === 'mountain-eagles' ? 4 : 3;
    const jagged = analysis.mood === 'mountain-eagles' ? 1.5 : analysis.mood === 'desert-streams' ? 0.55 : 0.8;
    for (let L = 0; L < layers; L++) {
      const base = horizonY + (L - 1) * H * 0.08;
      const amp = H * (0.13 - L * 0.024) * jagged;
      ctx.beginPath();
      ctx.moveTo(0, H);
      const segs = 14;
      for (let i = 0; i <= segs; i++) {
        const px = (W / segs) * i;
        const wave = Math.sin(i * 0.9 + L * 2.1 + rand() * 0.6) * 0.6 + Math.cos(i * 1.7 + L) * 0.4;
        const py = base - Math.abs(wave) * amp;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(W, H);
      ctx.closePath();
      const lg = ctx.createLinearGradient(0, base - amp, 0, H);
      lg.addColorStop(0, hexToRgba(L === 0 ? skyMid : groundCol, 0.55 + L * 0.14));
      lg.addColorStop(1, hexToRgba('#05060b', 0.92));
      ctx.fillStyle = lg;
      ctx.fill();
    }
  }

  // Reflective water plane for water / sea / storm / still-waters moods
  if (['still-waters', 'ocean-horizon', 'storm-light', 'desert-streams'].includes(analysis.mood)) {
    const wy = H * 0.67;
    const wg = ctx.createLinearGradient(0, wy, 0, H);
    wg.addColorStop(0, hexToRgba(skyMid, 0.72));
    wg.addColorStop(0.4, hexToRgba(groundCol, 0.9));
    wg.addColorStop(1, '#04070d');
    ctx.fillStyle = wg;
    ctx.fillRect(0, wy, W, H - wy);

    // Shimmering water reflection bands beneath the light source
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 36; i++) {
      const frac = i / 36;
      const ry = wy + frac * (H - wy);
      const rw = W * (0.06 + frac * 0.24) * (0.5 + rand() * 0.7);
      const rx = sunX + (rand() - 0.5) * rw * 0.4;
      ctx.fillStyle = hexToRgba(lightCol, (1 - frac) * 0.24);
      ctx.fillRect(rx - rw / 2, ry, rw, Math.max(1.5, H * 0.0025));
    }
    ctx.restore();
  }

  // Soaring eagle silhouettes for mountain-eagles
  if (analysis.mood === 'mountain-eagles') {
    const drawBird = (bx: number, by: number, scale: number) => {
      ctx.save();
      ctx.translate(bx, by);
      ctx.scale(scale, scale);
      ctx.strokeStyle = hexToRgba('#0a0b12', 0.72);
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-26, 6);
      ctx.quadraticCurveTo(-12, -12, 0, 0);
      ctx.quadraticCurveTo(12, -12, 26, 6);
      ctx.stroke();
      ctx.restore();
    };
    drawBird(W * 0.78, H * 0.24, W / 1920 * 1.4);
    drawBird(W * 0.84, H * 0.30, W / 1920 * 0.9);
  }

  // Lantern warm glow on lower path for lantern-path
  if (analysis.mood === 'lantern-path') {
    const lx = W * 0.22;
    const ly = H * 0.74;
    const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, H * 0.38);
    lg.addColorStop(0, hexToRgba('#ffe39c', 0.75));
    lg.addColorStop(0.25, hexToRgba('#f6a63b', 0.32));
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, W, H);
  }

  // Atmospheric golden dust motes kept mostly on outer thirds
  ctx.save();
  for (let i = 0; i < 64; i++) {
    const side = i % 2 === 0 ? rand() * 0.3 : 0.7 + rand() * 0.3;
    const dx = W * side;
    const dy = H * (0.12 + rand() * 0.76);
    const dr = 1 + rand() * 3.2;
    ctx.fillStyle = hexToRgba(lightCol, 0.14 + rand() * 0.35);
    ctx.beginPath();
    ctx.arc(dx, dy, dr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Gentle classical reading vignette so center text always pops cleanly
  const vig = ctx.createRadialGradient(W / 2, H * 0.48, H * 0.12, W / 2, H * 0.5, Math.max(W, H) * 0.68);
  vig.addColorStop(0, 'rgba(6,5,12,0.18)');
  vig.addColorStop(0.65, 'rgba(6,5,12,0.28)');
  vig.addColorStop(1, 'rgba(4,3,8,0.62)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);

  return { dataUrl: canvas.toDataURL('image/png'), analysis };
}

/**
 * Generate a scripture artwork image via Plajah Cloud Image Gen (`/api/gen-cloud`).
 * Must only be invoked from an explicit user action (spends user's cloud credits).
 */
export async function generateScriptureImageCloud(opts: {
  prompt: string;
  engine?: 'spark-image' | 'pro-image' | 'ultra-image';
  aspect?: '16:9' | '9:16' | '1:1' | '4:3' | '3:4';
  signal?: AbortSignal;
}): Promise<{ ok: true; url: string; jobId: string } | { ok: false; error: string }> {
  const engine = opts.engine || 'spark-image';
  const aspect = opts.aspect || '16:9';
  const sub = await genCloud.submit({
    engine,
    prompt: opts.prompt,
    aspect,
    count: 1,
  });
  if (failed(sub)) {
    return { ok: false, error: sub.error || 'Could not start image generation.' };
  }
  const jobId = sub.job.id;
  const deadline = Date.now() + 90_000;
  let current = sub.job;

  while (current.status === 'queued' || current.status === 'running') {
    if (opts.signal?.aborted) return { ok: false, error: 'Image generation cancelled.' };
    if (Date.now() > deadline) return { ok: false, error: 'Image generation timed out.' };
    await new Promise((r) => setTimeout(r, 1800));
    const poll = await genCloud.job(jobId);
    if (failed(poll)) return { ok: false, error: poll.error || 'Failed checking job status.' };
    current = poll.job;
  }

  if (current.status === 'succeeded' && current.outputs?.[0]?.url) {
    return { ok: true, url: current.outputs[0].url, jobId };
  }
  return { ok: false, error: current.error || 'Image generation did not produce an image.' };
}

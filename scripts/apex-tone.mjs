// Tone + detail check for Apex look work: measures a frame the same way for a reference (north-star trailer frame, a reference
// scene render) and an Apex shot, then scores how close they are. Used by scripts/apex-northstar.mjs; also runs on its own:
//   node scripts/apex-tone.mjs ref.png apex.png [--crop x,y,w,h (fractions, both images)]
// Stats (on a 960x540 copy, sRGB luma Rec.709):
//   mean / median / p5 / p95 luma, luma std (contrast), dark clip (<2%) and bright clip (>98%) shares,
//   mean HSV saturation, warmth (mean R - mean B), detail = mean Sobel gradient of luma, edge share (gradient > 0.08),
//   fine detail = mean |luma - 3x3 box blur| (texture energy that survives TAA/filtering).
// toneScore: 100 minus weighted distances; detailScore: how close the Apex/reference detail ratios are to 1, either way (below 1 is
// missing detail; above 1 is aliasing, grain and shimmer that the trailer's TAA and motion blur resolve away).
// Rescore a shot folder against the references: node scripts/apex-tone.mjs --rescore <shotDir> (reads/writes report.json there)
import sharp from 'sharp';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export async function toneStats(file, crop) {
  let img = sharp(file).removeAlpha();
  if (crop) {
    const m = await sharp(file).metadata();
    img = img.extract({left: Math.round(crop[0] * m.width), top: Math.round(crop[1] * m.height), width: Math.round(crop[2] * m.width), height: Math.round(crop[3] * m.height)});
  }
  const W = 960, H = 540;
  const {data} = await img.resize(W, H, {fit: 'fill'}).raw().toBuffer({resolveWithObject: true});
  const n = W * H, L = new Float32Array(n);
  let sumL = 0, sumL2 = 0, sat = 0, r = 0, b = 0, dark = 0, bright = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const R = data[i * 3] / 255, G = data[i * 3 + 1] / 255, B = data[i * 3 + 2] / 255;
    const l = 0.2126 * R + 0.7152 * G + 0.0722 * B; L[i] = l;
    sumL += l; sumL2 += l * l; r += R; b += B;
    const mx = Math.max(R, G, B), mn = Math.min(R, G, B); sat += mx > 0 ? (mx - mn) / mx : 0;
    if (l < 0.02) dark++; if (l > 0.98) bright++;
    hist[Math.min(255, Math.round(l * 255))]++;
  }
  const pct = (p) => { let acc = 0; const t = p * n; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= t) return k / 255; } return 1; };
  let grad = 0, edges = 0, fine = 0;
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    const gx = (L[i - W + 1] + 2 * L[i + 1] + L[i + W + 1]) - (L[i - W - 1] + 2 * L[i - 1] + L[i + W - 1]);
    const gy = (L[i + W - 1] + 2 * L[i + W] + L[i + W + 1]) - (L[i - W - 1] + 2 * L[i - W] + L[i - W + 1]);
    const g = Math.hypot(gx, gy) / 4; grad += g; if (g > 0.08) edges++;
    let box = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) box += L[i + dy * W + dx];
    fine += Math.abs(L[i] - box / 9);
  }
  const inner = (W - 2) * (H - 2), mean = sumL / n;
  const f = (v, d = 3) => +v.toFixed(d);
  return {mean: f(mean), median: f(pct(0.5)), p5: f(pct(0.05)), p95: f(pct(0.95)), contrast: f(Math.sqrt(Math.max(0, sumL2 / n - mean * mean))),
    darkClip: f(dark / n), brightClip: f(bright / n), sat: f(sat / n), warmth: f((r - b) / n), detail: f(grad / inner, 4), edgeShare: f(edges / inner), fine: f(fine / inner, 4)};
}

// distance weights: a 0.10 miss in mean luma costs ~15 points, in saturation ~10, in contrast ~20, in warmth ~10
export function compare(ref, apex) {
  const d = (k) => Math.abs(ref[k] - apex[k]);
  const toneMiss = 150 * d('mean') + 60 * d('median') + 200 * d('contrast') + 100 * d('sat') + 100 * d('warmth') + 60 * d('p5') + 60 * d('p95') + 100 * Math.max(0, apex.darkClip - ref.darkClip - 0.02);
  const toneScore = Math.max(0, Math.round(100 - toneMiss));
  // closeness of the ratio either way: too little is missing detail, too much fine energy is aliasing / grain / shimmer (the trailer is
  // temporally resolved: TAA + motion blur), so a 2x fine-detail ratio scores like a 0.5x one
  const ratio = (k) => { if (ref[k] <= 1e-6) return 1; const r = apex[k] / ref[k]; return Math.min(r, 1 / r); };
  const detailScore = Math.round(100 * (0.4 * ratio('detail') + 0.3 * ratio('edgeShare') + 0.3 * ratio('fine')));
  return {toneScore, detailScore, deltas: {mean: f2(apex.mean - ref.mean), contrast: f2(apex.contrast - ref.contrast), sat: f2(apex.sat - ref.sat), warmth: f2(apex.warmth - ref.warmth), detail: f2(apex.detail / Math.max(1e-6, ref.detail)), fine: f2(apex.fine / Math.max(1e-6, ref.fine))}};
}
const f2 = (v) => +v.toFixed(3);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  if (a[0] === '--rescore') {
    const fs = await import('node:fs'), dir = path.resolve(a[1]), refDir = path.resolve(process.env.REF_DIR || 'docs/apex-elohim/north-star-ref');
    const rep = JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8'));
    for (const row of rep.report) {
      const refFile = path.join(refDir, row.ref + '.png'), shot = path.join(dir, row.id + '.png');
      if (!fs.existsSync(refFile) || !fs.existsSync(shot)) continue;
      const r = await toneStats(refFile), s = await toneStats(shot); Object.assign(row, {apex: s, refStats: r}, compare(r, s));
      console.log(row.id, row.ref, 'tone', row.toneScore, 'detail', row.detailScore, JSON.stringify(row.deltas));
    }
    fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(rep, null, 1));
    process.exit(0);
  }
  const ci = a.indexOf('--crop'); const crop = ci >= 0 ? a[ci + 1].split(',').map(Number) : undefined;
  const ref = await toneStats(a[0], crop), apex = await toneStats(a[1], crop);
  console.log(JSON.stringify({ref, apex, ...compare(ref, apex)}, null, 1));
}

// Pulse 8.3: render the breakdown (± a phrase) of a few songs headless and look for trouble.
//
// For each song: the identity (drums, comping, breakdown bed, keys), a WAV of the passage, and per
// stem and per 0.5 s window the level and a noise measure (spectral flatness 2–12 kHz). Flags:
//   RUNAWAY  a stem whose level climbs > 10 dB across the passage while turning noisy (flatness > 0.3)
//   NOISE    a stem that is noise-like (flatness > 0.45) for > 1.5 s at > -40 dBFS
// Then the same phrases with the FX events off (depthParts.fx = false): a big high-band drop means
// the noise came from a riser / throw / flanger, not an instrument.
//
// Needs the Pulse lab (npm run lab:pulse → http://127.0.0.1:3318).
// Usage: node scripts/pulse/probeIdentity.mjs <outDir> [style:seed ...]   (env PULSE_PROBE_TIER=studio)

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [outDir = 'D:/plajah-tmp/pulse-clips/identity', ...picks] = process.argv.slice(2);
const tier = process.env.PULSE_PROBE_TIER || 'studio';
const labUrl = process.env.PULSE_LAB_URL || 'http://127.0.0.1:3318';
const jobs = (picks.length ? picks : ['deep-house:7', 'trance:5', 'neo-soul:3', 'dubstep-wobble:3'])
  .map((p) => { const [style, seed] = p.split(':'); return { style, seed: Number(seed) }; });
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[page]', e.message));
page.on('console', (m) => { if (m.type() === 'warning' || m.type() === 'error') console.log('[console]', m.text().slice(0, 200)); });
await page.goto(`${labUrl}/services/pulse/index.ts`);

for (const { style, seed } of jobs) {
  const t0 = Date.now();
  const res = await page.evaluate(async ({ style, seed, tier, want }) => {
    const tg = await import('/services/pulse/trackGenerator.ts');
    const pr = await import('/services/pulse/phraseRenderer.ts');
    const sm = await import('/services/pulse/samples.ts');
    const lib = await sm.loadSampleLibrary('/pulse-samples/v1/manifest.json', '/pulse-samples/v1');
    const plan = tg.makeStandalonePlan({ seed, styleId: style });
    const track = tg.generatePulseTrack(plan, { deviceSeed: 0x5eed1234, ephemeralSalt: 7 });
    // PULSE_PROBE_SECTION=build probes the last build (its riser into the drop) instead.
    const mid = (want && [...track.sections].reverse().find((s) => s.section === want || s.label.includes(want)))
      ?? track.sections.find((s) => s.isUnique) ?? track.sections.find((s) => s.section === 'breakdown') ?? track.sections[2];
    const startBar = Math.max(0, mid.startBar - 4);
    const endBar = Math.min(track.bars, mid.startBar + mid.bars + 4);
    const k0 = Math.floor((startBar * 4) / pr.PHRASE_BEATS);
    const k1 = Math.ceil((endBar * 4) / pr.PHRASE_BEATS);
    const sr = 44100;
    const spb = 60 / track.bpm;
    const phraseFrames = Math.round(pr.PHRASE_BEATS * spb * sr);
    const total = phraseFrames * (k1 - k0) + Math.round(1.8 * sr);

    // Spectral flatness 2–12 kHz of a mono window (radix-2 FFT, 2048).
    const N = 2048;
    const fft = (re, im) => {
      for (let i = 1, j = 0; i < N; i++) { let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
      for (let len = 2; len <= N; len <<= 1) {
        const a = -2 * Math.PI / len;
        for (let i = 0; i < N; i += len) for (let k = 0; k < len / 2; k++) {
          const c = Math.cos(a * k), s = Math.sin(a * k);
          const xr = re[i + k + len / 2] * c - im[i + k + len / 2] * s, xi = re[i + k + len / 2] * s + im[i + k + len / 2] * c;
          re[i + k + len / 2] = re[i + k] - xr; im[i + k + len / 2] = im[i + k] - xi; re[i + k] += xr; im[i + k] += xi;
        }
      }
    };
    const analyse = (L, R, len) => {
      const win = Math.round(0.5 * sr);
      const out = [];
      for (let p = 0; p + N < len; p += win) {
        let ss = 0;
        for (let i = 0; i < win && p + i < len; i++) { const m = 0.5 * (L[p + i] + R[p + i]); ss += m * m; }
        const rms = Math.sqrt(ss / win);
        const re = new Float64Array(N), im = new Float64Array(N);
        for (let i = 0; i < N; i++) re[i] = 0.5 * (L[p + i] + R[p + i]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
        fft(re, im);
        const lo = Math.floor(2000 / (sr / N)), hi = Math.floor(12000 / (sr / N));
        let lg = 0, ar = 0, hf = 0;
        for (let b = lo; b < hi; b++) { const pw = re[b] * re[b] + im[b] * im[b] + 1e-20; lg += Math.log(pw); ar += pw; hf += pw; }
        const n = hi - lo;
        out.push({ db: 20 * Math.log10(rms + 1e-9), flat: Math.exp(lg / n) / (ar / n), hfDb: 10 * Math.log10(hf / n + 1e-20) });
      }
      return out;
    };

    const renderAll = async (opts) => {
      const L = new Float32Array(total), R = new Float32Array(total);
      const stems = {};
      const engines = new Set();
      for (let k = k0; k < k1; k++) {
        const off = (k - k0) * phraseFrames;
        const { buffer, stats } = await pr.renderPulsePhrase(track, k, {
          tier, ...opts,
          onStem: (seat, buf) => {
            const key = `${seat}:${track.seats[seat].engine}`;
            if (!stems[key]) stems[key] = { L: new Float32Array(total), R: new Float32Array(total) };
            const l = buf.getChannelData(0), r = buf.getChannelData(buf.numberOfChannels > 1 ? 1 : 0);
            for (let i = 0; i < buf.length && off + i < total; i++) { stems[key].L[off + i] += l[i]; stems[key].R[off + i] += r[i]; }
          },
        });
        for (const e of stats.enginesUsed) engines.add(e);
        const l = buffer.getChannelData(0), r = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
        for (let i = 0; i < buffer.length && off + i < total; i++) { L[off + i] += l[i]; R[off + i] += r[i]; }
      }
      return { L, R, stems, engines: [...engines] };
    };

    const full = await renderAll({});
    const dry = await renderAll({ depthParts: { fx: false } });
    const flags = [];
    const stemReport = {};
    for (const [key, s] of Object.entries(full.stems)) {
      const a = analyse(s.L, s.R, total);
      stemReport[key] = a.map((w) => `${w.db.toFixed(0)}/${w.flat.toFixed(2)}`).join(' ');
      const live = a.filter((w) => w.db > -60);
      if (live.length < 4) continue;
      const q = Math.max(1, Math.floor(live.length / 4));
      const first = live.slice(0, q).reduce((x, w) => x + w.db, 0) / q;
      const last = live.slice(-q).reduce((x, w) => x + w.db, 0) / q;
      const lastFlat = live.slice(-q).reduce((x, w) => x + w.flat, 0) / q;
      if (last - first > 10 && lastFlat > 0.3) flags.push(`RUNAWAY ${key}: ${first.toFixed(0)} → ${last.toFixed(0)} dB, flatness ${lastFlat.toFixed(2)}`);
      let run = 0, worst = 0;
      for (const w of a) { run = w.flat > 0.45 && w.db > -40 ? run + 0.5 : 0; worst = Math.max(worst, run); }
      if (worst > 1.5) flags.push(`NOISE ${key}: ${worst.toFixed(1)} s noise-like`);
    }
    const mixA = analyse(full.L, full.R, total), mixD = analyse(dry.L, dry.R, total);
    const fxHf = mixA.map((w, i) => w.hfDb - (mixD[i]?.hfDb ?? w.hfDb));
    const fxWorst = Math.max(...fxHf);
    if (fxWorst > 8) flags.push(`FX adds ${fxWorst.toFixed(1)} dB of 2–12 kHz at ${(fxHf.indexOf(fxWorst) * 0.5).toFixed(1)} s (events: ${track.fx.filter((e) => e.beat >= startBar * 4 && e.beat < endBar * 4).map((e) => `${e.kind}@${((e.beat - k0 * pr.PHRASE_BEATS) * spb).toFixed(1)}s`).join(', ')})`);

    // WAV of the full mix.
    const bytes = new Uint8Array(44 + total * 4);
    const dv = new DataView(bytes.buffer);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
    w(0, 'RIFF'); dv.setUint32(4, 36 + total * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
    dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
    w(36, 'data'); dv.setUint32(40, total * 4, true);
    for (let i = 0; i < total; i++) {
      dv.setInt16(44 + i * 4, Math.max(-1, Math.min(1, full.L[i])) * 32767, true);
      dv.setInt16(46 + i * 4, Math.max(-1, Math.min(1, full.R[i])) * 32767, true);
    }
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return {
      b64: btoa(bin),
      info: {
        title: track.title, key: track.keyName, artist: track.artist ? `${track.artist.name} — ${track.artist.approach}` : null,
        form: track.sections.map((s) => `${s.label} ${s.bars}`).join(' · '), bpm: Math.round(track.bpm),
        identity: [...(track.identity?.summary ?? []), ...(track.identity?.cast?.lines ?? [])], bed: track.identity?.bed, arcs: track.identity?.arcs,
        moment: track.uniqueMoment ? `${track.uniqueMoment.form} · ${track.seats.unique.credit}` : null,
        passage: track.sections.filter((s) => s.startBar + s.bars > startBar && s.startBar < endBar).map((s) => s.label).join(' → '),
        engines: full.engines, flags, stems: stemReport, lib: lib?.entries.length ?? 0,
        samples: (track.samples ?? []).filter((e) => e.beat >= startBar * 4 - 32 && e.beat < endBar * 4).map((e) => `${e.id}@bar${(e.beat / 4).toFixed(1)}${e.stutter ? '(stutter)' : ''} ×${e.rate.toFixed(2)}`),
      },
    };
  }, { style, seed, tier, want: process.env.PULSE_PROBE_SECTION ?? null });
  const name = `${style}-seed${seed}.wav`;
  writeFileSync(join(outDir, name), Buffer.from(res.b64, 'base64'));
  const i = res.info;
  console.log(`\n${name}  ${((Date.now() - t0) / 1000).toFixed(0)}s  ${i.title} · ${i.key} · ${i.bpm} BPM  [${i.passage}]`);
  if (i.artist) console.log(`  artist: ${i.artist}\n  form: ${i.form}`);
  console.log(`  ${(i.identity ?? []).join(' | ')}`);
  if (i.moment) console.log(`  only yours: ${i.moment}`);
  console.log(`  arcs: ${JSON.stringify(i.arcs)}`);
  console.log(`  engines: ${i.engines.join(', ')}`);
  console.log(`  samples (${i.lib} in library): ${i.samples.join(', ') || 'none'}`);
  for (const f of i.flags) console.log(`  !! ${f}`);
  if (process.env.PULSE_PROBE_STEMS) for (const [k, v] of Object.entries(i.stems)) console.log(`   ${k}: ${v}`);
}
await browser.close();

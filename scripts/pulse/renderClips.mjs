// Pulse 8.3: render before/after listening clips headless (docs/pulse/pulse-composition-plan.md §5).
//
// Needs the Pulse lab dev server (npm run lab:pulse -> http://127.0.0.1:3318). Opens it in headless
// Chromium, composes the same seed with the legacy and the written composer, prints the last 4 bars
// of build 2 plus the first 12 bars of drop 2 on the real Chora render path, and writes WAVs.
// Nothing is played out loud.
//
// Usage: node scripts/pulse/renderClips.mjs <outDir> [tier=studio] [style:seed ...]
//   PULSE_CLIP_FROM='build 1'  start at this section label (default: 4 bars before drop 2)
//   PULSE_CLIP_BARS=32         clip length in bars (default 16)
//   PULSE_CLIP_AB=depth        A/B the render path instead of the composer: both clips use the
//                              written composer; A = Phase 2 instrument depth ('basic'), B = 'full'
//   PULSE_CLIP_AB=mix          A = Phase 3 render (mix 'legacy'), B = Phase 4 mix ('modern')
//   PULSE_CLIP_AB=fx           A = modern mix on Web Audio nodes, B = the same mix on the Rust Pressing
//   PULSE_CLIP_AB=council      A = no council, B = Producer Council + Composer Council (the default)
//   PULSE_CLIP_AB=dares        A = council with no dares, B = the same song with its dares
//   PULSE_LAB_URL              lab origin (default http://127.0.0.1:3318)

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [outDir = 'pulse-clips', tier = 'studio', ...picks] = process.argv.slice(2);
const clipFrom = process.env.PULSE_CLIP_FROM || '';
const clipBars = Number(process.env.PULSE_CLIP_BARS || 16);
const abDepth = process.env.PULSE_CLIP_AB === 'depth';
const abMix = process.env.PULSE_CLIP_AB === 'mix';
const abFx = process.env.PULSE_CLIP_AB === 'fx';
const abCouncil = process.env.PULSE_CLIP_AB === 'council';
const abDares = process.env.PULSE_CLIP_AB === 'dares';
const labUrl = process.env.PULSE_LAB_URL || 'http://127.0.0.1:3318';
const jobs = (picks.length ? picks : ['deep-house:7', 'melodic-techno:11', 'trance:5', 'dubstep-wobble:3'])
  .map((p) => { const [style, seed] = p.split(':'); return { style, seed: Number(seed) }; });
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('[page]', e.message));
// A same-origin document that does NOT start the lab itself.
await page.goto(`${labUrl}/services/pulse/index.ts`);

for (const { style, seed } of jobs) {
  for (const variant of ['A', 'B']) {
    const composer = abDepth || abMix || abFx || abCouncil || abDares || variant === 'B' ? 'written' : 'legacy';
    const council = abCouncil && variant === 'A' ? 'off' : 'full';
    const dares = !(abDares && variant === 'A');
    const fxEngine = abFx && variant === 'A' ? 'webaudio' : 'rust';
    const depth = abDepth && variant === 'A' ? 'basic' : 'full';
    const mix = abMix && variant === 'A' ? 'legacy' : 'modern';
    const t0 = Date.now();
    const res = await page.evaluate(async ({ style, seed, composer, council, dares, depth, mix, fxEngine, tier, clipFrom, clipBars }) => {
      const tg = await import('/services/pulse/trackGenerator.ts');
      const pr = await import('/services/pulse/phraseRenderer.ts');
      const plan = tg.makeStandalonePlan({ seed, styleId: style });
      const track = tg.generatePulseTrack(plan, { composer, council, dares });
      const drops = track.sections.filter((s) => s.section === 'drop');
      const drop2 = drops[1] ?? drops[0];
      const named = clipFrom ? track.sections.find((s) => s.label === clipFrom) : undefined;
      const startBar = named ? named.startBar : Math.max(0, drop2.startBar - 4);
      const barsWanted = Math.min(clipBars, track.bars - startBar);
      const k0 = Math.floor((startBar * 4) / pr.PHRASE_BEATS);
      const k1 = Math.ceil(((startBar + barsWanted) * 4) / pr.PHRASE_BEATS);
      const spb = 60 / track.bpm;
      const sr = 44100;
      const phraseFrames = Math.round(pr.PHRASE_BEATS * spb * sr);
      const total = phraseFrames * (k1 - k0) + Math.round(1.8 * sr);
      const L = new Float32Array(total), R = new Float32Array(total);
      const stats = [];
      for (let k = k0; k < k1; k++) {
        const { buffer, stats: st } = await pr.renderPulsePhrase(track, k, { tier, instrumentDepth: depth, mix, fxEngine });
        stats.push({ peakDb: st.peakDb, rmsDb: st.rmsDb, engines: st.enginesUsed });
        const off = (k - k0) * phraseFrames;
        const l = buffer.getChannelData(0), r = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
        for (let i = 0; i < buffer.length && off + i < total; i++) { L[off + i] += l[i]; R[off + i] += r[i]; }
      }
      // Fade the last 1.5 s so the clip ends cleanly.
      const fade = Math.round(1.5 * sr);
      for (let i = 0; i < fade; i++) { const g = 1 - i / fade; L[total - fade + i] *= g; R[total - fade + i] *= g; }
      // 16-bit PCM WAV
      const bytes = new Uint8Array(44 + total * 4);
      const dv = new DataView(bytes.buffer);
      const w = (o, s) => { for (let i = 0; i < s.length; i++) bytes[o + i] = s.charCodeAt(i); };
      w(0, 'RIFF'); dv.setUint32(4, 36 + total * 4, true); w(8, 'WAVE'); w(12, 'fmt ');
      dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
      dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
      w(36, 'data'); dv.setUint32(40, total * 4, true);
      for (let i = 0; i < total; i++) {
        dv.setInt16(44 + i * 4, Math.max(-1, Math.min(1, L[i])) * 32767, true);
        dv.setInt16(46 + i * 4, Math.max(-1, Math.min(1, R[i])) * 32767, true);
      }
      let bin = '';
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return {
        b64: btoa(bin),
        info: {
          title: track.title, style: track.style.name, bpm: track.bpm, key: track.keyName,
          progression: track.progression.romanDisplay, hook: track.hookReport, stats,
          edge: track.character?.edge, council: track.council?.lead ? { lead: track.council.lead.name, changes: track.council.changes.map((c) => `${c.what} (${c.by.join(', ')})`) } : null,
          sections: track.sections.filter((s) => s.startBar + s.bars > startBar && s.startBar < startBar + barsWanted).map((s) => s.label).join(' → '),
        },
      };
    }, { style, seed, composer, council, dares, depth, mix, fxEngine, tier, clipFrom, clipBars });
    const tag = clipFrom ? `-${clipFrom.replace(/\s+/g, '')}x${clipBars}` : '';
    const name = `${style}-seed${seed}${tag}-${variant === 'A' ? 'A-before' : 'B-after'}.wav`;
    writeFileSync(join(outDir, name), Buffer.from(res.b64, 'base64'));
    console.log(`${name}  ${((Date.now() - t0) / 1000).toFixed(1)}s  ${res.info.title} · ${res.info.key} · ${Math.round(res.info.bpm)} BPM · ${res.info.progression}` +
      (res.info.hook ? ` · hook ${res.info.hook.family}/${res.info.hook.form} clashes ${res.info.hook.clashes}` : '') +
      `  [${res.info.sections}]  engines ${[...new Set(res.info.stats.flatMap((s) => s.engines))].join(',')}  peak ${Math.max(...res.info.stats.map((s) => s.peakDb)).toFixed(1)} dBFS`);
    if (res.info.council) console.log(`   edge ${res.info.edge} · council led by ${res.info.council.lead}:` + res.info.council.changes.map((c) => `\n     - ${c}`).join(''));
  }
}
await browser.close();

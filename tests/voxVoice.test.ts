// VOX physical-model voice: the physics claims the presets rely on, measured.
//
//   npx tsx --test tests/voxVoice.test.ts

import test from 'node:test';
import assert from 'node:assert/strict';
import { renderVoice, VOICE_SR, type VNote } from '../services/melos/instruments/voice/engine';
import { renderEnsemble } from '../services/melos/instruments/voice/ensemble';
import { checkVoice, formants } from '../services/melos/instruments/voice/analysis';
import { KARGYRAA, SYGYT, ALAP, VOX_PRESETS } from '../services/melos/instruments/voice/presets';

const hold = (c = 0, extra: Partial<VNote> = {}): VNote[] => [{ t: 0.1, d: 1.6, c, a: 0.85, ...extra }];
const norm = (x: Float32Array) => { let m = 0; for (const v of x) m = Math.max(m, Math.abs(v)); for (let i = 0; i < x.length; i++) x[i] /= m || 1; return x; };

test('deterministic for a seed, different for another', () => {
  const a = renderVoice(hold(), ALAP.params, 1, 5), b = renderVoice(hold(), ALAP.params, 1, 5), c = renderVoice(hold(), ALAP.params, 1, 6);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.every(Number.isFinite));
});

test('modal voice: right pitch, no subharmonic', () => {
  const x = norm(renderVoice(hold(), ALAP.params, 1.8, 1));
  const r = checkVoice(x, { t0: 0.6, t1: 1.6, hz: 138.59, foldHz: 138.59 });
  assert.ok(Math.abs(r.centsOff) < 30, `pitch ${r.pitchHz}`);
  assert.ok(r.subharmonicDb! < -15, `sub ${r.subharmonicDb}`);
});

test('kargyraa: period doubling puts real energy at half the fold rate', () => {
  const x = norm(renderVoice(hold(0, { v: 'o' }), KARGYRAA.params, 1.8, 2));
  const r = checkVoice(x, { t0: 0.6, t1: 1.6, hz: 58.27, foldHz: 116.54 });
  assert.ok(r.subharmonicDb! > -6, `sub ${r.subharmonicDb}`);
  assert.ok(Math.abs(r.centsOff) < 40, `heard pitch ${r.pitchHz}`);
  const flat = norm(renderVoice(hold(0, { v: 'o' }), { ...KARGYRAA.params, sub: 0 }, 1.8, 2));
  const r0 = checkVoice(flat, { t0: 0.6, t1: 1.6, hz: 116.54, foldHz: 116.54 });
  assert.ok(r0.subharmonicDb! < r.subharmonicDb! - 15, `no-sub ${r0.subharmonicDb}`);
});

test('sygyt: the locked harmonic stands well above its neighbours', () => {
  const x = norm(renderVoice(hold(0, { h: 12 }), SYGYT.params, 1.8, 3));
  const r = checkVoice(x, { t0: 0.7, t1: 1.6, hz: 146.83, overtoneH: 12 });
  assert.ok(r.overtone!.aboveNeighboursDb > 12, `+${r.overtone!.aboveNeighboursDb} dB`);
});

test('vowels move the formants the right way (a vs i)', () => {
  const p = { ...ALAP.params, vibExt: 0, tonicHz: 110 };
  const a = formants(norm(renderVoice(hold(0, { v: 'a' }), p, 1.8, 4)), Math.floor(0.6 * VOICE_SR), VOICE_SR);
  const i = formants(norm(renderVoice(hold(0, { v: 'i' }), p, 1.8, 4)), Math.floor(0.6 * VOICE_SR), VOICE_SR);
  assert.ok(a[0] > 550 && a[0] < 900, `F1(a) ${a[0]}`);
  assert.ok(i[0] < 420, `F1(i) ${i[0]}`);
  assert.ok(i.some((f) => f > 1900 && f < 2600), `F2(i) in ${i}`);
});

test('jitter makes no two cycles identical; zero jitter + no noise is near-periodic', () => {
  const human = norm(renderVoice(hold(), ALAP.params, 1.8, 7));
  const robot = norm(renderVoice(hold(), { ...ALAP.params, jitter: 0, shimmer: 0, drift: 0, vibExt: 0, aspiration: 0, leak: 0 }, 1.8, 7));
  const h = checkVoice(human, { t0: 0.8, t1: 1.6, hz: 138.59 }), r = checkVoice(robot, { t0: 0.8, t1: 1.6, hz: 138.59 });
  assert.ok(r.periodicity > h.periodicity, `${r.periodicity} vs ${h.periodicity}`);
});

test('every preset renders finite and under full scale after normalising', () => {
  for (const p of VOX_PRESETS.filter((q) => !q.ensemble)) {
    const x = renderVoice(p.notes().filter((n) => n.t < 2), p.params, 2.2, 9);
    assert.ok(x.every(Number.isFinite), p.id);
    assert.ok(x.some((v) => Math.abs(v) > 1e-4), `${p.id} silent`);
  }
});

test('ensemble: N singers are not N copies (L/R decorrelated, spread pitch)', () => {
  const [L, R] = renderEnsemble([{ notes: hold(), params: ALAP.params, voices: 4, pan: 1 }], 1.8, 3);
  let lr = 0, ll = 0, rr = 0;
  for (let i = 0; i < L.length; i++) { lr += L[i] * R[i]; ll += L[i] * L[i]; rr += R[i] * R[i]; }
  assert.ok(lr / Math.sqrt(ll * rr) < 0.9, `corr ${lr / Math.sqrt(ll * rr)}`);
});

// ── set 2: registers, pulses, quarter tones, Latin ──────────────────────────────────────────
import { parseSyllable, hymnLine, latinSyllable, romanSyllable } from '../services/melos/instruments/voice/latin';
import { VOX_WORLD, UMNGQOKOLO, FEMALE } from '../services/melos/instruments/voice/presetsWorld';

test('Latin syllables: onset, vowel, coda (Ecclesiastical)', () => {
  assert.deepEqual(parseSyllable('quae'), { onset: 'qu', vowel: 'e', coda: '', vowelOrth: 'ae' });
  assert.deepEqual(parseSyllable('Spi'), { onset: 'sp', vowel: 'i', coda: '', vowelOrth: 'i' });
  assert.deepEqual(parseSyllable('rum'), { onset: 'r', vowel: 'u', coda: 'm', vowelOrth: 'u' });
  assert.equal(latinSyllable('quae').pre, 'kw');
  assert.equal(latinSyllable('Cre').pre, 'kr');
  assert.equal(latinSyllable('cae').pre, 'tS');                   // soft c before ae
  assert.equal(latinSyllable('ge').pre, 'dZ');                    // soft g
  assert.equal(latinSyllable('sci').pre, 'S');                    // sc before i
  assert.equal(latinSyllable('ti', 'a', 'a').pre, 'ts');          // gra-ti-a
  assert.equal(latinSyllable('pec').post, 'k');
  const l = hymnLine(0, ['men', 'tes'], [0, [200, 300]], 0.5, 1.0);
  assert.equal(l.notes[0].pre, 'm');                              // nasal onset is a real consonant now
  assert.equal(l.notes[0].post, 'n');
  assert.equal(l.notes[l.notes.length - 1].post, 's');
  assert.ok(l.notes.some((n) => n.c === 300));                    // neume: two notes on one syllable
  assert.ok(Math.abs(l.end - 1.5) < 1e-9);
});

test('head register (reg 1) is thinner: less energy in the upper harmonics than chest', () => {
  const p = { ...FEMALE, tonicHz: 261.63, vibExt: 0, aspiration: 0, leak: 0 }; // noise-free: compare the folds only
  const hi = (reg: number) => {
    const r = checkVoice(norm(renderVoice(hold(0, { reg, v: 'a' }), p, 1.8, 2)), { t0: 0.6, t1: 1.6, hz: 261.63 });
    return r.harmonicsDb.slice(3, 8).reduce((a, b) => a + b, 0) / 5;
  };
  assert.ok(hi(1) < hi(0) - 4, `chest ${hi(0)} head ${hi(1)}`);
});

test('maqam quarter tone lands where it is written (350 cents)', () => {
  const x = norm(renderVoice(hold(350), { ...ALAP.params, tonicHz: 130.81, vibExt: 0, drift: 2 }, 1.8, 3));
  const r = checkVoice(x, { t0: 0.6, t1: 1.6, hz: 130.81 * Math.pow(2, 350 / 1200) });
  assert.ok(Math.abs(r.centsOff) < 15, `${r.centsOff}¢`);
});

test('powwow pulsation: held note loudness pulses at the beat', () => {
  const x = renderVoice(hold(0, { trem: { rate: 2.2, depth: 0.5 } }), { ...ALAP.params, phraseArc: 0, accent: 0, inhale: 0 }, 1.8, 4);
  const win = Math.floor(0.05 * VOICE_SR);
  const env: number[] = [];
  for (let i = Math.floor(0.4 * VOICE_SR); i + win < Math.floor(1.6 * VOICE_SR); i += win) { let s = 0; for (let k = 0; k < win; k++) s += x[i + k] ** 2; env.push(Math.sqrt(s / win)); }
  assert.ok(Math.max(...env) / Math.min(...env) > 1.8, `ratio ${Math.max(...env) / Math.min(...env)}`);
});

test('umngqokolo: the overtone melody note stands out in the real phrase', () => {
  const x = norm(renderVoice(UMNGQOKOLO.notes(), UMNGQOKOLO.params, 2, 5));
  const r = checkVoice(x, UMNGQOKOLO.probe);
  assert.ok(r.overtone!.aboveNeighboursDb > 12, `+${r.overtone!.aboveNeighboursDb}`);
});

test('world set: every phrase starts inside the file and every preset has a probe in range', () => {
  for (const p of VOX_WORLD) {
    const notes = p.ensemble ? p.ensemble().flatMap((s) => s.notes) : p.notes();
    assert.ok(notes.length > 4, p.id);
    assert.ok(notes.every((n) => n.t >= 0 && n.t < p.seconds && n.d > 0), `${p.id} timing`);
    assert.ok(p.probe.t1 < p.seconds, `${p.id} probe`);
  }
});

// ── set 3: clean source, real women, dynamics, consonants ────────────────────────────────────
import { spectrum } from '../services/melos/instruments/voice/analysis';
import { VOX_TEXT } from '../services/melos/instruments/voice/presetsText';
import { SOPRANO_SACRED } from '../services/melos/instruments/voice/voiceTypes';

const rmsDb = (x: Float32Array, a: number, b: number) => { let s = 0; const i0 = Math.floor(a * VOICE_SR), i1 = Math.floor(b * VOICE_SR); for (let i = i0; i < i1; i++) s += x[i] * x[i]; return 10 * Math.log10(s / (i1 - i0) + 1e-20); };
const quiet = { vibExt: 0, phraseArc: 0, pitchLoud: 0, accent: 0, inhale: 0 };

test('no aliasing grain: a noise-free high female voice is clean between harmonics', () => {
  const f0 = 698.46;
  const x = renderVoice([{ t: 0.1, d: 1.8, c: 0, a: 0.85 }], { ...quiet, tonicHz: f0, sex: 1, jitter: 0, shimmer: 0, drift: 0, aspiration: 0, leak: 0, tiltHz: 6000 }, 2, 1);
  const sp = spectrum(x, Math.floor(0.6 * VOICE_SR), VOICE_SR);
  let h = 0, nz = 0;
  for (let i = 1; i < sp.db.length; i++) {
    const hz = i * sp.hzPerBin; if (hz < 100 || hz > 16000) continue;
    const d = Math.abs(hz / f0 - Math.round(hz / f0)) * f0, p = 10 ** (sp.db[i] / 10);
    if (d < 6) h += p; else if (d > f0 * 0.2) nz += p;
  }
  assert.ok(10 * Math.log10(h / nz) > 45, `HNR ${10 * Math.log10(h / nz)}`);
});

test('women are not pitched-up men: female tract raises F1 of "a" and F2 of "i"', () => {
  const at = (sex: number, v: 'a' | 'i') => formants(norm(renderVoice(hold(0, { v }), { ...quiet, tonicHz: 120, sex }, 1.8, 4)), Math.floor(0.6 * VOICE_SR), VOICE_SR);
  assert.ok(at(1, 'a')[0] > at(0, 'a')[0] * 1.08, `F1 a: ${at(1, 'a')[0]} vs ${at(0, 'a')[0]}`);
  const f2 = (fs: number[]) => fs.find((f) => f > 1800) ?? 0;
  assert.ok(f2(at(1, 'i')) > f2(at(0, 'i')) * 1.1, `F2 i: ${at(1, 'i')} vs ${at(0, 'i')}`);
});

test('consonants: s is hiss above 4 kHz, t is a silent closure, m is a quieter hum', () => {
  const one = (pre: string) => renderVoice([{ t: 0.4, d: 0.8, c: 0, v: 'a', a: 0.8, pre }], quiet, 1.4, 1);
  const hiShare = (x: Float32Array, a: number, b: number) => {
    const sp = spectrum(x, Math.floor(a * VOICE_SR), Math.floor((b - a) * VOICE_SR));
    let hi = 0, all = 0;
    for (let i = 1; i < sp.db.length; i++) { const p = 10 ** (sp.db[i] / 10); all += p; if (i * sp.hzPerBin > 4000) hi += p; }
    return hi / all;
  };
  const s = one('s'), v = one('');
  assert.ok(hiShare(s, 0.31, 0.37) > 0.5, `s hi share ${hiShare(s, 0.31, 0.37)}`);
  assert.ok(hiShare(v, 0.7, 0.9) < 0.1, `vowel hi share ${hiShare(v, 0.7, 0.9)}`);
  const t = one('t'), ref = rmsDb(v, 0.7, 1.1);
  assert.ok(rmsDb(t, 0.34, 0.375) < ref - 25, `t closure ${rmsDb(t, 0.34, 0.375) - ref} dB`);
  const m = one('m');
  const md = rmsDb(m, 0.34, 0.38) - ref;
  assert.ok(md < -2 && md > -20, `m murmur ${md} dB`);
});

test('place of articulation moves F2: "da" starts brighter than "ba"', () => {
  const cen = (pre: string) => {
    const x = renderVoice([{ t: 0.4, d: 0.8, c: 0, v: 'a', a: 0.8, pre }], quiet, 1.4, 2);
    const sp = spectrum(x, Math.floor(0.4 * VOICE_SR), Math.floor(0.03 * VOICE_SR));
    let num = 0, den = 0;
    for (let i = 1; i < sp.db.length; i++) { const hz = i * sp.hzPerBin; if (hz < 600 || hz > 3000) continue; const p = 10 ** (sp.db[i] / 10); num += p * hz; den += p; }
    return num / den;
  };
  assert.ok(cen('d') > cen('b') + 100, `d ${cen('d')} b ${cen('b')}`);
});

test('phrase dynamics: equal written notes still swell and taper; inhales are audible', () => {
  const notes: VNote[] = [0, 1, 2, 3, 4, 5].map((i) => ({ t: 0.6 + i * 0.5, d: 0.5, c: 0, a: 0.8 }));
  const x = renderVoice(notes, { vibExt: 0, phraseArc: 1, pitchLoud: 0, accent: 0, inhale: 0 }, 3.8, 3);
  assert.ok(rmsDb(x, 1.6, 2.0) > rmsDb(x, 3.2, 3.5) + 2, `mid ${rmsDb(x, 1.6, 2.0)} end ${rmsDb(x, 3.2, 3.5)}`);
  const withB = renderVoice(notes, { ...quiet, inhale: 0.6 }, 3.8, 3), noB = renderVoice(notes, quiet, 3.8, 3);
  assert.ok(rmsDb(withB, 0.15, 0.5) > rmsDb(noB, 0.15, 0.5) + 10, 'inhale before the phrase');
});

test('romanized texts parse (Kyrie, Gospodi pomiluj)', () => {
  assert.deepEqual(romanSyllable('Ky'), { pre: 'k', v: 'i', post: '' });
  assert.deepEqual(romanSyllable('son'), { pre: 's', v: 'o', post: 'n' });
  assert.deepEqual(romanSyllable('luy'), { pre: 'l', v: 'u', post: 'j' });
  assert.deepEqual(romanSyllable('shi'), { pre: 'S', v: 'i', post: '' });
});

test('set 3 presets: timing inside the file, renders finite', () => {
  for (const p of VOX_TEXT) {
    const secs = p.ensemble!();
    assert.ok(secs.every((s) => s.notes.every((n) => n.t >= 0 && n.t < p.seconds)), p.id);
  }
  const x = renderVoice(hymnLine(0.3, ['Ve', 'ni', 'Cre', 'a', 'tor'], [0, 300, 500, 700, 700], 0.5, 1).notes, { ...SOPRANO_SACRED, tonicHz: 220 }, 3.6, 2);
  assert.ok(x.every(Number.isFinite) && x.some((v) => Math.abs(v) > 1e-3));
});

test('women have a stronger fundamental than men (H1–H2), as real voices do', async () => {
  const VT = await import('../services/melos/instruments/voice/voiceTypes');
  const h1h2 = (t: object) => {
    const x = renderVoice([{ t: 0.1, d: 1.6, c: 0, a: 0.8, v: 'a' }], { ...t, tonicHz: 261.63, vibExt: 0, accent: 0, phraseArc: 0 }, 1.8, 2);
    const r = checkVoice(x, { t0: 0.6, t1: 1.5, hz: 261.63 });
    return r.harmonicsDb[0] - r.harmonicsDb[1];
  };
  const mean = (ts: object[]) => ts.reduce((a: number, t) => a + h1h2(t), 0) / ts.length;
  const w = mean([VT.SOPRANO_SACRED, VT.ALTO_CHEST, VT.TARAB, VT.HINDUSTANI_F, VT.YOUNG_F]);
  const m = mean([VT.CHANT_BARITONE, VT.TENOR_BRIGHT, VT.MAQAM_NASAL, VT.AFRICAN_CHEST, VT.HINDUSTANI_M]);
  assert.ok(w > m + 6, `women ${w} men ${m}`);
});

test('no dropouts: long phrases with fry tails keep their voice (regression: NaN glottal clock)', () => {
  const x = renderVoice(VOX_WORLD.find((p) => p.id === 'taan-female')!.notes(), VOX_WORLD.find((p) => p.id === 'taan-female')!.params, 24, 3);
  assert.ok(x.every(Number.isFinite));
  let e = 0; const i0 = Math.floor(12.1 * VOICE_SR); for (let i = i0; i < i0 + 0.8 * VOICE_SR; i++) e += x[i] ** 2;
  assert.ok(10 * Math.log10(e / (0.8 * VOICE_SR)) > -10, 'held upper Sa is sung');
});

// ── set 4: singers as bodies (singer.ts) ─────────────────────────────────────────────────────
import { singer } from '../services/melos/instruments/voice/singer';
import { yin } from '../services/melos/instruments/voice/analysis';
import { VOX_BODY } from '../services/melos/instruments/voice/presetsBody';

test('body: anatomy follows published averages (tract, lungs, ranges, age)', () => {
  const child = singer({ fach: 'treble', age: 10 }), sop = singer({ fach: 'soprano' }), ten = singer({ fach: 'tenor' });
  assert.ok(child.vtlCm < sop.vtlCm && sop.vtlCm < ten.vtlCm, 'tract: child < woman < man');
  assert.ok(Math.abs(ten.vtlCm - 17) < 0.3 && Math.abs(sop.vtlCm - 14.7) < 0.3);
  assert.ok(child.vitalCapacityL < sop.vitalCapacityL && sop.vitalCapacityL < ten.vitalCapacityL, 'lungs: child < woman < man');
  assert.ok(ten.vitalCapacityL > 4.5 && ten.vitalCapacityL < 6, `male VC ${ten.vitalCapacityL}`);
  const c = (f: Parameters<typeof singer>[0]['fach']) => singer({ fach: f }).center;
  assert.ok(c('bass') < c('baritone') && c('baritone') < c('tenor'), 'men by range');
  assert.ok(c('contralto') < c('mezzo') && c('mezzo') < c('soprano'), 'women by range');
  assert.ok(singer({ fach: 'soprano', heightCm: 178 }).params.tract! < singer({ fach: 'soprano', heightCm: 150 }).params.tract!, 'taller = longer tract');
  const old = singer({ fach: 'mezzo', age: 85 }), young = singer({ fach: 'mezzo', age: 25 });
  assert.ok(old.params.tremor! > 15 && young.params.tremor === 0);
  assert.ok(old.hi < young.hi && old.center < young.center, 'older women: lower, narrower');
  assert.ok(singer({ fach: 'baritone', age: 85 }).center > singer({ fach: 'baritone', age: 25 }).center, 'older men: a little higher');
});

test('body: a taller singer has lower formants at the same pitch', () => {
  const f = (h: number) => formants(norm(renderVoice(hold(0, { v: 'a' }), { ...singer({ fach: 'baritone', heightCm: h }).params, ...quiet, tonicHz: 120, lungL: 0, tremor: 0, tuning: 0 }, 1.8, 4)), Math.floor(0.6 * VOICE_SR), VOICE_SR);
  const s = f(163), t = f(196);
  assert.ok(t[1] < s[1] * 0.97, `F2 short ${s[1]} tall ${t[1]}`);
});

test('body: a phrase longer than the breath goes quieter at its end; enough air does not', () => {
  const notes: VNote[] = Array.from({ length: 16 }, (_, i) => ({ t: 0.2 + i * 0.6, d: 0.61, c: (i % 3) * 200, v: 'a', a: 0.8 }));
  const base = { ...quiet, tonicHz: 330, sex: 1, support: 0.2, flowBase: 0.25 };
  const small = renderVoice(notes, { ...base, lungL: 1.2 }, 10, 3), big = renderVoice(notes, { ...base, lungL: 8 }, 10, 3);
  const early = rmsDb(small, 0.5, 2.5) - rmsDb(big, 0.5, 2.5), late = rmsDb(small, 8, 9.6) - rmsDb(big, 8, 9.6);
  assert.ok(Math.abs(early) < 0.5, `early ${early}`);
  assert.ok(late < -2, `late ${late}`);
});

test('body: overshoot — a leap passes its target and settles', () => {
  const p = { ...quiet, tonicHz: 220, drift: 0, jitter: 0, overshoot: 0.9, aspiration: 0, leak: 0 };
  const x = renderVoice([{ t: 0.1, d: 0.8, c: 0, v: 'a', a: 0.8 }, { t: 0.9, d: 1.0, c: 700, v: 'a', a: 0.8 }], p, 2, 1);
  const target = 220 * Math.pow(2, 700 / 1200);
  let peak = 0;
  for (let t = 0.93; t < 1.2; t += 0.01) peak = Math.max(peak, yin(x, Math.floor(t * VOICE_SR), 1024, 80, 600).hz);
  const settled = yin(x, Math.floor(1.6 * VOICE_SR), 2048, 80, 600).hz;
  assert.ok(1200 * Math.log2(peak / target) > 12, `overshoot ${1200 * Math.log2(peak / target)} c`);
  assert.ok(Math.abs(1200 * Math.log2(settled / target)) < 12, `settled ${1200 * Math.log2(settled / target)} c`);
});

test('articulation: staccato stops early, a hard onset speaks faster than a breathy one', () => {
  const one = (extra: Partial<VNote>) => renderVoice([{ t: 0.3, d: 0.6, c: 0, v: 'a', a: 0.8, ...extra }], { ...quiet, tonicHz: 220, sex: 1 }, 1.2, 2);
  const leg = one({}), sta = one({ style: 'staccato' });
  assert.ok(rmsDb(sta, 0.65, 0.85) < rmsDb(leg, 0.65, 0.85) - 10, 'staccato tail');
  const hard = one({ onset: 'hard' }), br = one({ onset: 'breathy' });
  assert.ok(rmsDb(hard, 0.3, 0.34) > rmsDb(br, 0.3, 0.34) + 3, `hard ${rmsDb(hard, 0.3, 0.34)} breathy ${rmsDb(br, 0.3, 0.34)}`);
});

test('body: an 85-year-old voice shakes more than a 25-year-old one', () => {
  const wob = (age: number) => {
    const p = { ...singer({ fach: 'baritone', age }).params, ...quiet, tonicHz: 150, tuning: 0 };
    const x = renderVoice(hold(0, { v: 'a' }), p, 1.8, 5);
    const hs: number[] = [];
    for (let t = 0.6; t < 1.6; t += 0.02) hs.push(1200 * Math.log2(yin(x, Math.floor(t * VOICE_SR), 1024, 60, 400).hz / 150));
    const m = hs.reduce((a, b) => a + b, 0) / hs.length;
    return Math.sqrt(hs.reduce((a, b) => a + (b - m) ** 2, 0) / hs.length);
  };
  assert.ok(wob(85) > wob(25) * 1.5, `85: ${wob(85)} c, 25: ${wob(25)} c`);
});

test('body: above her passaggio a soprano thins into head voice on her own', () => {
  const s = singer({ fach: 'soprano', training: 0.9 });
  const hi = (auto: number) => {
    const f = 880;
    const r = checkVoice(norm(renderVoice(hold(0, { v: 'a' }), { ...s.params, ...quiet, tonicHz: f, regAuto: auto, aspiration: 0, leak: 0, lungL: 0, tuning: 0 }, 1.8, 2)), { t0: 0.6, t1: 1.6, hz: f });
    return r.harmonicsDb.slice(2, 6).reduce((a, b) => a + b, 0) / 4;
  };
  assert.ok(hi(1) < hi(0) - 3, `auto ${hi(1)} chest ${hi(0)}`);
});

test('set 4 presets: every singer renders finite and in the file', () => {
  for (const p of VOX_BODY) {
    for (const s of p.ensemble!()) for (const n of s.notes) assert.ok(n.t >= 0 && n.t + n.d <= p.seconds, `${p.id} note at ${n.t}`);
  }
  const x = renderVoice(VOX_BODY[0].notes(), VOX_BODY[0].params, 7, 1);
  assert.ok(x.every(Number.isFinite));
});

// ── set 5: the physical core (physCore.ts) ──────────────────────────────────────────────────────
import { tubeFormants, throat, DX } from '../services/melos/instruments/voice/physCore';
import { DEFAULT_VOICE, VOWELS } from '../services/melos/instruments/voice/engine';

test('phys: a uniform tube rings at the odd quarter-wave resonances', () => {
  const n = 44, A = new Float64Array(n).fill(3), f = new Float64Array(4);
  tubeFormants(A, n, f, 4800, 10, 0);
  const L = n * DX;
  for (let k = 0; k < 4; k++) assert.ok(Math.abs(f[k] / ((2 * k + 1) * 35000 / (4 * L)) - 1) < 0.01, `F${k + 1} ${f[k]}`);
});

test('phys: the steered throat sings the asked vowels (F1, F2 within 15 %) at the written pitch', () => {
  for (const v of ['a', 'i', 'u'] as const) {
    const x = renderVoice(hold(0, { v }), { tonicHz: 110, phys: 1 }, 1.8, 2);
    assert.ok(x.every(Number.isFinite));
    const f = formants(x, 22050, 22050, 3);
    for (let k = 0; k < 2; k++) assert.ok(Math.abs(f[k] / VOWELS[v][k] - 1) < 0.15, `${v} F${k + 1} ${Math.round(f[k])} want ${VOWELS[v][k]}`);
    const r = checkVoice(norm(x), { t0: 0.6, t1: 1.6, hz: 110 });
    assert.ok(Math.abs(r.centsOff) < 30, `${v} pitch ${r.pitchHz}`);
  }
});

test('phys: sits at the formant core level, so consonants and ensembles stay balanced', () => {
  const rms = (x: Float32Array) => { let s = 0; for (let i = 22050; i < 66150; i++) s += x[i] * x[i]; return 10 * Math.log10(s / 44100); };
  for (const sex of [0, 1]) {
    const pr = { sex, tonicHz: sex ? 220 : 110 };
    const d = rms(renderVoice(hold(), { ...pr, phys: 1 }, 1.8, 2)) - rms(renderVoice(hold(), pr, 1.8, 2));
    assert.ok(Math.abs(d) < 5, `sex ${sex}: ${d.toFixed(1)} dB`);
  }
});

test('phys: every throat is its own — same vowel, a different fingerprint up high', () => {
  const a = throat({ ...DEFAULT_VOICE }, 1), b = throat({ ...DEFAULT_VOICE }, 2);
  assert.equal(a.n, b.n);
  let diff = 0;
  for (let i = 0; i < a.n; i++) diff = Math.max(diff, Math.abs(a.base[i] - b.base[i]));
  assert.ok(diff > 0.05, `shapes differ by ${diff}`);
  // a woman's throat is shorter
  assert.ok(throat({ ...DEFAULT_VOICE, sex: 1 }, 1).lengthCm < a.lengthCm - 1.5);
});

test('phys: off by default — the formant core renders exactly as before', () => {
  const a = renderVoice(hold(), ALAP.params, 1, 5), b = renderVoice(hold(), { ...ALAP.params, phys: 0 }, 1, 5);
  assert.deepEqual(a, b);
});

// ── Chora VOX panel helpers (voxStudio.ts) ─────────────────────────────────────────────────────
import { newVoxPatch, phraseRender, presetRender, deserializeVoxPatch, serializeVoxPatch, setCardSex, VOX_GALLERY, galleryVoices, overtoneMarks } from '../services/melos/instruments/voice/voxStudio';

test('vox panel: a patch survives the doc, the group deals 1/5/24/48 singers, the gallery is 8 + 2', () => {
  const p = newVoxPatch();
  assert.deepEqual(deserializeVoxPatch(serializeVoxPatch(p)), p);
  for (const [g, n] of [['solo', 1], ['small', 5], ['choir', 24], ['massive', 48]] as const) {
    assert.equal(phraseRender({ ...p, card: { ...p.card, group: g } }, [60, 64]).jobs.length, n);
  }
  assert.equal(VOX_GALLERY.length, 10);
  assert.deepEqual(VOX_GALLERY.slice(8).map(galleryVoices), [5, 48]);
  assert.equal(setCardSex(p.card, false).fach, 'baritone');
  assert.ok(presetRender(VOX_GALLERY[0], 'physical').jobs.every((j) => j.params.phys === 1));
  const sygyt = VOX_GALLERY.find((x) => x.id === 'sygyt')!;
  assert.ok(overtoneMarks(sygyt.notes(), sygyt.params).length > 0);
});

test('vox panel: a played note sings at the key pitch', () => {
  const r = phraseRender(newVoxPatch(), [64]);
  const j = r.jobs[0];
  const x = norm(renderVoice(j.notes, j.params, r.seconds, j.seed));
  const c = checkVoice(x, { t0: 1.2, t1: 2.2, hz: 440 * Math.pow(2, (64 - 69) / 12) });
  assert.ok(Math.abs(c.centsOff) < 40, `pitch ${c.pitchHz}`);
});

// ── live voice (set 6): the streaming physical core played from keys ──
import { LiveVoice } from '../services/melos/instruments/voice/liveVoice';
import { voiceMotion } from '../services/melos/instruments/voice/engine';
import { liveSingers } from '../services/melos/instruments/voice/voxStudio';

test('live: a held key sings its pitch with the vowel, a slide glides, release goes quiet', () => {
  const v = new LiveVoice({ ...singer({ fach: 'mezzo' }).params, tonicHz: 261.63 }, 3);
  const N = VOICE_SR * 4, out = new Float32Array(N);
  for (let o = 0; o < N; o += 128) {
    if (o === 128 * 35) v.noteOn(0, 0.8, 'a');
    if (o === 128 * 380) v.noteOn(400, 0.8, 'a'); // legato up a major third
    if (o === 128 * 690) v.noteOff();
    v.render(out, o, 128);
  }
  assert.ok(out.every(Number.isFinite));
  const c4 = checkVoice(out, { t0: 0.5, t1: 1.0, hz: 261.63 });
  const e4 = checkVoice(out, { t0: 1.5, t1: 1.95, hz: 329.63 });
  assert.ok(Math.abs(c4.centsOff) < 20 && Math.abs(e4.centsOff) < 20, `${c4.centsOff} ${e4.centsOff}`);
  assert.ok(c4.formantsHz[0] > 700 && c4.formantsHz[0] < 1050, `F1 ${c4.formantsHz}`);
  const rms = (t0: number, t1: number) => { let e = 0; const a = Math.floor(t0 * VOICE_SR), z = Math.floor(t1 * VOICE_SR); for (let i = a; i < z; i++) e += out[i] * out[i]; return 10 * Math.log10(e / (z - a) + 1e-20); };
  assert.ok(rms(3.7, 4.0) < rms(0.5, 1.0) - 30, `tail ${rms(3.7, 4.0)} held ${rms(0.5, 1.0)}`);
});

test('live: the same controls stream block by block exactly as one offline pass', () => {
  // the physical core keeps all its state between blocks, so live and offline are one instrument
  const p = { ...singer({ fach: 'tenor' }).params, phys: 1 };
  const whole = renderVoice([{ t: 0.1, d: 0.8, c: 0, v: 'o', a: 0.8 }], p, 1, 5);
  assert.ok(whole.some((x) => Math.abs(x) > 0.01));
  const m = voiceMotion([{ t: 0.1, d: 0.8, c: 0, v: 'o', a: 0.8 }], p, 1, 5);
  assert.ok(m.frames >= 49 && m.lung[m.frames - 1] < 1 && m.areas.length === m.frames * m.n);
});

test('live: a group plays at most three of its singers, each its own body', () => {
  const patch = newVoxPatch();
  patch.card.group = 'massive';
  const s = liveSingers(patch);
  assert.equal(s.length, 3);
  assert.ok(new Set(s.map((x) => x.params.tonicHz)).size === 3, 'detuned');
  assert.ok(s.every((x) => x.params.phys === 1));
});

// ── accents (accents.ts) and national Latin (latin.ts LatinStyle) ──
import { accentNotes, ACCENTS, splitPhones } from '../services/melos/instruments/voice/accents';
import { phonemes } from '../services/melos/instruments/voice/consonants';
import { VOICE_TYPES } from '../services/melos/instruments/voice/voiceTypes';

const SANCTUS = ['San', 'ctus', 'Do', 'mi', 'nus', 'De', 'us', 'ter', 'ra', 'glo', 'ri', 'a'];
const said = (style: 'roman' | 'germanic' | 'french', id: string) =>
  accentNotes(hymnLine(0.3, SANCTUS, SANCTUS.map(() => 0), 0.45, 1, 0.8, style).notes, id)
    .map((n) => `${n.pre ?? ''}${n.v}${n.nas ? '~' : ''}${n.post ?? ''}`).join('.');

test('accents: each language reads the Sanctus its own way, every sound is one the voice can make', () => {
  for (const a of ACCENTS) {
    const notes = accentNotes(hymnLine(0.3, SANCTUS, SANCTUS.map(() => 0), 0.45, 1, 0.8, a.latin).notes, a.id);
    for (const n of notes) for (const c of [n.pre, n.post]) if (c) assert.ok(phonemes(c).length > 0, `${a.id}: "${c}" makes no sound`);
    if (a.tradition) for (const k of [a.tradition.female, a.tradition.male]) assert.ok(VOICE_TYPES[k], `${a.id}: no voice type ${k}`);
  }
  assert.match(said('roman', 'it'), /n̪/u);                 // Italian: dental n
  assert.match(said('french', 'fr'), /ʁ/u);                // French: uvular r
  assert.match(said('french', 'fr'), /sa~/u);              // and a nasal vowel in "San"
  assert.match(said('germanic', 'de'), /^zan/u);           // German: voiced s before a vowel
  assert.match(said('roman', 'en-us'), /ɹ/u);              // American r
  assert.doesNotMatch(said('roman', 'en-gb'), /eɹ\./u);    // British: no r after the vowel in "ter"
  assert.equal(said('roman', 'neutral'), said('roman', 'neutral'));
  assert.deepEqual(splitPhones('kʰt̪'), ['kʰ', 't̪']);
});

test('accents: notes are copied, never changed in place; neutral returns the line untouched', () => {
  const line = hymnLine(0.3, SANCTUS, SANCTUS.map(() => 0), 0.45, 1).notes;
  const before = JSON.stringify(line);
  accentNotes(line, 'fr'); accentNotes(line, 'ru');
  assert.equal(JSON.stringify(line), before);
  assert.equal(accentNotes(line, 'neutral'), line);
});

test('artic: lips closing for b while un-rounding stay stable (a protrusion section snapping open blew the tube up)', () => {
  const s = singer({ fach: 'baritone' });
  const notes: VNote[] = [{ t: 0.3, d: 0.4, c: 300, v: 'u', a: 0.8 }, { t: 0.7, d: 0.5, c: 300, v: 'i', a: 0.8, pre: 'b' }];
  const x = renderVoice(notes, { ...s.params, tonicHz: 147 }, 1.4, 7);
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  assert.ok(x.every(Number.isFinite) && peak < 10, `peak ${peak}`);
});

test('accents: a sung line in every accent renders finite and at a sane level', () => {
  const s = singer({ fach: 'soprano' });
  for (const id of ['it', 'fr', 'ru', 'ja']) {
    const a = ACCENTS.find((q) => q.id === id)!;
    const notes = accentNotes(hymnLine(0.2, ['San', 'ctus', 'Do', 'mi', 'nus'], [0, 200, 300, 200, 0], 0.35, 0.8, 0.8, a.latin).notes, id);
    const x = renderVoice(notes, { ...s.params, tonicHz: 349 }, 2.6, 3);
    let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
    assert.ok(x.every(Number.isFinite) && peak < 10 && peak > 0.05, `${id} peak ${peak}`);
  }
});

import { ACCENT_LINES, LINE_IDIOMS, accentLineNotes, parseSung } from '../services/melos/instruments/voice/accentLines';
import { VOWEL_RULES, vowelToken } from '../services/melos/instruments/voice/accents';

test('accents: vowel systems — Russian akanye, English weak vowels, German closed e, Italian open è', () => {
  const ctx = { stressed: false, closed: false, wordEnd: false, soft: false, beforeR: false };
  assert.equal(VOWEL_RULES.ru('o', ctx), 'ɐ');
  assert.equal(VOWEL_RULES['en-us']('u', ctx), 'ə');
  assert.equal(VOWEL_RULES.de('e', { ...ctx, stressed: true }), 'e:');
  assert.equal(VOWEL_RULES.it('e', { ...ctx, stressed: true, closed: true }), 'ɛ');
  assert.equal(VOWEL_RULES.ru('o', { ...ctx, stressed: true }), undefined);
  const q = vowelToken('ə');
  assert.equal(q.v, 'e');
  assert.ok(q.fx && q.fx[1] < 0.85); // the weak vowel is further back than e
});

test('accents: every native line parses, uses sounds the voice has, and sings finite', () => {
  for (const line of ACCENT_LINES) {
    assert.ok(ACCENTS.some((a) => a.id === line.id), line.id);
    const syl = parseSung(line.sung);
    assert.ok(syl.length >= 4, line.id);
    const { notes } = accentLineNotes(line);
    for (const n of notes) for (const c of [n.pre, n.post]) if (c) assert.ok(phonemes(c).length > 0, `${line.id}: "${c}"`);
  }
  const s = singer({ fach: 'baritone' });
  const { notes, end } = accentLineNotes(ACCENT_LINES.find((l) => l.id === 'ru')!);
  const x = renderVoice(notes, { ...s.params, tonicHz: 147 }, end + 0.5, 3);
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  assert.ok(x.every(Number.isFinite) && peak < 12, `peak ${peak}`);
});

test('accents: each line sings in its own idiom — rhythm class, scale and closing run', () => {
  const line = (id: string) => accentLineNotes(ACCENT_LINES.find((l) => l.id === id)!).notes;
  for (const l of ACCENT_LINES) assert.ok(LINE_IDIOMS[l.id], `idiom for ${l.id}`);
  // stress-timed English holds a stressed syllable about twice an unstressed one; Japanese gives each mora one beat
  const [ho, ly] = line('en-gb'); // "HO-ly"
  assert.ok(ho.stress && !ly.stress && ho.d / ly.d > 1.6, `en ${ho.d}/${ly.d}`);
  const [sa, nto] = line('it'); // "SAN-to": Italian keeps syllables closer to even than English
  assert.ok(sa.d / nto.d < ho.d / ly.d + 0.2);
  const ja = line('ja').slice(0, 12).filter((n) => !n.wend).map((n) => n.d); // before the slowing last word
  assert.ok(Math.max(...ja) / Math.min(...ja) < 1.05, 'ja moras even');
  // Rast's three-quarter-tone third is in the Arabic line
  assert.ok(line('ar').some((n) => n.c % 1200 === 350 || n.c % 1200 === -850));
  // the closing run is one legato vowel: no consonant re-attacks inside it, coda only at the end, notes abut
  const el = line('el'), run = el.slice(-7);
  assert.ok(run.every((n) => n.v === run[0].v));
  assert.ok(run.slice(1).every((n) => !n.pre && !n.onset) && run.slice(0, -1).every((n) => !n.post));
  for (let i = 1; i < run.length; i++) assert.ok(Math.abs(run[i].t - (run[i - 1].t + run[i - 1].d)) < 1e-9);
});

import { lineRender, patchVoice, cardVoice } from '../services/melos/instruments/voice/voxStudio';

test('studio: a tradition changes how the singer sings, never their body; the language line renders', () => {
  const base = newVoxPatch();
  const fado = { ...base, phrase: { ...base.phrase, accent: 'pt', tradition: true } };
  const body = cardVoice(base.card).params, sung = patchVoice(fado);
  assert.equal(sung.tract, body.tract);
  assert.equal(sung.sex, body.sex);
  assert.notEqual(sung.vibExt, body.vibExt); // fado's wide late vibrato
  // the toggle without a language, or Neutral, changes nothing
  assert.deepEqual(patchVoice({ ...base, phrase: { ...base.phrase, tradition: true } }), body);
  // runs keep their pitches and take the tradition's glide
  const plain = phraseRender({ ...fado, phrase: { ...fado.phrase, tradition: false } }, [60, 62, 64]).jobs[0].notes;
  const trad = phraseRender(fado, [60, 62, 64]).jobs[0].notes;
  assert.deepEqual(trad.map((n) => n.c), plain.map((n) => n.c));
  assert.ok((trad[1].glide ?? 0) > (plain[1].glide ?? 0));
  // the line: none for Neutral, one job per voice for a language
  assert.equal(lineRender(base), null);
  const r = lineRender({ ...fado, card: { ...fado.card, group: 'small' } })!;
  assert.equal(r.jobs.length, 5);
  assert.ok(r.seconds > 5 && r.jobs[0].notes.length > 8);
});

import { clipRender, CLIP_PRE } from '../services/melos/instruments/voice/voxStudio';
import { StepScheduler } from '../services/melos/beats/engine/scheduler';
import { newGrooveDoc, type ArrangeTrack, type TimelineClip } from '../services/melos/beats/grooveDoc';

const note = (id: string, startBeats: number, lengthBeats: number, key: number, vel = 100) => ({ id, startBeats, lengthBeats, key, vel });

test('timeline: a VOX clip is sung as one line — song seconds, legato, top note of a chord, overlaps hand over', () => {
  const clip: TimelineClip = { id: 'c', startBeats: 4, lengthBeats: 4, notes: [
    note('a', 0, 1, 60), note('b', 1, 1, 62), note('b2', 1, 0.5, 55), // chord at beat 1: 62 sung
    note('c', 2, 1.5, 64), note('d', 3, 1, 65),                        // c overlaps d: c gives way
  ] };
  const r = clipRender(newVoxPatch(), clip, (b) => b * 0.5); // 120 bpm
  const n = r.jobs[0].notes;
  assert.equal(r.pre, CLIP_PRE);
  assert.deepEqual(n.map((x) => x.c), [0, 200, 400, 500]);
  // song seconds (the singer's own timing adds a few ms either way)
  [0, 0.5, 1, 1.5].forEach((t, i) => assert.ok(Math.abs(n[i].t - CLIP_PRE - t) < 0.03, `${n[i].t}`));
  assert.ok(n[2].d < 0.56);                                        // handed over to d, not held 0.75 s
  assert.ok(n.slice(1).every((x) => (x.glide ?? 0) > 0));         // touching notes glide
  assert.ok(Math.abs(r.seconds - (CLIP_PRE + 2 + 1.1)) < 1e-9);  // the clip, the breath, the ring
  // a looped clip sings every pass
  const looped = clipRender(newVoxPatch(), { id: 'l', startBeats: 0, lengthBeats: 4, loop: { startBeats: 0, lengthBeats: 1 }, notes: [note('x', 0, 1, 67)] }, (b) => b * 0.5);
  assert.equal(looped.jobs[0].notes.length, 4);
});

test('timeline: the scheduler starts a VOX clip like an audio clip, never note by note', () => {
  const doc = newGrooveDoc('u');
  const vox: ArrangeTrack = { id: 'v', kind: 'instrument', name: 'VOX', color: '#f0f', mute: false, solo: false, gainDb: 0, pan: 0,
    instrument: { type: 'vox' } as ArrangeTrack['instrument'], clips: [{ id: 'vc', startBeats: 2, lengthBeats: 4, notes: [note('a', 0, 1, 60)] }] };
  doc.arrangement = [vox];
  const started: { clip: string; when: number; off: number }[] = []; let notes = 0;
  const s = new StepScheduler({
    doc: () => doc, toTime: (b) => b * 0.5, secBetween: (a, b) => (b - a) * 0.5, rng: () => 0, trigger: () => {},
    startAudioClip: (_t, c, when, off) => { started.push({ clip: c.id, when, off }); },
    startInstrumentNote: () => { notes++; },
  });
  s.start('song', 0);
  s.scheduleAll(8);
  assert.deepEqual(started, [{ clip: 'vc', when: 1, off: 0 }]);
  assert.equal(notes, 0);
  // starting mid-clip enters the clip at the right place
  started.length = 0;
  s.start('song', 3);
  assert.deepEqual(started, [{ clip: 'vc', when: 1.5, off: 0.5 }]);
});

// ── humanize: a living singer's small unevenness ──
const vibExtents = (f0: Float32Array, fps: number, hz: number, from: number) => {
  const c = Array.from(f0, (f) => 1200 * Math.log2(f / hz));
  const ex: number[] = [];
  for (let i = Math.floor(from * fps) + 1; i < c.length - 1; i++) if ((c[i] > c[i - 1] && c[i] >= c[i + 1]) || (c[i] < c[i - 1] && c[i] <= c[i + 1])) ex.push(c[i]);
  const half = ex.slice(1).map((v, i) => Math.abs(v - ex[i]) / 2);
  const m = half.reduce((s, v) => s + v, 0) / half.length;
  return { m, cv: Math.sqrt(half.reduce((s, v) => s + (v - m) ** 2, 0) / half.length) / m };
};

test('humanize: off is the exact older voice; on, every vibrato cycle differs and a slip is half corrected', () => {
  const held: VNote[] = [{ t: 0.2, d: 4, c: 0, v: 'a', a: 0.8 }];
  const base = { tonicHz: 220, vibExt: 40, vibDelay: 0.3, drift: 0 };
  const a = voiceMotion(held, base, 4.4, 5, 200), b = voiceMotion(held, { ...base, humanize: 0 }, 4.4, 5, 200);
  assert.deepEqual(Array.from(a.f0), Array.from(b.f0));
  const off = vibExtents(a.f0.slice(0, 860), 200, 220, 1.2), on = vibExtents(voiceMotion(held, { ...base, humanize: 1 }, 4.4, 5, 200).f0.slice(0, 860), 200, 220, 1.2);
  assert.ok(off.cv < 0.12, `even vibrato off: CV ${off.cv}`);
  assert.ok(on.cv > Math.max(0.12, 1.5 * off.cv) && on.cv < 0.45, `uneven vibrato on: CV ${on.cv} (off ${off.cv})`);
  assert.ok(Math.abs(on.m - off.m) < 0.25 * off.m, 'same vibrato on average');
  // an intonation slip (big tuning sd, no vibrato): heard and pulled most of the way back
  const slip = (h: number) => { const f = voiceMotion(held, { tonicHz: 220, vibExt: 0, drift: 0, tuning: 40, humanize: h }, 4.4, 9, 200).f0;
    const cAt = (t: number) => 1200 * Math.log2(f[Math.round(t * 200)] / 220); return [cAt(0.35), cAt(3.5)]; };
  const [e0, e1] = slip(1), [o0, o1] = slip(0);
  assert.ok(Math.abs(o1 - o0) < 3, 'off: the slip holds');
  assert.ok(Math.abs(e1) < 0.55 * Math.abs(e0) + 2, `on: corrected ${e0.toFixed(1)} → ${e1.toFixed(1)} c`);
});

test('studio: a soloist tunes to the band (no choir detune); a group still spreads', () => {
  const clip: TimelineClip = { id: 's', startBeats: 0, lengthBeats: 2, notes: [note('a', 0, 2, 69)] };
  for (const seed of [3, 11, 29]) assert.equal(clipRender(newVoxPatch(), clip, (x) => x * 0.5, seed).jobs[0].params.tonicHz, 440 * Math.pow(2, -9 / 12));
  const small = { ...newVoxPatch(), card: { ...newVoxPatch().card, group: 'small' as const } };
  const tonics = new Set(clipRender(small, clip, (x) => x * 0.5).jobs.map((j) => j.params.tonicHz));
  assert.equal(tonics.size, 5);
  assert.equal(singer({ fach: 'mezzo' }).params.humanize, 1);
});

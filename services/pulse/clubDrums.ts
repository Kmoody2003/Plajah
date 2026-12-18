// Pulse 8.3 — Aggressive Multi-Layer Pro Club Drum Synthesizer (6 Distinct Kit Personalities).
//
// Commercial-grade, band-limited, multi-layer stereo `AudioBuffer` one-shots cached once per
// track key & kit variant -> 0 ms steady-state render cost!
//   • 6 Aggressive Kick Personalities (Berlin 909 Industrial, Razor Electro/Tech, Mainstage
//     Sub-Cannon, UK Sound-System/Neuro Punch, Blown 808 Trunk Thumper, Hardstyle/Warehouse Tok)
//     with pure phase-locked mono sub + hard-clipped mid punch + sharp beater transient!
//   • 6 Aggressive Snare Personalities (Nuclear Festival Crack, Live Acoustic Rim-Crack,
//     909 Industrial Whip, Crispy 808/Trap Laser Snap, Dubstep Monster Stomp, Metallic Electro Slap)
//     with clipped chest shell punch + bright crisp wire snap (up to 14 kHz) + stereo wire width!
//   • 4 Aggressive Layered Clap Personalities (Stadium Crowd Smack, 808 Tight Snap-Clap,
//     Berlin 909 Metallic Clap, Snare-Clap Hybrid Whip) with stereo micro-flam + punch body!
//   • 6 Aggressive Sizzling Hat / Cymbal Personalities (909 Club Sizzle, 808/Trap Laser Ticks,
//     Industrial Metallic FM Clang, Acoustic Bronze Splash, Crisp UKG/Electro, Analog Tape Grit)
//     — bold, crisp, velocity-reactive highs with ZERO Nyquist aliasing!
//   • Punchy Percussion: crisp double-grain shaker, cutting wooden/metal rim, classic 808 cowbell,
//     key-tuned FM/membrane club toms & aggressive metallic/wood perc.

import { renderSnareCharacter, type SnareCharacter } from './snareDesigns';
import type {
  PulseClapArchetype,
  PulseDrumVoice,
  PulseKickArchetype,
  PulseSnareArchetype,
} from './pulseKit';

export interface ClubDrumRenderSpec {
  drum: PulseDrumVoice;
  kickHz: number;
  kickArchetype: PulseKickArchetype | 'hardstyle-tok';
  snareArchetype: PulseSnareArchetype;
  clapArchetype: PulseClapArchetype;
  hatStyle: 'tight' | '909' | 'dusty' | '808';
  percStyle: 'log' | 'fm' | 'membrane';
  vel: number;
  semis: number;
  /** Per-track deterministic kit character index (0..5) for rich kick/snare/hat diversity across songs! */
  kitVariant?: number;
  /** Phase 4: one of the ten snare designs (snareDesigns.ts); unset = the legacy clipped recipe. */
  snareCharacter?: SnareCharacter;
}

const SR = 44100;

/** Deterministic seeded pink-shaped noise buffer (warm studio air for snare body & warm layers). */
let cachedPinkNoise: AudioBuffer | null = null;
function getPinkNoise(ctx: BaseAudioContext): AudioBuffer {
  if (cachedPinkNoise && cachedPinkNoise.sampleRate === ctx.sampleRate) return cachedPinkNoise;
  const len = Math.round(ctx.sampleRate * 2.0);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 0x6c8e9cf5;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd();
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.96900 * b2 + w * 0.1538520;
      b3 = 0.86650 * b3 + w * 0.3104856;
      b4 = 0.55000 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.0168980;
      const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.22;
      b6 = w * 0.115926;
      d[i] = Math.max(-1, Math.min(1, pink));
    }
  }
  cachedPinkNoise = buf;
  return buf;
}

/** Deterministic crisp high-energy studio noise (band-limited with gentle 1-pole top silk for aggressive snare/hat snap!). */
let cachedCrispNoise: AudioBuffer | null = null;
function getCrispNoise(ctx: BaseAudioContext): AudioBuffer {
  if (cachedCrispNoise && cachedCrispNoise.sampleRate === ctx.sampleRate) return cachedCrispNoise;
  const len = Math.round(ctx.sampleRate * 2.0);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 0x9e3779b1;
  const rnd = () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 4294967296) * 2 - 1;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let prev = 0;
    for (let i = 0; i < len; i++) {
      const w = rnd();
      // Gentle pre-emphasis smoothness prevents harsh Nyquist grit while keeping blazing 6–15 kHz sizzle!
      prev = prev * 0.22 + w * 0.78;
      d[i] = prev;
    }
  }
  cachedCrispNoise = buf;
  return buf;
}

const drumClipCurves = new Map<string, Float32Array<ArrayBuffer>>();
function getDrumClipCurve(drive: number, asym = 0): Float32Array<ArrayBuffer> {
  const key = `${Math.round(drive * 20)}:${Math.round(asym * 20)}`;
  const hit = drumClipCurves.get(key);
  if (hit) return hit;
  const n = 512;
  const c = new Float32Array(new ArrayBuffer(n * 4));
  const g = 1 + drive * 5.2;
  const b = asym * 0.18;
  const norm = Math.max(1e-6, Math.tanh(g * (1 + b)) - Math.tanh(g * b));
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = (Math.tanh(g * (x + b)) - Math.tanh(g * b)) / norm;
  }
  drumClipCurves.set(key, c);
  return c;
}

function renderKickLayers(
  ctx: OfflineAudioContext,
  spec: ClubDrumRenderSpec,
  t0: number,
  pitchMul: number,
  v: number,
): void {
  const f0 = Math.max(32, Math.min(140, spec.kickHz * pitchMul));
  const arch = spec.kickArchetype;
  const kv = ((spec.kitVariant ?? 0) % 6 + 6) % 6;

  // Hardstyle / Raw Industrial Tok-Kick (explicit archetype OR variant 5 on heavy/rumble/anthem kicks!)
  if (arch === 'hardstyle-tok' || (kv === 5 && (arch === 'rumble' || arch === 'dubstep-heavy' || arch === 'anthem'))) {
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(f0 * 3.8, t0);
    sub.frequency.exponentialRampToValueAtTime(f0, t0 + 0.028);
    const subG = ctx.createGain();
    subG.gain.setValueAtTime(0.001, t0);
    subG.gain.linearRampToValueAtTime(0.94 * v, t0 + 0.0015);
    subG.gain.setValueAtTime(0.84 * v, t0 + 0.11);
    subG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.42);
    sub.connect(subG).connect(ctx.destination);
    sub.start(t0); sub.stop(t0 + 0.46);

    // Aggressive mid-crunch resonant tail (band-limited 135..3800 Hz so it slams hard without fizz!)
    const tailOsc = ctx.createOscillator();
    tailOsc.type = 'sawtooth';
    tailOsc.frequency.setValueAtTime(f0 * 2.6, t0 + 0.014);
    tailOsc.frequency.exponentialRampToValueAtTime(f0 * 1.0, t0 + 0.075);
    const tailHp = ctx.createBiquadFilter();
    tailHp.type = 'highpass'; tailHp.frequency.value = 135;
    const tailPeak = ctx.createBiquadFilter();
    tailPeak.type = 'peaking'; tailPeak.frequency.value = 680; tailPeak.Q.value = 2.2; tailPeak.gain.value = 9.0;
    const tailDrive = ctx.createWaveShaper();
    tailDrive.curve = getDrumClipCurve(0.95, 0.25);
    const tailLp = ctx.createBiquadFilter();
    tailLp.type = 'lowpass'; tailLp.frequency.value = 3600; tailLp.Q.value = 1.1;
    const tailG = ctx.createGain();
    tailG.gain.setValueAtTime(0.0001, t0);
    tailG.gain.setValueAtTime(0.0001, t0 + 0.014);
    tailG.gain.linearRampToValueAtTime(arch === 'hardstyle-tok' ? 0.56 * v : 0.34 * v, t0 + 0.026);
    tailG.gain.exponentialRampToValueAtTime(0.001, t0 + (arch === 'hardstyle-tok' ? 0.40 : 0.22));
    tailOsc.connect(tailHp).connect(tailPeak).connect(tailDrive).connect(tailLp).connect(tailG).connect(ctx.destination);
    tailOsc.start(t0 + 0.012); tailOsc.stop(t0 + 0.44);

    // Hardstyle / Industrial "TOK" transient strike (pitch-dropping resonant knock at 2.6 kHz!)
    const tok = ctx.createOscillator();
    tok.type = 'triangle';
    tok.frequency.setValueAtTime(2800, t0);
    tok.frequency.exponentialRampToValueAtTime(220, t0 + 0.016);
    const tokBp = ctx.createBiquadFilter();
    tokBp.type = 'bandpass'; tokBp.frequency.value = 1850; tokBp.Q.value = 1.6;
    const tokDrive = ctx.createWaveShaper();
    tokDrive.curve = getDrumClipCurve(0.65, 0.12);
    const tokG = ctx.createGain();
    tokG.gain.setValueAtTime(0.001, t0);
    tokG.gain.linearRampToValueAtTime(0.96 * v, t0 + 0.001);
    tokG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.026);
    tok.connect(tokBp).connect(tokDrive).connect(tokG).connect(ctx.destination);
    tok.start(t0); tok.stop(t0 + 0.032);
    return;
  }

  // Played bass drum (rock, jazz, soul) and its sampled, dusty boom-bap cousin: a tuned shell with only
  // a small pitch drop, a second head mode, a felt beater and, for boom-bap, tape grit and a low-pass.
  if ((arch === 'acoustic' || arch === 'boom-bap') && spec.drum === 'kick') {
    const bap = arch === 'boom-bap';
    const fs = Math.max(48, Math.min(74, f0));
    const dec = (bap ? 0.36 : 0.30) * (kv % 2 ? 0.9 : 1.06);
    const out: AudioNode = bap
      ? (() => {
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600 + kv * 180;
        const sh = ctx.createWaveShaper(); sh.curve = getDrumClipCurve(0.5, 0.12);
        sh.connect(lp).connect(ctx.destination);
        return sh;
      })()
      : ctx.destination;
    const shell = ctx.createOscillator(); shell.type = 'sine';
    shell.frequency.setValueAtTime(fs * 1.7, t0);
    shell.frequency.exponentialRampToValueAtTime(fs, t0 + 0.018);
    const shellG = ctx.createGain();
    shellG.gain.setValueAtTime(0.0005, t0);
    shellG.gain.linearRampToValueAtTime(0.92 * v, t0 + 0.002);
    shellG.gain.exponentialRampToValueAtTime(0.0008, t0 + dec);
    shell.connect(shellG).connect(out);
    shell.start(t0); shell.stop(t0 + dec + 0.03);
    // Second head mode (inharmonic, short): the "boof" of a real drum.
    const head = ctx.createOscillator(); head.type = 'sine';
    head.frequency.setValueAtTime(fs * 2.3, t0);
    head.frequency.exponentialRampToValueAtTime(fs * 1.59, t0 + 0.02);
    const headG = ctx.createGain();
    headG.gain.setValueAtTime(0.0005, t0);
    headG.gain.linearRampToValueAtTime(0.36 * v, t0 + 0.002);
    headG.gain.exponentialRampToValueAtTime(0.0008, t0 + dec * 0.38);
    head.connect(headG).connect(out);
    head.start(t0); head.stop(t0 + dec * 0.4 + 0.02);
    // Felt beater: a soft, low noise thump, louder when hit hard.
    const beat = ctx.createBufferSource(); beat.buffer = getCrispNoise(ctx);
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400 + 900 * v; bp.Q.value = 0.9;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.001, t0);
    bg.gain.linearRampToValueAtTime(0.30 * v * v, t0 + 0.0008);
    bg.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.012);
    beat.connect(bp).connect(bg).connect(out);
    beat.start(t0, 0.03 * (kv + 1)); beat.stop(t0 + 0.016);
    return;
  }

  const is808 = arch === '808-booty' || arch === 'sub' || spec.drum === 'subKick';
  const isHeavy = arch === 'dubstep-heavy' || arch === 'anthem' || arch === 'rumble';

  // 5 Diverse Aggressive Kick Flavors (selected per track via kitVariant 0..4):
  //   0: Berlin 909 Slam (fast steep pitch drop, hard chest punch, sharp 4.2 kHz beater!)
  //   1: Tight Electro / Tech Laser Kick (ultra-tight 16ms sweep, crisp 5.2 kHz transient!)
  //   2: Mainstage Festival Sub-Cannon (massive low-mid boom, punchy 1.8 kHz click!)
  //   3: UK Neuro / Sound-System Punch (tight aggressive clipped 240 Hz chest knock!)
  //   4: Saturated Analog Rytm / Blown 808 Slam (warm diode upper-bass crunch + crisp beater!)
  const decayBase =
    spec.drum === 'subKick' ? 0.92
      : arch === '808-booty' ? 0.36
        : arch === 'sub' ? 0.58
          : arch === 'dnb' ? 0.23
            : arch === 'rumble' ? 0.44
              : arch === 'dubstep-heavy' ? 0.34
                : 0.30;
  const decaySec = decayBase * (kv === 1 || kv === 3 ? 0.84 : kv === 2 || kv === 4 ? 1.08 : 1.0);

  // Layer 1: Phase-locked Pure Mono Sub Body (hard-hitting chest anchor!)
  const sub = ctx.createOscillator();
  sub.type = 'sine';
  const startMul = arch === 'dnb' ? 4.4 : is808 ? 3.1 : kv === 0 ? 5.6 : kv === 1 ? 6.2 : kv === 3 ? 4.8 : 4.6;
  const sweepSec = is808 ? 0.040 : arch === 'dnb' ? 0.017 : kv === 1 ? 0.018 : kv === 0 ? 0.024 : 0.028;
  sub.frequency.setValueAtTime(f0 * startMul, t0);
  sub.frequency.exponentialRampToValueAtTime(f0 * 1.18, t0 + sweepSec);
  sub.frequency.exponentialRampToValueAtTime(f0, t0 + Math.min(0.12, decaySec * 0.42));

  const subG = ctx.createGain();
  subG.gain.setValueAtTime(0.0005, t0);
  subG.gain.linearRampToValueAtTime((spec.drum === 'subKick' ? 0.88 : 0.96) * v, t0 + 0.0015);
  subG.gain.setValueAtTime((is808 ? 0.84 : 0.76) * v, t0 + Math.min(0.055, decaySec * 0.2));
  subG.gain.exponentialRampToValueAtTime(0.0008, t0 + decaySec);

  if (is808 || isHeavy || kv === 0 || kv === 4) {
    const drive = ctx.createWaveShaper();
    drive.curve = getDrumClipCurve(is808 ? 0.44 : kv === 4 ? 0.48 : 0.34, 0.14);
    const subLp = ctx.createBiquadFilter();
    subLp.type = 'lowpass'; subLp.frequency.value = is808 ? 420 : 580;
    sub.connect(subG).connect(drive).connect(subLp).connect(ctx.destination);
  } else {
    sub.connect(subG).connect(ctx.destination);
  }
  sub.start(t0); sub.stop(t0 + decaySec + 0.04);

  if (spec.drum === 'subKick') return;

  // Layer 2: Hard-Clipped Aggressive Chest Knock (Apex 95–135 Hz round chest thump + tight punch!)
  const knock = ctx.createOscillator();
  knock.type = kv === 3 || kv === 4 ? 'sawtooth' : 'triangle';
  const kStart = arch === 'dnb' ? 340 : is808 ? 275 : kv === 0 ? 290 : kv === 1 ? 360 : kv === 3 ? 310 : 255;
  knock.frequency.setValueAtTime(kStart, t0);
  knock.frequency.exponentialRampToValueAtTime(arch === 'dnb' ? 115 : is808 ? 96 : 86, t0 + 0.024);
  const knockHp = ctx.createBiquadFilter();
  knockHp.type = 'highpass'; knockHp.frequency.value = 92;
  const knockDrive = ctx.createWaveShaper();
  knockDrive.curve = getDrumClipCurve(isHeavy || is808 || kv === 0 || kv === 3 ? 0.80 : 0.58, 0.18);
  const knockLp = ctx.createBiquadFilter();
  knockLp.type = 'lowpass'; knockLp.frequency.value = kv === 1 ? 1400 : 980;
  const knockG = ctx.createGain();
  knockG.gain.setValueAtTime(0.001, t0);
  knockG.gain.linearRampToValueAtTime((isHeavy || is808 ? 0.70 : 0.60) * v, t0 + 0.0012);
  knockG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.056);
  knock.connect(knockHp).connect(knockDrive).connect(knockLp).connect(knockG).connect(ctx.destination);
  knock.start(t0); knock.stop(t0 + 0.066);

  // Layer 3: Razor Transient Beater Click + Micro-Air Snap (cuts clean through dense club drops!)
  const click = ctx.createOscillator();
  click.type = kv === 1 || kv === 3 ? 'triangle' : 'sine';
  const clickHz = arch === 'deep' ? 2400 : kv === 0 ? 4400 : kv === 1 ? 5400 : kv === 2 ? 3200 : 4100;
  click.frequency.setValueAtTime(clickHz, t0);
  click.frequency.exponentialRampToValueAtTime(320, t0 + 0.008);
  const clickDrive = ctx.createWaveShaper();
  clickDrive.curve = getDrumClipCurve(0.55, 0.10);
  const clickG = ctx.createGain();
  clickG.gain.setValueAtTime(0.001, t0);
  clickG.gain.linearRampToValueAtTime((arch === 'deep' ? 0.36 : 0.68) * v, t0 + 0.0008);
  clickG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.013);
  click.connect(clickDrive).connect(clickG).connect(ctx.destination);
  click.start(t0); click.stop(t0 + 0.016);

  // Layer 4: 6 ms crisp noise beater attack pop (adds authentic acoustic/909 mic-skin slap!)
  const snapSrc = ctx.createBufferSource();
  snapSrc.buffer = getCrispNoise(ctx);
  const snapBp = ctx.createBiquadFilter();
  snapBp.type = 'bandpass';
  snapBp.frequency.value = kv === 0 ? 3600 : kv === 1 ? 4800 : kv === 2 ? 2200 : 3200;
  snapBp.Q.value = 1.1;
  const snapG = ctx.createGain();
  snapG.gain.setValueAtTime(0.001, t0);
  snapG.gain.linearRampToValueAtTime((arch === 'deep' ? 0.18 : 0.36) * v, t0 + 0.0008);
  snapG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.009);
  snapSrc.connect(snapBp).connect(snapG).connect(ctx.destination);
  snapSrc.start(t0, 0.05 * (kv + 1)); snapSrc.stop(t0 + 0.012);
}

function renderSnareLayers(
  ctx: OfflineAudioContext,
  spec: ClubDrumRenderSpec,
  t0: number,
  pitchMul: number,
  v: number,
): void {
  const arch = spec.snareArchetype;
  const isGhost = spec.drum === 'ghostSnare';
  const isRoll = spec.drum === 'snareRoll';
  const kv = ((spec.kitVariant ?? 0) % 6 + 6) % 6;

  // 6 Distinct Aggressive Snare Flavors across tracks:
  //   0: Nuclear Festival / Neuro Crack (hard-clipped 205 Hz punch + razor 3.6 kHz snap + blazing wires!)
  //   1: Tight Breakbeat / Acoustic Rim-Crack (dual woody 255/415 Hz shell + stick rimshot crack!)
  //   2: 909 Industrial Techno Whip (188 Hz punch + resonant metallic 1.85 kHz ring + gritty snap!)
  //   3: Crispy 808 / Trap Laser Snap (220 Hz punch + super-crisp high-passed 5 kHz sizzle + pop!)
  //   4: Dubstep / Riddim Monster Stomp (heavy 178 Hz chest slam + 960 Hz metallic clang + wide splash!)
  //   5: Electro / Grime FM Metallic Slap (FM-ringing shell + aggressive clipped dry crack!)
  const archBase =
    arch === 'dubstep' ? 182
      : arch === 'garage' ? 248
        : arch === '808-snap' ? 218
          : arch === 'tight' ? 232
            : 204;
  const variantPitch = kv === 1 ? 1.12 : kv === 4 ? 0.90 : kv === 5 ? 1.08 : kv === 2 ? 0.94 : 1.0;
  const baseHz = archBase * variantPitch * pitchMul;

  // Master Snare Punch Clipper (glues shell + snap + wires into an aggressive mastered club crack!)
  const snareBus = ctx.createGain();
  const snareClip = ctx.createWaveShaper();
  snareClip.curve = getDrumClipCurve(isGhost ? 0.28 : kv === 0 || kv === 2 || kv === 4 ? 0.88 : 0.68, 0.16);
  const snareOut = ctx.createGain();
  snareOut.gain.value = isGhost ? 0.88 : 1.04;
  snareBus.connect(snareClip).connect(snareOut).connect(ctx.destination);

  // Layer 1: Hard-Hitting Chest Shell Knock (dead mono center!)
  const body = ctx.createOscillator();
  body.type = kv === 2 || kv === 5 ? 'sawtooth' : 'triangle';
  body.frequency.setValueAtTime(baseHz * (kv === 0 || kv === 4 ? 2.3 : 1.95), t0);
  body.frequency.exponentialRampToValueAtTime(baseHz, t0 + 0.018);

  const body2 = ctx.createOscillator();
  body2.type = 'sine';
  body2.frequency.setValueAtTime(baseHz * (kv === 1 ? 1.62 : 1.48), t0);
  body2.frequency.exponentialRampToValueAtTime(baseHz * 1.02, t0 + 0.025);

  if (kv === 5) {
    // Aggressive Grime / Electro FM shell snap modulation!
    const fmOsc = ctx.createOscillator();
    fmOsc.type = 'sine';
    fmOsc.frequency.value = baseHz * 2.42;
    const fmG = ctx.createGain();
    fmG.gain.setValueAtTime(baseHz * 2.6, t0);
    fmG.gain.exponentialRampToValueAtTime(1, t0 + 0.032);
    fmOsc.connect(fmG).connect(body.frequency);
    fmOsc.start(t0); fmOsc.stop(t0 + 0.04);
  }

  const bodyLp = ctx.createBiquadFilter();
  bodyLp.type = 'lowpass';
  bodyLp.frequency.value = kv === 2 || kv === 5 ? 2400 : 1600;
  const bodyG = ctx.createGain();
  const bodyDecay = isGhost ? 0.058 : isRoll ? 0.075 : arch === 'dubstep' || kv === 4 ? 0.17 : 0.115;
  bodyG.gain.setValueAtTime(0.001, t0);
  bodyG.gain.linearRampToValueAtTime((isGhost ? 0.54 : 0.94) * v, t0 + 0.0012);
  bodyG.gain.exponentialRampToValueAtTime(0.001, t0 + bodyDecay);
  body.connect(bodyLp); body2.connect(bodyLp);
  bodyLp.connect(bodyG).connect(snareBus);
  body.start(t0); body2.start(t0);
  body.stop(t0 + bodyDecay + 0.02); body2.stop(t0 + bodyDecay + 0.02);

  // Optional Metallic Clang Overtone (909 Industrial / Dubstep Monster / Live Acoustic ring!)
  if (!isGhost && (kv === 1 || kv === 2 || kv === 4 || arch === 'dubstep')) {
    const ring = ctx.createOscillator();
    ring.type = 'triangle';
    const ringHz = (kv === 4 || arch === 'dubstep' ? 940 : kv === 2 ? 1820 : 418) * pitchMul;
    ring.frequency.setValueAtTime(ringHz * 1.06, t0);
    ring.frequency.exponentialRampToValueAtTime(ringHz, t0 + 0.02);
    const ringBp = ctx.createBiquadFilter();
    ringBp.type = 'bandpass'; ringBp.frequency.value = ringHz; ringBp.Q.value = 3.2;
    const ringG = ctx.createGain();
    ringG.gain.setValueAtTime(0.001, t0);
    ringG.gain.linearRampToValueAtTime(0.42 * v, t0 + 0.001);
    ringG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.085);
    ring.connect(ringBp).connect(ringG).connect(snareBus);
    ring.start(t0); ring.stop(t0 + 0.095);
  }

  // Layer 2: Blazing Crisp Snare Wire Snap (wide stereo micro-spread L/R + blazing 2.2–14.2 kHz crack!)
  const wireDecay =
    isGhost ? 0.070
      : isRoll ? 0.105
        : arch === 'dubstep' || kv === 4 ? 0.26
          : arch === 'anthem' ? 0.22
            : kv === 3 ? 0.13
              : 0.165;
  const nSrc = ctx.createBufferSource();
  nSrc.buffer = kv === 1 ? getPinkNoise(ctx) : getCrispNoise(ctx);
  nSrc.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = kv === 3 || arch === '808-snap' ? 2100 : kv === 4 ? 1100 : 1450;
  hp.Q.value = 0.7;
  const peak = ctx.createBiquadFilter();
  peak.type = 'peaking';
  peak.frequency.value = kv === 3 ? 4600 : kv === 2 ? 2900 : 3500;
  peak.Q.value = 0.9;
  peak.gain.value = 5.5;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = kv === 3 || kv === 0 ? 14200 : 12600;
  lp.Q.value = 0.7;
  const wireG = ctx.createGain();
  wireG.gain.setValueAtTime(0.001, t0);
  wireG.gain.linearRampToValueAtTime((isGhost ? 0.44 : 0.92) * v, t0 + 0.0012);
  wireG.gain.exponentialRampToValueAtTime(0.001, t0 + wireDecay);
  nSrc.connect(hp).connect(peak).connect(lp).connect(wireG).connect(snareBus);
  nSrc.start(t0, 0.11 * (kv + 1)); nSrc.stop(t0 + wireDecay + 0.03);

  // Layer 2b: Wide Stereo Snare Tail Splash (makes main backbeat snares feel HUGE & 3D!)
  if (!isGhost && !isRoll) {
    for (const [panVal, offSec] of [[-0.42, 0.004], [0.42, 0.009]] as const) {
      const sSrc = ctx.createBufferSource();
      sSrc.buffer = getCrispNoise(ctx);
      sSrc.loop = true;
      const sBp = ctx.createBiquadFilter();
      sBp.type = 'bandpass'; sBp.frequency.value = kv === 4 ? 2400 : 3800; sBp.Q.value = 0.85;
      const sG = ctx.createGain();
      sG.gain.setValueAtTime(0.001, t0 + offSec);
      sG.gain.linearRampToValueAtTime((kv === 4 || arch === 'dubstep' ? 0.36 : 0.24) * v, t0 + offSec + 0.002);
      sG.gain.exponentialRampToValueAtTime(0.001, t0 + offSec + wireDecay * 1.15);
      const sP = ctx.createStereoPanner(); sP.pan.value = panVal;
      sSrc.connect(sBp).connect(sG).connect(sP).connect(ctx.destination);
      sSrc.start(t0 + offSec, panVal < 0 ? 0.37 : 0.71);
      sSrc.stop(t0 + offSec + wireDecay * 1.2 + 0.02);
    }
  }

  // Layer 3: Razor 5 ms Stick-Crack / Rim-Snap Transient (cuts right through supersaws!)
  if (!isGhost) {
    const snap = ctx.createOscillator();
    snap.type = 'triangle';
    snap.frequency.setValueAtTime((kv === 1 ? 4800 : 4200) * pitchMul, t0);
    snap.frequency.exponentialRampToValueAtTime(680, t0 + 0.007);
    const snapG = ctx.createGain();
    snapG.gain.setValueAtTime(0.001, t0);
    snapG.gain.linearRampToValueAtTime(0.56 * v, t0 + 0.0008);
    snapG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.011);
    snap.connect(snapG).connect(snareBus);
    snap.start(t0); snap.stop(t0 + 0.014);
  }
}

function renderClapLayers(
  ctx: OfflineAudioContext,
  spec: ClubDrumRenderSpec,
  t0: number,
  v: number,
): void {
  const arch = spec.clapArchetype;
  const cv = ((spec.kitVariant ?? 0) % 4 + 4) % 4;

  // Master Clap Clipper (aggressive punchy slap!)
  const clapBus = ctx.createGain();
  const clapClip = ctx.createWaveShaper();
  clapClip.curve = getDrumClipCurve(cv === 2 || cv === 3 ? 0.82 : 0.58, 0.14);
  clapBus.connect(clapClip).connect(ctx.destination);

  // 4 Distinct Clap Flavors:
  //   0: Wide Stadium Crowd Smack | 1: Tight 808/Trap Snap-Clap
  //   2: Berlin 909 Industrial Metallic Clap | 3: Snare-Clap Hybrid Whip (layered 220 Hz thump!)
  const taps: Array<[delay: number, pan: number, gain: number, dec: number]> =
    arch === 'wide' || cv === 0
      ? [[0, -0.62, 0.72, 0.020], [0.008, 0.58, 0.76, 0.022], [0.017, -0.20, 0.84, 0.026], [0.024, 0.14, 0.78, 0.25]]
      : arch === '808-crisp' || cv === 1
        ? [[0, -0.38, 0.78, 0.014], [0.007, 0.38, 0.82, 0.016], [0.014, 0.0, 0.88, 0.14]]
        : [[0, -0.48, 0.76, 0.017], [0.009, 0.48, 0.80, 0.019], [0.018, 0.0, 0.86, 0.19]];

  const noise = getCrispNoise(ctx);
  for (let i = 0; i < taps.length; i++) {
    const [dly, panVal, amp, dec] = taps[i];
    const st = t0 + dly;
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    const baseFreq = cv === 1 ? 2600 : cv === 2 ? 1950 : 2250;
    bp.frequency.value = i === taps.length - 1 ? baseFreq * 0.82 : baseFreq + i * 280;
    bp.Q.value = i === taps.length - 1 ? 0.8 : 1.35;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = cv === 1 ? 11500 : 9800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, st);
    g.gain.linearRampToValueAtTime(amp * v, st + 0.001);
    g.gain.exponentialRampToValueAtTime(0.001, st + dec);
    const p = ctx.createStereoPanner(); p.pan.value = panVal;
    src.connect(bp).connect(lp).connect(g).connect(p).connect(clapBus);
    src.start(st, 0.19 * (i + 1 + cv));
    src.stop(st + dec + 0.02);
  }

  // Hybrid punch body on Snare-Clap / Industrial Clap variants (gives claps unmistakable chest weight!)
  if (cv === 2 || cv === 3) {
    const pop = ctx.createOscillator();
    pop.type = 'triangle';
    pop.frequency.setValueAtTime(cv === 3 ? 420 : 1200, t0 + 0.008);
    pop.frequency.exponentialRampToValueAtTime(cv === 3 ? 190 : 340, t0 + 0.026);
    const popG = ctx.createGain();
    popG.gain.setValueAtTime(0.001, t0 + 0.008);
    popG.gain.linearRampToValueAtTime(0.46 * v, t0 + 0.0095);
    popG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.055);
    pop.connect(popG).connect(clapBus);
    pop.start(t0 + 0.008); pop.stop(t0 + 0.062);
  }
}

function renderHatOrCymbalLayers(
  ctx: OfflineAudioContext,
  spec: ClubDrumRenderSpec,
  t0: number,
  pitchMul: number,
  v: number,
): void {
  const isOpen = spec.drum === 'hatO';
  const isRide = spec.drum === 'ride';
  const isCrash = spec.drum === 'crash';
  const hv = ((spec.kitVariant ?? 0) % 6 + 6) % 6;

  // 6 Aggressive Sizzling Hat / Cymbal Personalities:
  //   0: Aggressive 909 Club Sizzle (bright metallic 6-partial clang + bold open air bite!)
  //   1: Razor 808 / Trap / Grime Laser Ticks (ultra-tight 26ms closed tick + resonant 9.2 kHz ping!)
  //   2: Industrial Techno FM Metallic Clang (FM dish clang + clipped aggressive sizzle!)
  //   3: Live Acoustic Bronze Hats (crisp 3.8 kHz stick tip + shimmering 6.2–14.8 kHz bronze!)
  //   4: Crisp UKG / Electro Shuffled Hats (punchy 7.6 kHz bandpass snap + stereo micro-spread!)
  //   5: Saturated Analog Tape Hats (crunchy overdriven 4.8–13 kHz metallic grit!)
  const decay = isCrash
    ? 1.25
    : isRide
      ? 0.44
      : isOpen
        ? (hv === 1 || spec.hatStyle === '808' ? 0.36 : hv === 2 ? 0.32 : spec.hatStyle === 'tight' ? 0.22 : 0.30)
        : (hv === 1 || spec.hatStyle === '808' ? 0.028 : hv === 2 ? 0.044 : spec.hatStyle === 'tight' ? 0.034 : 0.048);

  const hatOutBus = ctx.createGain();
  const hatDrive = ctx.createWaveShaper();
  hatDrive.curve = getDrumClipCurve(hv === 2 || hv === 5 ? 0.72 : 0.42, 0.10);
  hatOutBus.connect(hatDrive).connect(ctx.destination);

  // Layer 1: Aggressive Anti-Aliased Metallic Partials (distinct inharmonic ratios per hat flavor, < 14 kHz!)
  const ratioSets: number[][] = [
    [1.0, 1.482, 1.801, 2.546, 3.124, 3.896], // 909 classic bronze
    [1.0, 1.342, 1.618, 2.215, 2.987, 3.642], // 808 laser metallic
    [1.0, 1.414, 2.133, 2.718, 3.412, 4.190], // industrial clang
    [1.0, 1.517, 1.943, 2.411, 3.055, 3.771], // acoustic bronze
    [1.0, 1.388, 1.772, 2.339, 2.890, 3.550], // UKG / electro crisp
    [1.0, 1.445, 1.880, 2.480, 3.190, 3.920], // analog grit
  ];
  const ratios = ratioSets[hv];
  const baseF = (isRide ? 560 : isCrash ? 410 : hv === 1 || spec.hatStyle === '808' ? 760 : hv === 2 ? 690 : 620) * pitchMul;
  const metalBus = ctx.createGain();
  metalBus.gain.setValueAtTime(0.001, t0);
  metalBus.gain.linearRampToValueAtTime((isCrash ? 0.38 : isRide ? 0.46 : isOpen ? 0.42 : 0.44) * v, t0 + 0.001);
  metalBus.gain.exponentialRampToValueAtTime(0.0008, t0 + decay * 0.88);

  const metalHp = ctx.createBiquadFilter();
  metalHp.type = 'highpass'; metalHp.frequency.value = isCrash ? 2600 : hv === 1 ? 6400 : 4800;
  const metalLp = ctx.createBiquadFilter();
  metalLp.type = 'lowpass'; metalLp.frequency.value = 14400;
  metalBus.connect(metalHp).connect(metalLp).connect(hatOutBus);

  for (let i = 0; i < ratios.length; i++) {
    const f = Math.min(13800, baseF * ratios[i] * (isCrash ? 2.5 : 3.4));
    const o = ctx.createOscillator();
    o.type = hv === 2 && i < 3 ? 'sawtooth' : i % 2 === 0 ? 'triangle' : 'sine';
    o.frequency.value = f;
    const og = ctx.createGain();
    og.gain.value = 0.34 / (1 + i * 0.12);
    if (isCrash || isRide || hv === 4) {
      const p = ctx.createStereoPanner();
      p.pan.value = (i % 2 === 0 ? -0.52 : 0.52);
      o.connect(og).connect(p).connect(metalBus);
    } else {
      o.connect(og).connect(metalBus);
    }
    o.start(t0); o.stop(t0 + decay + 0.03);
  }

  // Layer 2: Blazing Crisp Studio Air Sizzle (5.8–15.0 kHz — cuts through ANY club drop!)
  const nSrc = ctx.createBufferSource();
  nSrc.buffer = hv === 5 || spec.hatStyle === 'dusty' ? getPinkNoise(ctx) : getCrispNoise(ctx);
  nSrc.loop = true;
  const hp = ctx.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = isCrash ? 4000 : hv === 1 ? 7600 : hv === 5 ? 5400 : 6200;
  hp.Q.value = hv === 1 ? 1.4 : 0.8;
  const presence = ctx.createBiquadFilter();
  presence.type = 'peaking';
  presence.frequency.value = hv === 1 ? 9800 : hv === 2 ? 8400 : 10800;
  presence.Q.value = 1.0;
  presence.gain.value = 4.2;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = hv === 5 || spec.hatStyle === 'dusty' ? 12400 : 15000;
  lp.Q.value = 0.7;
  const nG = ctx.createGain();
  nG.gain.setValueAtTime(0.001, t0);
  nG.gain.linearRampToValueAtTime((isCrash ? 0.68 : isOpen ? 0.72 : 0.78) * v, t0 + 0.0008);
  nG.gain.exponentialRampToValueAtTime(0.0008, t0 + decay);
  nSrc.connect(hp).connect(presence).connect(lp).connect(nG).connect(hatOutBus);
  nSrc.start(t0, 0.09 * (hv + 1) + (isCrash ? 0.31 : 0)); nSrc.stop(t0 + decay + 0.04);

  // Layer 3: Sharp 3 ms Stick-Tip Transient Click (gives every closed/open hat razor rhythmic definition!)
  if (!isCrash) {
    const tick = ctx.createOscillator();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime((hv === 3 ? 4200 : 6800) * pitchMul, t0);
    tick.frequency.exponentialRampToValueAtTime(1400, t0 + 0.004);
    const tickG = ctx.createGain();
    tickG.gain.setValueAtTime(0.001, t0);
    tickG.gain.linearRampToValueAtTime((isOpen ? 0.36 : 0.44) * v, t0 + 0.0005);
    tickG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.005);
    tick.connect(tickG).connect(hatOutBus);
    tick.start(t0); tick.stop(t0 + 0.007);
  }
}

function renderPercLayers(
  ctx: OfflineAudioContext,
  spec: ClubDrumRenderSpec,
  t0: number,
  pitchMul: number,
  v: number,
): void {
  const pv = ((spec.kitVariant ?? 0) % 4 + 4) % 4;
  if (spec.drum === 'shaker') {
    const src = ctx.createBufferSource();
    src.buffer = getCrispNoise(ctx);
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = pv % 2 === 0 ? 7800 : 9200; bp.Q.value = 1.3;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 13800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.62 * v, t0 + 0.009);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.072);
    src.connect(bp).connect(lp).connect(g).connect(ctx.destination);
    src.start(t0, 0.41 + pv * 0.13); src.stop(t0 + 0.09);
    return;
  }

  if (spec.drum === 'rim') {
    // Crisp hollow wooden clicks / claves (even kits) & metallic UKG/Grime rimshots (odd kits)!
    const rimBus = ctx.createGain();
    const rimClip = ctx.createWaveShaper();
    rimClip.curve = getDrumClipCurve(0.58, 0.12);
    rimBus.connect(rimClip).connect(ctx.destination);
    const freqs =
      pv % 2 === 0
        ? [
            // Authentic hollow rosewood wooden click / clave cavity resonance!
            [860 * pitchMul, 0.84, 0.022],
            [1540 * pitchMul, 0.62, 0.015],
            [3180 * pitchMul, 0.34, 0.008],
          ] as const
        : [
            [480 * pitchMul, 0.72, 0.030],
            [1720 * pitchMul, 0.58, 0.019],
            [3650 * pitchMul, 0.38, 0.011],
          ] as const;
    for (const [f, amp, dec] of freqs) {
      const o = ctx.createOscillator();
      o.type = pv % 2 === 0 ? 'sine' : 'triangle';
      o.frequency.setValueAtTime(f * 1.18, t0);
      o.frequency.exponentialRampToValueAtTime(f, t0 + 0.004);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(amp * v, t0 + 0.0007);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + dec);
      o.connect(g).connect(rimBus);
      o.start(t0); o.stop(t0 + dec + 0.01);
    }
    // Sharp 5 ms dry stick-on-hoop laughing rimshot crack (2.6–4.4 kHz Apex front-plane bite!)
    const rSnap = ctx.createBufferSource();
    rSnap.buffer = getCrispNoise(ctx);
    const rBp = ctx.createBiquadFilter();
    rBp.type = 'bandpass'; rBp.frequency.value = 3400; rBp.Q.value = 1.4;
    const rG = ctx.createGain();
    rG.gain.setValueAtTime(0.001, t0);
    rG.gain.linearRampToValueAtTime(0.46 * v, t0 + 0.0006);
    rG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.009);
    rSnap.connect(rBp).connect(rG).connect(rimBus);
    rSnap.start(t0, 0.23 + pv * 0.07); rSnap.stop(t0 + 0.012);
    return;
  }

  if (spec.drum === 'cowbell') {
    // Punchy TR-808 / Phonk aggressive cowbell!
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 1720; bp.Q.value = 1.15;
    const clip = ctx.createWaveShaper();
    clip.curve = getDrumClipCurve(0.45, 0.10);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t0);
    g.gain.linearRampToValueAtTime(0.84 * v, t0 + 0.0015);
    g.gain.exponentialRampToValueAtTime(0.18 * v, t0 + 0.030);
    g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.22);
    bp.connect(clip).connect(g).connect(ctx.destination);
    for (const f of [540 * pitchMul, 800 * pitchMul]) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(bp);
      o.start(t0); o.stop(t0 + 0.24);
    }
    return;
  }

  // Apex 2-Mode Circular Membrane Tom & Dry Hand-Percussion (Conga / Bongo / Rodeo Floor Tom)
  // Real circular drumhead overtone (1.59x Bessel J11 mode) + 6 ms palm/stick skin slap transient!
  const isTom = spec.drum === 'tom';
  const baseHz = (isTom ? Math.max(82, spec.kickHz * 2.15) : Math.max(195, spec.kickHz * 4.4)) * pitchMul;
  const decay = isTom ? 0.30 : 0.15;
  const percBus = ctx.createGain();
  const clip = ctx.createWaveShaper();
  clip.curve = getDrumClipCurve(isTom ? 0.58 : 0.48, 0.14);
  percBus.connect(clip).connect(ctx.destination);

  // Mode 1 (J01): Fundamental chest shell body with nonlinear tension pitch-drop
  const car = ctx.createOscillator();
  car.type = isTom ? 'sine' : 'triangle';
  car.frequency.setValueAtTime(baseHz * (isTom ? 2.25 : 1.85), t0);
  car.frequency.exponentialRampToValueAtTime(baseHz, t0 + (isTom ? 0.034 : 0.016));

  const mod = ctx.createOscillator();
  mod.type = 'sine';
  mod.frequency.value = baseHz * (pv % 2 === 0 ? 1.59 : 2.14);
  const modG = ctx.createGain();
  modG.gain.setValueAtTime(baseHz * (spec.percStyle === 'fm' ? 1.35 : 0.72), t0);
  modG.gain.exponentialRampToValueAtTime(1, t0 + 0.036);
  mod.connect(modG).connect(car.frequency);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.001, t0);
  g.gain.linearRampToValueAtTime((isTom ? 0.96 : 0.80) * v, t0 + 0.0014);
  g.gain.exponentialRampToValueAtTime(0.0008, t0 + decay);
  car.connect(g).connect(percBus);
  car.start(t0); mod.start(t0);
  car.stop(t0 + decay + 0.02); mod.stop(t0 + decay + 0.02);

  // Mode 2 (J11 = 1.59x): Authentic drumhead / oak-stave conga cavity harmonic
  const mode2 = ctx.createOscillator();
  mode2.type = 'sine';
  mode2.frequency.setValueAtTime(baseHz * 1.72, t0);
  mode2.frequency.exponentialRampToValueAtTime(baseHz * 1.59, t0 + 0.022);
  const g2 = ctx.createGain();
  g2.gain.setValueAtTime(0.001, t0);
  g2.gain.linearRampToValueAtTime((isTom ? 0.34 : 0.42) * v, t0 + 0.0012);
  g2.gain.exponentialRampToValueAtTime(0.0008, t0 + decay * 0.48);
  mode2.connect(g2).connect(percBus);
  mode2.start(t0); mode2.stop(t0 + decay * 0.52);

  // Layer 3: 6 ms physical palm/stick skin slap transient (cuts dead-dry in front of horns & strings!)
  const slapSrc = ctx.createBufferSource();
  slapSrc.buffer = getCrispNoise(ctx);
  const slapBp = ctx.createBiquadFilter();
  slapBp.type = 'bandpass';
  slapBp.frequency.value = isTom ? 2350 : 3200;
  slapBp.Q.value = isTom ? 1.15 : 1.35;
  const slapG = ctx.createGain();
  slapG.gain.setValueAtTime(0.001, t0);
  slapG.gain.linearRampToValueAtTime((isTom ? 0.38 : 0.44) * v, t0 + 0.0008);
  slapG.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.011);
  slapSrc.connect(slapBp).connect(slapG).connect(percBus);
  slapSrc.start(t0, 0.31 + pv * 0.09); slapSrc.stop(t0 + 0.015);
}

const clubShotCache = new Map<string, Promise<AudioBuffer>>();
const MAX_CLUB_SHOTS = 320;

/**
 * Render (or return cached) aggressive multi-layer stereo club drum one-shot `AudioBuffer`.
 * Velocity is bucketed into 2 timbre layers (soft/accent) while exact gain scales at playback.
 */
export function renderClubDrumOneShot(spec: ClubDrumRenderSpec): Promise<AudioBuffer> {
  const tv = spec.vel >= 0.65 ? 1.0 : 0.58;
  const kv = ((spec.kitVariant ?? 0) % 6 + 6) % 6;
  const key = `${spec.drum}|${Math.round(spec.kickHz)}|${spec.kickArchetype}|${spec.snareArchetype}|${spec.clapArchetype}|${spec.hatStyle}|${spec.percStyle}|${kv}|${spec.semis}|${tv}|${spec.snareCharacter ?? ''}`;
  let p = clubShotCache.get(key);
  if (p) return p;

  const isSnare = spec.drum === 'snare' || spec.drum === 'ghostSnare' || spec.drum === 'snareRoll';
  const dur =
    isSnare && spec.snareCharacter ? 1.0
    : spec.drum === 'crash' ? 1.40
      : spec.drum === 'kick' || spec.drum === 'subKick' ? 1.05
        : spec.drum === 'hatO' || spec.drum === 'ride' ? 0.55
          : 0.42;

  const off = new OfflineAudioContext(2, Math.ceil(dur * SR), SR);
  const t0 = 0.002;
  const pitchMul = Math.pow(2, (spec.semis ?? 0) / 12);

  if (spec.drum === 'kick' || spec.drum === 'subKick') {
    renderKickLayers(off, spec, t0, pitchMul, tv);
  } else if (isSnare && spec.snareCharacter) {
    renderSnareCharacter(off, spec.snareCharacter, t0, pitchMul, tv,
      spec.drum === 'ghostSnare' ? 'ghost' : spec.drum === 'snareRoll' ? 'roll' : 'main');
  } else if (isSnare) {
    renderSnareLayers(off, spec, t0, pitchMul, tv);
  } else if (spec.drum === 'clap') {
    renderClapLayers(off, spec, t0, tv);
  } else if (spec.drum === 'hatC' || spec.drum === 'hatO' || spec.drum === 'ride' || spec.drum === 'crash') {
    renderHatOrCymbalLayers(off, spec, t0, pitchMul, tv);
  } else {
    renderPercLayers(off, spec, t0, pitchMul, tv);
  }

  p = off.startRendering();
  if (isSnare && spec.snareCharacter) {
    // Level-match the designs to the clipped legacy snares the drum mix was balanced on.
    const target = 0.95 * (spec.drum === 'ghostSnare' ? 0.55 : spec.drum === 'snareRoll' ? 0.8 : 1) * (tv >= 1 ? 1 : 0.8);
    p = p.then((buf) => {
      let peak = 0;
      for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i])); }
      if (peak > 1e-5) { const g = target / peak; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= g; } }
      return buf;
    });
  }
  clubShotCache.set(key, p);
  if (clubShotCache.size > MAX_CLUB_SHOTS) {
    clubShotCache.delete(clubShotCache.keys().next().value as string);
  }
  return p;
}

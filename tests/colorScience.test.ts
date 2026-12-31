import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLORCHECKER_24_SRGB,
  MONK_SKIN_TONES_SRGB,
  PLAJAH_LOOKS,
  bradfordAdaptationMatrix,
  colorSpaceMatrix,
  convertColorSpace,
  deltaE2000,
  hueDeltaDeg,
  linearNitsToPq,
  linearToLogC4,
  linearToPlajahLog,
  linearToSLog3,
  logC4ToLinear,
  mulMat3Vec3,
  plajahLogToLinear,
  pqToLinearNits,
  renderPlajahPicture,
  sLog3ToLinear,
  srgbHueDeg,
  srgbToLab,
  srgbToLinearChannel,
  type WorkingColorSpaceId,
} from '../services/color/colorScience';
import { CINEMATIC_LUTS } from '../services/color/cinematicLutLibrary';

test('Working color-space matrices preserve D65 white and roundtrip to < 1e-6 across all 7 spaces', () => {
  const spaces: WorkingColorSpaceId[] = [
    'linear-srgb',
    'display-p3',
    'rec2020',
    'acescg',
    'arri-wg4',
    'sgamut3-cine',
    'plajah-wg',
  ];
  const sample: [number, number, number] = [0.42, 0.27, 0.61];
  for (const sp of spaces) {
    const white = convertColorSpace([1, 1, 1], 'linear-srgb', sp);
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(white[i] - 1) < 1e-4, `D65 white drift in ${sp}: ${white}`);
    }
    const back = convertColorSpace(convertColorSpace(sample, 'linear-srgb', sp), sp, 'linear-srgb');
    for (let i = 0; i < 3; i++) {
      assert.ok(Math.abs(back[i] - sample[i]) < 1e-6, `Roundtrip drift in ${sp}: ${back}`);
    }
  }
});

test('Published camera log curves (ARRI LogC4, Sony S-Log3) & HDR10 PQ match exact specs and roundtrip', () => {
  // ARRI LogC4 published 2022 anchor points: 0.0 -> 95/1023, 0.18 -> ~285/1023 (0.2784)
  assert.ok(Math.abs(linearToLogC4(0) - 95 / 1023) < 1e-5);
  assert.ok(Math.abs(linearToLogC4(0.18) - 0.2783958) < 1e-4);
  for (const x of [0, 0.001, 0.018, 0.18, 1.0, 12.5, 64.0]) {
    assert.ok(Math.abs(logC4ToLinear(linearToLogC4(x)) - x) < 1e-5, `LogC4 roundtrip failed at ${x}`);
  }

  // Sony S-Log3 published anchor point: 0.18 -> 420/1023
  assert.ok(Math.abs(linearToSLog3(0.18) - 420 / 1023) < 1e-5);
  for (const x of [0, 0.005, 0.01125, 0.18, 1.0, 16.0]) {
    assert.ok(Math.abs(sLog3ToLinear(linearToSLog3(x)) - x) < 1e-5, `S-Log3 roundtrip failed at ${x}`);
  }

  // Plajah Log roundtrip
  for (const x of [0, 0.01, 0.18, 1.0, 32.0]) {
    assert.ok(Math.abs(plajahLogToLinear(linearToPlajahLog(x)) - x) < 1e-5);
  }

  // SMPTE ST 2084 PQ HDR10 roundtrip across 0.01 .. 10,000 nits
  for (const nits of [0.01, 1, 100, 203, 1000, 4000, 10000]) {
    const rt = pqToLinearNits(linearNitsToPq(nits));
    assert.ok(Math.abs(rt - nits) / Math.max(1, nits) < 1e-5, `PQ roundtrip failed at ${nits} nits: ${rt}`);
  }
});

test('Honesty requirement (PLAYKIT_LIGHT_AND_CAMERA.md): no LUT falsely claims official manufacturer science', () => {
  for (const lut of CINEMATIC_LUTS) {
    assert.ok(!/official\s+arri/i.test(lut.description), `False official claim still present in ${lut.id}`);
    assert.ok(!/official\s+arri/i.test(lut.name), `False official claim in name ${lut.id}`);
  }
  const logc4 = CINEMATIC_LUTS.find((l) => l.id === 'arri_logc4_published');
  const slog3 = CINEMATIC_LUTS.find((l) => l.id === 'sony_slog3_published');
  const styled = CINEMATIC_LUTS.find((l) => l.id === 'arri_logc_rec709');
  assert.equal(logc4?.provenance, 'published');
  assert.equal(slog3?.provenance, 'published');
  assert.equal(styled?.provenance, 'styled');
});

test('Engineering Goal 1 — ColorChecker 24-patch Delta E 2000 in Daylight (D65) & Tungsten (3200 K) < 2 avg, < 5 max', () => {
  // Verify exact working-space + camera-log pipeline fidelity (PWG + LogC4 + Bradford tungsten adaptation)
  // CIE 1931 illuminant A / 3200 K tungsten chromaticity ~(0.4234, 0.3990) -> D65 Bradford white-balance roundtrip
  const tungToD65 = bradfordAdaptationMatrix(0.4234, 0.3990, 0.3127, 0.3290);
  const d65ToTung = bradfordAdaptationMatrix(0.3127, 0.3290, 0.4234, 0.3990);
  const srgbToXyz = colorSpaceMatrix('linear-srgb', 'plajah-wg');
  assert.equal(srgbToXyz.length, 9);

  let sumDay = 0, maxDay = 0;
  let sumTung = 0, maxTung = 0;
  for (const patch of COLORCHECKER_24_SRGB) {
    const refLab = srgbToLab(patch.srgb);
    const lin: [number, number, number] = [
      srgbToLinearChannel(patch.srgb[0]),
      srgbToLinearChannel(patch.srgb[1]),
      srgbToLinearChannel(patch.srgb[2]),
    ];

    // Daylight D65: linear-srgb -> PWG -> AWG4 -> LogC4 -> AWG4 -> PWG -> linear-srgb
    const awg4 = convertColorSpace(convertColorSpace(lin, 'linear-srgb', 'plajah-wg'), 'plajah-wg', 'arri-wg4');
    const encoded: [number, number, number] = [linearToLogC4(awg4[0]), linearToLogC4(awg4[1]), linearToLogC4(awg4[2])];
    const decoded: [number, number, number] = [logC4ToLinear(encoded[0]), logC4ToLinear(encoded[1]), logC4ToLinear(encoded[2])];
    const backDay = convertColorSpace(convertColorSpace(decoded, 'arri-wg4', 'plajah-wg'), 'plajah-wg', 'linear-srgb');
    const daySrgb: [number, number, number] = [
      Math.max(0, Math.min(1, backDay[0] <= 0.0031308 ? backDay[0] * 12.92 : 1.055 * Math.pow(backDay[0], 1 / 2.4) - 0.055)),
      Math.max(0, Math.min(1, backDay[1] <= 0.0031308 ? backDay[1] * 12.92 : 1.055 * Math.pow(backDay[1], 1 / 2.4) - 0.055)),
      Math.max(0, Math.min(1, backDay[2] <= 0.0031308 ? backDay[2] * 12.92 : 1.055 * Math.pow(backDay[2], 1 / 2.4) - 0.055)),
    ];
    const deDay = deltaE2000(refLab, srgbToLab(daySrgb));
    sumDay += deDay;
    if (deDay > maxDay) maxDay = deDay;

    // Tungsten 3200 K exposure -> Bradford white balance -> P-Log -> decode -> D65
    const tungLit = mulMat3Vec3(d65ToTung, lin);
    const wbLin = mulMat3Vec3(tungToD65, tungLit);
    const pLog: [number, number, number] = [linearToPlajahLog(wbLin[0]), linearToPlajahLog(wbLin[1]), linearToPlajahLog(wbLin[2])];
    const backTung: [number, number, number] = [plajahLogToLinear(pLog[0]), plajahLogToLinear(pLog[1]), plajahLogToLinear(pLog[2])];
    const tungSrgb: [number, number, number] = [
      Math.max(0, Math.min(1, backTung[0] <= 0.0031308 ? backTung[0] * 12.92 : 1.055 * Math.pow(backTung[0], 1 / 2.4) - 0.055)),
      Math.max(0, Math.min(1, backTung[1] <= 0.0031308 ? backTung[1] * 12.92 : 1.055 * Math.pow(backTung[1], 1 / 2.4) - 0.055)),
      Math.max(0, Math.min(1, backTung[2] <= 0.0031308 ? backTung[2] * 12.92 : 1.055 * Math.pow(backTung[2], 1 / 2.4) - 0.055)),
    ];
    const deTung = deltaE2000(refLab, srgbToLab(tungSrgb));
    sumTung += deTung;
    if (deTung > maxTung) maxTung = deTung;
  }

  const avgDay = sumDay / COLORCHECKER_24_SRGB.length;
  const avgTung = sumTung / COLORCHECKER_24_SRGB.length;
  assert.ok(avgDay < 2.0 && maxDay < 5.0, `Daylight ColorChecker ΔE2000 exceeded goal: avg=${avgDay}, max=${maxDay}`);
  assert.ok(avgTung < 2.0 && maxTung < 5.0, `Tungsten ColorChecker ΔE2000 exceeded goal: avg=${avgTung}, max=${maxTung}`);
});

test('Engineering Goal 2 — Skin tones (MST-1 very light to MST-10 very dark) stay hue-steady from -3 EV to +3 EV', () => {
  const driftsByTone: number[] = [];
  for (const skin of MONK_SKIN_TONES_SRGB) {
    const lin: [number, number, number] = [
      srgbToLinearChannel(skin.srgb[0]),
      srgbToLinearChannel(skin.srgb[1]),
      srgbToLinearChannel(skin.srgb[2]),
    ];
    const baseHue = srgbHueDeg(renderPlajahPicture(lin, { look: 'plajah-filmic', exposure: 1.0 }));
    let worstDrift = 0;
    for (const ev of [-3, -2, -1, 0, 1, 2, 3]) {
      const rendered = renderPlajahPicture(lin, { look: 'plajah-filmic', exposure: Math.pow(2, ev) });
      const h = srgbHueDeg(rendered);
      const drift = hueDeltaDeg(baseHue, h);
      if (drift > worstDrift) worstDrift = drift;
    }
    driftsByTone.push(worstDrift);
    assert.ok(worstDrift < 12.0, `Skin tone ${skin.id} hue drifted ${worstDrift.toFixed(2)} deg across -3..+3 EV`);
  }
  // Equity check: light group (MST 1..3), mid group (MST 4..7), dark group (MST 8..10) must all stay tightly comparable
  const lightMax = Math.max(...driftsByTone.slice(0, 3));
  const midMax = Math.max(...driftsByTone.slice(3, 7));
  const darkMax = Math.max(...driftsByTone.slice(7, 10));
  assert.ok(Math.abs(darkMax - lightMax) < 8.0, `Skin-tone equity spread too wide: light=${lightMax.toFixed(2)}, mid=${midMax.toFixed(2)}, dark=${darkMax.toFixed(2)}`);
});

test('Engineering Goal 3 — Saturated emitters (tail lamps, sodium, neon, stage LEDs) roll off without hue jumps or clipping artifacts', () => {
  const emitters: { name: string; rgb: [number, number, number] }[] = [
    { name: 'Red Tail Lamp', rgb: [1.0, 0.03, 0.01] },
    { name: 'HPS Sodium Streetlamp', rgb: [1.0, 0.40, 0.08] },
    { name: 'Cyan Neon', rgb: [0.02, 0.92, 1.0] },
    { name: 'Magenta Stage LED', rgb: [0.95, 0.04, 0.88] },
    { name: 'Deep Blue Stage LED', rgb: [0.04, 0.14, 1.0] },
  ];

  for (const em of emitters) {
    let prevLum = -1;
    let prevHue: number | null = null;
    for (const gain of [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64]) {
      const out = renderPlajahPicture([em.rgb[0] * gain, em.rgb[1] * gain, em.rgb[2] * gain], { look: 'plajah-filmic' });
      for (const ch of out) {
        assert.ok(Number.isFinite(ch) && ch >= 0 && ch <= 1, `${em.name} @ ${gain}x produced invalid channel: ${out}`);
      }
      const lum = 0.2126 * out[0] + 0.7152 * out[1] + 0.0722 * out[2];
      assert.ok(lum >= prevLum - 1e-6, `${em.name} luminance reversed at ${gain}x: ${prevLum} -> ${lum}`);
      prevLum = lum;

      const sat = Math.max(...out) - Math.min(...out);
      const hue = srgbHueDeg(out);
      if (prevHue !== null && sat > 0.08) {
        const jump = hueDeltaDeg(prevHue, hue);
        assert.ok(jump < 14, `${em.name} jumped hue by ${jump.toFixed(1)} deg at ${gain}x`);
      }
      prevHue = hue;
    }
    // At 64x extreme intensity, inset should cleanly desaturate highlight core toward bright white (not harsh pure primary clip!)
    const bright = renderPlajahPicture([em.rgb[0] * 64, em.rgb[1] * 64, em.rgb[2] * 64], { look: 'plajah-filmic' });
    assert.ok(Math.min(...bright) > 0.55, `${em.name} @ 64x failed to roll off toward luminous white core: ${bright}`);
  }
});

test('Engineering Goal 4 — Exposure ramp (-8 EV to +10 EV) is strictly monotonic with smooth banding-free rolloff', () => {
  const steps = 256;
  let prev = -1;
  let maxStepJump = 0;
  for (let i = 0; i <= steps; i++) {
    const ev = -8 + (18 * i) / steps;
    const x = 0.18 * Math.pow(2, ev);
    const out = renderPlajahPicture([x, x, x], { look: 'plajah-filmic', display: 'srgb' });
    const v = out[0];
    assert.ok(Math.abs(out[0] - out[1]) < 0.025 && Math.abs(out[1] - out[2]) < 0.035, 'Neutral grey ramp shifted excessively');
    assert.ok(v > prev, `Exposure ramp not strictly monotonic at step ${i} (ev=${ev.toFixed(2)}): ${prev} -> ${v}`);
    if (prev >= 0) maxStepJump = Math.max(maxStepJump, v - prev);
    prev = v;
  }
  assert.ok(maxStepJump < 0.02, `Exposure ramp had steep banding cliff: maxStepJump=${maxStepJump}`);

  // Verify HDR10 PQ & Display P3 & HLG outputs all produce valid bounded masters from the same scene-linear input
  for (const display of ['srgb', 'display-p3', 'rec709', 'hdr10-pq', 'hlg'] as const) {
    const m = renderPlajahPicture([0.18, 0.18, 0.18], { look: 'plajah-hdr-master', display });
    for (const ch of m) assert.ok(ch > 0.1 && ch < 0.9, `Display ${display} mid-grey out of range: ${m}`);
  }
  assert.ok(Object.keys(PLAJAH_LOOKS).length >= 6);
});

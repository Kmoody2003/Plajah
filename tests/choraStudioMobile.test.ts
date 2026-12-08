import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LatencyEstimator,
  buildPairingUrl,
  classifyStudioLayout,
  computeTapTimingOffsetMs,
  computeTouchVelocity,
  decodeBinaryMidiMessage,
  decodeWireMessage,
  encodeBinaryMidiMessage,
  encodeWireMessage,
  formatPairingCode,
  generatePairingCode,
  generateQrMatrix,
  isValidPairingCode,
  normalizePairingCode,
  parsePairingCodeFromUrl,
  type MixerStateMessage,
  type NoteOnMessage,
  type TransportMessage,
} from '../services/melos/wirelessStudioLink';

// ── 1. Velocity Mapping (Pressure + Y-axis fallback + curves) ────────────────

test('computeTouchVelocity: uses hardware touch pressure when genuinely reported', () => {
  const light = computeTouchVelocity({ yRatio: 0.9, pressure: 0.2, pointerType: 'touch', mode: 'pressure' });
  const heavy = computeTouchVelocity({ yRatio: 0.9, pressure: 0.85, pointerType: 'touch', mode: 'pressure' });
  assert.equal(light.source, 'pressure');
  assert.equal(heavy.source, 'pressure');
  assert.ok(heavy.velocity > light.velocity, `expected heavy (${heavy.velocity}) > light (${light.velocity})`);
  assert.ok(light.velocity >= 1 && heavy.velocity <= 127);
});

test('computeTouchVelocity: falls back to Y-axis position when pressure is absent, mouse, or unsupported 0/1', () => {
  const mouseTop = computeTouchVelocity({ yRatio: 0.05, pressure: 0.5, pointerType: 'mouse', mode: 'pressure' });
  const mouseBottom = computeTouchVelocity({ yRatio: 0.95, pressure: 0.5, pointerType: 'mouse', mode: 'pressure' });
  assert.equal(mouseTop.source, 'position');
  assert.equal(mouseBottom.source, 'position');
  assert.ok(mouseTop.velocity > mouseBottom.velocity, 'top of pad should hit harder than bottom');

  const noPressureTop = computeTouchVelocity({ yRatio: 0, pressure: 0, pointerType: 'touch' });
  const constantOneBottom = computeTouchVelocity({ yRatio: 1, pressure: 1, pointerType: 'touch' });
  assert.equal(noPressureTop.source, 'position');
  assert.equal(constantOneBottom.source, 'position');
  assert.equal(noPressureTop.velocity, 127);
  assert.ok(constantOneBottom.velocity >= 1 && constantOneBottom.velocity <= 30);
});

test('computeTouchVelocity: supports fixed mode and soft/medium/hard velocity curves', () => {
  const fixed = computeTouchVelocity({ yRatio: 0.9, pressure: 0.1, mode: 'fixed', fixedVelocity: 108 });
  assert.equal(fixed.source, 'fixed');
  assert.equal(fixed.velocity, 108);

  const soft = computeTouchVelocity({ yRatio: 0.5, mode: 'position', curve: 'soft' });
  const med = computeTouchVelocity({ yRatio: 0.5, mode: 'position', curve: 'medium' });
  const hard = computeTouchVelocity({ yRatio: 0.5, mode: 'position', curve: 'hard' });
  assert.ok(soft.velocity > med.velocity && med.velocity > hard.velocity, 'soft curve boosts mid velocity, hard attenuates');
});

// ── 2. Pairing Code Generation, Validation, URL & QR Matrix ──────────────────

test('pairing code generation, formatting, validation, and URL parsing', () => {
  const seen = new Set<string>();
  for (let i = 0; i < 20; i++) {
    const code = generatePairingCode();
    assert.equal(code.length, 6);
    assert.ok(isValidPairingCode(code), `generated code ${code} must be valid`);
    assert.match(code, /^[1-9][0-9]{5}$/, 'numeric 6-digit code never starts with 0');
    seen.add(code);
  }
  assert.ok(seen.size > 10, 'codes should have high entropy');

  assert.equal(normalizePairingCode('482-913'), '482913');
  assert.equal(normalizePairingCode(' ab 9x12 '), 'AB9X12');
  assert.equal(formatPairingCode('482913'), '482 913');
  assert.equal(isValidPairingCode('482 913'), true);
  assert.equal(isValidPairingCode('12345'), false);
  assert.equal(isValidPairingCode(''), false);

  const url = buildPairingUrl('482913', 'https://plajah.com/studio?tab=beats');
  assert.ok(url.includes('studioPair=482913'));
  assert.equal(parsePairingCodeFromUrl(url), '482913');
  assert.equal(parsePairingCodeFromUrl('?studioPair=482%20913'), '482913');
  assert.equal(parsePairingCodeFromUrl('?studioPair=BAD'), null);
});

test('generateQrMatrix produces a valid square QR grid with 7x7 corner finder patterns', () => {
  const url = buildPairingUrl('482913', 'https://plajah.com/');
  const grid = generateQrMatrix(url);
  const n = grid.length;
  assert.ok(n >= 21 && (n - 17) % 4 === 0, `QR dimension ${n} should follow 4*V + 17`);
  assert.equal(grid[0].length, n);
  // Top-left 7x7 finder outer dark ring & 3x3 center core
  assert.equal(grid[0][0], true);
  assert.equal(grid[0][6], true);
  assert.equal(grid[1][1], false);
  assert.equal(grid[3][3], true);
  // Top-right & bottom-left finder centers
  assert.equal(grid[3][n - 4], true);
  assert.equal(grid[n - 4][3], true);
});

// ── 3. Compact Binary & JSON Wireless MIDI Codec ─────────────────────────────

test('binary MIDI codec round-trips note_on, note_off, cc, pitch_bend, ping, and pong', () => {
  const noteOn: NoteOnMessage = {
    type: 'note_on',
    pad: 5,
    note: 41,
    vel: 118,
    bank: 1,
    seq: 42,
    ts: 123456,
  };
  const binOn = encodeBinaryMidiMessage(noteOn);
  assert.ok(binOn instanceof Uint8Array && binOn.byteLength === 12);
  const decOn = decodeBinaryMidiMessage(binOn);
  assert.deepEqual(decOn, noteOn);

  const noteOff = { type: 'note_off' as const, pad: 5, note: 41, bank: 1, seq: 43, ts: 123520 };
  const decOff = decodeWireMessage(encodeBinaryMidiMessage(noteOff)!);
  assert.deepEqual(decOff, noteOff);

  const cc = { type: 'cc' as const, cc: 74, value: 96, ts: 123600 };
  const decCc = decodeWireMessage(encodeBinaryMidiMessage(cc)!);
  assert.deepEqual(decCc, cc);

  const bend = { type: 'pitch_bend' as const, value: -0.5, ts: 123700 };
  const decBend = decodeWireMessage(encodeBinaryMidiMessage(bend)!);
  assert.equal(decBend?.type, 'pitch_bend');
  if (decBend?.type === 'pitch_bend') {
    assert.ok(Math.abs(decBend.value - -0.5) < 0.002);
  }

  const pong = { type: 'pong' as const, id: 7, t0: 1000.5, t1: 1006.25 };
  const decPong = decodeBinaryMidiMessage(encodeBinaryMidiMessage(pong)!);
  assert.deepEqual(decPong, pong);
});

test('compact JSON wire codec round-trips transport, mixer_state, mixer_set, and rejects invalid payloads', () => {
  const tr: TransportMessage = { type: 'transport', action: 'bpm', bpm: 92.5, ts: 5000 };
  assert.deepEqual(decodeWireMessage(encodeWireMessage(tr)), tr);

  const ms: MixerStateMessage = {
    type: 'mixer_state',
    projectName: 'Night Drive',
    keyLabel: 'F minor',
    bpm: 92,
    bar: 13,
    beats: 49.5,
    running: true,
    recording: false,
    loopOn: true,
    metronomeOn: false,
    activeBank: 0,
    padNames: ['Kick Low', 'Snare Velvet'],
    tracks: [
      { id: 'group:0', name: 'Drums', color: '#FF8C00', kind: 'group', gainDb: -1.5, pan: 0, mute: false, solo: true, level: 0.7 },
    ],
    markers: [{ id: 's1', title: 'Chorus', startBeats: 48, color: '#D40055' }],
    lyrics: [{ id: 'l1', bar: 12, text: 'Headlights cutting through the rain' }],
    chords: ['i', 'ii°', 'III', 'iv', 'v', 'VI', 'VII'],
    ts: 9000,
  };
  const decodedMs = decodeWireMessage(encodeWireMessage(ms));
  assert.deepEqual(decodedMs, ms);

  const setMsg = { type: 'mixer_set' as const, targetId: 'group:0', kind: 'group' as const, gainDb: -3.2, mute: true, ts: 9100 };
  assert.deepEqual(decodeWireMessage(encodeWireMessage(setMsg)), setMsg);

  assert.equal(decodeWireMessage('not json{{{'), null);
  assert.equal(decodeWireMessage(new Uint8Array([0, 1, 2])), null);
});

// ── 4. RTT Latency, Clock Offset & Tap Calibration ───────────────────────────

test('LatencyEstimator computes median RTT, one-way latency, jitter, clock offset, and quality tier', () => {
  const est = new LatencyEstimator(12);
  assert.equal(est.rttMs, null);
  assert.equal(est.quality, 'unknown');

  // Simulate direct Wi-Fi pings: remote clock is +50ms ahead of local clock
  est.recordPong(1000, 1056, 1012); // rtt = 12ms, offset = +50ms
  est.recordPong(2000, 2055, 2010); // rtt = 10ms, offset = +50ms (lowest RTT)
  est.recordPong(3000, 3070, 3040); // rtt = 40ms spike
  est.recordPong(4000, 4056, 4012); // rtt = 12ms
  est.recordPong(5000, 5057, 5014); // rtt = 14ms

  assert.equal(est.rttMs, 12); // median immune to 40ms spike
  assert.equal(est.oneWayMs, 6);
  assert.equal(est.clockOffsetMs, 50);
  assert.equal(est.quality, 'direct');
  assert.ok(est.jitterMs > 0);

  // Reject impossible negative RTT
  assert.equal(est.recordPong(5000, 5000, 4990), null);

  // 8-tap timing calibration trims outliers
  const offset = computeTapTimingOffsetMs([-6, -5, -7, -6, -8, -5, -45, 28]);
  assert.ok(offset >= -8 && offset <= -5, `trimmed tap offset should be near -6ms, got ${offset}`);
});

// ── 5. Responsive Layout Mode Classification ─────────────────────────────────

test('classifyStudioLayout distinguishes portrait, landscape, foldable, and desktop accurately', () => {
  // Phone portrait (< 640px portrait, e.g. iPhone 390×844, Pixel 412×915)
  assert.equal(classifyStudioLayout(390, 844), 'phone-portrait');
  assert.equal(classifyStudioLayout(412, 915), 'phone-portrait');
  assert.equal(classifyStudioLayout(580, 900), 'phone-portrait');

  // Phone landscape (max-height <= 520px & landscape, e.g. 844×390, 667×375, 915×412)
  assert.equal(classifyStudioLayout(844, 390), 'phone-landscape');
  assert.equal(classifyStudioLayout(667, 375), 'phone-landscape');
  assert.equal(classifyStudioLayout(915, 412), 'phone-landscape');

  // Foldable open (~760px–1024px near-square two-pane, e.g. 1000×800, 840×820, or native hinge)
  assert.equal(classifyStudioLayout(1000, 800), 'foldable');
  assert.equal(classifyStudioLayout(840, 820), 'foldable');
  assert.equal(classifyStudioLayout(768, 900), 'foldable');
  assert.equal(classifyStudioLayout(1100, 780, { foldMode: 'book' }), 'foldable');
  assert.equal(classifyStudioLayout(1200, 800, { foldPosture: 'spanning' }), 'foldable');

  // Desktop (>= 1025px wide, full height)
  assert.equal(classifyStudioLayout(1280, 800), 'desktop');
  assert.equal(classifyStudioLayout(1440, 900), 'desktop');
  assert.equal(classifyStudioLayout(1920, 1080), 'desktop');
});

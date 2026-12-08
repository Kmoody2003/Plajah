import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFabulaViewport,
  evaluateMobileCaptionQc,
  formatFabulaTimecode,
  formatRulerTick,
  getFabulaViewportInfo,
  isDropFrameCapable,
} from '../services/fabula/mobileLayout.ts';
import {
  REMOTE_PROTOCOL_VERSION,
  applyJogFramesToPlayhead,
  computeAngleFromCenter,
  computeJogFrameDelta,
  createCommandEnvelope,
  createStateEnvelope,
  deserializeRemoteMessage,
  formatPairingCode,
  generatePairingCode,
  isValidPairingCode,
  isValidRemoteCommand,
  normalizeAngleDelta,
  normalizePairingCode,
  serializeRemoteMessage,
  type RemoteSessionState,
} from '../services/fabula/secondScreenRemote.ts';

// ── 1. Viewport Classification ───────────────────────────────────────────────

test('classifies phone portrait, phone landscape, foldable, and desktop viewports', () => {
  // Phone portrait
  assert.equal(classifyFabulaViewport(390, 844), 'phone-portrait');
  assert.equal(classifyFabulaViewport(430, 932), 'phone-portrait');
  assert.equal(classifyFabulaViewport(360, 740), 'phone-portrait');
  assert.equal(classifyFabulaViewport(700, 900), 'phone-portrait');

  // Phone landscape
  assert.equal(classifyFabulaViewport(844, 390), 'phone-landscape');
  assert.equal(classifyFabulaViewport(932, 430), 'phone-landscape');
  assert.equal(classifyFabulaViewport(667, 375), 'phone-landscape');
  assert.equal(classifyFabulaViewport(740, 360), 'phone-landscape');

  // Foldable open (~760–1024px)
  assert.equal(classifyFabulaViewport(884, 1000), 'foldable');
  assert.equal(classifyFabulaViewport(760, 900), 'foldable');
  assert.equal(classifyFabulaViewport(1024, 768), 'foldable');
  assert.equal(classifyFabulaViewport(820, 720), 'foldable');

  // Desktop (>1024px)
  assert.equal(classifyFabulaViewport(1280, 800), 'desktop');
  assert.equal(classifyFabulaViewport(1440, 900), 'desktop');
  assert.equal(classifyFabulaViewport(1920, 1080), 'desktop');
  assert.equal(classifyFabulaViewport(1025, 700), 'desktop');

  // Defensive fallback on invalid dimensions
  assert.equal(classifyFabulaViewport(0, 800), 'desktop');
  assert.equal(classifyFabulaViewport(NaN, 800), 'desktop');
  assert.equal(classifyFabulaViewport(-100, 500), 'desktop');
});

test('getFabulaViewportInfo derives touch and compact flags accurately', () => {
  const port = getFabulaViewportInfo(390, 844);
  assert.equal(port.isTouchLayout, true);
  assert.equal(port.isCompact, true);

  const fold = getFabulaViewportInfo(884, 1000);
  assert.equal(fold.isTouchLayout, true);
  assert.equal(fold.isCompact, false);

  const desk = getFabulaViewportInfo(1440, 900);
  assert.equal(desk.isTouchLayout, false);
  assert.equal(desk.isCompact, false);
});

// ── 2. SMPTE Timecode Formatting & Caption QC ────────────────────────────────

test('formats NDF and SMPTE drop-frame timecodes accurately', () => {
  assert.equal(isDropFrameCapable(29.97), true);
  assert.equal(isDropFrameCapable(59.94), true);
  assert.equal(isDropFrameCapable(24), false);

  assert.equal(formatFabulaTimecode(0, 24, false), '00:00:00:00');
  assert.equal(formatFabulaTimecode(1.5, 24, false), '00:00:01:12');
  assert.equal(formatFabulaTimecode(3661.25, 24, false), '01:01:01:06');
  assert.equal(formatFabulaTimecode(72.5, 24, false, true), '01:12:12');

  // Drop-frame 29.97 uses semicolon separator and drops frames 00 & 01 at 1:00
  const tcAt1Min = formatFabulaTimecode(1800 * (1001 / 30000), 29.97, true);
  assert.equal(tcAt1Min, '00:01:00;02');

  // Negative and NaN clamp cleanly to zero
  assert.equal(formatFabulaTimecode(-5, 30, false), '00:00:00:00');
  assert.equal(formatFabulaTimecode(NaN, 30, false), '00:00:00:00');
  assert.equal(formatRulerTick(72), '01:12');
});

test('evaluates mobile CEA-608 caption QC metrics', () => {
  const qc = evaluateMobileCaptionQc(
    [
      { id: '1', startSec: 0, endSec: 2, text: 'Let every voice\nbe heard in this house.' },
      // 1-frame gap at 30fps (< 2 frames)
      { id: '2', startSec: 2 + 1 / 30, endSec: 3, text: 'Amen.' },
    ],
    30,
    2,
  );
  assert.equal(qc.cpsOk, true);
  assert.equal(qc.lineLenOk, true);
  assert.equal(qc.shortGapCount, 1);

  const longLine = evaluateMobileCaptionQc(
    [{ startSec: 0, endSec: 1, text: 'This single caption line definitely exceeds thirty-two characters.' }],
    30,
  );
  assert.equal(longLine.lineLenOk, false);
  assert.equal(longLine.cpsOk, false);
});

// ── 3. Rotary Jog Wheel Delta-to-Frame Scrub Math ────────────────────────────

test('normalizes angular deltas across the -pi/+pi seam without jumping', () => {
  // Stepping from +170° to -170° is +20° forward, not -340° backward
  const a1 = (170 * Math.PI) / 180;
  const a2 = (-170 * Math.PI) / 180;
  const delta = normalizeAngleDelta(a2 - a1);
  assert.ok(Math.abs(delta - (20 * Math.PI) / 180) < 1e-9);

  // Reverse crossing: -170° to +170° is -20°
  const rev = normalizeAngleDelta(a1 - a2);
  assert.ok(Math.abs(rev + (20 * Math.PI) / 180) < 1e-9);

  assert.ok(Math.abs(computeAngleFromCenter(10, 0, 0, 0) - 0) < 1e-9);
  assert.ok(Math.abs(computeAngleFromCenter(0, 10, 0, 0) - Math.PI / 2) < 1e-9);
});

test('converts rotary jog deltas into frame-accurate steps with remainder carry-over', () => {
  // 24 frames per revolution: 15° (π/12) = exactly 1 frame
  const step1 = computeJogFrameDelta(Math.PI / 12, 0, 24, 24);
  assert.equal(step1.frames, 1);
  assert.ok(Math.abs(step1.remainder) < 1e-9);
  assert.ok(Math.abs(step1.deltaSec - 1 / 24) < 1e-9);

  // Two half-frame micro-movements (7.5° each) accumulate cleanly to emit 1 frame
  const half1 = computeJogFrameDelta(Math.PI / 24, 0, 24, 24);
  assert.equal(half1.frames, 0);
  assert.ok(Math.abs(half1.remainder - 0.5) < 1e-9);

  const half2 = computeJogFrameDelta(Math.PI / 24, half1.remainder, 24, 24);
  assert.equal(half2.frames, 1);
  assert.ok(Math.abs(half2.remainder) < 1e-9);

  // Negative drag steps backward cleanly
  const back = computeJogFrameDelta(-Math.PI / 6, 0, 30, 24);
  assert.equal(back.frames, -2);
  assert.ok(Math.abs(back.deltaSec + 2 / 30) < 1e-9);
});

test('applies jog frame deltas to playhead with clamping', () => {
  assert.equal(applyJogFramesToPlayhead(10, 12, 24, 60), 10.5);
  assert.equal(applyJogFramesToPlayhead(0.1, -10, 24, 60), 0);
  assert.equal(applyJogFramesToPlayhead(59.9, 10, 24, 60), 60);
});

// ── 4. Second-Screen Pairing & Command Serialization ─────────────────────────

test('generates, normalizes, formats, and validates 6-character pairing codes', () => {
  const code = generatePairingCode(() => 0.5);
  assert.equal(code.length, 6);
  assert.equal(isValidPairingCode(code), true);
  assert.equal(normalizePairingCode(' k7m-9p2 '), 'K7M9P2');
  assert.equal(formatPairingCode('k7m9p2'), 'K7M · 9P2');
  assert.equal(isValidPairingCode('ABC'), false);
});

test('serializes and deserializes second-screen commands and session state safely', () => {
  const cmdEnv = createCommandEnvelope(
    'k7m-9p2',
    'comp_1',
    { type: 'addMarker', color: '#00DAF3', label: 'B-Roll cutaway' },
    'cmd_42',
    1700000000000,
  );
  const raw = serializeRemoteMessage(cmdEnv);
  const parsed = deserializeRemoteMessage(raw);
  assert.ok(parsed && parsed.kind === 'cmd');
  assert.equal(parsed.v, REMOTE_PROTOCOL_VERSION);
  assert.equal(parsed.room, 'K7M9P2');
  assert.deepEqual(parsed.payload, { type: 'addMarker', color: '#00DAF3', label: 'B-Roll cutaway' });

  // Round-trip jog, shuttle, split, and clip insert commands
  for (const cmd of [
    { type: 'jog' as const, frames: -4 },
    { type: 'shuttle' as const, rate: 2 },
    { type: 'splitAtPlayhead' as const },
    { type: 'insertClip' as const, assetId: 'asset_99' },
    { type: 'jumpEdit' as const, dir: 1 as const },
  ]) {
    const out = deserializeRemoteMessage(
      serializeRemoteMessage(createCommandEnvelope('K7M9P2', 'comp_1', cmd, 'id1', 1234)),
    );
    assert.ok(out && out.kind === 'cmd');
    assert.deepEqual(out.payload, cmd);
  }

  // Round-trip host state snapshot
  const snap: RemoteSessionState = {
    projectId: 'p1',
    projectTitle: 'Sunday Service',
    sequenceTitle: 'Highlights',
    playhead: 72.25,
    durationSec: 222,
    playing: true,
    rate: 1,
    fps: 29.97,
    dropFrame: true,
    aspect: '16:9',
    activeCaption: 'Let every voice be heard.',
    activeSpeaker: 'PASTOR',
    activeClipLabel: 'Pastor · close',
    tally: 'playing',
    clipsCount: 8,
    markers: [{ id: 'm1', t: 12.5, color: '#FF8C00' }],
    mediaBin: [{ id: 'a1', name: 'Choir Wide.mp4', type: 'video', duration: 18 }],
    updatedAt: 1700000000000,
  };
  const stOut = deserializeRemoteMessage(
    serializeRemoteMessage(createStateEnvelope('K7M9P2', 'host_1', snap, 'st1', 1700000000000)),
  );
  assert.ok(stOut && stOut.kind === 'state');
  assert.equal(stOut.payload.activeCaption, 'Let every voice be heard.');
  assert.equal(stOut.payload.playhead, 72.25);
});

test('rejects malformed or out-of-spec second-screen payloads', () => {
  assert.equal(deserializeRemoteMessage('{not-json'), null);
  assert.equal(deserializeRemoteMessage(null), null);
  assert.equal(isValidRemoteCommand({ type: 'unknown' }), false);
  assert.equal(isValidRemoteCommand({ type: 'shuttle', rate: 99 }), false);
  assert.equal(isValidRemoteCommand({ type: 'seek', timeSec: -5 }), false);
  assert.equal(isValidRemoteCommand({ type: 'insertClip', assetId: '   ' }), false);
  assert.equal(
    deserializeRemoteMessage(
      JSON.stringify({ v: 99, room: 'K7M9P2', id: '1', sender: 'a', ts: 1, kind: 'cmd', payload: { type: 'play' } }),
    ),
    null,
  );
});

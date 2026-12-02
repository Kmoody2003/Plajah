// Closed captions inside MPEG-2 video (A/53 GA94 + DVD line 21).
// Pure tests run everywhere; the end-to-end ones run the app's exact ffmpeg arguments and need an
// FFmpeg 8 build in PLAJAH_FFMPEG (the desktop app bundles one: node scripts/fetchFfmpeg.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { a53UserData, dvdUserData, insertCaptionsIntoEs, pairsFromTriples, rateFromCode, readCaptionsFromEs } from '../services/crossover/captions/mpeg2cc.ts';
import { verifyEmbeddedEs, writeMcc, parseMcc } from '../services/crossover/captions/index.ts';
import { buildMpeg2EsArgs, buildMpeg2MuxArgs, captionCarriage, type Mpeg2PresetId } from '../services/fabula/mpeg2.ts';
import { buildEmbedMuxArgs, buildEsEncodeArgs, buildEsExtractArgs, embedWrapperFor, injectBytes, parseStreams } from '../services/crossover/captions/mpeg2EmbedRun.ts';

const CUES = [
  { id: 'a', startSec: 1, endSec: 3.5, text: 'HELLO FROM PLAJAH FABULA' },
  { id: 'b', startSec: 4, endSec: 6.5, text: 'Closed captions inside\nMPEG-2 video.' },
  { id: 'c', startSec: 8, endSec: 10.5, text: 'Third caption, last one.' },
];

// ── a synthetic elementary stream: real headers, fake slices, B-frame reordering ──
function seqHeader(frc: number) { return [0, 0, 1, 0xb3, 0x78, 0x04, 0x38, 0x30 | frc, 0xff, 0xff, 0xe0, 0x18]; }
function gopHeader() { return [0, 0, 1, 0xb8, 0x00, 0x08, 0x00, 0x00]; }
function picture(tr: number, type: 1 | 2 | 3) { return [0, 0, 1, 0x00, (tr >> 2) & 0xff, ((tr & 3) << 6) | (type << 3), 0xff, 0xf8]; }
function slice() { return [0, 0, 1, 0x01, 0x12, 0x34, 0x56, 0x78, 0x9a]; }
/** GOPs of 6 in coded order I2 B0 B1 P5 B3 B4 (display 0..5). */
function syntheticEs(gops: number, frc = 4): Uint8Array {
  const b: number[] = [];
  for (let g = 0; g < gops; g++) {
    b.push(...seqHeader(frc), ...gopHeader());
    for (const [tr, t] of [[2, 1], [0, 3], [1, 3], [5, 2], [3, 3], [4, 3]] as const) b.push(...picture(tr, t), ...slice());
  }
  b.push(0, 0, 1, 0xb7);
  return new Uint8Array(b);
}

test('frame_rate_code maps to the caption rate table', () => {
  assert.equal(rateFromCode(4)!.id, '29.97df');
  assert.equal(rateFromCode(1)!.id, '23.976');
  assert.equal(rateFromCode(3)!.id, '25');
  assert.equal(rateFromCode(7)!.id, '59.94df');
  assert.equal(rateFromCode(0), null);
});

test('A/53 user data is GA94 type 3 with exactly cc_count triples and a marker', () => {
  const u = a53UserData([0xfc, 0x94, 0x20], 20);
  assert.deepEqual([...u.subarray(0, 11)], [0, 0, 1, 0xb2, 0x47, 0x41, 0x39, 0x34, 0x03, 0x40 | 20, 0xff]);
  assert.equal(u.length, 11 + 60 + 1);
  assert.deepEqual([...u.subarray(11, 17)], [0xfc, 0x94, 0x20, 0xfa, 0x00, 0x00]);
  assert.equal(u[u.length - 1], 0xff);
});

test('DVD user data is "CC" 01 F8 with two field pairs per frame', () => {
  const u = dvdUserData([[0x94, 0x20, 0x80, 0x80], [0xc8, 0xe5, 0x80, 0x80]]);
  assert.deepEqual([...u.subarray(0, 9)], [0, 0, 1, 0xb2, 0x43, 0x43, 0x01, 0xf8, 0x80 | (2 << 1)]);
  assert.deepEqual([...u.subarray(9)], [0xff, 0x94, 0x20, 0xfe, 0x80, 0x80, 0xff, 0xc8, 0xe5, 0xfe, 0x80, 0x80]);
  assert.deepEqual(pairsFromTriples([0xfd, 1, 2, 0xfc, 3, 4]), [3, 4, 1, 2]);
});

test('A/53 data follows DISPLAY order through B-frame reordering, on every picture', () => {
  const es = syntheticEs(70);                   // 420 pictures = 14 s at 29.97
  const r = insertCaptionsIntoEs(es, CUES as any, 'a53', { durationSec: 14 });
  assert.equal(r.stats.pictures, 420);
  assert.equal(r.stats.captioned, 420);
  assert.equal(r.stats.rate!.id, '29.97df');
  // Every caption unit sits after its picture header and before the slice.
  const s = Buffer.from(r.bytes);
  let at = s.indexOf(Buffer.from([0, 0, 1, 0xb2, 0x47]));
  assert.ok(at > 0);
  assert.deepEqual([...s.subarray(at - 8, at - 4)], [0, 0, 1, 0x00]);
  const back = readCaptionsFromEs(r.bytes);
  const rep = verifyEmbeddedEs(back, r.cc!.encodedCues);
  assert.ok(rep.pass, JSON.stringify(rep.layers.map((l) => [l.layer, l.missing, l.textErrors, l.worstStartFrames, l.worstEndFrames])));
  assert.equal(rep.layers.length, 2);           // 608 and 708
});

test('the same captions in A/53 match the MCC sidecar frame for frame', () => {
  const r = insertCaptionsIntoEs(syntheticEs(70), CUES as any, 'a53', { durationSec: 14 });
  const back = readCaptionsFromEs(r.bytes);
  const mcc = parseMcc(writeMcc(CUES as any, { rateId: '29.97df', durationSec: 14 }).text);
  assert.deepEqual(back.cues608.map((c) => [c.text, c.startSec.toFixed(3), c.endSec.toFixed(3)]), mcc.cues608.map((c) => [c.text, c.startSec.toFixed(3), c.endSec.toFixed(3)]));
  assert.deepEqual(back.cues708.map((c) => c.text), mcc.cues708.map((c) => c.text));
});

test('DVD carriage covers each GOP after its header and reads back', () => {
  const r = insertCaptionsIntoEs(syntheticEs(70), CUES as any, 'dvd', { durationSec: 14 });
  const s = Buffer.from(r.bytes);
  const at = s.indexOf(Buffer.from([0, 0, 1, 0xb2, 0x43, 0x43]));
  assert.deepEqual([...s.subarray(at - 8, at - 4)], [0, 0, 1, 0xb8]);
  const rep = verifyEmbeddedEs(readCaptionsFromEs(r.bytes), r.cc!.encodedCues);
  assert.ok(rep.pass);
  assert.equal(rep.layers.length, 1);           // DVD is 608 only
});

test('re-embedding replaces old captions instead of doubling them, byte for byte', () => {
  const once = insertCaptionsIntoEs(syntheticEs(10), CUES as any, 'a53');
  const twice = insertCaptionsIntoEs(once.bytes, CUES as any, 'a53');
  assert.equal(twice.stats.replacedExisting, 60);
  assert.deepEqual(Buffer.from(twice.bytes), Buffer.from(once.bytes));
});

test('streaming in odd-sized chunks gives the same bytes as one buffer', async () => {
  const { Mpeg2CcInserter, ccSourceFor } = await import('../services/crossover/captions/mpeg2cc.ts');
  const es = syntheticEs(20);
  const whole = insertCaptionsIntoEs(es, CUES as any, 'a53').bytes;
  const src = ccSourceFor(CUES as any);
  const ins = new Mpeg2CcInserter('a53', src.ccFor);
  const parts: Uint8Array[] = [];
  for (let i = 0; i < es.length; i += 7) parts.push(...ins.push(es.subarray(i, i + 7)));
  parts.push(...ins.end());
  assert.deepEqual(Buffer.concat(parts), Buffer.from(whole));
});

test('not an MPEG-2 stream: injectBytes says so', () => {
  assert.throws(() => injectBytes(new Uint8Array(5000), { cues: CUES as any, carriage: 'a53' }), /not an MPEG-2 video stream/);
});

test('every preset knows its carriage; ES args drop audio + wrapper; mux args copy the video', () => {
  assert.equal(captionCarriage('dvd-ntsc'), 'dvd');
  assert.equal(captionCarriage('dvd-pal'), null);
  assert.equal(captionCarriage('xdcam-hd422'), 'a53');
  const es = buildMpeg2EsArgs('m.mp4', 'v.m2v', 'ts-hd');
  assert.ok(!es.includes('-c:a') && !es.includes('-muxrate') && !es.includes('0:a:0?'));
  assert.deepEqual(es.slice(-4), ['-an', '-f', 'mpeg2video', 'v.m2v']);
  assert.ok(es.includes('+ilme+ildct') && es.includes('17500000'));
  const mux = buildMpeg2MuxArgs('v.m2v', 'm.mp4', 'o.ts', 'ts-hd', {}, '30000/1001');
  assert.deepEqual(mux.slice(1, 9), ['-fflags', '+genpts', '-f', 'mpegvideo', '-framerate', '30000/1001', '-i', 'v.m2v']);
  assert.equal(mux[mux.indexOf('-c:v') + 1], 'copy');
  assert.equal(mux[mux.indexOf('-muxrate') + 1], '19392658');
  assert.equal(embedWrapperFor('show.MXF').format, 'mxf');
  assert.deepEqual(embedWrapperFor('a.m2ts').extra, ['-mpegts_m2ts_mode', '1']);
  assert.equal(embedWrapperFor('clip.mp4').ext, 'ts');
  const p = parseStreams(['  Stream #0:0[0x100]: Video: mpeg2video (Main), yuv420p(tv, top first), 1920x1080 [SAR 1:1 DAR 16:9], 29.97 fps, 90k tbn, start 1.433367', '  Stream #0:1[0x101]: Audio: ac3, 48000 Hz, stereo, fltp, 384 kb/s, start 1.400000']);
  assert.deepEqual([p.videoCodec, p.audioCodec, p.height, p.interlaced, p.vStart, p.aStart], ['mpeg2video', 'ac3', 1080, true, 1.433367, 1.4]);
});

// ── end to end on real ffmpeg ───────────────────────────────────────────────

function findFfmpeg(): string | undefined {
  if (process.env.PLAJAH_FFMPEG) return process.env.PLAJAH_FFMPEG;
  const base = 'windows-native/Plajah.WinUI/bin/x64/Release';
  if (!existsSync(base)) return undefined;
  for (const tfm of readdirSync(base)) {
    const p = join(base, tfm, 'win-x64', 'ffmpeg', 'ffmpeg.exe');
    if (existsSync(p)) return p;
  }
  return undefined;
}
const FF = findFfmpeg();
const ff = (args: string[]) => {
  const r = spawnSync(FF!, ['-hide_banner', '-loglevel', 'error', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  assert.equal(r.status, 0, r.stderr);
  return r;
};
/** ffmpeg's own 608 decoder, reading the captions out of the finished file. */
function ffmpegCaptions(file: string, dir: string): { start: number; text: string }[] {
  const srt = join(dir, 'read.srt');
  ff(['-y', '-f', 'lavfi', '-i', `movie=${file.replace(/\\/g, '/').replace(/:/g, '\\\\:')}[out0+subcc]`, '-map', '0:s', '-c:s', 'srt', srt]);
  return readFileSync(srt, 'utf8').split(/\r?\n\r?\n/).filter((b) => b.includes('-->')).map((b) => {
    const [, tc, ...text] = b.trim().split(/\r?\n/);
    const [h, m, s] = tc.split(' --> ')[0].replace(',', '.').split(':').map(Number);
    return { start: h * 3600 + m * 60 + s, text: text.join(' ').replace(/<[^>]+>|\{[^}]+\}|\\h/g, '').replace(/\s+/g, ' ').trim() };
  });
}

const PRESETS: [Mpeg2PresetId, string, number][] = [
  ['ts-hd', '1920x1080', 30000 / 1001], ['atsc-720p', '1280x720', 60000 / 1001], ['dvb-1080i25', '1920x1080', 25],
  ['xdcam-hd422', '1920x1080', 30000 / 1001], ['dvd-ntsc', '1280x720', 30000 / 1001], ['ps-master', '1280x720', 30000 / 1001],
];

for (const [preset, size, fps] of PRESETS) {
  test(`Fabula ${preset}: captions come back out of the delivered file`, { skip: !FF && 'no FFmpeg 8 (set PLAJAH_FFMPEG)' }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-'));
    const master = join(dir, 'master.mp4');
    ff(['-y', '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=${fps}:d=12`, '-f', 'lavfi', '-i', 'sine=d=12:sample_rate=48000', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', '-shortest', master]);
    const es = join(dir, 'v.m2v');
    ff(buildMpeg2EsArgs(master, es, preset, { fps }));
    const inj = injectBytes(new Uint8Array(readFileSync(es)), { cues: CUES as any, carriage: captionCarriage(preset)!, opts: { durationSec: 12 } });
    assert.ok(inj.report.pass, JSON.stringify(inj.report.layers.map((l) => [l.layer, l.missing, l.textErrors, l.worstStartFrames])));
    writeFileSync(join(dir, 'vcc.m2v'), inj.bytes);
    const out = join(dir, 'out.bin');
    ff(buildMpeg2MuxArgs(join(dir, 'vcc.m2v'), master, out, preset, { fps }, inj.rate));
    const probe = spawnSync(FF!, ['-hide_banner', '-i', out], { encoding: 'utf8' }).stderr;
    assert.match(probe, /Video: mpeg2video/);
    assert.match(probe, /Audio: /);
    // ffmpeg's decoder; DVD hands a GOP's block to its first frame, so allow a GOP of lead there.
    const got = ffmpegCaptions(out, dir);
    assert.deepEqual(got.map((c) => c.text), CUES.map((c) => c.text.replace(/\n/g, ' ')));
    const slack = preset === 'dvd-ntsc' ? 0.7 : 1.5 / fps;
    got.forEach((c, i) => assert.ok(c.start <= CUES[i].startSec + 1.5 / fps && c.start >= CUES[i].startSec - slack, `${preset} cue ${i} at ${c.start}`));
  });
}

test('Crossover embed: an existing MPEG-2 TS gets captions without re-encoding the picture', { skip: !FF && 'no FFmpeg 8 (set PLAJAH_FFMPEG)' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'cc-'));
  const src = join(dir, 'show.ts');
  ff(['-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30000/1001:d=12', '-f', 'lavfi', '-i', 'sine=d=12:sample_rate=48000', '-c:v', 'mpeg2video', '-b:v', '8M', '-g', '15', '-bf', '2', '-c:a', 'ac3', '-shortest', '-f', 'mpegts', src]);
  const es = join(dir, 'v.m2v');
  ff(buildEsExtractArgs(src, es));
  const before = readFileSync(es);
  const inj = injectBytes(new Uint8Array(before), { cues: CUES as any, carriage: 'a53', opts: { durationSec: 12 } });
  assert.ok(inj.report.pass);
  // Picture data untouched: only user-data units were added.
  assert.equal(inj.bytes.length - before.length, inj.stats.pictures * (11 + inj.stats.rate!.ccCount * 3 + 1));
  writeFileSync(join(dir, 'vcc.m2v'), inj.bytes);
  const out = join(dir, 'show.cc.ts');
  ff(buildEmbedMuxArgs(join(dir, 'vcc.m2v'), src, out, inj.rate, embedWrapperFor(src), true));
  assert.deepEqual(ffmpegCaptions(out, dir).map((c) => c.text), CUES.map((c) => c.text.replace(/\n/g, ' ')));
  // An H.264 source can't be stream-copied into an MPEG-2 ES: ffmpeg refuses, and the encode path takes over.
  const h264 = join(dir, 'clip.mp4');
  ff(['-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', h264]);
  assert.notEqual(spawnSync(FF!, ['-hide_banner', '-loglevel', 'error', ...buildEsExtractArgs(h264, join(dir, 'h.m2v'))]).status, 0);
  ff(buildEsEncodeArgs(h264, join(dir, 'h.m2v')));
  const hi = injectBytes(new Uint8Array(readFileSync(join(dir, 'h.m2v'))), { cues: CUES.slice(0, 1) as any, carriage: 'a53' });
  assert.equal(hi.stats.rate!.id, '25');
  assert.ok(hi.report.pass);
});

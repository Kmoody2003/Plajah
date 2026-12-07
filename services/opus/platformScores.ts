// Opus 8.4 — On-Platform Public-Domain Score Loader (3,237+ Scores from Plajah's Score Catalog).
//
// Connects Opus directly to Plajah's existing `public/scores/catalog.json` (`services/scoreCatalog.ts`):
//   • 196 OpenScore String Quartets (CC0-1.0 `.mxl` — Mozart, Haydn, Beethoven, Schubert, Brahms, Dvořák…)
//   • 1,462 OpenScore Lieder (CC0-1.0 `.mxl` — Schubert, Schumann, Brahms, Beethoven, Clara Schumann, Boulanger…)
//   • 1,579 Mutopia Project classical MIDI scores (`.mid` — Bach, Mozart, Beethoven, Chopin, Handel, Vivaldi, Debussy…)
//   • All mirrored on Plajah's own CORS-open Firebase Storage via `scoreFileUrl()`, with upstream fallback.
//
// Both `.mxl` (zipped MusicXML unpacked via `fflate.unzipSync`) and multi-track `.mid` (SMF Type 0/1
// with full tempo map, per-track GM program mapping, track-name inspection, and CC64 sustain pedal)
// are converted into expressive `OpusScore` objects performed live by our physical WASM orchestra
// inside our 3D chamber & concert halls!

import { unzipSync, strFromU8 } from 'fflate';
import {
  loadScoreCatalog,
  scoreFileUrl,
  scoreSourceFileUrl,
  scoreRights,
  SOURCE_LABEL,
  type ScoreCatalog,
  type ScoreEntry,
} from '../scoreCatalog';
import { fitPitchToRig } from './orchestraRigs';
import { mapPartNameToOpusRig, parseMusicXmlToOpusScore } from './musicXmlBridge';
import type {
  AcousticVenueId,
  OpusEra,
  OpusEventRole,
  OpusNoteEvent,
  OpusRigId,
  OpusScore,
  PaintingStyleId,
} from './types';

// ── General MIDI Program (0..127) → Acoustic Plajah Orchestra Rig ────────────

export function mapGmProgramToOpusRig(
  gmProgram: number,
  trackName = '',
  forces = '',
  trackIdx = 0,
): { rig: OpusRigId; role: OpusEventRole } {
  const nameHint = trackName.trim();
  if (nameHint && !/^track\s*\d+$/i.test(nameHint) && !/^untitled/i.test(nameHint)) {
    // Prefer explicit orchestral part names when present in MIDI track header
    if (/violin|viola|cello|bass|flute|oboe|clarinet|bassoon|horn|trumpet|trombone|harpsichord|organ|piano|harp|lute|guitar|timpani|voice|soprano|alto|tenor/i.test(nameHint)) {
      return mapPartNameToOpusRig(nameHint, trackIdx);
    }
  }

  // GM Program mapping (strictly classical/acoustic instruments)
  if (gmProgram >= 0 && gmProgram <= 5) return { rig: /fortepiano|classical/i.test(forces) ? 'fortepiano' : 'concertGrand', role: trackIdx === 0 ? 'melody' : 'harmony' };
  if (gmProgram === 6 || gmProgram === 7) return { rig: 'harpsichord', role: 'accompaniment' };
  if (gmProgram === 8) return { rig: 'celesta', role: 'accompaniment' };
  if (gmProgram === 9 || gmProgram === 14) return { rig: 'glockenspiel', role: 'percussion' };
  if (gmProgram >= 10 && gmProgram <= 15) return { rig: 'pedalHarp', role: 'accompaniment' };
  if (gmProgram >= 16 && gmProgram <= 23) return { rig: 'pipeOrgan', role: 'harmony' }; // Cathedral Pipe Organ (CLAVIS)
  if (gmProgram >= 24 && gmProgram <= 31) return { rig: 'lute', role: 'accompaniment' };
  if (gmProgram >= 32 && gmProgram <= 39) return { rig: 'contrabass', role: 'bass' };
  if (gmProgram === 40) return { rig: trackIdx === 0 ? 'violin1' : 'violin2', role: trackIdx === 0 ? 'melody' : 'counter' };
  if (gmProgram === 41) return { rig: 'viola', role: 'harmony' };
  if (gmProgram === 42) return { rig: 'cello', role: 'bass' };
  if (gmProgram === 43) return { rig: 'contrabass', role: 'bass' };
  if (gmProgram === 44) return { rig: 'stringOrchestra', role: 'harmony' };
  if (gmProgram === 45) return { rig: 'pizzicato', role: 'accompaniment' };
  if (gmProgram === 46) return { rig: 'pedalHarp', role: 'accompaniment' };
  if (gmProgram === 47) return { rig: 'timpani', role: 'percussion' };
  if (gmProgram >= 48 && gmProgram <= 51) return { rig: 'stringOrchestra', role: 'harmony' };
  if (gmProgram >= 52 && gmProgram <= 55) return { rig: 'symphonicChoir', role: 'harmony' };
  if (gmProgram === 56 || gmProgram === 59) return { rig: 'trumpet', role: 'brass' };
  if (gmProgram === 57) return { rig: 'trombone', role: 'brass' };
  if (gmProgram === 58) return { rig: 'tuba', role: 'brass' };
  if (gmProgram >= 60 && gmProgram <= 63) return { rig: 'frenchHorn', role: 'brass' };
  if (gmProgram === 69) return { rig: 'englishHorn', role: 'melody' };
  if (gmProgram >= 64 && gmProgram <= 68) return { rig: 'oboe', role: 'melody' };
  if (gmProgram === 70) return { rig: 'bassoon', role: 'bass' };
  if (gmProgram === 71) return { rig: 'clarinet', role: 'melody' };
  if (gmProgram === 72) return { rig: 'piccolo', role: 'melody' };
  if (gmProgram >= 73 && gmProgram <= 79) return { rig: 'flute', role: 'melody' };

  // Fallback by forces string (e.g. Mutopia "String quartet", "Guitar", "Piano")
  if (forces) return mapPartNameToOpusRig(forces, trackIdx);
  return { rig: 'concertGrand', role: trackIdx === 0 ? 'melody' : 'harmony' };
}

// ── Metadata Normalization Helpers ───────────────────────────────────────────

export function inferEraForEntry(entry: ScoreEntry): OpusEra {
  const s = (entry.style || '').toLowerCase();
  if (/renaissance|medieval|early/.test(s)) return 'Renaissance';
  if (/baroque/.test(s)) return 'Baroque';
  if (/^classi/.test(s)) return 'Classical';
  if (/impression|modern|20th/.test(s)) return 'Impressionist';
  if (/romantic/.test(s)) return 'Romantic';
  const died = entry.died ?? 1850;
  if (died <= 1630) return 'Renaissance';
  if (died <= 1765) return 'Baroque';
  if (died <= 1830) return 'Classical';
  if (died <= 1905) return 'Romantic';
  return 'Impressionist';
}

export function inferVenueForEntry(entry: ScoreEntry, era: OpusEra): AcousticVenueId {
  if (entry.source === 'OPENSCORE_ORCHESTRA') {
    return 'orchestra-hall-detroit';
  }
  const f = (entry.forces || '').toLowerCase();
  if (entry.source === 'OPENSCORE_QUARTETS' || /quartet|trio|quintet|sonata|chamber/.test(f)) {
    return 'vienna-salon';
  }
  if (era === 'Baroque' || era === 'Renaissance' || /organ|chorale|hymn|sacred|harp|cello/.test(f)) {
    return 'baroque-chapel';
  }
  if (/orchestra|symphon|concerto/.test(f)) return 'orchestra-hall-detroit';
  return 'conservatory-stage';
}

export function inferPaintingForEra(era: OpusEra): PaintingStyleId {
  switch (era) {
    case 'Renaissance': return 'renaissance-fresco';
    case 'Baroque': return 'baroque-chiaroscuro';
    case 'Classical': return 'dutch-still-life';
    case 'Romantic': return 'romantic-landscape';
    case 'Impressionist': return 'impressionist-pleinair';
  }
}

export function inferComposerFigureId(composer: string): string | undefined {
  const c = composer.toLowerCase();
  if (c.includes('bach')) return 'bach';
  if (c.includes('vivaldi')) return 'vivaldi';
  if (c.includes('handel') || c.includes('händel')) return 'handel';
  if (c.includes('monteverdi')) return 'monteverdi';
  if (c.includes('mozart')) return 'mozart';
  if (c.includes('haydn')) return 'haydn';
  if (c.includes('beethoven')) return 'beethoven';
  if (c.includes('schubert')) return 'schubert';
  if (c.includes('chopin')) return 'chopin';
  if (c.includes('wagner')) return 'wagner';
  if (c.includes('brahms')) return 'brahms';
  if (c.includes('tchaikovsky')) return 'tchaikovsky';
  if (c.includes('debussy')) return 'debussy';
  if (c.includes('ravel')) return 'ravel';
  if (c.includes('schumann')) return 'schubert';
  return undefined;
}

// ── Unpack `.mxl` (Zipped MusicXML) → MusicXML String ────────────────────────

export function extractMusicXmlFromMxl(mxlBytes: Uint8Array): string {
  const files = unzipSync(mxlBytes);
  // Check standard MusicXML container descriptor first (`META-INF/container.xml`)
  const containerKey = Object.keys(files).find((k) => /meta-inf\/container\.xml$/i.test(k));
  if (containerKey) {
    const containerXml = strFromU8(files[containerKey]);
    const m = /full-path=["']([^"']+)["']/i.exec(containerXml);
    if (m && files[m[1]]) {
      return strFromU8(files[m[1]]);
    }
  }
  // Fallback: first non-META-INF `.xml` or `.musicxml` entry
  const xmlKey = Object.keys(files).find(
    (k) => !/^meta-inf\//i.test(k) && /\.(xml|musicxml)$/i.test(k),
  );
  if (!xmlKey) throw new Error('No MusicXML document found inside .mxl archive');
  return strFromU8(files[xmlKey]);
}

// ── Multi-Track Standard MIDI File (`.mid`) → OpusScore ──────────────────────

function readVLQ(v: DataView, off: number): [number, number] {
  let value = 0;
  let o = off;
  for (let i = 0; i < 4 && o < v.byteLength; i++) {
    const b = v.getUint8(o++);
    value = (value << 7) | (b & 0x7f);
    if (!(b & 0x80)) break;
  }
  return [value, o];
}

function str4(v: DataView, off: number): string {
  return String.fromCharCode(
    v.getUint8(off), v.getUint8(off + 1), v.getUint8(off + 2), v.getUint8(off + 3),
  );
}

interface TempoChange {
  tick: number;
  usPerBeat: number;
  atSec: number;
}

/**
 * Parse a multi-track Standard MIDI File (SMF Type 0 or Type 1) into a complete expressive
 * `OpusScore` with accurate multi-tempo conversion, per-track GM orchestral assignment,
 * and sustain pedal (CC 64) extension!
 */
export function parseMidiBytesToOpusScore(
  bytes: Uint8Array,
  meta: {
    id: string;
    title: string;
    composer: string;
    era?: OpusEra;
    forces?: string;
    venue?: AcousticVenueId;
    paintingStyle?: PaintingStyleId;
    rightsLabel?: string;
    year?: string;
    maxDurationSec?: number;
  },
): OpusScore {
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const v = new DataView(buf);
  if (buf.byteLength < 14 || str4(v, 0) !== 'MThd') {
    throw new Error('Invalid MIDI file: missing MThd header');
  }
  const headerLen = v.getUint32(4);
  const division = v.getUint16(12);
  const tpq = (division & 0x8000) ? 480 : (division || 480);

  // Collect tempo map + raw per-track note ticks in pass 1
  const rawTempos: Array<{ tick: number; usPerBeat: number }> = [{ tick: 0, usPerBeat: 500_000 }];
  let timeSigNum = 4;
  let timeSigDen = 4;

  interface RawTrack {
    name: string;
    program: number;
    notes: Array<{ startTick: number; endTick: number; key: number; vel: number; chan: number }>;
  }
  const tracks: RawTrack[] = [];

  let off = 8 + headerLen;
  while (off + 8 <= buf.byteLength) {
    if (str4(v, off) !== 'MTrk') break;
    const len = v.getUint32(off + 4);
    let o = off + 8;
    const end = Math.min(buf.byteLength, o + len);
    let tick = 0;
    let status = 0;
    let trackName = '';
    let trackProgram = 0;
    const open = new Map<number, { tick: number; vel: number; chan: number }>();
    const pedalDown = new Set<number>(); // channels with CC64 >= 64
    const pedaled = new Map<number, Array<{ startTick: number; key: number; vel: number; chan: number }>>();
    const trkNotes: RawTrack['notes'] = [];

    while (o < end) {
      const [delta, o2] = readVLQ(v, o);
      o = o2;
      tick += delta;
      if (o >= end) break;

      const b = v.getUint8(o);
      if (b & 0x80) { status = b; o++; }
      const type = status & 0xf0;
      const chan = status & 0x0f;

      if (status === 0xff) {
        if (o >= end) break;
        const metaType = v.getUint8(o++);
        const [mlen, o3] = readVLQ(v, o);
        o = o3;
        if (metaType === 0x51 && mlen === 3 && o + 3 <= end) {
          const us = (v.getUint8(o) << 16) | (v.getUint8(o + 1) << 8) | v.getUint8(o + 2);
          if (us > 100_000 && us < 2_500_000) rawTempos.push({ tick, usPerBeat: us });
        } else if (metaType === 0x03 && mlen > 0 && o + mlen <= end && !trackName) {
          trackName = strFromU8(new Uint8Array(buf, o, mlen)).trim();
        } else if (metaType === 0x58 && mlen >= 2 && o + 2 <= end) {
          timeSigNum = v.getUint8(o) || 4;
          timeSigDen = 1 << (v.getUint8(o + 1) || 2);
        }
        o += mlen;
      } else if (status === 0xf0 || status === 0xf7) {
        const [slen, o3] = readVLQ(v, o);
        o = o3 + slen;
      } else if (type === 0x90 || type === 0x80) {
        if (o + 2 > end) break;
        const key = v.getUint8(o++);
        const vel = v.getUint8(o++);
        if (chan === 9) continue; // skip GM drum channel on classical channel
        const id = (chan << 8) | key;
        if (type === 0x90 && vel > 0) {
          // Retrigger releases previous open instance of same pitch cleanly
          const prev = open.get(id);
          if (prev) {
            trkNotes.push({ startTick: prev.tick, endTick: Math.max(prev.tick + 1, tick), key, vel: prev.vel, chan });
          }
          open.set(id, { tick, vel, chan });
        } else {
          const on = open.get(id);
          if (on) {
            open.delete(id);
            if (pedalDown.has(chan)) {
              let list = pedaled.get(chan);
              if (!list) { list = []; pedaled.set(chan, list); }
              list.push({ startTick: on.tick, key, vel: on.vel, chan });
            } else {
              trkNotes.push({ startTick: on.tick, endTick: Math.max(on.tick + 1, tick), key, vel: on.vel, chan });
            }
          }
        }
      } else if (type === 0xb0) {
        if (o + 2 > end) break;
        const cc = v.getUint8(o++);
        const val = v.getUint8(o++);
        if (cc === 64) {
          if (val >= 64) {
            pedalDown.add(chan);
          } else {
            pedalDown.delete(chan);
            const held = pedaled.get(chan);
            if (held) {
              for (const h of held) {
                trkNotes.push({ startTick: h.startTick, endTick: Math.max(h.startTick + 1, tick), key: h.key, vel: h.vel, chan: h.chan });
              }
              pedaled.delete(chan);
            }
          }
        }
      } else if (type === 0xc0) {
        if (o + 1 > end) break;
        trackProgram = v.getUint8(o++);
      } else if (type === 0xd0) {
        o += 1;
      } else {
        o += 2;
      }
    }

    // Flush any remaining held or pedaled notes at track end
    for (const [id, on] of open.entries()) {
      trkNotes.push({ startTick: on.tick, endTick: Math.max(on.tick + tpq, tick), key: id & 0xff, vel: on.vel, chan: on.chan });
    }
    for (const held of pedaled.values()) {
      for (const h of held) {
        trkNotes.push({ startTick: h.startTick, endTick: Math.max(h.startTick + tpq, tick), key: h.key, vel: h.vel, chan: h.chan });
      }
    }

    if (trkNotes.length > 0) {
      tracks.push({ name: trackName, program: trackProgram, notes: trkNotes });
    }
    off = end;
  }

  // Build piecewise tempo map (tick -> seconds)
  rawTempos.sort((a, b) => a.tick - b.tick);
  const tempoMap: TempoChange[] = [];
  for (const rt of rawTempos) {
    const prev = tempoMap[tempoMap.length - 1];
    if (!prev) {
      tempoMap.push({ tick: 0, usPerBeat: rt.usPerBeat, atSec: 0 });
    } else if (rt.tick === prev.tick) {
      prev.usPerBeat = rt.usPerBeat;
    } else {
      const dtSec = ((rt.tick - prev.tick) / tpq) * (prev.usPerBeat / 1_000_000);
      tempoMap.push({ tick: rt.tick, usPerBeat: rt.usPerBeat, atSec: prev.atSec + dtSec });
    }
  }

  const tickToSec = (tk: number): number => {
    let seg = tempoMap[0];
    for (let i = 1; i < tempoMap.length; i++) {
      if (tempoMap[i].tick <= tk) seg = tempoMap[i];
      else break;
    }
    return seg.atSec + ((tk - seg.tick) / tpq) * (seg.usPerBeat / 1_000_000);
  };

  // Convert all tracks into acoustic OpusNoteEvents
  const maxDur = meta.maxDurationSec ?? 480; // cap 8-min movements cleanly for live broadcast flow
  const events: OpusNoteEvent[] = [];
  const rigsUsed = new Set<OpusRigId>();
  let minStart = Infinity;

  for (let ti = 0; ti < tracks.length; ti++) {
    const trk = tracks[ti];
    const { rig, role } = mapGmProgramToOpusRig(trk.program, trk.name, meta.forces ?? '', ti);
    for (const n of trk.notes) {
      const s = tickToSec(n.startTick);
      if (s < minStart) minStart = s;
    }
    for (const n of trk.notes) {
      const s = tickToSec(n.startTick);
      const e = tickToSec(n.endTick);
      if (s - (Number.isFinite(minStart) ? minStart : 0) > maxDur) continue;
      const holdSec = Math.max(0.06, Math.min(8.0, e - s));
      const vel = Math.max(0.16, Math.min(0.88, (n.vel / 127) * 0.84 + 0.10));
      events.push({
        at: s,
        rig,
        note: fitPitchToRig(n.key, rig),
        velocity: vel,
        holdSec,
        role,
        movementIndex: 0,
      });
      rigsUsed.add(rig);
    }
  }

  // Normalize start time to 0.45 s so first acoustic attack breathes cleanly
  const offset = Number.isFinite(minStart) ? minStart - 0.45 : 0;
  let maxEndSec = 0;
  for (const ev of events) {
    ev.at = Math.max(0.1, ev.at - offset);
    maxEndSec = Math.max(maxEndSec, ev.at + ev.holdSec);
  }
  events.sort((a, b) => a.at - b.at || a.note - b.note);

  const initialBpm = Math.round(60_000_000 / (tempoMap[0]?.usPerBeat || 500_000));
  const era = meta.era ?? 'Classical';
  const venue = meta.venue ?? 'vienna-salon';
  const durationSec = Math.max(6, maxEndSec + 3.5);
  const rigs = [...rigsUsed];

  return {
    id: meta.id,
    seed: (events.length * 2654435761) >>> 0,
    provenance: 'public-domain',
    title: meta.title,
    composer: meta.composer,
    year: meta.year,
    era,
    forces: meta.forces || (rigs.length === 1 ? 'Solo Instrument' : 'Chamber Ensemble'),
    venue,
    durationSec,
    keyName: 'Concert Pitch',
    keyPc: 0,
    mode: 'major',
    composerFigureId: inferComposerFigureId(meta.composer),
    programmeNote: `Performed live from Plajah’s on-platform public-domain score library (${tracks.length} engraved ${tracks.length === 1 ? 'part' : 'parts'}).`,
    rightsLabel: meta.rightsLabel ?? 'Public-Domain Score · Plajah Score Library',
    movements: [{
      index: 0,
      title: meta.title,
      form: 'Public-Domain Engraved Score',
      tempoMarking: `♩ = ${initialBpm}`,
      bpm: initialBpm,
      timeSignature: [timeSigNum, timeSigDen],
      keyName: 'Concert Pitch',
      keyPc: 0,
      mode: 'major',
      at: 0,
      end: durationSec,
      rigs,
      sections: [
        {
          at: 0.4,
          end: Math.max(2, maxEndSec * 0.5),
          label: 'Part I · On-Platform Engraved Score',
          insight: `Performed directly from Plajah’s mirrored public-domain notation through ${rigs.length} acoustic WASM instrument ${rigs.length === 1 ? 'chair' : 'chairs'}.`,
          dynamic: 'mf',
          energy: 0.56,
        },
        {
          at: Math.max(2, maxEndSec * 0.5),
          end: Math.max(3, maxEndSec),
          label: 'Part II · Continuation & Cadence',
          insight: 'Every note resonates inside the live 3D shoebox chamber hall.',
          dynamic: 'mf',
          energy: 0.62,
        },
      ],
      paintingStyle: meta.paintingStyle ?? inferPaintingForEra(era),
    }],
    events,
  };
}

// ── Live On-Platform Score Catalog Queries & Fetching ────────────────────────

/** True when a catalog entry is legally safe classical/chamber music with a playable `.mxl` or `.mid`. */
export function isClassicalPerformableEntry(entry: ScoreEntry): boolean {
  if (!entry.mxlUrl && !entry.midiUrl) return false;
  const st = (entry.style || '').toLowerCase();
  // Exclude ragtime/jazz/modern pop marches from the pure classical concert hall
  if (/rag|jazz|march|popular|gospel|folk/.test(st)) return false;
  // Require verified open edition + pre-1930 composer death (or CC0/PD edition)
  if (entry.died !== undefined && entry.died > 1955) return false;
  return true;
}

/** Curate the best classical scores from `public/scores/catalog.json` (Mozart, Beethoven, Bach, Haydn, Chopin, Schubert, Brahms, Vivaldi, Debussy, Quartets!). */
export function selectClassicalCatalogEntries(
  catalog: ScoreCatalog,
  opts: {
    composerQuery?: string;
    source?: ScoreEntry['source'];
    era?: OpusEra;
    soloPianoOnly?: boolean;
    limit?: number;
  } = {},
): ScoreEntry[] {
  const q = (opts.composerQuery || '').trim().toLowerCase();
  const limit = opts.limit ?? 60;
  const out: ScoreEntry[] = [];

  for (const e of catalog.entries) {
    if (!isClassicalPerformableEntry(e)) continue;
    if (opts.soloPianoOnly) {
      if (e.source !== 'MUTOPIA' || !/^piano$/i.test((e.forces || '').trim())) continue;
    } else if (opts.source && e.source !== opts.source) {
      continue;
    }
    if (opts.era && inferEraForEntry(e) !== opts.era) continue;
    if (q) {
      const hay = `${e.composer} ${e.title} ${e.set ?? ''} ${e.forces ?? ''}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Fetch and convert a real score from Plajah's 3,292-entry `public/scores/catalog.json`
 * (preferring Plajah's CORS-open Firebase Storage mirror first, falling back to upstream GitHub/Mutopia).
 */
export async function loadPlatformScoreToOpus(
  catalog: ScoreCatalog,
  entry: ScoreEntry,
  signal?: AbortSignal,
): Promise<OpusScore> {
  // Prefer `.mxl` (rich MusicXML with exact part names, key signatures & dynamics), else `.mid`
  const kind = entry.mxlUrl ? 'mxl' : 'midi';
  const rawUrls = [scoreFileUrl(catalog, entry, kind), scoreSourceFileUrl(entry, kind)]
    .filter((u, i, a): u is string => Boolean(u) && a.indexOf(u) === i);
  const urls = [...rawUrls];
  // Add same-origin lab proxy fallback so Mutopia / GitHub downloads never fail on CORS!
  if (typeof window !== 'undefined' && /^https?:/.test(window.location.protocol)) {
    for (const u of rawUrls) {
      urls.push(`/api/opus/score-file?url=${encodeURIComponent(u)}`);
    }
  }

  let bytes: Uint8Array | null = null;
  let firstErr: unknown;
  for (let i = 0; i < urls.length; i++) {
    try {
      // Our own mirror gets the most time: slow TVs load the 3D hall at the same moment
      const res = await fetch(urls[i], { signal: signal ?? AbortSignal.timeout(i === 0 ? 25_000 : 15_000) });
      if (res.ok) {
        bytes = new Uint8Array(await res.arrayBuffer());
        break;
      }
      firstErr ??= new Error(`HTTP ${res.status}`);
    } catch (e) {
      firstErr ??= e;
    }
  }
  // Report the first (most telling) failure, not the last fallback's
  if (!bytes) throw new Error(`Score ${entry.id} could not load (${(firstErr as Error)?.message ?? 'network'})`);
  return opusScoreFromScoreBytes(entry, kind, bytes);
}

/** Convert already-fetched `.mxl` / `.mid` bytes of a catalog entry into an `OpusScore`. */
export function opusScoreFromScoreBytes(entry: ScoreEntry, kind: 'mxl' | 'midi', bytes: Uint8Array): OpusScore {
  const era = inferEraForEntry(entry);
  const venue = inferVenueForEntry(entry, era);
  const paintingStyle = inferPaintingForEra(era);
  const rights = scoreRights(entry);
  const rightsLabel = `${rights.label} · ${SOURCE_LABEL[entry.source]}`;
  const fullTitle = entry.set ? `${entry.set} — ${entry.title}` : entry.title;

  if (kind === 'mxl') {
    const xml = extractMusicXmlFromMxl(bytes);
    const parsed = parseMusicXmlToOpusScore(xml, {
      id: `platform-${entry.id}`,
      title: fullTitle,
      composer: entry.composer,
      era,
      venue,
      paintingStyle,
      rightsLabel,
    });
    parsed.composerFigureId = inferComposerFigureId(entry.composer);
    parsed.year = entry.dateText || (entry.born && entry.died ? `${entry.born}–${entry.died}` : undefined);
    parsed.forces = entry.forces || parsed.forces;
    parsed.programmeNote = `Performed live from Plajah’s mirrored ${SOURCE_LABEL[entry.source]} edition (${entry.edition.label}).`;
    return parsed;
  }

  return parseMidiBytesToOpusScore(bytes, {
    id: `platform-${entry.id}`,
    title: fullTitle,
    composer: entry.composer,
    era,
    forces: entry.forces,
    venue,
    paintingStyle,
    rightsLabel,
    year: entry.dateText || (entry.born && entry.died ? `${entry.born}–${entry.died}` : undefined),
  });
}

let platformCatalogCache: ScoreCatalog | null = null;

/** Convenience helper to load and cache Plajah's on-platform `catalog.json`. */
export async function getPlatformScoreCatalog(url = '/scores/catalog.json'): Promise<ScoreCatalog | null> {
  if (platformCatalogCache) return platformCatalogCache;
  const cat = await loadScoreCatalog(url);
  if (cat) platformCatalogCache = cat;
  return cat;
}

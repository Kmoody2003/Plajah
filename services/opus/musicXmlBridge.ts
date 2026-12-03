// Opus 8.4 — Pure-TypeScript Public-Domain MusicXML Score Bridge.
//
// Parses standard uncompressed MusicXML (`<score-partwise>`) — the exact format published by
// OpenScore (CC0-1.0), MuseScore Open Domain, and IMSLP digital editions — directly into a
// playable `OpusScore` performed by Plajah's acoustic WASM orchestra inside our physical halls.
//
// Zero DOMParser dependency: runs cleanly in Node tests, Web Workers, and browsers alike.

import { fitPitchToRig } from './orchestraRigs';
import type {
  AcousticVenueId,
  OpusEra,
  OpusEventRole,
  OpusNoteEvent,
  OpusRigId,
  OpusScore,
  PaintingStyleId,
} from './types';

const STEP_PC: Record<string, number> = {
  C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11,
};

const FIFTHS_MAJOR = [
  'C♭ major', 'G♭ major', 'D♭ major', 'A♭ major', 'E♭ major', 'B♭ major', 'F major',
  'C major', 'G major', 'D major', 'A major', 'E major', 'B major', 'F♯ major', 'C♯ major',
];
const FIFTHS_PC = [11, 6, 1, 8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6, 1];

/** Map any orchestral or chamber MusicXML `<part-name>` onto its physical `OPUS_RIGS` chair. */
export function mapPartNameToOpusRig(partName: string, partIndex: number): { rig: OpusRigId; role: OpusEventRole } {
  const n = partName.toLowerCase();
  if (/violin\s*(ii|2|second)/i.test(n)) return { rig: 'violin2', role: 'counter' };
  if (/violin|fiddle|violino/i.test(n)) return { rig: 'violin1', role: 'melody' };
  if (/viola|alto/i.test(n)) return { rig: 'viola', role: 'harmony' };
  if (/cello|violoncello/i.test(n)) return { rig: 'cello', role: 'bass' };
  if (/double\s*bass|contrabass|bass\s*viol/i.test(n)) return { rig: 'contrabass', role: 'bass' };
  if (/flute|flauto|piccolo/i.test(n)) return { rig: 'flute', role: 'melody' };
  if (/oboe|cor\s*anglais|english\s*horn/i.test(n)) return { rig: 'oboe', role: 'melody' };
  if (/clarinet/i.test(n)) return { rig: 'clarinet', role: 'melody' };
  if (/bassoon|fagotto/i.test(n)) return { rig: 'bassoon', role: 'bass' };
  if (/horn|corno/i.test(n)) return { rig: 'frenchHorn', role: 'brass' };
  if (/trumpet|tromba/i.test(n)) return { rig: 'trumpet', role: 'brass' };
  if (/trombone|tuba/i.test(n)) return { rig: 'trombone', role: 'brass' };
  if (/harpsichord|clavicembalo|cembalo/i.test(n)) return { rig: 'harpsichord', role: 'accompaniment' };
  if (/fortepiano/i.test(n)) return { rig: 'fortepiano', role: 'harmony' };
  if (/piano|klavier|pianoforte/i.test(n)) return { rig: 'concertGrand', role: 'harmony' };
  if (/harp|arpa/i.test(n)) return { rig: 'pedalHarp', role: 'accompaniment' };
  if (/lute|guitar|chitarra/i.test(n)) return { rig: 'lute', role: 'accompaniment' };
  if (/timpani|kettle/i.test(n)) return { rig: 'timpani', role: 'percussion' };
  // Voice lines in OpenScore Lieder become expressive solo cello/clarinet/violin transcriptions!
  if (/voice|soprano|tenor|vocal|sing|gesang/i.test(n)) return { rig: 'clarinet', role: 'melody' };
  if (/baritone|bass\b/i.test(n)) return { rig: 'cello', role: 'melody' };
  return partIndex === 0 ? { rig: 'concertGrand', role: 'melody' } : { rig: 'stringQuartet', role: 'harmony' };
}

function readTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = re.exec(xml);
  return m ? m[1].replace(/<[^>]*>/g, '').trim() : undefined;
}

export interface MusicXmlParseOptions {
  id?: string;
  title?: string;
  composer?: string;
  era?: OpusEra;
  venue?: AcousticVenueId;
  paintingStyle?: PaintingStyleId;
  rightsLabel?: string;
  defaultBpm?: number;
}

/**
 * Parse uncompressed MusicXML (`<score-partwise>`) into a complete playable `OpusScore`.
 * Handles `<divisions>`, `<sound tempo="...">`, `<chord/>`, `<backup>`, `<forward>`, `<rest/>`,
 * `<tie type="start|stop"/>`, multi-staff piano parts, and dynamic markings.
 */
export function parseMusicXmlToOpusScore(xml: string, opts: MusicXmlParseOptions = {}): OpusScore {
  const title = opts.title || readTag(xml, 'movement-title') || readTag(xml, 'work-title') || 'Public-Domain Score';
  const composerMatch = /<creator[^>]*type=["']composer["'][^>]*>([\s\S]*?)<\/creator>/i.exec(xml);
  const composer = opts.composer || (composerMatch ? composerMatch[1].trim() : 'Classical Archive');

  // 1. Parse part names from `<part-list>`
  const partNames = new Map<string, string>();
  const scorePartRe = /<score-part\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/score-part>/gi;
  let spm: RegExpExecArray | null;
  while ((spm = scorePartRe.exec(xml)) !== null) {
    partNames.set(spm[1], readTag(spm[2], 'part-name') || 'Piano');
  }

  // Extract initial key & meter
  const fifthsRaw = Number(readTag(xml, 'fifths') ?? 0);
  const fifthsIdx = Math.max(0, Math.min(14, Math.round(fifthsRaw) + 7));
  const modeStr = (readTag(xml, 'mode') || 'major').toLowerCase() === 'minor' ? 'minor' : 'major';
  const keyPc = modeStr === 'minor' ? (FIFTHS_PC[fifthsIdx] + 9) % 12 : FIFTHS_PC[fifthsIdx];
  const keyName = FIFTHS_MAJOR[fifthsIdx] ?? 'C major';
  const beatsNum = Math.max(2, Math.min(12, Number(readTag(xml, 'beats') ?? 4) || 4));
  const beatType = Math.max(2, Math.min(16, Number(readTag(xml, 'beat-type') ?? 4) || 4));

  // Initial tempo detection
  const tempoAttr = /<sound[^>]*tempo=["']([\d.]+)["']/i.exec(xml);
  let bpm = opts.defaultBpm ?? (tempoAttr ? Math.max(42, Math.min(180, Number(tempoAttr[1]))) : 88);
  const initialBpm = bpm;

  // 2. Walk every `<part id="...">`
  const events: OpusNoteEvent[] = [];
  const rigsUsed = new Set<OpusRigId>();
  let maxEndSec = 0;
  let partIdx = 0;

  const partRe = /<part\s+id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/part>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = partRe.exec(xml)) !== null) {
    const partId = pm[1];
    const partBody = pm[2];
    const partName = partNames.get(partId) || 'Piano';
    const { rig, role } = mapPartNameToOpusRig(partName, partIdx++);
    rigsUsed.add(rig);

    let divisions = 1;
    let curSec = 0.4;
    let lastNoteStartSec = curSec;
    let curDyn = 0.62;
    const activeTies = new Map<string, OpusNoteEvent>();

    const measureRe = /<measure[^>]*>([\s\S]*?)<\/measure>/gi;
    let mm: RegExpExecArray | null;
    while ((mm = measureRe.exec(partBody)) !== null) {
      const mBody = mm[1];

      // Check measure-level attributes & tempo changes
      const divStr = readTag(mBody, 'divisions');
      if (divStr && Number(divStr) > 0) divisions = Number(divStr);
      const tChange = /<sound[^>]*tempo=["']([\d.]+)["']/i.exec(mBody);
      if (tChange && Number(tChange[1]) > 20) bpm = Math.max(40, Math.min(190, Number(tChange[1])));
      if (/<pp\s*\/>/i.test(mBody)) curDyn = 0.36;
      else if (/<p\s*\/>/i.test(mBody)) curDyn = 0.48;
      else if (/<mp\s*\/>/i.test(mBody)) curDyn = 0.58;
      else if (/<mf\s*\/>/i.test(mBody)) curDyn = 0.68;
      else if (/<ff\s*\/>/i.test(mBody)) curDyn = 0.88;
      else if (/<f\s*\/>/i.test(mBody)) curDyn = 0.78;

      const spb = 60 / bpm;
      const itemRe = /<(note|backup|forward)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
      let im: RegExpExecArray | null;
      while ((im = itemRe.exec(mBody)) !== null) {
        const tag = im[1].toLowerCase();
        const body = im[2];
        const durVal = Number(readTag(body, 'duration') ?? 0);
        const durSec = divisions > 0 ? (durVal / divisions) * spb : 0;

        if (tag === 'backup') {
          curSec = Math.max(0.4, curSec - durSec);
          continue;
        }
        if (tag === 'forward') {
          curSec += durSec;
          continue;
        }
        if (/<grace[\s/>]/i.test(body)) continue;

        const isChord = /<chord[\s/>]/i.test(body);
        const isRest = /<rest[\s/>]/i.test(body);
        const noteStart = isChord ? lastNoteStartSec : curSec;

        if (!isRest && durSec > 0.01) {
          const step = readTag(body, 'step')?.toUpperCase();
          const oct = Number(readTag(body, 'octave'));
          const alter = Number(readTag(body, 'alter') ?? 0) || 0;
          if (step && step in STEP_PC && Number.isFinite(oct)) {
            const rawMidi = (oct + 1) * 12 + STEP_PC[step] + alter;
            const midi = fitPitchToRig(rawMidi, rig);
            const voice = readTag(body, 'voice') || '1';
            const tieKey = `${voice}:${midi}`;
            const tieStop = /<tie[^>]*type=["']stop["']/i.test(body);
            const tieStart = /<tie[^>]*type=["']start["']/i.test(body);

            if (tieStop && activeTies.has(tieKey)) {
              const prev = activeTies.get(tieKey)!;
              prev.holdSec += durSec * 0.96;
              maxEndSec = Math.max(maxEndSec, prev.at + prev.holdSec);
              if (!tieStart) activeTies.delete(tieKey);
            } else {
              const ev: OpusNoteEvent = {
                at: noteStart,
                rig,
                note: midi,
                velocity: curDyn,
                holdSec: Math.max(0.06, durSec * 0.94),
                role,
                movementIndex: 0,
              };
              events.push(ev);
              maxEndSec = Math.max(maxEndSec, ev.at + ev.holdSec);
              if (tieStart) activeTies.set(tieKey, ev);
            }
          }
        }

        if (!isChord) {
          lastNoteStartSec = curSec;
          curSec += durSec;
        }
      }
    }
  }

  events.sort((a, b) => a.at - b.at || a.note - b.note);
  const durationSec = Math.max(4, maxEndSec + 3.2);
  const rigs = [...rigsUsed];

  return {
    id: opts.id || `mxl-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}`,
    seed: (events.length * 2654435761) >>> 0,
    provenance: 'public-domain',
    title,
    composer,
    era: opts.era ?? 'Classical',
    forces: partNames.size > 0 ? [...partNames.values()].join(', ') : 'Chamber Ensemble',
    venue: opts.venue ?? 'vienna-salon',
    durationSec,
    keyName,
    keyPc,
    mode: modeStr,
    programmeNote: `Engraved directly from public-domain MusicXML and performed acoustically on Plajah’s physical instruments.`,
    rightsLabel: opts.rightsLabel ?? 'CC0 / Public-Domain MusicXML Score · Performed by Plajah Orchestra',
    movements: [{
      index: 0,
      title: 'I. MusicXML Score Performance',
      form: 'Public-Domain Engraved Score',
      tempoMarking: `♩ = ${Math.round(initialBpm)}`,
      bpm: initialBpm,
      timeSignature: [beatsNum, beatType],
      keyName,
      keyPc,
      mode: modeStr,
      at: 0,
      end: durationSec,
      rigs,
      sections: [{
        at: 0.4,
        end: Math.max(1, maxEndSec),
        label: 'Complete Engraved Score',
        insight: 'Performed directly from public-domain MusicXML notation inside our physical acoustic hall.',
        dynamic: 'mf',
        energy: 0.56,
      }],
      paintingStyle: opts.paintingStyle ?? 'dutch-still-life',
    }],
    events,
  };
}

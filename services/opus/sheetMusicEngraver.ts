// Opus 8.4 — Live Procedural Sheet Music Engraver (`sheetMusicEngraver.ts`).
//
// Renders crisp, authentic double-page engraved orchestral parts & grand-staff piano scores onto
// 3D `CanvasTexture` folios resting on EVERY musician's music stand, the conductor's podium, and
// the Steinway Model D music rack — engraving the ACTUAL live notes, clefs, key/time signature,
// composer, title, and current measure highlight of whatever piece is being performed right now!

import type { OpusMovement, OpusNoteEvent, OpusRigId, OpusScore } from './types';

export type SheetPartGroup =
  | 'conductor'
  | 'violin'
  | 'lowStrings'
  | 'winds'
  | 'brass'
  | 'piano';

const PART_META: Record<SheetPartGroup, { label: string; clef: 'treble' | 'bass' | 'grand' | 'full'; rigs: readonly OpusRigId[] }> = {
  conductor: {
    label: 'FULL SCORE · CONDUCTOR',
    clef: 'full',
    rigs: ['violin1', 'violin2', 'viola', 'cello', 'contrabass', 'flute', 'oboe', 'clarinet', 'frenchHorn', 'trumpet', 'trombone', 'concertGrand', 'stringOrchestra'],
  },
  violin: {
    label: 'VIOLINO I / II',
    clef: 'treble',
    rigs: ['violin1', 'violin2', 'viola', 'stringOrchestra', 'stringQuartet', 'spiccato', 'pizzicato'],
  },
  lowStrings: {
    label: 'VIOLONCELLO & BASSO',
    clef: 'bass',
    rigs: ['cello', 'contrabass', 'viola', 'stringOrchestra', 'stringQuartet'],
  },
  winds: {
    label: 'WOODWINDS · FLAUTO / OBOE',
    clef: 'treble',
    rigs: ['flute', 'piccolo', 'oboe', 'englishHorn', 'clarinet', 'bassClarinet', 'bassoon', 'contrabassoon'],
  },
  brass: {
    label: 'OTTONI & TIMPANI',
    clef: 'bass',
    rigs: ['frenchHorn', 'trumpet', 'piccoloTrumpet', 'trombone', 'bassTrombone', 'tuba', 'timpani', 'cymbals', 'granCassa'],
  },
  piano: {
    label: 'PIANOFORTE · SOLO',
    clef: 'grand',
    rigs: ['concertGrand', 'fortepiano', 'harpsichord', 'celesta', 'pipeOrgan', 'pedalHarp'],
  },
};

export function rigToSheetPartGroup(rigId: OpusRigId | 'conductor'): SheetPartGroup {
  if (rigId === 'conductor') return 'conductor';
  if (rigId === 'concertGrand' || rigId === 'fortepiano' || rigId === 'harpsichord' || rigId === 'celesta' || rigId === 'pedalHarp') return 'piano';
  if (rigId === 'violin1' || rigId === 'violin2' || rigId === 'viola') return 'violin';
  if (rigId === 'cello' || rigId === 'contrabass') return 'lowStrings';
  if (rigId === 'flute' || rigId === 'piccolo' || rigId === 'oboe' || rigId === 'englishHorn' || rigId === 'clarinet' || rigId === 'bassClarinet' || rigId === 'bassoon' || rigId === 'contrabassoon') return 'winds';
  return 'brass';
}

// Map MIDI pitch to continuous diatonic staff step (C4 = 0, D4 = 1, E4 = 2 ... C5 = 7)
const PC_TO_DIATONIC = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];
const PC_IS_SHARP = [false, true, false, true, false, false, true, false, true, false, true, false];

function midiToDiatonicStep(midi: number): { step: number; sharp: boolean } {
  const m = Math.round(midi);
  const oct = Math.floor(m / 12) - 5; // C4 (MIDI 60) -> oct 0
  const pc = ((m % 12) + 12) % 12;
  return { step: oct * 7 + PC_TO_DIATONIC[pc], sharp: PC_IS_SHARP[pc] };
}

function drawTrebleClef(g: CanvasRenderingContext2D, x: number, bottomLineY: number, lineGap: number): void {
  g.save();
  g.strokeStyle = '#181410';
  g.fillStyle = '#181410';
  g.lineWidth = Math.max(1.2, lineGap * 0.28);
  const gLineY = bottomLineY - lineGap; // G4 line
  // Classic simplified engraved G-clef spiral + vertical stem
  g.beginPath();
  g.moveTo(x + lineGap * 0.1, bottomLineY + lineGap * 1.15);
  g.bezierCurveTo(x + lineGap * 0.5, bottomLineY + lineGap * 0.9, x + lineGap * 0.2, bottomLineY - lineGap * 4.9, x - lineGap * 0.05, bottomLineY - lineGap * 4.8);
  g.bezierCurveTo(x - lineGap * 0.6, bottomLineY - lineGap * 4.2, x - lineGap * 0.65, gLineY + lineGap * 0.8, x + lineGap * 0.1, gLineY + lineGap * 0.85);
  g.bezierCurveTo(x + lineGap * 0.95, gLineY + lineGap * 0.85, x + lineGap * 0.95, gLineY - lineGap * 0.8, x + lineGap * 0.12, gLineY - lineGap * 0.65);
  g.bezierCurveTo(x - lineGap * 0.42, gLineY - lineGap * 0.55, x - lineGap * 0.38, gLineY + lineGap * 0.25, x + lineGap * 0.08, gLineY + lineGap * 0.28);
  g.stroke();
  g.beginPath();
  g.arc(x - lineGap * 0.12, bottomLineY + lineGap * 1.05, lineGap * 0.24, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function drawBassClef(g: CanvasRenderingContext2D, x: number, bottomLineY: number, lineGap: number): void {
  g.save();
  g.strokeStyle = '#181410';
  g.fillStyle = '#181410';
  g.lineWidth = Math.max(1.3, lineGap * 0.32);
  const fLineY = bottomLineY - lineGap * 3;
  g.beginPath();
  g.arc(x - lineGap * 0.1, fLineY, lineGap * 0.34, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(x - lineGap * 0.1, fLineY);
  g.bezierCurveTo(x + lineGap * 0.75, fLineY - lineGap * 1.0, x + lineGap * 1.05, fLineY + lineGap * 0.9, x - lineGap * 0.2, bottomLineY + lineGap * 0.35);
  g.stroke();
  // Twin F-line dots
  for (const dy of [-0.45, 0.45]) {
    g.beginPath();
    g.arc(x + lineGap * 1.12, fLineY + dy * lineGap, lineGap * 0.18, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

function drawStaffSystem(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  lineGap: number,
  clef: 'treble' | 'bass',
  events: readonly OpusNoteEvent[],
  windowStartSec: number,
  windowDurSec: number,
  currentSec: number,
  measureSec: number,
  timeSig: [number, number],
): void {
  const bottomY = y + lineGap * 4;

  // Subtle warm measure highlight tracking the exact measure being performed right now!
  if (currentSec >= windowStartSec && currentSec < windowStartSec + windowDurSec) {
    const mIdx = Math.floor((currentSec - windowStartSec) / Math.max(0.5, measureSec));
    const numMeas = Math.max(1, Math.round(windowDurSec / Math.max(0.5, measureSec)));
    const noteAreaX = x + 28;
    const noteAreaW = w - 34;
    const mx = noteAreaX + (mIdx / numMeas) * noteAreaW;
    const mw = noteAreaW / numMeas;
    g.fillStyle = 'rgba(222, 166, 68, 0.22)';
    g.fillRect(mx, y - lineGap * 1.1, mw, lineGap * 6.2);
  }

  // 5 Crisp black engraved staff lines
  g.strokeStyle = 'rgba(28, 22, 16, 0.78)';
  g.lineWidth = 0.85;
  for (let l = 0; l < 5; l++) {
    const ly = y + l * lineGap;
    g.beginPath();
    g.moveTo(x, ly);
    g.lineTo(x + w, ly);
    g.stroke();
  }

  // Clef & Time signature on left margin
  if (clef === 'treble') drawTrebleClef(g, x + 9, bottomY, lineGap);
  else drawBassClef(g, x + 8, bottomY, lineGap);

  g.fillStyle = '#1b1510';
  g.font = `700 ${Math.max(8, Math.round(lineGap * 2.1))}px Georgia, serif`;
  g.textAlign = 'center';
  g.fillText(String(timeSig[0] ?? 4), x + 21, y + lineGap * 1.9);
  g.fillText(String(timeSig[1] ?? 4), x + 21, y + lineGap * 3.9);

  // Measure barlines
  const noteAreaX = x + 28;
  const noteAreaW = w - 34;
  const numMeasures = Math.max(2, Math.min(4, Math.round(windowDurSec / Math.max(0.6, measureSec))));
  g.strokeStyle = 'rgba(22, 17, 12, 0.85)';
  g.lineWidth = 1.0;
  for (let m = 1; m <= numMeasures; m++) {
    const bx = noteAreaX + (m / numMeasures) * noteAreaW;
    g.beginPath();
    g.moveTo(bx, y);
    g.lineTo(bx, bottomY);
    g.stroke();
  }

  // Engrave the actual MIDI notes of this section inside `[windowStartSec, windowStartSec + windowDurSec)`!
  // Reference bottom line: Treble = E4 (step 2), Bass = G2 (step -10)
  const bottomStep = clef === 'treble' ? 2 : -10;
  const halfGap = lineGap * 0.5;
  const noteRx = lineGap * 0.62;
  const noteRy = lineGap * 0.44;

  let prevX = -999;
  let prevStemTopY = 0;
  let prevDir = 1;
  let count = 0;

  for (let i = 0; i < events.length && count < 44; i++) {
    const ev = events[i];
    if (ev.at < windowStartSec || ev.at >= windowStartSec + windowDurSec) continue;
    // Filter bass/treble split on grand staff
    if (clef === 'treble' && ev.note < 55 && events.some((e) => e.note >= 60)) continue;
    if (clef === 'bass' && ev.note >= 62 && events.some((e) => e.note < 58)) continue;

    const frac = (ev.at - windowStartSec) / Math.max(0.1, windowDurSec);
    const nx = noteAreaX + 6 + frac * (noteAreaW - 12);
    const { step, sharp } = midiToDiatonicStep(ev.note);
    const clampedRel = Math.max(-5, Math.min(13, step - bottomStep));
    const ny = bottomY - clampedRel * halfGap;

    // Ledger lines if above/below 5-line staff
    g.strokeStyle = '#1b1510';
    g.lineWidth = 0.85;
    if (clampedRel <= -2) {
      for (let s = -2; s >= clampedRel; s -= 2) {
        const ly = bottomY - s * halfGap;
        g.beginPath();
        g.moveTo(nx - noteRx * 1.5, ly);
        g.lineTo(nx + noteRx * 1.5, ly);
        g.stroke();
      }
    } else if (clampedRel >= 10) {
      for (let s = 10; s <= clampedRel; s += 2) {
        const ly = bottomY - s * halfGap;
        g.beginPath();
        g.moveTo(nx - noteRx * 1.5, ly);
        g.lineTo(nx + noteRx * 1.5, ly);
        g.stroke();
      }
    }

    // Accidental sharp sign if chromatic
    if (sharp) {
      g.fillStyle = '#1c1610';
      g.font = `600 ${Math.max(7, Math.round(lineGap * 1.65))}px Georgia, serif`;
      g.textAlign = 'right';
      g.fillText('♯', nx - noteRx * 1.1, ny + lineGap * 0.45);
    }

    // Engraved oval notehead (hollow for half/whole notes, solid black for quarter/eighth/sixteenth!)
    const isHollow = ev.holdSec >= measureSec * 0.44;
    const isWhole = ev.holdSec >= measureSec * 0.85;
    g.save();
    g.translate(nx, ny);
    g.rotate(-0.28);
    g.beginPath();
    g.ellipse(0, 0, noteRx, noteRy, 0, 0, Math.PI * 2);
    if (isHollow) {
      g.fillStyle = '#f5ecd8';
      g.fill();
      g.strokeStyle = '#17120e';
      g.lineWidth = 1.25;
      g.stroke();
    } else {
      g.fillStyle = '#17120e';
      g.fill();
    }
    g.restore();

    // Note stem + horizontal beam for consecutive fast notes!
    if (!isWhole) {
      const stemUp = clampedRel < 4;
      const dir = stemUp ? -1 : 1;
      const sx = nx + (stemUp ? noteRx * 0.85 : -noteRx * 0.85);
      const syEnd = ny + dir * lineGap * 3.1;
      g.strokeStyle = '#17120e';
      g.lineWidth = 1.0;
      g.beginPath();
      g.moveTo(sx, ny);
      g.lineTo(sx, syEnd);
      g.stroke();

      if (!isHollow && ev.holdSec < measureSec * 0.22 && nx - prevX > 4 && nx - prevX < 24 && dir === prevDir) {
        g.lineWidth = 2.1;
        g.beginPath();
        g.moveTo(prevX, prevStemTopY);
        g.lineTo(sx, syEnd);
        g.stroke();
      }
      prevX = sx;
      prevStemTopY = syEnd;
      prevDir = dir;
    }

    // Dynamic marking below phrase onset
    if (count === 0) {
      const dyn = ev.velocity > 0.74 ? 'ff' : ev.velocity > 0.56 ? 'f' : ev.velocity > 0.36 ? 'mf' : 'p';
      g.fillStyle = '#241b12';
      g.font = `italic 700 ${Math.max(8, Math.round(lineGap * 1.9))}px Georgia, serif`;
      g.textAlign = 'left';
      g.fillText(dyn, nx - 4, bottomY + lineGap * 2.1);
    }
    count++;
  }
}

/**
 * Render a complete crisp 512×320 double-page engraved orchestral sheet music folio onto `canvas`
 * reflecting the EXACT piece, movement, tempo, part, and live measures surrounding `timeSec`!
 */
export function renderLiveSheetMusicPage(
  canvas: HTMLCanvasElement,
  score: OpusScore,
  movement: OpusMovement,
  timeSec: number,
  part: SheetPartGroup,
): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  const W = canvas.width;
  const H = canvas.height;
  const meta = PART_META[part];

  // 1. Aged cream-ivory concert score parchment + subtle center folio binding fold!
  const paper = g.createLinearGradient(0, 0, W, 0);
  paper.addColorStop(0.0, '#efe4cc');
  paper.addColorStop(0.08, '#f7efdc');
  paper.addColorStop(0.47, '#f8f0df');
  paper.addColorStop(0.50, '#d8cab0');
  paper.addColorStop(0.53, '#f8f0df');
  paper.addColorStop(0.92, '#f6edd9');
  paper.addColorStop(1.0, '#ede1c8');
  g.fillStyle = paper;
  g.fillRect(0, 0, W, H);

  // Subtle double-page margin frame
  g.strokeStyle = 'rgba(42, 30, 18, 0.18)';
  g.lineWidth = 1;
  g.strokeRect(8, 8, W * 0.5 - 14, H - 16);
  g.strokeRect(W * 0.5 + 6, 8, W * 0.5 - 14, H - 16);

  // 2. Engraved Score Header (Left page = Composer & Work Title; Right page = Part & Tempo)
  g.fillStyle = '#1b140e';
  g.textAlign = 'center';
  g.font = '700 13px Georgia, serif';
  const shortTitle = score.title.length > 28 ? `${score.title.slice(0, 27)}…` : score.title;
  g.fillText(shortTitle, W * 0.25, 25);

  g.font = 'italic 10px Georgia, serif';
  g.fillStyle = '#3b2e21';
  g.fillText(`${score.composer} · ${movement.title}`, W * 0.25, 38);

  g.textAlign = 'left';
  g.font = '700 9px Georgia, serif';
  g.fillStyle = '#2c2015';
  g.fillText(meta.label, W * 0.5 + 14, 24);
  g.textAlign = 'right';
  g.font = 'italic 9.5px Georgia, serif';
  g.fillText(`${movement.tempoMarking || 'Allegro'} · ♩=${Math.round(movement.bpm || 96)}`, W - 14, 24);
  g.textAlign = 'left';
  g.fillText(`Key: ${score.keyName}  ${score.catalogue || ''}`, W * 0.5 + 14, 37);

  // 3. Filter actual score events for this part (falling back gracefully to full score if tacet)
  const rigSet = new Set<OpusRigId>(meta.rigs);
  const bpm = Math.max(40, movement.bpm || 96);
  const beatsPerBar = movement.timeSignature?.[0] ?? 4;
  const measureSec = (60 / bpm) * beatsPerBar;
  const pageSpanMeasures = 12; // 6 systems × 2–3 measures across the open double-page spread!
  const pageSpanSec = measureSec * pageSpanMeasures;
  const pageIndex = Math.max(0, Math.floor(Math.max(0, timeSec) / Math.max(2, pageSpanSec)));
  const spreadStart = pageIndex * pageSpanSec;
  const spreadEnd = spreadStart + pageSpanSec;

  const partEvents: OpusNoteEvent[] = [];
  for (let i = 0; i < score.events.length; i++) {
    const ev = score.events[i];
    if (ev.at < spreadStart - 0.1) continue;
    if (ev.at > spreadEnd + 0.1) break;
    if (rigSet.has(ev.rig)) partEvents.push(ev);
  }
  const activeEvents = partEvents.length > 0
    ? partEvents
    : score.events.filter((e) => e.at >= spreadStart && e.at <= spreadEnd);

  // Page numbers in outer top corners
  g.font = '600 9px Georgia, serif';
  g.fillStyle = '#4e3f30';
  g.textAlign = 'left';
  g.fillText(String(pageIndex * 2 + 1), 14, 22);
  g.textAlign = 'right';
  g.fillText(String(pageIndex * 2 + 2), W - 14, 37);

  // 4. Engrave 3 systems on Left Page + 3 systems on Right Page (6 real chronological systems!)
  const sysDur = pageSpanSec / 6;
  const pageW = W * 0.5 - 26;
  const timeSig: [number, number] = movement.timeSignature ?? [4, 4];

  if (meta.clef === 'grand') {
    // Piano Grand Staff: 2 joined Treble+Bass grand systems per page (4 total across spread)!
    const grandDur = pageSpanSec / 4;
    for (let s = 0; s < 4; s++) {
      const isRight = s >= 2;
      const row = s % 2;
      const sx = isRight ? W * 0.5 + 12 : 14;
      const sy = 58 + row * 124;
      const winStart = spreadStart + s * grandDur;
      drawStaffSystem(g, sx, sy, pageW, 5.2, 'treble', activeEvents, winStart, grandDur, timeSec, measureSec, timeSig);
      drawStaffSystem(g, sx, sy + 52, pageW, 5.2, 'bass', activeEvents, winStart, grandDur, timeSec, measureSec, timeSig);
      // Left grand-staff bracket connecting Treble & Bass
      g.strokeStyle = '#181410';
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(sx - 2, sy);
      g.lineTo(sx - 2, sy + 52 + 5.2 * 4);
      g.stroke();
    }
  } else {
    const clefForRow = (row: number): 'treble' | 'bass' => {
      if (meta.clef === 'full') return row === 2 ? 'bass' : 'treble';
      return meta.clef === 'bass' ? 'bass' : 'treble';
    };
    for (let s = 0; s < 6; s++) {
      const isRight = s >= 3;
      const row = s % 3;
      const sx = isRight ? W * 0.5 + 12 : 14;
      const sy = 58 + row * 82;
      const winStart = spreadStart + s * sysDur;
      drawStaffSystem(g, sx, sy, pageW, 5.6, clefForRow(row), activeEvents, winStart, sysDur, timeSec, measureSec, timeSig);
    }
  }
}

// Opus 8.4 — Chora Music Conservatory Live Programme Notes & Fact Cards.
//
// Pulls REAL curated scholarship directly from Plajah's Chora Music Conservatory:
//   • `data/musicFigures.ts`      — Composer biographies, honours, techniques & signature works
//   • `data/musicHistory.ts`      — Era essays, key developments, and "Listen For This" ear-training cues
//   • `data/instrumentPrimers.ts` — Orchestral instrument ranges, physics mechanisms & ensemble roles
//   • `data/repertoire.ts`        — Score-reading notes for canonical public-domain works
//   • `data/composerLifespans.ts` — Multi-jurisdiction public-domain provenance verdicts
//
// Rotates gracefully like a Grand Concert Hall broadcast programme booklet without cluttering
// the framed artwork or stage.

import { CONSERVATORY_FIGURES, CONSERVATORY_HALLS } from '../../data/musicFigures';
import { MUSIC_HISTORY_ERAS, type MusicHistoryEra } from '../../data/musicHistory';
import { INSTRUMENTS, INSTRUMENT_FAMILIES } from '../../data/instrumentPrimers';
import { REPERTOIRE } from '../../data/repertoire';
import { ACOUSTIC_VENUES } from './chamberAcoustics';
import { OPUS_RIGS } from './orchestraRigs';
import type { AcousticVenueId, OpusEra, OpusMovement, OpusRigId, OpusScore, OpusSectionMarker } from './types';

export type ConservatoryCardKind =
  | 'form-live'
  | 'composer'
  | 'listen-for'
  | 'instrument'
  | 'acoustics'
  | 'provenance';

export interface ConservatoryFactCard {
  id: string;
  kind: ConservatoryCardKind;
  eyebrow: string;
  title: string;
  body: string;
  bullets?: string[];
  badge?: string;
}

function historyEraFor(era: OpusEra): MusicHistoryEra {
  const map: Record<OpusEra, string> = {
    Renaissance: 'renaissance',
    Baroque: 'baroque',
    Classical: 'classical',
    Romantic: 'romantic',
    Impressionist: 'modern',
  };
  return MUSIC_HISTORY_ERAS.find((e) => e.id === map[era]) ?? MUSIC_HISTORY_ERAS[4];
}

function findComposerFigure(score: OpusScore) {
  if (score.composerFigureId) {
    const exact = CONSERVATORY_FIGURES.find((f) => f.id === score.composerFigureId);
    if (exact) return exact;
  }
  const c = score.composer.toLowerCase();
  return CONSERVATORY_FIGURES.find((f) =>
    c.includes(f.name.toLowerCase()) || c.includes(f.id.toLowerCase()),
  );
}

/** Resolve the current movement and structural section at `timeSec`. */
export function activeMovementAndSection(
  score: OpusScore,
  timeSec: number,
): { movement: OpusMovement; section: OpusSectionMarker | null } {
  const mov = score.movements.find((m) => timeSec >= m.at && timeSec < m.end)
    ?? score.movements[score.movements.length - 1]
    ?? score.movements[0];
  const sec = mov?.sections.find((s) => timeSec >= s.at && timeSec < s.end)
    ?? mov?.sections[mov.sections.length - 1]
    ?? null;
  return { movement: mov, section: sec };
}

/**
 * Build the complete live deck of Chora Music Conservatory Programme Cards for the work
 * currently on air, enriched with the live section, active orchestral chairs, and hall venue.
 */
export function buildConservatoryProgrammeCards(opts: {
  score: OpusScore;
  timeSec: number;
  activeRigs?: OpusRigId[];
  venueId?: AcousticVenueId;
}): ConservatoryFactCard[] {
  const { score, timeSec } = opts;
  const { movement, section } = activeMovementAndSection(score, timeSec);
  const venue = ACOUSTIC_VENUES[opts.venueId ?? score.venue] ?? ACOUSTIC_VENUES['musikverein-hall'];
  const histEra = historyEraFor(score.era);
  const figure = findComposerFigure(score);
  const repWork = score.repertoireId ? REPERTOIRE.find((w) => w.id === score.repertoireId) : undefined;
  const hallDef = CONSERVATORY_HALLS.find((h) => h.id === histEra.id);

  const cards: ConservatoryFactCard[] = [];

  // 1. Live Concert Form & Score Insight (synced right now to the current section!)
  if (section) {
    cards.push({
      id: `live-form-${movement.index}-${section.label}`,
      kind: 'form-live',
      eyebrow: `Chora Conservatory · ${movement.form}`,
      title: section.label,
      body: section.insight,
      bullets: [
        `Movement: ${movement.title} (${movement.tempoMarking}, ${movement.timeSignature[0]}/${movement.timeSignature[1]}, ${movement.keyName})`,
        `Dynamic Marking: ${section.dynamic.toUpperCase()}`,
      ],
      badge: `♩ = ${Math.round(movement.bpm)}`,
    });
  }

  // 2. Composer Biography & Craft (straight from Chora Conservatory Hall `data/musicFigures.ts`)
  if (figure) {
    cards.push({
      id: `composer-${figure.id}`,
      kind: 'composer',
      eyebrow: `Chora Conservatory Hall · ${figure.era ?? score.era} (${figure.years ?? ''})`,
      title: figure.name,
      body: figure.tagline ?? score.programmeNote,
      bullets: [
        ...(figure.techniques?.slice(0, 2) ?? []),
        ...(figure.works?.length ? [`Landmark works: ${figure.works.slice(0, 3).join(' · ')}`] : []),
      ],
      badge: figure.nationality,
    });
  } else {
    // Generative Symphony Composer Note (Classical Craft & Cryptogram Heritage!)
    cards.push({
      id: `composer-gen-${score.id}`,
      kind: 'composer',
      eyebrow: `Chora Conservatory · ${score.era} Symphonic Architecture`,
      title: score.provenance === 'user-symphony'
        ? 'Musical Cryptogram Tradition (B–A–C–H to Today)'
        : score.provenance === 'device-symphony'
          ? 'A Private Room Premiere'
          : `${histEra.title} (${histEra.span})`,
      body: score.motto
        ? `Following Bach (B–A–C–H), Schumann (A–S–C–H), and Ravel, this symphony translates "${score.motto.sourceLabel}" into the germinal motto [${score.motto.noteNames.join(' – ')}] and develops it across all four movements.`
        : hallDef?.blurb || histEra.essay.slice(0, 220),
      bullets: histEra.developments.slice(0, 2),
      badge: score.catalogue,
    });
  }

  // 3. "Listen For This" — Ear-Training & Repertoire Score Note (`data/musicHistory.ts` + `data/repertoire.ts`)
  cards.push({
    id: `listen-${score.id}`,
    kind: 'listen-for',
    eyebrow: `Chora Conservatory · Listen For This (${histEra.title})`,
    title: repWork ? `Score Note: ${repWork.title}` : `Ear Training · ${histEra.span}`,
    body: repWork?.note || score.programmeNote,
    bullets: histEra.listenFor.slice(0, 2),
    badge: score.era,
  });

  // 4. Inside the Orchestra — Spotlight actual acoustic chairs playing in this work! (`data/instrumentPrimers.ts`)
  const rigPool = [...new Set((opts.activeRigs?.length ? opts.activeRigs : movement.rigs) as OpusRigId[])];
  const spotlightCount = Math.min(2, Math.max(1, rigPool.length));
  const seenPrimers = new Set<string>();
  for (let s = 0; s < spotlightCount; s++) {
    const pickedRigId = rigPool.length
      ? rigPool[(Math.floor(timeSec / 18) + s) % rigPool.length]
      : 'violin1';
    const rigSpec = OPUS_RIGS[pickedRigId];
    const primer = INSTRUMENTS.find((ins) => ins.id === rigSpec.primerId);
    if (!primer || seenPrimers.has(primer.id)) continue;
    seenPrimers.add(primer.id);
    const fam = INSTRUMENT_FAMILIES.find((f) => f.id === primer.family);
    cards.push({
      id: `inst-${primer.id}-${s}`,
      kind: 'instrument',
      eyebrow: `Chora Conservatory · Inside the Orchestra (${fam?.label ?? rigSpec.section})`,
      title: `${primer.name} · Range ${primer.range}`,
      body: primer.blurb,
      bullets: [
        `Orchestral role: ${primer.role}`,
        ...(fam ? [`Acoustic physics: ${fam.mechanism}`] : []),
      ],
      badge: rigSpec.engine.toUpperCase(),
    });
  }

  // 5. Historical Era & Musical Architecture Card (`data/musicHistory.ts`)
  cards.push({
    id: `era-${histEra.id}`,
    kind: 'listen-for',
    eyebrow: `Chora Conservatory · Era Study (${histEra.span})`,
    title: `${histEra.title} · Musical Language`,
    body: histEra.essay.length > 260 ? `${histEra.essay.slice(0, 257).trim()}…` : histEra.essay,
    bullets: histEra.developments.slice(0, 2),
    badge: histEra.span,
  });

  // 6. Physical Concert Hall Acoustics Card
  cards.push({
    id: `acoustics-${venue.id}`,
    kind: 'acoustics',
    eyebrow: 'Physical Space & Chamber Acoustics',
    title: venue.name,
    body: venue.acousticNote,
    bullets: [
      `Dimensions: ${venue.lengthM} m × ${venue.widthM} m × ${venue.heightM} m · Decay RT60: ${venue.rt60.toFixed(2)} s`,
      '1st & 2nd-order shoebox wall reflections + 16-channel orthogonal Hadamard diffuse hall + per-chair air absorption.',
    ],
    badge: `RT60 ${venue.rt60.toFixed(2)}s`,
  });

  // 6. Provenance & Public-Domain Scholarship Card
  cards.push({
    id: `provenance-${score.id}`,
    kind: 'provenance',
    eyebrow: score.provenance === 'public-domain' ? 'Public-Domain Edition & Legal Status' : 'Opus Generative Provenance',
    title: score.provenance === 'public-domain'
      ? `${score.composer}${score.year ? ` (${score.year})` : ''}`
      : score.subtitle || score.title,
    body: score.rightsLabel,
    bullets: [
      `Performing forces: ${score.forces}`,
      score.motto
        ? `Germinal motto: ${score.motto.letters.join(' · ')} → ${score.motto.noteNames.join(' – ')}`
        : 'Performed 100% live on Plajah’s physical-modeling WASM instruments (ARCO, AULOS, CORNU, LYRA, TONOS, SOMA).',
    ],
    badge: score.provenance === 'public-domain' ? 'PUBLIC DOMAIN' : score.catalogue,
  });

  return cards;
}

/** Pick the active rotating card at timestamp `timeSec` (rotates calmly every `intervalSec`, default 24 s). */
export function currentConservatoryCard(
  cards: readonly ConservatoryFactCard[],
  timeSec: number,
  intervalSec = 24,
): { card: ConservatoryFactCard; index: number; total: number } {
  const idx = Math.floor(Math.max(0, timeSec) / Math.max(5, intervalSec)) % Math.max(1, cards.length);
  return { card: cards[idx]!, index: idx, total: cards.length };
}

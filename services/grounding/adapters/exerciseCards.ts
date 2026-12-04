// Turns exercise reference cards (docs/vigor/exercise-illustration-check-spec.md §3) into sources, so a
// reviewer can ask cited questions about them. This helps write and review cards. It never judges or
// approves a picture.
import type { IngestInput } from '../ingest';

/** The parts of an ExerciseCard this reads. Matches the spec's shape; extra fields are ignored. */
export interface CardLike {
  id: string;
  version: number;
  view: string;
  phase: string;
  equipment: string[];
  checkpoints: { id: string; question: string; expected: string; critical: boolean; angle?: { joints: string[]; min: number; max: number } }[];
  commonFaults: string[];
  sources: { title: string; url?: string; use: 'reuse' | 'cite-only' }[];
  reviewedBy?: { name: string; qualification: string; date: string };
}

const stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

export function cardText(card: CardLike): string {
  const name = card.id.replace(/[-_]+/g, ' ');
  const review = card.reviewedBy
    ? `Reviewed by ${card.reviewedBy.name}, ${card.reviewedBy.qualification}, on ${card.reviewedBy.date}.`
    : 'This card has not been reviewed by a qualified person.';
  return [
    `# ${name} (${card.view} view, ${card.phase})`,
    `Card version ${card.version}. ${review}`,
    `Equipment: ${card.equipment.length ? card.equipment.join(', ') : 'bodyweight only'}.`,
    '## Checkpoints',
    ...card.checkpoints.map(c => {
      const angle = c.angle ? ` The ${c.angle.joints.join('–')} angle is between ${c.angle.min} and ${c.angle.max} degrees.` : '';
      return `- ${stop(c.question).replace(/\.$/, '')} ${stop(c.expected)}${c.critical ? ' Safety-critical.' : ''}${angle}`;
    }),
    '## Common faults',
    ...card.commonFaults.map(f => `- ${stop(f)}`),
    '## Where this card comes from',
    ...card.sources.map(s => `- ${s.title}${s.use === 'cite-only' ? ' (cite only)' : ''}.`),
  ].join('\n');
}

/** One source per card; put them all in one pack. */
export function cardsToSources(cards: CardLike[], ownerUid: string): IngestInput[] {
  return cards.map(card => ({
    title: `Card: ${card.id} v${card.version} (${card.view}, ${card.phase})${card.reviewedBy ? '' : ' — draft'}`,
    text: cardText(card),
    kind: 'upload',
    tier: 'user',
    ownerUid,
  }));
}

// Channel 8.8 Vigor — what is said and shown. Magazine cards are built from the platform's own health data
// and school medicine lessons; nothing here is generated at air time.

import { BOTANICAL_HERBS, ESSENTIAL_MINERALS, FUNCTIONAL_FOODS } from '../../data/holisticHealthData';
import { EXERCISES } from './exercises';
import type { Block, Segment } from './schedule';

export type HostId = 'coach' | 'easier' | 'anchor' | 'guide';

/** `look` is a Character Designer look; `wear` swaps garments so the coaches read clearly on a dark set. */
export const HOSTS: Record<HostId, { name: string; role: string; look: string; wear?: Record<string, string> }> = {
  coach: { name: 'Coach Rae', role: 'Lead coach', look: 'trainer', wear: { top: 'tee-white', bottom: 'leggings-ombre', feet: 'runner-lime' } },
  easier: { name: 'Marcus', role: 'Easier option', look: 'weekend-dad', wear: { top: 'jersey-basket', bottom: 'shorts-run', feet: 'lowtop-white' } },
  anchor: { name: 'Nia', role: 'Health desk', look: 'city-woman' },
  guide: { name: 'Miss June', role: 'Kitchen and garden', look: 'grandmother' },
};

export interface Card {
  eyebrow: string;
  title: string;
  subtitle?: string;
  points: { head: string; text: string }[];
  caution?: string;
  source: string;
  image?: string;
}

/** Always on screen. The channel's formal disclaimer is still to come; this does not replace it. */
export const TEST_NOTICE = 'Test channel · in active development';
export const NOT_ADVICE = 'Test broadcast, still being developed. General education, not medical advice. Check with your doctor before you exercise or change what you take.';

const clip = (s: string, max = 135) => {
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
};
/** what a host reads aloud: a whole sentence, never one cut off for the screen */
const firstSentence = (s: string) => s.match(/^.*?[.!?](?=\s+[A-Z]|$)/)?.[0] ?? s;
const at = <T,>(list: readonly T[], i: number) => list[((i % list.length) + list.length) % list.length];

export function herbCard(pick: number): Card {
  const h = at(BOTANICAL_HERBS, pick);
  return {
    eyebrow: 'Herb of the half hour', title: h.name, subtitle: h.botanicalName, image: h.imageUrl,
    points: [
      { head: 'Traditionally', text: clip(h.traditionalEnergetics.historicalContext) },
      { head: `Evidence: ${h.scientificResearch.evidenceLevel}`, text: clip(h.scientificResearch.summary) },
      { head: 'How it is prepared', text: clip(`${h.preparationMethods[0]?.method}: ${h.preparationMethods[0]?.description}`) },
    ],
    // contraindications and interactions are never clipped: a cut-off warning is worse than none
    caution: [...h.safetyAndInteractions.contraindications, ...h.safetyAndInteractions.potentialInteractions,
      ...(h.safetyAndInteractions.pregnancyCaution ? ['Take care in pregnancy.'] : [])].join(' · '),
    source: 'Plajah Health & Wellness library',
  };
}

export function mineralCard(pick: number): Card {
  const m = at(ESSENTIAL_MINERALS, pick);
  return {
    eyebrow: 'Mineral focus', title: m.name, subtitle: `${m.elementSymbol} · ${m.category}`, image: m.imageUrl,
    points: [
      { head: 'What it does', text: clip(m.biologicalRole) },
      { head: 'Found in', text: clip(m.dietarySources.slice(0, 5).join(', ')) },
      { head: 'Signs of too little', text: clip(m.deficiencySigns.slice(0, 4).join(', ')) },
      { head: 'Recommended intake', text: clip(m.recommendedIntake) },
    ],
    source: 'Plajah Health & Wellness library',
  };
}

export function recipeCard(pick: number): Card {
  const f = at(FUNCTIONAL_FOODS, pick);
  return {
    eyebrow: 'From the kitchen', title: f.name, subtitle: f.subtitle, image: f.imageUrl,
    points: [
      { head: 'You need', text: f.recipeOrRitual.ingredients.join(' · ') },
      ...f.recipeOrRitual.steps.map((s, i) => ({ head: `Step ${i + 1}`, text: s })),
    ],
    caution: 'Check the ingredients against your own allergies, medicines and conditions.',
    source: 'Plajah Health & Wellness library',
  };
}

export interface BodyTopic { lessonId: string; system: 'skeletal' | 'muscular' | 'cardiovascular' | 'nervous' | 'visceral'; title: string; highlight: RegExp }

export const BODY_COURSE = 'med-g912';
export const BODY_TOPICS: BodyTopic[] = [
  { lessonId: 'med-g912.l02', system: 'cardiovascular', title: 'The heart and circulation', highlight: /ventricle|atrium|aorta|heart|coronary/i },
  { lessonId: 'med-g912.l03', system: 'visceral', title: 'Lungs and kidneys', highlight: /lung|trachea|bronch|kidney|diaphragm/i },
  { lessonId: 'med-g912.l04', system: 'nervous', title: 'Nerves and hormones', highlight: /brain|cerebr|spinal|hypothalam|pituitary/i },
  { lessonId: 'med-g912.l01', system: 'visceral', title: 'How your body keeps its balance', highlight: /liver|pancreas|kidney|thyroid/i },
];
export const bodyTopic = (pick: number) => at(BODY_TOPICS, pick);

export interface Line { /** seconds into the segment */ at: number; who: HostId; text: string }

/** The anchor reads each headline word for word, naming who published it. */
export function newsLines(headlines: { source: string; title: string }[]): Line[] {
  return headlines.slice(0, 4).map((h, i) => ({ at: 12 + i * 16, who: 'anchor' as const, text: `From ${h.source}: ${h.title}` }));
}

export function linesFor(seg: Segment, block: Block): Line[] {
  const e = seg.exercise ? EXERCISES[seg.exercise] : null;
  const say = (atSec: number, text: string, who: HostId = 'coach'): Line => ({ at: atSec, who, text });
  switch (seg.kind) {
    case 'welcome':
      return [
        say(1, `Welcome to Vigor. I am Coach Rae, and this is ${block.plan.title}, ${block.level} level.`),
        say(10, 'Marcus is beside me showing the easier way. Pick whichever suits your body today.', 'coach'),
        say(19, 'This channel is a test and still being developed. Check with your doctor before you start.'),
        say(29, 'Clear some space and have water close. Stop if you feel pain, faint or short of breath.'),
      ];
    case 'preview': {
      const out = [say(0.5, `${seg.phase === 'main' ? 'Next exercise' : 'Next'}: ${e!.name}.`), say(4, e!.cues[0])];
      if (seg.dur >= 18) out.push(say(9, e!.safety), ...(e!.easier ? [say(14, `Easier option: ${EXERCISES[e!.easier].name.toLowerCase()}.`, 'easier')] : []));
      return out;
    }
    case 'work': {
      const out = [say(0.2, seg.set ? `Set ${seg.set} of ${seg.sets}. Go.` : `${e!.name}. Go.`)];
      if (seg.dur > 14) out.push(say(seg.dur * 0.35, e!.cues[1]));
      if (seg.dur > 24) out.push(say(seg.dur * 0.68, e!.cues[2]));
      return out;
    }
    case 'rest': {
      const last = seg.set === seg.sets;
      return [say(1, last ? 'Great work. Shake it out.' : 'Rest. Breathe slowly.'), say(seg.dur - 6, last ? 'Get ready for what is next.' : 'Back into position.')];
    }
    case 'finish':
      return [say(1, 'That is the class. Well done for showing up.'), say(10, 'Stay with us: the body, herbs, the kitchen and health headlines are next.')];
    case 'herb': {
      const c = herbCard(seg.pick!);
      const history = at(BOTANICAL_HERBS, seg.pick!).traditionalEnergetics.historicalContext;
      return [say(1, `Let us talk about ${c.title}.`, 'guide'), say(10, firstSentence(history), 'guide'),
        say(35, 'Read the cautions on screen. Plant medicine can interact with your prescriptions.', 'guide')];
    }
    case 'mineral': {
      const c = mineralCard(seg.pick!);
      const m = at(ESSENTIAL_MINERALS, seg.pick!);
      return [say(1, `Today's mineral is ${c.title}.`, 'guide'), say(8, firstSentence(m.biologicalRole), 'guide'),
        say(40, `You can find it in foods like ${m.dietarySources.slice(0, 3).map((x) => x.replace(/\s*\(.*?\)/g, '')).join(', ')}.`, 'guide')];
    }
    case 'recipe': {
      const c = recipeCard(seg.pick!);
      return [say(1, `Into the kitchen. We are making ${c.title}.`, 'guide'), say(10, c.points[0].text.replace(/ · /g, ', '), 'guide'),
        ...c.points.slice(1, 5).map((p, i) => say(30 + i * 18, p.text, 'guide'))];
    }
    case 'body': {
      const topic = bodyTopic(seg.pick!);
      return [say(1, `Inside the body: ${topic.title}.`, 'anchor'), say(40, 'Here is a question from the lesson. Have a think.', 'anchor'),
        say(90, 'Here is the answer.', 'anchor'), say(112, 'The full lesson is in Plajah Academia.', 'anchor')];
    }
    case 'news':
      return [say(1, 'This is the health desk. Here are headlines from public health agencies, as they published them.', 'anchor')];
    case 'board':
      return [say(1, 'Here is the gym timetable. See you at the next class.')];
  }
}

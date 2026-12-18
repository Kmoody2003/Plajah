/**
 * promptToCharacter.ts — Instant Text-to-Rig Synthesizer for BOTH Humans and Argilla Creatures / Hybrids.
 *
 * Zero-DOM, deterministic (< 5 ms), and 100% unit-testable:
 *   • Detects whether a prompt describes a Human or a Non-Human Argilla Creature / Hybrid using
 *     `services/argilla/creature/codex.ts` (`recognizeFromWords`, `blendPlans`, `applyLineage`).
 *   • For Humans: compiles full anthropometrics (height, mass, muscle, age, sex, heritage blends,
 *     body/face sculpts), skin/iris hex, AAA hairstyle + hair color, beard, layered wardrobe + custom
 *     fabric overrides, accessories, voice timbre + Kokoro fallback, emotional archetype, and persona.
 *   • For Creatures & Hybrids (Werewolf, Wolf, Vampire, Zombie, Troll/Orc, Bear, Big Cat, or any
 *     "<animal>-man / <animal>-woman / hybrid" blend): compiles a tailored Argilla `CodexEntry` with
 *     film lineage, scale/build/covering/color palette overrides, signature motion, and vocal profile.
 */

import {
  createDefaultHolisticCharacter,
  deriveFoleyProfile,
  slidersToHumanTune,
  type PlajahCharacterDoc,
} from '../../playkit/character/holisticRig';
import type { EmotionId } from '../../playkit/character/emotionEngine';
import type { AnatomicalShapeControls } from '../../playkit/character/humanPhysiology';
import { matchAnimalFromPrompt, type AnimalBaseSpec } from '../../playkit/character/animalLibrary';
import {
  CODEX_BY_ID,
  applyLineage,
  blendPlans,
  recognizeFromWords,
  type CodexEntry,
  type Covering,
} from '../argilla/creature/codex';

export interface PromptCharacterPreset {
  id: string;
  label: string;
  kind: 'human' | 'creature' | 'animal';
  prompt: string;
}

export const PROMPT_CHARACTER_PRESETS: PromptCharacterPreset[] = [
  {
    id: 'prompt-anchor',
    label: 'Broadcast Anchor',
    kind: 'human',
    prompt: 'Confident Latina woman in her early 30s, 172 cm athletic hourglass build, warm bronze skin, dark wavy hair, tailored charcoal blazer with cream top and dark trousers, energetic broadcast voice',
  },
  {
    id: 'prompt-street',
    label: 'Cyber Rider',
    kind: 'human',
    prompt: 'Tall Black woman in her mid 20s, deep espresso skin, long box braids, crimson leather biker jacket, black jeans, combat boots, cool fearless voice',
  },
  {
    id: 'prompt-smith',
    label: 'Nordic Blacksmith',
    kind: 'human',
    prompt: 'Stocky muscular Nordic man in his late 40s, broad shoulders, heavy pecs, full auburn beard, fair weathered skin, olive utility jacket, brown work pants and boots, gravelly calm baritone',
  },
  {
    id: 'prompt-horse',
    label: 'Quarter Horse',
    kind: 'animal',
    prompt: 'Powerful chestnut Quarter Horse stallion with flowing dark mane, hooves and muscular stride',
  },
  {
    id: 'prompt-retriever',
    label: 'Golden Retriever',
    kind: 'animal',
    prompt: 'Friendly Golden Retriever dog with warm golden feathered coat, floppy ears and loping gait',
  },
  {
    id: 'prompt-sphynx',
    label: 'Sphynx Cat',
    kind: 'animal',
    prompt: 'Sleek hairless Sphynx cat with oversized ears, lean visible muscles and warm pink skin',
  },
  {
    id: 'prompt-werewolf',
    label: 'Werewolf Stalker',
    kind: 'creature',
    prompt: 'Towering werewolf stalker with charcoal-silver fur, massive muscular shoulders, sharp claws, glowing amber predator stance',
  },
  {
    id: 'prompt-panther-hybrid',
    label: 'Panther-Woman Hybrid',
    kind: 'creature',
    prompt: 'Sleek obsidian black panther-woman hybrid hunter, agile lean build, dark midnight fur, poised prowling gait',
  },
  {
    id: 'prompt-troll',
    label: 'Moss Troll Brute',
    kind: 'creature',
    prompt: 'Hulking giant moss-green troll brute with heavy rocky hide, massive arms, roaring lumbering stride',
  },
];

export interface PromptCharacterResult {
  kind: 'human' | 'creature' | 'animal';
  prompt: string;
  name: string;
  summary: string;
  suggestedEmotion: EmotionId;
  /** Always populated (for humans: full playable rig; for creatures/animals: matched persona, voice & foley doc). */
  doc: PlajahCharacterDoc;
  /** Populated when `kind === 'human'`: fine anatomical shape morphs (bust, glutes, hip flare, pecs, visceral fat, limb build). */
  anatomicalShapes?: Partial<AnatomicalShapeControls>;
  /** Populated when `kind === 'animal'`: full domestic/farm animal base spec with veterinary physiology & species SDF features. */
  animal?: AnimalBaseSpec;
  /** Populated when `kind === 'creature'` or `kind === 'animal'`: Argilla SDF/skeleton/motion/surface blueprint. */
  creature?: {
    entry: CodexEntry;
    lineageLabel?: string;
    heightMeters: number;
    eyeColor: string;
  };
  /** Tags extracted from the prompt for transparent UI feedback. */
  tags: string[];
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const r2 = (x: number) => Math.round(x * 100) / 100;

const COLOR_WORDS: Array<[RegExp, string, string]> = [
  [/\b(crimson|ruby|scarlet|burgundy|maroon)\b/i, '#9e1f2d', 'crimson'],
  [/\b(red|cherry|flame)\b/i, '#c4242b', 'red'],
  [/\b(orange|copper|rust|terracotta|amber)\b/i, '#c75d28', 'copper'],
  [/\b(gold|golden|mustard|yellow|ochre)\b/i, '#d4a62e', 'gold'],
  [/\b(emerald|forest|moss|jade|sage|olive|green)\b/i, '#355c3c', 'green'],
  [/\b(cyan|teal|turquoise|aqua)\b/i, '#1e8a9c', 'teal'],
  [/\b(navy|cobalt|sapphire|indigo|midnight|royal blue|blue)\b/i, '#213a6e', 'navy'],
  [/\b(violet|purple|plum|lavender|amethyst)\b/i, '#5d2b7a', 'purple'],
  [/\b(magenta|fuchsia|rose|pink|blush)\b/i, '#b82d6b', 'rose'],
  [/\b(white|ivory|snow|pearl|cream|alabaster)\b/i, '#eceae4', 'white'],
  [/\b(silver|platinum|ash|frost|steel|grey|gray|slate)\b/i, '#7b8088', 'silver'],
  [/\b(charcoal|graphite|smoke|gunmetal)\b/i, '#2f3238', 'charcoal'],
  [/\b(obsidian|jet|ebony|pitch|black)\b/i, '#17171b', 'black'],
  [/\b(chestnut|chocolate|mahogany|leather brown|brown|tan|khaki|camel|beige)\b/i, '#6b4730', 'brown'],
];

function extractColorNear(text: string, anchor: RegExp): string | null {
  const m = text.match(anchor);
  if (!m || m.index == null) return null;
  const start = Math.max(0, m.index - 28);
  const end = Math.min(text.length, m.index + m[0].length + 18);
  const windowStr = text.slice(start, end);
  for (const [rx, hex] of COLOR_WORDS) {
    if (rx.test(windowStr)) return hex;
  }
  return null;
}

function extractPrimaryColor(text: string): { hex: string; label: string } | null {
  let best: { idx: number; hex: string; label: string } | null = null;
  for (const [rx, hex, label] of COLOR_WORDS) {
    const m = text.match(rx);
    if (m && m.index != null && (!best || m.index < best.idx)) {
      best = { idx: m.index, hex, label };
    }
  }
  return best ? { hex: best.hex, label: best.label } : null;
}

function inferEmotionFromPrompt(text: string): EmotionId {
  if (/\b(fierce|angry|furious|rage|wrath|feral|snarl|roar|predator|intense|berserk)\b/i.test(text)) return 'angry_intense';
  if (/\b(joy|joyful|happy|cheerful|bright|radiant|bubbly|laugh|upbeat)\b/i.test(text)) return 'joyful';
  if (/\b(warm|kind|gentle|compassion|empath|healer|nurturing|tender)\b/i.test(text)) return 'warm_empathy';
  if (/\b(playful|mischievous|witty|smirk|cheeky|amused|trickster)\b/i.test(text)) return 'playful_amused';
  if (/\b(sad|melancholy|grief|sorrow|haunted|vulnerable|brooding|tragic)\b/i.test(text)) return 'vulnerable_sad';
  if (/\b(urgent|tense|anxious|nervous|paranoid|alert|startled)\b/i.test(text)) return 'urgent_tense';
  if (/\b(focused|stoic|determined|disciplined|serious|tactical|soldier|warrior|knight|hunter)\b/i.test(text)) return 'focused_determined';
  if (/\b(awe|wonder|mystic|cosmic|surprised)\b/i.test(text)) return 'surprised_awe';
  return 'confident';
}

function deriveName(prompt: string, fallback: string): string {
  const named = prompt.match(/\b(?:named|called)\s+([A-Z][a-zA-Z'-]{1,20})/);
  if (named) return named[1];
  const titled = prompt.match(/^([A-Z][a-zA-Z'-]{2,18})\s*[,:-]/);
  if (titled && !/^(Tall|Short|Petite|Young|Old|Stocky|Slender|Muscular|Confident|Sleek|Towering|Hulking|Pale|Dark|Fierce)$/i.test(titled[1])) {
    return titled[1];
  }
  return fallback;
}

/** Detect non-human Argilla creature / hybrid intent cleanly (distinguishing humans wearing "leather" or "wolf cut" hair!). */
function resolveCreatureFromPrompt(prompt: string): { entry: CodexEntry; lineageLabel?: string } | null {
  // Strip hair/wardrobe phrases that contain animal words like "wolf cut" or "cat eye" so humans stay humans!
  const cleaned = prompt
    .replace(/\bwolf\s*cut\b/gi, 'layered shag')
    .replace(/\bcat[- ]?eye\b/gi, 'winged')
    .replace(/\bbear\s+arms\b/gi, 'bare arms')
    .replace(/\bfox[- ]?eye\b/gi, 'almond')
    .replace(/\bpony\s*tail\b/gi, 'tied hair');

  const explicitCreature = /\b(were-?wol(f|ves)|lycan|wolf|wolves|hound|fox|coyote|jackal|vampires?|dracula|nosferatu|zombies?|ghouls?|undead|mumm(y|ies)|trolls?|ogres?|giants?|orcs?|brutes?|bears?|grizzly|panda|lions?|tigers?|panthers?|leopards?|cheetahs?|jaguars?|cat-?woman|cat-?man|beast|monster|creature|dragon|lizard-?m[ae]n|reptil|demon|gargoyle)\b/i;
  if (!explicitCreature.test(cleaned)) return null;

  let entry: CodexEntry | null = null;

  // Special-case scaly/reptilian/dragon humanoid or beast hybrids on top of Argilla's flexible body plan
  if (/\b(dragon|dracon|lizard|reptil|wyvern|saurian)\b/i.test(cleaned)) {
    const base = /\b(man|woman|human|warrior|hybrid|knight|biped)\b/i.test(cleaned)
      ? blendPlans(CODEX_BY_ID.human, CODEX_BY_ID.cat, 0.58, 'Dragonkin Hybrid')
      : { ...CODEX_BY_ID.cat, id: 'dragonkin', name: 'Drake Beast' };
    entry = {
      ...base,
      tune: { ...base.tune, muzzle: 0.72, tail: 1.0, claws: 0.85, shoulders: 1.25, mass: 0.75, definition: 0.7, ears: 0.4 },
      surface: {
        covering: 'scales',
        furLength: 0,
        furBy: {},
        colors: { base: '#3e5c48', under: '#8a9c6e', accent: '#1a241c' },
        roughness: 0.42,
      },
    };
  } else {
    const rec = recognizeFromWords(cleaned);
    if (!rec || rec.entry.id === 'human') return null;
    entry = {
      ...rec.entry,
      tune: { ...rec.entry.tune },
      motion: { ...rec.entry.motion },
      surface: { ...rec.entry.surface, colors: { ...rec.entry.surface.colors }, furBy: { ...rec.entry.surface.furBy } },
    };
  }

  // Auto-select matching film lineage when prompt mentions lineage cues
  let lineageLabel: string | undefined;
  if (entry.lineages?.length) {
    const lineageMap: Array<[RegExp, string]> = [
      [/\b(stalker|towering|howling)\b/i, 'stalker'],
      [/\b(cursed|classic|wolf man)\b/i, 'cursed-man'],
      [/\b(four[- ]?leg|all[- ]?fours|quadruped|feral beast)\b/i, 'four-legs'],
      [/\b(lean giant|lanky|stilts|dog soldiers)\b/i, 'lean-giant'],
      [/\b(count|dracula|courtly|noble)\b/i, 'count'],
      [/\b(nosferatu|rat|revenant|gaunt|elongated)\b/i, 'rat'],
      [/\b(runner|fast|sprint|infected)\b/i, 'runner'],
      [/\b(shambl|slow)\b/i, 'shambler'],
    ];
    for (const [rx, lid] of lineageMap) {
      if (rx.test(cleaned) && entry.lineages.some((l) => l.id === lid)) {
        const found = entry.lineages.find((l) => l.id === lid)!;
        entry = applyLineage(entry, lid);
        lineageLabel = found.label;
        break;
      }
    }
  }

  // Prompt-driven anatomical & surface overrides for creatures
  const t = { ...entry.tune };
  if (/\b(quadruped|all[- ]?fours|four[- ]?legged)\b/i.test(cleaned)) t.quadruped = 1;
  if (/\b(biped|upright|standing|warrior|woman|man)\b/i.test(cleaned) && !/\b(all[- ]?fours|quadruped)\b/i.test(cleaned)) {
    t.quadruped = 0;
  }
  if (/\b(massive|hulking|giant|huge|towering|heavy|colossal|muscular)\b/i.test(cleaned)) {
    t.mass = clamp(t.mass + 0.18, 0.2, 1.0);
    t.shoulders = clamp(t.shoulders + 0.15, 0.7, 1.65);
    t.definition = clamp(t.definition + 0.2, 0.1, 1.0);
  }
  if (/\b(sleek|agile|lean|slender|swift|lithe|thin)\b/i.test(cleaned)) {
    t.mass = clamp(t.mass - 0.18, 0.2, 1.0);
    t.definition = clamp(t.definition + 0.15, 0.1, 1.0);
    t.hunch = clamp(t.hunch - 0.15, 0, 1.0);
  }
  if (/\b(claw|claws|talons)\b/i.test(cleaned)) t.claws = clamp(Math.max(t.claws, 0.75), 0, 1);
  if (/\b(long tail|tailed)\b/i.test(cleaned)) t.tail = clamp(Math.max(t.tail, 0.85), 0, 1);
  if (/\b(tailless|no tail)\b/i.test(cleaned)) t.tail = 0;

  let covering: Covering = entry.surface.covering;
  let furLength = entry.surface.furLength;
  if (/\b(scal(e|es|y)|reptil|dragon)\b/i.test(cleaned)) { covering = 'scales'; furLength = 0; }
  else if (/\b(bark|wood|treant|ent)\b/i.test(cleaned)) { covering = 'bark'; furLength = 0; }
  else if (/\b(hairless|bare|smooth hide|rocky hide)\b/i.test(cleaned)) { covering = 'hide'; furLength = 0; }
  else if (/\b(shaggy|thick fur|fluffy|furry|mane)\b/i.test(cleaned)) { covering = 'fur'; furLength = Math.max(furLength, 0.075); }

  const colors = { ...entry.surface.colors };
  const cHit = extractPrimaryColor(cleaned);
  if (cHit) {
    colors.base = cHit.hex;
    if (cHit.label === 'black') { colors.under = '#2c2b32'; colors.accent = '#0d0d10'; }
    else if (cHit.label === 'white' || cHit.label === 'silver') { colors.under = '#e6e8ec'; colors.accent = '#4d525c'; }
    else if (cHit.label === 'green') { colors.under = '#6f875c'; colors.accent = '#1f2b1c'; }
    else if (cHit.label === 'crimson' || cHit.label === 'red') { colors.under = '#692528'; colors.accent = '#240b0e'; }
  }

  const motion = { ...entry.motion };
  if (t.quadruped < 0.5) {
    // Ensure upright biped hybrids (like Panther-Woman or Bear-Man) use an upright biped gait instead of quadruped crouch!
    if (motion.gait === 'prowl' || motion.gait === 'lope') motion.gait = 'stalk';
    motion.runsOnAllFours = false;
  }

  entry = {
    ...entry,
    tune: t,
    motion,
    surface: { ...entry.surface, covering, furLength, colors },
  };
  return { entry, lineageLabel };
}

/**
 * Compile any plain-English character prompt into a ready-to-render Human `PlajahCharacterDoc`
 * OR a ready-to-rig Argilla Creature / Hybrid blueprint.
 */
export function buildCharacterFromPrompt(rawPrompt: string, baseDoc?: PlajahCharacterDoc): PromptCharacterResult {
  const prompt = rawPrompt.trim() || PROMPT_CHARACTER_PRESETS[0].prompt;
  const tags: string[] = [];
  const suggestedEmotion = inferEmotionFromPrompt(prompt);

  // 0. Check for Domestic & Farm Animal Base Library FIRST (Dogs, Cats, Horse, Cow, Pig, Sheep, Goat)
  const animalMatch = matchAnimalFromPrompt(prompt);
  if (animalMatch) {
    const customColors = { ...animalMatch.entry.surface.colors };
    const colorHit = extractPrimaryColor(prompt);
    // Apply explicit coat color only if user named a color outside the breed's own name (e.g. "black horse", "white goat")
    if (colorHit && !animalMatch.name.toLowerCase().includes(colorHit.label)) {
      customColors.base = colorHit.hex;
    }
    const animalSpec: AnimalBaseSpec = {
      ...animalMatch,
      entry: {
        ...animalMatch.entry,
        surface: { ...animalMatch.entry.surface, colors: customColors, furBy: { ...animalMatch.entry.surface.furBy } },
      },
    };
    const name = deriveName(prompt, animalSpec.name);
    const doc = createDefaultHolisticCharacter(`animal-${animalSpec.id}`, name);
    doc.personality.archetype = `${animalSpec.name} (${animalSpec.category})`;
    doc.personality.bio = `${animalSpec.breedNote}. ${animalSpec.physiology.weightKg} kg · ${animalSpec.physiology.restingBpm}–${animalSpec.physiology.maxBpm} BPM · ${animalSpec.physiology.coatSummary}.`;
    tags.push(animalSpec.name, animalSpec.category, `${animalSpec.physiology.weightKg}kg`, `${animalSpec.physiology.restingBpm}-${animalSpec.physiology.maxBpm} BPM`);
    if (animalSpec.physiology.isRuminant) tags.push('Ruminant');
    if (animalSpec.physiology.skinBloodFlush >= 0.5) tags.push('Live Blood Flush');

    return {
      kind: 'animal',
      prompt,
      name,
      summary: `Built ${animalSpec.name} (${animalSpec.physiology.weightKg} kg · ${animalSpec.physiology.restingBpm}–${animalSpec.physiology.maxBpm} BPM · ${animalSpec.physiology.coatSummary}) + 3D internal organs`,
      suggestedEmotion,
      doc,
      animal: animalSpec,
      creature: {
        entry: animalSpec.entry,
        heightMeters: animalSpec.physiology.heightMeters,
        eyeColor: animalSpec.physiology.eyeColor,
      },
      tags,
    };
  }

  // 1. Check for Non-Human Argilla Creature / Hybrid next
  const creatureMatch = resolveCreatureFromPrompt(prompt);
  if (creatureMatch) {
    const { entry, lineageLabel } = creatureMatch;
    const name = deriveName(prompt, entry.name);
    const doc = createDefaultHolisticCharacter(`creature-${entry.id.replace(/[^a-z0-9]+/gi, '-')}`, name);
    doc.personality.archetype = lineageLabel ? `${entry.name} (${lineageLabel})` : entry.name;
    doc.personality.bio = `${entry.understood} Prompt: "${prompt}".`;
    doc.personality.greeting = entry.motion.signature === 'howl'
      ? '*A low, resonant growl rolls through the studio before the hunt begins.*'
      : entry.motion.signature === 'roar'
        ? '*The ground shudders beneath a booming territorial roar.*'
        : `*Moves with a ${entry.motion.gait} gait, eyes locked on the camera.*`;
    doc.voice.pitch = entry.tune.mass > 0.7 ? -4.5 : -2.0;
    doc.voice.rate = entry.motion.cadence > 1.7 ? 1.08 : 0.88;
    doc.voice.emotionExaggeration = 0.8;
    doc.voice.voiceDesignPrompt = `${entry.name} non-human vocalization, ${entry.tune.mass > 0.7 ? 'deep resonant gravelly bass' : 'sharp predatory timbre'}, ${entry.motion.gait} cadence.`;
    doc.voice.kokoroFallbackId = entry.tune.mass > 0.6 ? 'am_michael' : 'bm_george';

    const heightMeters = entry.tune.quadruped > 0.5
      ? (entry.id === 'bear' ? 1.38 : 1.08)
      : (entry.id === 'troll' || /\b(giant|towering|hulking)\b/i.test(prompt) ? 2.18 : entry.id === 'werewolf' ? 2.05 : 1.84);
    const eyeColor = /\b(red|crimson|blood)\b/i.test(prompt) ? '#d92626'
      : /\b(green|emerald)\b/i.test(prompt) ? '#3fd95c'
        : /\b(blue|ice|cyan)\b/i.test(prompt) ? '#44c8ff'
          : '#e6a82e';

    tags.push(`Argilla ${entry.name}`, entry.surface.covering, entry.motion.gait, `${heightMeters.toFixed(2)}m`);
    if (lineageLabel) tags.push(lineageLabel);
    if (entry.tune.quadruped > 0.5) tags.push('Quadruped');
    else tags.push('Biped Rig');

    return {
      kind: 'creature',
      prompt,
      name,
      summary: `Built Argilla ${entry.name}${lineageLabel ? ` (${lineageLabel})` : ''} · ${entry.surface.covering} · ${entry.motion.gait} gait (${entry.motion.signature}) · 33-bone muscle rig`,
      suggestedEmotion,
      doc,
      creature: { entry, lineageLabel, heightMeters, eyeColor },
      tags,
    };
  }

  // 2. Human Character Prompt Synthesis (full bodyContract sliders, sculpts, 50 AAA hairstyles, wardrobe, voice)
  const doc: PlajahCharacterDoc = structuredClone(baseDoc ?? createDefaultHolisticCharacter('prompt-human', 'Character'));
  doc.updatedAt = Date.now();
  const s = doc.anatomy.sliders;
  const sc: Record<string, number> = {};

  // Presentation / sex
  let sex = 0.5;
  if (/\b(woman|female|girl|lady|queen|heroine|she|her|actress|latina|sister|mother)\b/i.test(prompt)) {
    sex = 0.08; tags.push('Feminine');
  } else if (/\b(man|male|boy|king|hero|he|him|gentleman|brother|father|baritone|blacksmith|beard|mustache)\b/i.test(prompt)) {
    sex = 0.92; tags.push('Masculine');
  } else if (/\b(androgynous|non-?binary|neutral)\b/i.test(prompt)) {
    sex = 0.5; tags.push('Androgynous');
  }
  s.sex = sex;

  // Age
  let age = 28;
  const exactAge = prompt.match(/\b(1[6-9]|[2-8]\d)\s*(?:years?\s*old|yo|y\/o)\b/i);
  const decadeAge = prompt.match(/\b(early|mid|late)?\s*(20|30|40|50|60|70|80)s\b/i);
  if (exactAge) age = clamp(parseInt(exactAge[1], 10), 16, 88);
  else if (decadeAge) {
    const baseD = parseInt(decadeAge[2], 10);
    const mod = decadeAge[1]?.toLowerCase();
    age = baseD + (mod === 'early' ? 2 : mod === 'late' ? 8 : 5);
  } else if (/\b(teen|youthful|college)\b/i.test(prompt)) age = 19;
  else if (/\b(middle[- ]?aged|mature|seasoned)\b/i.test(prompt)) age = 48;
  else if (/\b(elderly|old|senior|grandmother|grandfather|aged|silver[- ]?haired)\b/i.test(prompt)) age = 68;
  s.age = age;
  tags.push(`${age}y`);

  // Height (explicit cm or feet/inches or descriptive words)
  let height = sex < 0.4 ? 0.44 : 0.62;
  const cmMatch = prompt.match(/\b(1[4-9]\d|20\d)\s*cm\b/i);
  const ftMatch = prompt.match(/\b([456])['’]\s*(\d{1,2})?/);
  if (cmMatch) {
    const cm = parseInt(cmMatch[1], 10);
    height = r2(clamp((cm - 148) / 42, 0.08, 0.96));
    tags.push(`${cm}cm`);
  } else if (ftMatch) {
    const cm = parseInt(ftMatch[1], 10) * 30.48 + parseInt(ftMatch[2] ?? '0', 10) * 2.54;
    height = r2(clamp((cm - 148) / 42, 0.08, 0.96));
    tags.push(`${Math.round(cm)}cm`);
  } else if (/\b(petite|tiny|short|compact)\b/i.test(prompt)) { height = 0.18; tags.push('Petite'); }
  else if (/\b(towering|giant|very tall)\b/i.test(prompt)) { height = 0.90; tags.push('Towering'); }
  else if (/\b(tall|statuesque|long[- ]?legged)\b/i.test(prompt)) { height = 0.78; tags.push('Tall'); }
  s.height = height;

  // Mass, muscle & anatomical sculpts + fine biological anatomical morphs (bust, glutes, hip flare, pecs, visceral fat, limb build)
  const anat: Partial<AnatomicalShapeControls> = {};
  let mass = 0.44;
  let muscle = sex < 0.4 ? 0.42 : 0.52;
  if (/\b(bodybuilder|jacked|ripped|shredded|massive muscle)\b/i.test(prompt)) {
    mass = 0.64; muscle = 0.92; sc.shoulders = 0.55; sc.chest = 0.45; sc.upperArms = 0.58; sc.thighs = 0.42;
    anat.pecMass = 0.85; anat.deltoidCap = 0.85; anat.limbBuild = 0.68; anat.visceralFat = -0.38;
    tags.push('Bodybuilder');
  } else if (/\b(athletic|muscular|toned|fit|strong|fighter|warrior|runner|sprinter)\b/i.test(prompt)) {
    mass = 0.44; muscle = 0.74; sc.shoulders = 0.25; sc.upperArms = 0.24; sc.thighs = 0.22; sc.waist = -0.18;
    anat.deltoidCap = 0.48; anat.gluteLift = 0.45; anat.visceralFat = -0.35;
    if (sex > 0.5) anat.pecMass = 0.48;
    tags.push('Athletic');
  } else if (/\b(slender|slim|lean|skinny|lithe|thin|wiry|stringy|ectomorph)\b/i.test(prompt)) {
    mass = 0.20; muscle = 0.38; sc.waist = -0.28; sc.upperArms = -0.30; sc.thighs = -0.26;
    anat.limbBuild = -0.68; anat.visceralFat = -0.45;
    tags.push('Stringy / Lean');
  } else if (/\b(hourglass|curvy|voluptuous)\b/i.test(prompt)) {
    mass = 0.56; muscle = 0.42; sc.hips = 0.48; sc.glutes = 0.48; sc.chest = 0.36; sc.waist = -0.32;
    anat.bustSize = 0.58; anat.bustShape = 0.12; anat.gluteProjection = 0.58; anat.gluteLift = 0.28; anat.hipFlare = 0.55;
    tags.push('Hourglass');
  } else if (/\b(pear[- ]?shaped|wide hips)\b/i.test(prompt)) {
    mass = 0.58; sc.hips = 0.58; sc.glutes = 0.60; sc.thighs = 0.44; sc.shoulders = -0.18; sc.waist = -0.18;
    anat.bustSize = -0.16; anat.gluteProjection = 0.70; anat.gluteLift = -0.20; anat.hipFlare = 0.76;
    tags.push('Pear');
  } else if (/\b(plus[- ]?size|chubby|heavy|plush|full[- ]?figured|heavyweight|endomorph|fat)\b/i.test(prompt)) {
    mass = 0.82; muscle = 0.32; sc.hips = 0.48; sc.belly = 0.55; sc.thighs = 0.44; sc.upperArms = 0.32;
    anat.visceralFat = 0.72; anat.limbBuild = 0.42;
    if (sex < 0.45) { anat.bustSize = 0.72; anat.bustShape = -0.25; anat.gluteProjection = 0.72; anat.hipFlare = 0.62; }
    tags.push('Full-Figured');
  } else if (/\b(stocky|broad|sturdy|burly|brawny)\b/i.test(prompt)) {
    mass = 0.68; muscle = 0.70; sc.shoulders = 0.45; sc.chest = 0.35; sc.neckWidth = 0.28; sc.upperArms = 0.35;
    anat.pecMass = 0.52; anat.deltoidCap = 0.48; anat.limbBuild = 0.55;
    tags.push('Stocky');
  }
  if (/\b(hourglass)\b/i.test(prompt)) { anat.hipFlare = Math.max(anat.hipFlare ?? 0, 0.46); anat.gluteProjection = Math.max(anat.gluteProjection ?? 0, 0.48); anat.bustSize = Math.max(anat.bustSize ?? 0, 0.42); }
  if (/\b(busty|full bust|large bust)\b/i.test(prompt)) { anat.bustSize = 0.78; }
  if (/\b(heavy pecs|broad chest|big pecs)\b/i.test(prompt)) { anat.pecMass = 0.68; }
  if (/\b(broad shoulders|wide shoulders)\b/i.test(prompt)) { sc.shoulders = Math.max(sc.shoulders ?? 0, 0.45); anat.deltoidCap = Math.max(anat.deltoidCap ?? 0, 0.45); }
  if (/\b(narrow waist|tiny waist)\b/i.test(prompt)) sc.waist = Math.min(sc.waist ?? 0, -0.38);
  s.mass = r2(mass);
  s.muscle = r2(muscle);
  s.proportions = 0.52;

  // Heritage blends & default skin/iris tone
  let blend: [number, number, number] = [0.22, 0.22, 0.56];
  let skinHex = '#c8926e';
  let irisHex = '#4b311f';
  if (/\b(black|african|nigerian|kenyan|ethiopian|ghanaian|caribbean|afro)\b/i.test(prompt)) {
    blend = [0.88, 0.04, 0.08]; skinHex = '#5c3825'; irisHex = '#291a12'; tags.push('Black / African');
  } else if (/\b(east asian|chinese|japanese|korean|vietnamese|filipin|thai|asian)\b/i.test(prompt)) {
    blend = [0.05, 0.86, 0.09]; skinHex = '#e0b896'; irisHex = '#2a1b12'; tags.push('East / SE Asian');
  } else if (/\b(south asian|indian|pakistani|bengali|desi|sri lankan)\b/i.test(prompt)) {
    blend = [0.24, 0.36, 0.40]; skinHex = '#9e6844'; irisHex = '#2d1c12'; tags.push('South Asian');
  } else if (/\b(latina|latino|hispanic|brazilian|mexican|colombian|puerto rican)\b/i.test(prompt)) {
    blend = [0.28, 0.22, 0.50]; skinHex = '#b9825c'; irisHex = '#3c2416'; tags.push('Latina / Hispanic');
  } else if (/\b(arab|middle eastern|persian|egyptian|lebanese|moroccan|turkish|mediterranean)\b/i.test(prompt)) {
    blend = [0.14, 0.16, 0.70]; skinHex = '#c99770'; irisHex = '#3f2818'; tags.push('MENA / Med');
  } else if (/\b(nordic|scandinavian|irish|scottish|european|slavic|celtic|caucasian|white)\b/i.test(prompt)) {
    blend = [0.04, 0.06, 0.90]; skinHex = '#ecc6ac'; irisHex = '#4c718f'; tags.push('European / Nordic');
  }
  s.blendA = blend[0]; s.blendB = blend[1]; s.blendC = blend[2];

  // Explicit skin tone overrides
  if (/\b(porcelain|ivory|very pale|pale skin|alabaster)\b/i.test(prompt)) skinHex = '#f5dac8';
  else if (/\b(fair skin|fair weathered|light skin|peachy)\b/i.test(prompt)) skinHex = '#e8bfa2';
  else if (/\b(olive skin|golden olive)\b/i.test(prompt)) skinHex = '#cfa17b';
  else if (/\b(warm bronze|bronze skin|tan skin|caramel|honey)\b/i.test(prompt)) skinHex = '#b67d56';
  else if (/\b(rich brown|mahogany|chestnut skin)\b/i.test(prompt)) skinHex = '#7c4c32';
  else if (/\b(deep espresso|deep brown|ebony|dark skin|dark brown skin)\b/i.test(prompt)) skinHex = '#4d2d1d';

  // Explicit eye color overrides
  if (/\b(green eyes?|emerald eyes?)\b/i.test(prompt)) irisHex = '#3d6b3a';
  else if (/\b(blue eyes?|ice blue|sapphire eyes?)\b/i.test(prompt)) irisHex = '#3a6285';
  else if (/\b(hazel eyes?|amber eyes?|golden eyes?)\b/i.test(prompt)) irisHex = '#7a5928';
  else if (/\b(grey eyes?|gray eyes?|silver eyes?)\b/i.test(prompt)) irisHex = '#6d7882';

  // Hairstyle & hair color (maps cleanly onto the 50 AAA groom styles!)
  let hairId = sex < 0.45 ? 'longWavy' : 'sidepart';
  const hairRules: Array<[RegExp, string]> = [
    [/\b(bald|shaved head)\b/i, 'bald'],
    [/\b(buzz ?cut|buzzed)\b/i, 'buzz'],
    [/\b(crew ?cut)\b/i, 'crew'],
    [/\b(high[- ]?top|flat[- ]?top|afro fade)\b/i, 'highfade'],
    [/\b(box braids?|long braids?)\b/i, 'boxbraids'],
    [/\b(twin braids?|pigtail braids?|two braids?)\b/i, 'twinBraids'],
    [/\b(french braid|single braid)\b/i, 'frenchBraid'],
    [/\b(braided updo|braided crown|halo braid)\b/i, 'braidedUpdo'],
    [/\b(cornrows?)\b/i, 'cornrows'],
    [/\b(short locs?|shoulder locs?)\b/i, 'locsShort'],
    [/\b(tied locs?|locs tied)\b/i, 'locsTied'],
    [/\b(locs?|dreadlocks?|dreads?)\b/i, 'locsLong'],
    [/\b(afro ?puff|pineapple puff)\b/i, 'afropuff'],
    [/\b(twa|short natural|tapered natural)\b/i, 'twa'],
    [/\b(full afro|afro)\b/i, 'afro'],
    [/\b(space buns?|twin buns?|bantu knots?)\b/i, 'spaceBuns'],
    [/\b(twin pigtails?|pigtails?)\b/i, 'twinPigtails'],
    [/\b(low bun|chignon)\b/i, 'lowbun'],
    [/\b(high bun|top[- ]?knot|bun)\b/i, 'bun'],
    [/\b(high ponytail|wavy ponytail)\b/i, 'highPonyWaves'],
    [/\b(ponytail|pony)\b/i, 'ponytail'],
    [/\b(half[- ]?up)\b/i, 'halfUpWaves'],
    [/\b(mohawk)\b/i, 'mohawk'],
    [/\b(mullet)\b/i, 'mullet'],
    [/\b(pompadour|slick back)\b/i, 'pompadour'],
    [/\b(quiff)\b/i, 'quiff'],
    [/\b(spiky)\b/i, 'spiky'],
    [/\b(wolf ?cut|curtain bangs?)\b/i, 'wolfcut'],
    [/\b(shag)\b/i, 'shag'],
    [/\b(pixie)\b/i, 'pixie'],
    [/\b(curly bob|ringlet bob)\b/i, 'curlyBob'],
    [/\b(lob|shoulder[- ]?length)\b/i, 'lob'],
    [/\b(bob)\b/i, 'bob'],
    [/\b(long straight|sleek long)\b/i, 'longStraight'],
    [/\b(long curly|spiral curls|ringlets)\b/i, 'longCurly'],
    [/\b(long wavy|wavy hair|waves)\b/i, 'longWavy'],
    [/\b(curly|curls)\b/i, sex < 0.45 ? 'longCurly' : 'curls'],
    [/\b(wavy|beach waves)\b/i, 'mediumWavy'],
  ];
  for (const [rx, hid] of hairRules) {
    if (rx.test(prompt)) { hairId = hid; break; }
  }

  let hairColor = blend[2] > 0.7 ? '#5a402c' : '#1b1614';
  if (/\b(platinum|white hair)\b/i.test(prompt)) hairColor = '#dfd8cc';
  else if (/\b(silver|grey hair|gray hair|salt and pepper)\b/i.test(prompt) || age >= 64) hairColor = '#8a8987';
  else if (/\b(blonde|blond|golden hair)\b/i.test(prompt)) hairColor = '#c8a15a';
  else if (/\b(auburn|redhead|ginger|copper hair)\b/i.test(prompt)) hairColor = '#8b3a24';
  else if (/\b(chestnut|brown hair|brunette)\b/i.test(prompt)) hairColor = '#4a3122';
  else if (/\b(pink hair|rose hair)\b/i.test(prompt)) hairColor = '#c95c88';
  else if (/\b(purple hair|violet hair)\b/i.test(prompt)) hairColor = '#5e3582';
  else if (/\b(blue hair|cyan hair|teal hair)\b/i.test(prompt)) hairColor = '#2b6d96';
  else if (/\b(jet black|black hair|dark hair)\b/i.test(prompt)) hairColor = '#161312';

  // Facial hair
  let beardId = 'none';
  if (/\b(?:full|thick|long|heavy)\s+(?:\w+\s+)?beard\b|\b(?:bearded)\b/i.test(prompt)) beardId = 'full';
  else if (/\b(goatee)\b/i.test(prompt)) beardId = 'goatee';
  else if (/\b(mustache|moustache)\b/i.test(prompt)) beardId = 'mustache';
  else if (/\b(stubble|five o'?clock)\b/i.test(prompt)) beardId = 'stubble';
  else if (/\bbeard\b/i.test(prompt)) beardId = 'full';

  // Wardrobe (mapped to catalog garments + custom color overrides!)
  let fullId: string | undefined;
  let topId: string | undefined = sex < 0.45 ? 'shell-cream' : 'tee-charcoal';
  let outerId: string | undefined;
  let bottomId: string | undefined = 'jeans-dark';
  let feetId: string | undefined = 'sneaker-white';
  const overrides: NonNullable<PlajahCharacterDoc['wardrobe']['avatarOutfit']>['garmentOverrides'] = {};

  if (/\b(race suit|racing suit|driver suit)\b/i.test(prompt)) {
    fullId = 'race-plajah'; topId = undefined; bottomId = undefined; feetId = 'raceboot-black';
  } else if (/\b(coverall|jumpsuit|mechanic)\b/i.test(prompt)) {
    fullId = 'coverall-navy'; topId = undefined; bottomId = undefined; feetId = 'boot-work';
  } else {
    // Top
    if (/\b(hoodie)\b/i.test(prompt)) topId = 'hoodie-black';
    else if (/\b(turtleneck|mock[- ]?neck)\b/i.test(prompt)) topId = 'turtle-charcoal';
    else if (/\b(sweater|knit|jumper)\b/i.test(prompt)) topId = 'sweater-charcoal';
    else if (/\b(blouse)\b/i.test(prompt)) topId = 'blouse-linen';
    else if (/\b(dress shirt|button[- ]?down|oxford|shirt)\b/i.test(prompt)) topId = 'shirt-white';
    else if (/\b(polo)\b/i.test(prompt)) topId = 'polo-navy';
    else if (/\b(tank|shell|cami)\b/i.test(prompt)) topId = 'shell-cream';
    else if (/\b(tee|t-?shirt)\b/i.test(prompt)) topId = 'tee-white';
    const topCol = extractColorNear(prompt, /\b(hoodie|turtleneck|sweater|blouse|shirt|polo|tank|top|shell|tee|t-?shirt)\b/i);
    if (topCol) overrides.top = { color: topCol };

    // Outer layer
    if (/\b(leather|biker)\b/i.test(prompt)) outerId = 'jk-biker';
    else if (/\b(bomber)\b/i.test(prompt)) outerId = 'jk-bomber';
    else if (/\b(trench|long coat|overcoat|coat)\b/i.test(prompt)) outerId = 'coat-olive';
    else if (/\b(denim jacket)\b/i.test(prompt)) outerId = 'jk-denim';
    else if (/\b(blazer|suit jacket|tailored|suit)\b/i.test(prompt)) outerId = 'blazer-anchor';
    else if (/\b(utility jacket|field jacket|tactical jacket|jacket)\b/i.test(prompt)) outerId = 'jk-field';
    else if (/\b(vest)\b/i.test(prompt)) outerId = 'vest-utility';
    if (outerId) {
      const outCol = extractColorNear(prompt, /\b(biker|leather|bomber|trench|coat|blazer|suit|jacket|vest)\b/i);
      if (outCol) overrides.outer = { color: outCol, ...(outerId === 'jk-biker' ? { pattern: 'leather' as const } : {}) };
    }

    // Bottom
    if (/\b(leggings|tights)\b/i.test(prompt)) bottomId = 'leggings-black';
    else if (/\b(joggers|sweatpants|track pants)\b/i.test(prompt)) bottomId = 'joggers-grey';
    else if (/\b(cargo pants|cargos)\b/i.test(prompt)) bottomId = 'cargo-black';
    else if (/\b(work pants)\b/i.test(prompt)) bottomId = 'work-pants';
    else if (/\b(shorts)\b/i.test(prompt)) bottomId = 'shorts-charcoal';
    else if (/\b(midi skirt)\b/i.test(prompt)) bottomId = 'skirt-floral';
    else if (/\b(skirt)\b/i.test(prompt)) bottomId = 'skirt-black';
    else if (/\b(trousers|slacks|suit pants|tailored)\b/i.test(prompt)) bottomId = 'trousers-anchor';
    else if (/\b(jeans|denim)\b/i.test(prompt)) bottomId = 'jeans-dark';
    const botCol = extractColorNear(prompt, /\b(leggings|joggers|cargo|work pants|shorts|skirt|trousers|slacks|pants|jeans)\b/i);
    if (botCol) overrides.bottom = { color: botCol };

    // Footwear
    if (/\b(barefoot)\b/i.test(prompt)) feetId = undefined;
    else if (/\b(heels?|pumps?)\b/i.test(prompt)) feetId = 'heel-black';
    else if (/\b(combat boots?|boots?)\b/i.test(prompt)) feetId = 'boot-combat';
    else if (/\b(loafers?|dress shoes?)\b/i.test(prompt)) feetId = 'loafer-black';
    else if (/\b(sandals?)\b/i.test(prompt)) feetId = 'sandal-outdoor';
    else if (/\b(sneakers?|trainers?|runners?)\b/i.test(prompt)) feetId = 'sneaker-white';
  }

  // Accessories
  const gear: string[] = [];
  if (/\b(sunglasses|shades)\b/i.test(prompt)) gear.push('shades-aviator');
  else if (/\b(glasses|spectacles)\b/i.test(prompt)) gear.push('glasses-round');
  if (/\b(beanie)\b/i.test(prompt)) gear.push('beanie-black');
  else if (/\b(baseball cap|cap)\b/i.test(prompt)) gear.push('cap-black');

  // Voice & Persona synthesis
  const isFem = sex < 0.45;
  const isDeep = /\b(deep|baritone|bass|gravelly|husky|alto|low voice)\b/i.test(prompt);
  const isBright = /\b(bright|energetic|youthful|high|bubbly|fast)\b/i.test(prompt);
  const name = deriveName(prompt, isFem ? 'Nova' : 'Atlas');

  doc.name = name;
  doc.anatomy.sculpt = sc;
  doc.anatomy.tune = slidersToHumanTune(s);
  doc.anatomy.skin = skinHex;
  doc.anatomy.iris = irisHex;
  doc.face.faceLook = undefined;
  doc.face.likeness = undefined;
  doc.hair.styleId = hairId;
  doc.hair.color = hairColor;
  doc.hair.beardId = beardId;
  doc.hair.browsId = isFem ? 'arched' : 'thick';
  doc.hair.sheetProfile = undefined;
  doc.wardrobe.avatarOutfit = {
    full: fullId,
    top: topId,
    outer: outerId,
    bottom: bottomId,
    feet: feetId,
    hair: hairId,
    hairColor,
    beard: beardId,
    brows: doc.hair.browsId,
    gear,
    ...(Object.keys(overrides).length ? { garmentOverrides: overrides } : {}),
  };
  doc.voice.kokoroFallbackId = isFem
    ? (isDeep ? 'af_nicole' : isBright ? 'af_bella' : 'af_heart')
    : (isDeep ? 'bm_george' : 'am_michael');
  doc.voice.pitch = isDeep ? -2.0 : isBright ? 1.2 : 0;
  doc.voice.rate = isBright ? 1.08 : isDeep ? 0.94 : 1.0;
  doc.voice.voiceDesignPrompt = `Natural ${isFem ? 'female' : 'male'} studio voice (${age}y): ${prompt.slice(0, 140)}`;
  doc.voice.foley = deriveFoleyProfile(doc.wardrobe.garments, doc.wardrobe.forgeKitPreset);
  doc.personality.archetype = prompt.split(/[,.;]/)[0]?.trim().slice(0, 42) || 'Custom Character';
  doc.personality.pronouns = isFem ? 'she/her' : sex > 0.55 ? 'he/him' : 'they/them';
  doc.personality.bio = `Generated via Plajah Prompt-to-Character: "${prompt}"`;

  tags.push(hairId, outerId ?? topId ?? fullId ?? 'studio');
  return {
    kind: 'human',
    prompt,
    name,
    summary: `Built Human "${name}" (${tags.slice(0, 5).join(' · ')}) in < 5 ms`,
    suggestedEmotion,
    doc,
    ...(Object.keys(anat).length ? { anatomicalShapes: anat } : {}),
    tags,
  };
}

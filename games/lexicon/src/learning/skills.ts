// Lexicon's skill graph: words (phonics → morphology → vocabulary) and maths (within 20 → two-step equations), plus the
// word-weight skills that join them. Standards are alignment references (CCSS); the content is Plajah's own.
// Plan: docs/games/lexicon-learning-loop-plan.md §2. Generators for every skill: ./generators.ts.
import { SkillGraph, type SkillNode } from '../../../../playkit/learning/skillGraph';

const W = ['rescue.word'] as const;
const M = ['rescue.math'] as const;

export const LEXICON_SKILLS: SkillNode[] = [
  // ── words ──
  { id: 'phon.short_vowel', title: 'Short vowels', strand: 'phonics', grade: 1, standards: ['CCSS.RF.1.3b'], prereqs: [], targets: ['spell.vowel_swap'], verbs: [...W, 'lasso'], fluencySec: 6 },
  { id: 'spell.vowel_team', title: 'Vowel teams (ai, ow, ea, ee, oa)', strand: 'spelling', grade: 2, standards: ['CCSS.RF.2.3b'], prereqs: ['phon.short_vowel'], targets: ['spell.team_split', 'spell.team_order', 'spell.team_swap'], verbs: [...W, 'lasso'], fluencySec: 7 },
  { id: 'spell.whole_word', title: 'Spell a known word', strand: 'spelling', grade: 2, standards: ['CCSS.L.2.2d'], prereqs: ['phon.short_vowel'], targets: ['spell.vowel_swap', 'spell.consonant_swap'], verbs: [...W, 'lyre', 'lasso'], fluencySec: 7 },
  { id: 'morph.suffix', title: 'Endings: -s, -ed, -ing, -er', strand: 'morphology', grade: 2, standards: ['CCSS.RF.2.3d', 'CCSS.L.2.4c'], prereqs: ['spell.whole_word'], targets: ['morph.tense_cue'], verbs: [...W], fluencySec: 9 },
  { id: 'spell.double_final', title: 'Doubling before -ed / -ing', strand: 'spelling', grade: 3, standards: ['CCSS.L.3.2f'], prereqs: ['morph.suffix'], targets: ['spell.no_double', 'spell.over_double', 'spell.keep_e', 'spell.ed_sound'], verbs: [...W], fluencySec: 9 },
  { id: 'morph.prefix', title: 'Prefixes: un-, re-, pre-, dis-', strand: 'morphology', grade: 3, standards: ['CCSS.RF.3.3a', 'CCSS.L.3.4b'], prereqs: ['spell.whole_word'], targets: ['morph.prefix_meaning'], verbs: [...W], fluencySec: 10 },
  { id: 'vocab.meaning', title: 'Word from its meaning', strand: 'vocabulary', grade: 2, standards: ['CCSS.L.3.4', 'CCSS.L.4.4'], prereqs: [], targets: ['vocab.near_meaning'], verbs: [...W, 'lyre'], fluencySec: 10 },
  { id: 'vocab.antonym', title: 'Opposites', strand: 'vocabulary', grade: 3, standards: ['CCSS.L.4.5c'], prereqs: ['vocab.meaning'], targets: ['vocab.synonym_for_antonym'], verbs: [...W], fluencySec: 8 },
  { id: 'vocab.context', title: 'Word from context clues', strand: 'vocabulary', grade: 3, standards: ['CCSS.L.3.4a', 'CCSS.L.4.4a'], prereqs: ['vocab.meaning'], targets: ['vocab.near_meaning'], verbs: [...W], fluencySec: 14 },

  // ── number and operations ──
  { id: 'math.add20', title: 'Add within 20', strand: 'operations', grade: 1, standards: ['CCSS.1.OA.6'], prereqs: [], targets: ['math.off_by_one', 'math.sub_for_add'], verbs: [...M], fluencySec: 5 },
  { id: 'math.sub20', title: 'Subtract within 20', strand: 'operations', grade: 1, standards: ['CCSS.1.OA.6'], prereqs: ['math.add20'], targets: ['math.add_for_sub', 'math.smaller_from_larger'], verbs: [...M], fluencySec: 6 },
  { id: 'math.missing_addend', title: 'Missing addend', strand: 'operations', grade: 1, standards: ['CCSS.1.OA.8'], prereqs: ['math.sub20'], targets: ['math.missing_add_inverse', 'math.copied_total'], verbs: [...M], fluencySec: 7 },
  { id: 'math.addsub100', title: 'Add and subtract within 100', strand: 'number', grade: 2, standards: ['CCSS.2.NBT.5'], prereqs: ['math.add20', 'math.sub20'], targets: ['math.no_regroup', 'math.place_value', 'math.smaller_from_larger'], verbs: [...M], fluencySec: 10 },
  { id: 'math.mult', title: 'Multiply within 100', strand: 'operations', grade: 3, standards: ['CCSS.3.OA.7'], prereqs: ['math.addsub100'], targets: ['math.mult_as_add', 'math.group_slip'], verbs: [...M, 'puzzle'], fluencySec: 6 },
  { id: 'math.div', title: 'Divide within 100', strand: 'operations', grade: 3, standards: ['CCSS.3.OA.7'], prereqs: ['math.mult'], targets: ['math.sub_for_div', 'math.fact_slip'], verbs: [...M, 'puzzle'], fluencySec: 8 },
  { id: 'math.missing_factor', title: 'Missing factor', strand: 'operations', grade: 3, standards: ['CCSS.3.OA.4'], prereqs: ['math.mult'], targets: ['math.missing_factor_as_sub', 'math.copied_total'], verbs: [...M], fluencySec: 8 },
  { id: 'math.order_ops', title: 'Order of operations', strand: 'operations', grade: 5, standards: ['CCSS.5.OA.1'], prereqs: ['math.mult', 'math.addsub100'], targets: ['math.left_to_right'], verbs: [...M], fluencySec: 12 },
  { id: 'alg.eval', title: 'Evaluate an expression', strand: 'algebra', grade: 6, standards: ['CCSS.6.EE.2c'], prereqs: ['math.order_ops'], targets: ['alg.juxtapose_add', 'alg.juxtapose_digits'], verbs: [...M, 'puzzle'], fluencySec: 12 },
  { id: 'alg.one_step', title: 'One-step equations', strand: 'algebra', grade: 6, standards: ['CCSS.6.EE.7'], prereqs: ['math.missing_addend', 'math.missing_factor'], targets: ['alg.inverse_skipped', 'alg.wrong_inverse'], verbs: [...M, 'puzzle'], fluencySec: 12 },
  { id: 'alg.two_step', title: 'Two-step equations', strand: 'algebra', grade: 7, standards: ['CCSS.7.EE.4a'], prereqs: ['alg.one_step', 'alg.eval'], targets: ['alg.two_step_order', 'alg.sign_flip', 'alg.wrong_inverse'], verbs: [...M, 'puzzle'], fluencySec: 18 },

  // ── word weights: words and maths together ──
  { id: 'wv.sum', title: 'Weigh a word (add its letter values)', strand: 'integration', grade: 2, standards: ['CCSS.2.NBT.6'], prereqs: ['math.add20'], targets: ['wv.skipped_letter', 'wv.letter_value', 'math.place_value'], verbs: ['rescue.weight', 'gate'], fluencySec: 18 },
  { id: 'wv.compare', title: 'Which word weighs most', strand: 'integration', grade: 2, standards: ['CCSS.2.NBT.4'], prereqs: ['wv.sum'], targets: ['wv.longest_not_heaviest'], verbs: ['rescue.weight', 'gate'], fluencySec: 20 },
  { id: 'wv.target', title: 'Two words that reach a weight', strand: 'integration', grade: 3, standards: ['CCSS.3.OA.8', 'CCSS.2.NBT.5'], prereqs: ['wv.sum', 'math.addsub100'], targets: ['wv.near_sum'], verbs: ['rescue.weight', 'gate'], fluencySec: 20 },
];

export const lexiconSkillGraph = () => new SkillGraph(LEXICON_SKILLS);

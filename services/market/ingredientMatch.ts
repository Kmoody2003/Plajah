// Contextual ingredient & botanical matching for Plajah Local Market.
// Pure logic: turns recipe lines, herbs, spices, and mineral food sources (e.g. from HolisticHealthView
// or Channel 8.8 Vigor) into clean canonical terms, infers producer categories (farm, butcher, dairy,
// seafood, nursery, pantry), and ranks matching local producers. Never touches private health records.

import type { ProducerCategory, PublicProducer } from './types';

const NOISE_WORDS = new Set([
  'a', 'an', 'the', 'of', 'with', 'or', 'and', 'to', 'for', 'in', 'on', 'into', 'from', 'by', 'as', 'at', 'per',
  'cup', 'cups', 'tbsp', 'tablespoon', 'tablespoons', 'tsp', 'teaspoon', 'teaspoons', 'oz', 'ounce', 'ounces',
  'lb', 'lbs', 'pound', 'pounds', 'g', 'gram', 'grams', 'kg', 'ml', 'liter', 'liters', 'quart', 'quarts',
  'pint', 'pints', 'pinch', 'dash', 'handful', 'bunch', 'bunches', 'clove', 'cloves', 'slice', 'slices',
  'piece', 'pieces', 'inch', 'inches', 'sprig', 'sprigs', 'drop', 'drops', 'scoop', 'scoops', 'serving',
  'fresh', 'freshly', 'organic', 'raw', 'wild', 'local', 'whole', 'ground', 'cracked', 'grated', 'chopped',
  'minced', 'sliced', 'diced', 'crushed', 'dried', 'powder', 'powdered', 'warm', 'hot', 'cold', 'chilled',
  'steamed', 'boiled', 'simmered', 'brewed', 'steeped', 'optional', 'taste', 'filtered', 'spring', 'water',
  'pure', 'natural', 'unrefined', 'unsweetened', 'extra', 'virgin', 'grade', 'high', 'quality', 'ceremonial',
  'small', 'medium', 'large', 'ripe', 'young', 'tender', 'grass', 'fed', 'pasture', 'raised', 'free', 'range',
]);

/** Multi-word food / botanical / protein phrases preserved intact before single-word splitting. */
const MULTI_WORD_TERMS: ReadonlyArray<{ pattern: RegExp; canonical: string }> = [
  { pattern: /\bholy\s+basil\b|\btulsi\b/i, canonical: 'holy basil' },
  { pattern: /\blion'?s?\s+mane\b/i, canonical: "lion's mane" },
  { pattern: /\breishi\b/i, canonical: 'reishi' },
  { pattern: /\bcordyceps\b/i, canonical: 'cordyceps' },
  { pattern: /\bmilk\s+thistle\b/i, canonical: 'milk thistle' },
  { pattern: /\bblack\s+pepper(?:corn)?s?\b/i, canonical: 'black pepper' },
  { pattern: /\braw\s+honey\b|\blocal\s+honey\b/i, canonical: 'honey' },
  { pattern: /\bmaple\s+syrup\b/i, canonical: 'maple syrup' },
  { pattern: /\bbone\s+broth\b/i, canonical: 'bone broth' },
  { pattern: /\bapple\s+cider\s+vinegar\b/i, canonical: 'apple cider vinegar' },
  { pattern: /\bolive\s+oil\b/i, canonical: 'olive oil' },
  { pattern: /\bcoconut\s+milk\b/i, canonical: 'coconut milk' },
  { pattern: /\bgoat\s+milk\b/i, canonical: 'goat milk' },
  { pattern: /\bgrass[\s-]fed\s+beef\b|\bbeef\b/i, canonical: 'beef' },
  { pattern: /\bground\s+turkey\b|\bturkey\b/i, canonical: 'turkey' },
  { pattern: /\bwild\s+salmon\b|\bsalmon\b/i, canonical: 'salmon' },
  { pattern: /\blake\s+whitefish\b|\bwhitefish\b/i, canonical: 'whitefish' },
  { pattern: /\bsweet\s+potato(?:es)?\b/i, canonical: 'sweet potato' },
  { pattern: /\bpumpkin\s+seeds?\b|\bpepitas?\b/i, canonical: 'pumpkin seeds' },
  { pattern: /\bdark\s+leafy\s+greens?\b|\bleafy\s+greens?\b/i, canonical: 'leafy greens' },
  { pattern: /\bgreen\s+tea\b|\bmatcha\b/i, canonical: 'matcha' },
  { pattern: /\bsea\s+salt\b/i, canonical: 'sea salt' },
  { pattern: /\blemon\s+balm\b/i, canonical: 'lemon balm' },
  { pattern: /\bgerman\s+chamomile\b|\bchamomile\b/i, canonical: 'chamomile' },
  { pattern: /\brose\s*hips?\b/i, canonical: 'rosehip' },
];

const CATEGORY_KEYWORDS: Record<ProducerCategory, RegExp[]> = {
  nursery: [
    /\b(herb|herbs|spice|spices|nursery|seed|seeds|seedling|starts?|plant|potted|tea|botanical)\b/i,
    /\b(turmeric|curcumin|ginger|tulsi|holy basil|basil|rosemary|thyme|oregano|mint|peppermint|sage|cilantro|parsley|dill|chive|lavender|chamomile|hibiscus|rosehip|ashwagandha|rhodiola|ginseng|bacopa|milk thistle|cinnamon|cardamom|clove|nutmeg|black pepper|cayenne|paprika|cumin|coriander|fennel|anise|lemon balm|elderberry|nettle|dandelion)\b/i,
  ],
  farm: [
    /\b(produce|vegetable|vegetables|fruit|fruits|greens|leafy greens|spinach|kale|chard|arugula|lettuce|microgreens|sprouts|tomato|tomatoes|pepper|peppers|cucumber|squash|zucchini|carrot|carrots|beet|beets|radish|onion|garlic|scallion|potato|sweet potato|corn|berry|berries|strawberry|blueberry|apple|peach|pear|plum|cherry|citrus|lemon|lime|orange|avocado|pumpkin|mushroom|mushrooms|lion's mane|reishi|shiitake|oyster mushroom|cordyceps|ginger|turmeric|beans|peas|lentils|chickpeas|oats|almonds|nuts)\b/i,
  ],
  butcher: [
    /\b(butcher|meat|meats|beef|steak|brisket|ribeye|roast|ground beef|pork|bacon|sausage|ham|chicken|poultry|turkey|duck|lamb|goat|venison|bison|organ|liver|bone broth|tallow|lard|charcuterie|eggs?)\b/i,
  ],
  dairy: [
    /\b(dairy|creamery|milk|whole milk|goat milk|cream|heavy cream|half and half|butter|ghee|cheese|cheddar|mozzarella|feta|ricotta|yogurt|kefir|buttermilk|whey|custard|eggs?)\b/i,
  ],
  seafood: [
    /\b(seafood|fish|fishery|salmon|trout|whitefish|walleye|perch|cod|halibut|tuna|mackerel|sardines?|anchovies?|herring|tilapia|catfish|shrimp|prawns?|oysters?|mussels?|clams?|scallops?|crab|lobster|calamari|squid|smoked fish|roe|caviar)\b/i,
  ],
  pantry: [
    /\b(honey|maple syrup|sourdough|bread|ferment|fermented|sauerkraut|kimchi|kombucha|miso|natto|tempeh|vinegar|apple cider vinegar|olive oil|coconut oil|jam|preserves|pickle|pickles|granola|flour|grain|cacao|molasses|tea blend)\b/i,
  ],
};

function singularize(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('oes') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
  return word;
}

/** Extract clean, human-readable food/herb/spice search terms from recipe ingredient lines or free text. */
export function extractIngredientTerms(lines: string[], maxTerms = 16): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (term: string) => {
    const clean = term.trim().toLowerCase();
    if (!clean || clean.length < 2 || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };

  for (const raw of lines) {
    if (!raw || typeof raw !== 'string') continue;
    const cleaned = raw.replace(/\([^)]*\)/g, ' ').replace(/[0-9/.,¼½¾⅓⅔⅛-]+/g, ' ').trim();
    if (!cleaned) continue;

    let matchedMulti = false;
    for (const mw of MULTI_WORD_TERMS) {
      if (mw.pattern.test(cleaned)) {
        push(mw.canonical);
        matchedMulti = true;
      }
    }

    const words = cleaned
      .toLowerCase()
      .replace(/[^a-z'\s]/g, ' ')
      .split(/\s+/)
      .filter(w => w.length >= 3 && !NOISE_WORDS.has(w));

    if (!matchedMulti) {
      for (const w of words) {
        const s = singularize(w);
        if (!NOISE_WORDS.has(s)) push(w);
        if (out.length >= maxTerms) return out;
      }
    } else {
      // Also keep any strong culinary noun not already covered by the multi-word match
      for (const w of words) {
        if (out.some(t => t.includes(w) || w.includes(t))) continue;
        if (inferCategoriesForTerm(w).length > 0) push(w);
        if (out.length >= maxTerms) return out;
      }
    }
    if (out.length >= maxTerms) return out;
  }

  return out;
}

export function inferCategoriesForTerm(term: string): ProducerCategory[] {
  const hits: ProducerCategory[] = [];
  for (const [cat, patterns] of Object.entries(CATEGORY_KEYWORDS) as [ProducerCategory, RegExp[]][]) {
    if (patterns.some(p => p.test(term))) hits.push(cat);
  }
  return hits;
}

export function inferCategoriesForIngredients(lines: string[]): ProducerCategory[] {
  const terms = extractIngredientTerms(lines);
  const score = new Map<ProducerCategory, number>();
  const bump = (c: ProducerCategory) => score.set(c, (score.get(c) ?? 0) + 1);
  for (const raw of [...lines, ...terms]) {
    for (const c of inferCategoriesForTerm(raw)) bump(c);
  }
  return [...score.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

export interface ProducerMatch {
  producer: PublicProducer;
  /** Which ingredient terms matched this producer's listed offerings or description */
  matchedTerms: string[];
  /** Which inferred ingredient categories this producer belongs to */
  matchedCategories: ProducerCategory[];
  score: number;
}

/**
 * Rank local producers for a recipe, herb, mineral food source list, or free-text search.
 * Exact offering matches rank highest, followed by text/about matches and category matches.
 */
export function matchProducersForIngredients(
  producers: PublicProducer[],
  ingredients: string[],
  opts: { includeCategoryFallback?: boolean } = {},
): ProducerMatch[] {
  const terms = extractIngredientTerms(ingredients);
  const inferred = inferCategoriesForIngredients(ingredients);
  const fallback = opts.includeCategoryFallback !== false;

  if (!terms.length && !inferred.length) {
    return producers.map(producer => ({ producer, matchedTerms: [], matchedCategories: [], score: 0 }));
  }

  const results: ProducerMatch[] = [];

  for (const producer of producers) {
    const offeringsLow = producer.offerings.map(o => o.toLowerCase());
    const textBlob = `${producer.name} ${producer.tagline} ${producer.about} ${producer.city}`.toLowerCase();

    const matchedTerms: string[] = [];
    let score = 0;

    for (const term of terms) {
      const singular = singularize(term);
      const exactOffering = offeringsLow.some(o => o === term || o === singular || o.includes(term) || (singular.length >= 4 && o.includes(singular)));
      if (exactOffering) {
        matchedTerms.push(term);
        score += 10;
        continue;
      }
      if (textBlob.includes(term) || (singular.length >= 4 && textBlob.includes(singular))) {
        matchedTerms.push(term);
        score += 4;
      }
    }

    const matchedCategories = producer.categories.filter(c => inferred.includes(c));
    if (matchedCategories.length > 0) {
      score += matchedCategories.length * 2;
    }

    if (matchedTerms.length > 0 || (fallback && matchedCategories.length > 0)) {
      results.push({ producer, matchedTerms, matchedCategories, score });
    }
  }

  return results.sort((a, b) => b.score - a.score || b.matchedTerms.length - a.matchedTerms.length || a.producer.name.localeCompare(b.producer.name));
}

export const formatIngredientLabel = (term: string) =>
  term.replace(/\b\w/g, ch => ch.toUpperCase());

// services/make/parts.ts — Make's "code" route: game parts written as code (playkit/parts, docs/plajah-parts.md).
// A request ("rune-etched bone dagger, 40 cm, Void Stalker tier") becomes a part recipe; the recipe is built on
// this device (any browser, free, no model), checked, and exported as a GLB + manifest. Pure: no Firebase here
// (saving is partStore.ts), so the planner, the tests and the server can all use it.
import { buildPart, normalizeParams, partName, type BuiltPart } from '../../playkit/parts/build';
import { exportGlb, makeManifest, type PartManifest } from '../../playkit/parts/export';
import { Hasher } from '../../playkit/parts/math';
import { PALETTES } from '../../playkit/parts/materials';
import { FAMILIES, getFamily } from '../../playkit/parts/registry';
import type { GpuTier, ParamValues, PartFamily, PartRecipe } from '../../playkit/parts/types';
import { validatePart, type Report } from '../../playkit/parts/validate';
import type { Executors } from './runner';
import type { MakeStep } from './types';

export interface PartRequest { recipe: PartRecipe; family: PartFamily; label: string; notes: string[] }

/** The param each family's "size" words land on (a 40 cm dagger, a 30 cm lantern). */
const SIZE_KEY: Record<string, string> = { blade: 'length', haft: 'length', bow: 'span', focus: 'length', pauldron: 'size', clasp: 'size', chest: 'width', lantern: 'height' };

/** Words that pick a shape inside a family. */
const WORD_PARAMS: Record<string, [RegExp, ParamValues][]> = {
  blade: [[/\b(dagger|knife|dirk|stiletto)\b/, { length: 0.34 }], [/\bshort ?sword|seax\b/, { length: 0.6 }], [/\b(long ?sword|sword)\b/, { length: 0.95 }],
    [/\bgreat ?sword|claymore|zweihander\b/, { length: 1.45, grip: 0.3, width: 0.055 }], [/\b(sabre|saber|katana|scimitar|curved)\b/, { shape: 'curved' }],
    [/\btanto\b/, { shape: 'tanto' }], [/\bleaf\b/, { shape: 'leaf' }], [/\bstraight\b/, { shape: 'straight' }], [/\bmachete\b/, { shape: 'straight', length: 0.6, width: 0.05 }]],
  haft: [[/\b(hatchet|tomahawk)\b/, { length: 0.45, head: 'axe', headSize: 0.11 }], [/\bbearded\b/, { head: 'bearded' }],
    [/\b(double|battle ?axe|labrys)\b/, { head: 'double', length: 1.1 }], [/\b(war ?hammer|maul|hammer)\b/, { head: 'hammer' }], [/\b(mace|cudgel|club)\b/, { head: 'mace' }],
    [/\bgreat ?axe|poleaxe\b/, { length: 1.5, headSize: 0.24 }]],
  bow: [[/\blongbow|warbow\b/, { style: 'longbow', span: 1.75 }], [/\brecurve\b/, { style: 'recurve' }], [/\bcomposite|horn\b/, { style: 'composite' }], [/\bshort ?bow\b/, { span: 1.0 }]],
  focus: [[/\b(wand|rod)\b/, { length: 0.36, headSize: 0.04 }], [/\b(staff|stave|crook)\b/, { length: 1.6 }], [/\b(scepter|sceptre)\b/, { length: 0.7, head: 'orb' }],
    [/\bcrystal\b/, { head: 'crystal' }], [/\bcage[ds]?\b/, { head: 'cage' }], [/\b(crescent|moon)\b/, { head: 'crescent' }], [/\b(orb|sphere)\b/, { head: 'orb' }], [/\b(straight|plain shaft|no twist)\b/, { twist: 0 }]],
  pauldron: [[/\bspiked?\b/, { spikes: 2 }], [/\b(heavy|large|big)\b/, { size: 0.22, lames: 3 }], [/\b(light|small)\b/, { size: 0.12, lames: 1 }]],
  clasp: [[/\b(amulet|pendant|necklace|talisman)\b/, { style: 'amulet' }], [/\b(clasp|brooch|cloak pin|fibula)\b/, { style: 'clasp' }],
    [/\bstar\b/, { shape: 'star' }], [/\bshield\b/, { shape: 'shield' }], [/\b(diamond|lozenge)\b/, { shape: 'diamond' }], [/\b(round|disc|circle)\b/, { shape: 'round' }]],
  chest: [[/\bcrate\b/, { style: 'crate' }], [/\b(strongbox|lockbox|coffer)\b/, { style: 'strongbox', width: 0.5, height: 0.32, depth: 0.34 }], [/\bflat\b/, { lid: 'flat' }],
    [/\b(treasure|loot)\b/, { bands: 3, lock: true }]],
  lantern: [[/\b(hex|hexagonal)\b/, { style: 'hex' }], [/\b(cage|square)\b/, { style: 'cage' }], [/\b(round|globe)\b/, { style: 'round' }], [/\bring\b/, { handle: 'ring' }], [/\bhook\b/, { handle: 'hook' }], [/\bunlit|no flame\b/, { flame: false }]],
};

const MATERIAL_WORDS: [RegExp, Record<string, ParamValues>][] = [
  [/\bbone|ivory|antler\b/, { blade: { blade: 'bone' }, focus: { shaft: 'bone' }, bow: { limbs: 'bone' } }],
  [/\b(oak|ash|yew|wooden|wood)\b/, { focus: { shaft: 'wood_light' }, bow: { limbs: 'wood_light' }, haft: { haft: 'wood_light' }, chest: { wood: 'wood_light' } }],
  [/\b(dark ?wood|ebony|blackwood)\b/, { focus: { shaft: 'wood_dark' }, bow: { limbs: 'wood_dark' }, haft: { haft: 'wood_dark' }, chest: { wood: 'wood_dark' } }],
  [/\b(iron|steel|metal)\b/, { focus: { shaft: 'metal' }, bow: { limbs: 'metal' }, haft: { haft: 'metal' }, chest: { style: 'strongbox' } }],
];

const PALETTE_WORDS: [RegExp, string][] = [
  [/\bvoid ?stalker|stalker\b/, 'stalker'], [/\baegis\b/, 'aegis'], [/\bseraph\b/, 'seraph'], [/\bsylva\b/, 'sylva'], [/\bpyre\b/, 'pyre'],
];

const IMAGE_WORDS = /\b(image|picture|photo|poster|painting|drawing|illustration|concept art|render of|wallpaper|thumbnail|flyer|video|clip)\b/;
const PART_WORDS = /\b(3d|model|mesh|glb|prop|part|game ?asset|weapon|cosmetic|in-?game|for (the|my) game|vesselbound|rift realm)\b/;

function toMetres(n: number, unit: string): number {
  if (unit === 'mm') return n / 1000;
  if (unit === 'cm') return n / 100;
  if (unit === 'in' || unit === 'inch' || unit === 'inches' || unit === '"') return n * 0.0254;
  if (unit === 'ft' || unit === 'foot' || unit === 'feet') return n * 0.3048;
  return n;
}

/** Which family a request names, by its longest matching word. */
export function familyFor(text: string): PartFamily | undefined {
  const t = text.toLowerCase();
  let best: { f: PartFamily; len: number } | undefined;
  for (const f of FAMILIES) for (const w of f.words) {
    if (new RegExp(`\\b${w.replace(/ /g, '\\s+')}s?\\b`).test(t) && (!best || w.length > best.len)) best = { f, len: w.length };
  }
  return best?.f;
}

/** Same words, same seed: a request always gives the same part until the user asks for another take. */
export function seedFor(text: string): number {
  const h = new Hasher(); h.str(text.toLowerCase().replace(/\s+/g, ' ').trim());
  return parseInt(h.hex().slice(0, 8), 16) >>> 0;
}

/** Turn words into a part recipe, or null when the words don't name a part family. */
export function parsePartRequest(text: string, opts: { seed?: number } = {}): PartRequest | null {
  const t = text.toLowerCase();
  const fam = familyFor(t);
  if (!fam) return null;
  const params: ParamValues = {};
  const notes: string[] = [];
  for (const [re, set] of WORD_PARAMS[fam.id] ?? []) if (re.test(t)) Object.assign(params, set);
  for (const [re, byFam] of MATERIAL_WORDS) if (re.test(t) && byFam[fam.id]) Object.assign(params, byFam[fam.id]);
  const size = t.match(/(\d+(?:\.\d+)?)\s*(mm|cm|m|in|inch|inches|ft|foot|feet|")(?![a-z])/);
  if (size) params[SIZE_KEY[fam.id]] = toMetres(Number(size[1]), size[2]);
  const runeDef = fam.params.find(p => p.key === 'runes');
  if (runeDef && runeDef.kind === 'number') {
    if (/\b(no runes|plain|unadorned|unmarked)\b/.test(t)) params.runes = 0;
    else if (/\b(rune|runic|runes|glyphs?|inscribed|etched|engraved|sigils?)\b/.test(t)) params.runes = Math.max(Number(runeDef.def), Math.round(runeDef.max * 0.6));
  }
  if (/\b(jewell?ed|gem(med|s)?|jeweled)\b/.test(t) && fam.params.some(p => p.key === 'gem')) params.gem = true;
  if (/\b(fuller|blood groove)\b/.test(t)) params.fuller = true;
  for (const [re, id] of PALETTE_WORDS) if (re.test(t)) { params.palette = id; break; }
  if (/\btier\b|\brarity\b|\blegendary|epic|rare|common\b/.test(t)) {
    notes.push(`Vesselbound has no item tiers in its canon yet, so ${params.palette ? `"${PALETTES[String(params.palette)].label}" sets the palette only` : 'the tier word was not used'}.`);
  }
  const normalized = normalizeParams(fam, params);
  if (size) {
    const key = SIZE_KEY[fam.id];
    const asked = Number(params[key]);
    if (Math.abs(Number(normalized[key]) - asked) > 0.005) notes.push(`${Math.round(asked * 100)} cm is outside what the ${fam.label.toLowerCase()} generator makes, so it's ${Math.round(Number(normalized[key]) * 100)} cm.`);
  }
  const recipe: PartRecipe = { family: fam.id, params: normalized, seed: opts.seed ?? seedFor(text) };
  const label = partName(fam, normalized);
  return { recipe, family: fam, label, notes };
}

/** Is this request a game part rather than a picture of one? */
export function wantsPart(text: string, source?: string): boolean {
  const t = text.toLowerCase();
  if (!familyFor(t)) return false;
  if (IMAGE_WORDS.test(t)) return false;
  return source === 'studio' || PART_WORDS.test(t) || /\d\s*(mm|cm|m|in|ft|")\b/.test(t) || /\b(tier|palette|vessel)\b/.test(t);
}

/** The Make step for a part request. */
export function partStep(id: string, req: PartRequest): MakeStep {
  return { id, kind: 'part', label: `Build ${req.label} from code · checked + GLB`, prompt: '', part: req.recipe };
}

export interface MadePart { part: BuiltPart; report: Report; manifest: PartManifest; glb: Uint8Array }

/** Build, check and export. Throws with the failed checks when the part isn't fit to save. */
export function makePart(recipe: PartRecipe, tier: GpuTier = 'low'): MadePart {
  if (!getFamily(recipe.family)) throw new Error(`There's no ${recipe.family} generator.`);
  const part = buildPart(recipe, { tier });
  const report = validatePart(part);
  if (!report.ok) throw new Error(`The ${part.name} didn't pass its checks: ${report.checks.filter(c => !c.ok).map(c => `${c.label} (${c.detail})`).join('; ')}`);
  const manifest = makeManifest(part, report);
  return { part, report, manifest, glb: exportGlb(part, manifest) };
}

/** A GLB the page can load: an object URL in the browser, a data URL elsewhere. */
export function glbUrl(glb: Uint8Array): string {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' && typeof Blob !== 'undefined') {
    return URL.createObjectURL(new Blob([glb as BlobPart], { type: 'model/gltf-binary' }));
  }
  let bin = '';
  for (let i = 0; i < glb.length; i += 0x8000) bin += String.fromCharCode(...glb.subarray(i, i + 0x8000));
  return `data:model/gltf-binary;base64,${btoa(bin)}`;
}

/** Recently made parts by output URL, so "Save" and "Use" can reach the bytes and manifest without a rebuild. */
export const madeParts = new Map<string, MadePart>();

/**
 * Wrap any room's local executor so `part` steps are built here (free, any device) and every other kind goes
 * where it went before. `onMade` lets the room save or place the part (partStore.savePart).
 */
export function withParts(local: Executors['local'], onMade?: (m: MadePart) => void | Promise<void>): Executors['local'] {
  return async (step, input, ctx, signal) => {
    if (step.kind !== 'part') return local(step, input, ctx, signal);
    if (!step.part) throw new Error('This part step has no recipe.');
    const made = makePart(step.part);
    const url = glbUrl(made.glb);
    madeParts.set(url, made);
    await onMade?.(made);
    const { part, report, manifest } = made;
    return [{
      url, mime: 'model/gltf-binary',
      part: { id: manifest.id, name: part.name, hash: part.hash, recipe: part.recipe, triangles: part.lods.map(l => l.triangles), checks: report.checks.map(c => ({ label: c.label, ok: c.ok, detail: c.detail })) },
    }];
  };
}

/** For the plan card and the model planner: what families exist and their params, in one line each. */
export function partCatalogLine(): string {
  return FAMILIES.map(f => `${f.id} (${f.params.map(p => p.kind === 'choice' ? `${p.key}: ${p.options.join('|')}` : p.kind === 'number' ? `${p.key} ${p.min}-${p.max}${p.unit ?? ''}` : `${p.key}: bool`).join(', ')})`).join('; ');
}

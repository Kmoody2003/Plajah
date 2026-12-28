/**
 * bodyKit.ts — a saved Plajah avatar and how it shapes the live body kit (scripts/avatar/makeShapeKit.ts).
 *
 * The kit body carries body_<slider>_<min|max> blend shapes; a slider's value sets those two weights, linear around
 * the slider default. The Character Designer and every game that wears the avatar use this same mapping.
 * No three.js import: meshes are passed in duck-typed.
 */
import { SLIDERS } from './bodyContract';
import { DEFAULT_OUTFIT, LOOK_BY_ID, type OutfitSelection } from './wardrobe/catalog';
import { SCULPT, sculptWeights } from './sculpt';

export interface AvatarConfig {
  version: 1;
  name: string;
  sliders: Record<string, number>;
  skin: string;
  iris: string;
  /** the preset the body started from, if the sliders haven't moved since */
  preset?: string;
  /** the look it started from (wardrobe/catalog LOOKS) */
  look?: string;
  /** what the character wears: clothes, hair, beard, brows, gear */
  outfit: OutfitSelection;
  /** face and body sculpt channels (sculpt.ts), −1…1 */
  sculpt?: Record<string, number>;
  /** wear this look's fitted face colouring (catalog LOOKS faceTint) */
  faceLook?: string;
  /** the player's own face shape (Face tab / Capture 3D head fit), in the likeness format; replaces the look's */
  faceShape?: { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number] } };
  /** projected head skin texture saved from Capture (file under /games/apex/avatar/heads/ or data URL) */
  head?: { tex: string; rect: [number, number, number, number]; sclera?: string };
}

export const DEFAULT_AVATAR: AvatarConfig = {
  version: 1,
  name: 'Driver',
  sliders: { ...Object.fromEntries(SLIDERS.map((s) => [s.id, s.default])), sex: 0, age: 28 },
  skin: '#c68a64',
  iris: '#5a3a22',
  preset: 'f-adult',
  look: 'race-day-f',
  // (the wardrobe lists the man's race day first: until 2026-12-27 this woman wore his beard and his cut)
  outfit: LOOK_BY_ID.get('race-day-f')?.outfit ?? DEFAULT_OUTFIT,
};

/** Where a saved avatar lives on this device until Plajah ID sync carries it everywhere. */
export const AVATAR_STORAGE_KEY = 'plajah.avatar.v1';

/** a likeness: vertex ids and 3 bytes each (base64), plus optional fitted eyeball offsets */
function validFaceShape(f: unknown): { v: number[]; d: string; eye?: { L: [number, number, number]; R: [number, number, number] } } | undefined {
  const o = f as { v?: unknown; d?: unknown; eye?: { L?: unknown; R?: unknown } } | null | undefined;
  if (!o || !Array.isArray(o.v) || typeof o.d !== 'string' || o.v.length > 40000) return undefined;
  if (!o.v.every((n) => Number.isInteger(n) && n >= 0)) return undefined;
  try { if (atob(o.d).length !== o.v.length * 3) return undefined; } catch { return undefined; }
  const okVec = (a: unknown): a is [number, number, number] => Array.isArray(a) && a.length === 3 && a.every((x) => typeof x === 'number' && Number.isFinite(x));
  const eye = o.eye && okVec(o.eye.L) && okVec(o.eye.R) ? { L: o.eye.L, R: o.eye.R } : undefined;
  return eye ? { v: o.v as number[], d: o.d, eye } : { v: o.v as number[], d: o.d };
}

function validHeadSkin(h: unknown): { tex: string; rect: [number, number, number, number]; sclera?: string } | undefined {
  const o = h as { tex?: unknown; rect?: unknown; sclera?: unknown } | null | undefined;
  if (!o || typeof o.tex !== 'string' || !o.tex || !Array.isArray(o.rect) || o.rect.length !== 4) return undefined;
  const nums = o.rect.map(Number);
  if (!nums.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return undefined;
  return {
    tex: o.tex,
    rect: [nums[0], nums[1], nums[2], nums[3]],
    ...(typeof o.sclera === 'string' && /^#[0-9a-f]{6}$/i.test(o.sclera) ? { sclera: o.sclera } : {}),
  };
}

export function normaliseAvatar(raw: unknown): AvatarConfig {
  const r = (raw ?? {}) as Partial<AvatarConfig>;
  const sliders = { ...DEFAULT_AVATAR.sliders };
  for (const s of SLIDERS) {
    const v = Number(r.sliders?.[s.id]);
    if (Number.isFinite(v)) sliders[s.id] = Math.max(s.min, Math.min(s.max, v));
  }
  const hex = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
  return {
    version: 1,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, 24) : DEFAULT_AVATAR.name,
    sliders,
    skin: hex(r.skin, DEFAULT_AVATAR.skin),
    iris: hex(r.iris, DEFAULT_AVATAR.iris),
    preset: typeof r.preset === 'string' ? r.preset : undefined,
    look: typeof r.look === 'string' ? r.look : undefined,
    outfit: normaliseOutfit(r.outfit, typeof r.look === 'string' ? r.look : undefined),
    sculpt: normaliseSculpt(r.sculpt),
    faceLook: typeof r.faceLook === 'string' ? r.faceLook : undefined,
    faceShape: validFaceShape(r.faceShape),
    head: validHeadSkin(r.head),
  };
}

export function normaliseSculpt(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const c of SCULPT) { const v = Number((raw as Record<string, unknown>)[c.id]); if (Number.isFinite(v) && v !== 0) out[c.id] = Math.max(-2, Math.min(2, v)); }
  return out;
}

function normaliseOutfit(raw: unknown, look?: string): OutfitSelection {
  const base = (look && LOOK_BY_ID.get(look)?.outfit) || DEFAULT_OUTFIT;
  if (!raw || typeof raw !== 'object') return { ...base, gear: [...base.gear] };
  const r = raw as Partial<OutfitSelection>;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
  let garmentOverrides: OutfitSelection['garmentOverrides'];
  if (r.garmentOverrides && typeof r.garmentOverrides === 'object') {
    const clean: NonNullable<OutfitSelection['garmentOverrides']> = {};
    for (const slot of ['full', 'top', 'outer', 'bottom', 'feet', 'hands'] as const) {
      const ov = r.garmentOverrides[slot];
      if (ov && typeof ov === 'object' && typeof ov.color === 'string' && /^#[0-9a-f]{6}$/i.test(ov.color)) {
        clean[slot] = {
          color: ov.color,
          ...(typeof ov.color2 === 'string' && /^#[0-9a-f]{6}$/i.test(ov.color2) ? { color2: ov.color2 } : {}),
          ...(typeof ov.trimColor === 'string' && /^#[0-9a-f]{6}$/i.test(ov.trimColor) ? { trimColor: ov.trimColor } : {}),
          ...(typeof ov.pattern === 'string' ? { pattern: ov.pattern } : {}),
        };
      }
    }
    if (Object.keys(clean).length) garmentOverrides = clean;
  }
  const hp = r.hairProfile && typeof r.hairProfile === 'object' ? r.hairProfile : undefined;
  return {
    full: str(r.full), top: str(r.top), outer: str(r.outer), bottom: str(r.bottom), feet: str(r.feet), hands: str(r.hands),
    hair: str(r.hair) ?? base.hair, hairColor: typeof r.hairColor === 'string' && /^#[0-9a-f]{6}$/i.test(r.hairColor) ? r.hairColor : base.hairColor,
    beard: str(r.beard) ?? 'none', brows: str(r.brows) ?? 'natural',
    gear: Array.isArray(r.gear) ? r.gear.filter((g): g is string => typeof g === 'string').slice(0, 8) : [],
    ...(garmentOverrides ? { garmentOverrides } : {}),
    ...(hp ? { hairProfile: hp } : {}),
  };
}

/** Blend-shape weights for a set of slider values: { body_sex_min: 0.4, … }. */
export function bodyShapeWeights(sliders: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of SLIDERS) {
    if (s.id.startsWith('blend')) continue;
    const x = sliders[s.id] ?? s.default;
    out[`body_${s.id}_min`] = x < s.default ? (s.default - x) / (s.default - s.min) : 0;
    out[`body_${s.id}_max`] = x > s.default ? (x - s.default) / (s.max - s.default) : 0;
  }
  // Appearance blend: barycentric around the even mix (each pure corner is one shape).
  const bs = ['blendA', 'blendB', 'blendC'];
  const sum = bs.reduce((a, k) => a + (sliders[k] ?? 1 / 3), 0) || 1;
  for (const k of bs) out[`body_${k}_max`] = ((sliders[k] ?? 1 / 3) / sum - 1 / 3) * 1.5;
  return out;
}

interface MorphMesh { morphTargetDictionary?: Record<string, number>; morphTargetInfluences?: number[] }

/** Set every body_ and sculpt_ weight on the given meshes (other blend shapes are left alone). */
export function applyBodyShape(meshes: MorphMesh[], sliders: Record<string, number>, sculpt?: Record<string, number>): void {
  const w = { ...bodyShapeWeights(sliders), ...sculptWeights(sculpt) };
  for (const m of meshes) {
    if (!m.morphTargetDictionary || !m.morphTargetInfluences) continue;
    for (const [name, v] of Object.entries(w)) {
      const i = m.morphTargetDictionary[name];
      if (i !== undefined) m.morphTargetInfluences[i] = v;
    }
  }
}

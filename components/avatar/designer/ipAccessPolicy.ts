/**
 * ipAccessPolicy.ts — Plajah First-Party Character IP & Supervision Access Policy.
 *
 * Platform rule:
 *   • First-party Plajah story/game characters (all Era Clash 3D cast — Lady Sayo, Sir Roland, Chen,
 *     Norse chieftain, Sea raider, Lord Takamine, The armoured captain, Otsu fisherman, Magistrate Kuroda,
 *     and the Otsu townsfolk — plus named Plajah broadcast hosts like Rhea Castellanos) are NOT part of the
 *     public platform template library.
 *   • They remain strictly under Plajah supervision for verified Plajah-only studio accounts (`plajahStudio: true`),
 *     unless Plajah explicitly opens a single character for a supervised build session (`supervisedLookId`).
 */

import type { Look } from '../../../playkit/avatar/wardrobe/catalog';

export interface CharacterIpAccessContext {
  /** True ONLY for verified Plajah-only internal studio/admin/staff accounts (default: false for all platform users). */
  plajahStudio: boolean;
  /** Optional single first-party look ID explicitly opened by Plajah for supervised building/editing. */
  supervisedLookId?: string | null;
}

const PLAJAH_STUDIO_IP_IDS = new Set<string>([
  'sayo',
  'rhea',
]);

/** Returns true if a look is a first-party Plajah Studio IP character (e.g., Era Clash cast or Apex broadcast anchor). */
export function isPlajahStudioIpLook(look: Pick<Look, 'id' | 'role' | 'source'> | string | null | undefined): boolean {
  if (!look) return false;
  const id = typeof look === 'string' ? look : look.id;
  if (PLAJAH_STUDIO_IP_IDS.has(id) || id.startsWith('era-')) return true;
  if (typeof look !== 'string') {
    if (/\bera\s*clash\b/i.test(look.role ?? '') || /\bera\s*clash\b/i.test(look.source ?? '')) return true;
  }
  return false;
}

/**
 * Partition catalog looks into:
 *   • `publicLooks`: generic platform templates safe for every user account across Plajah.
 *   • `studioVaultLooks`: first-party Plajah IP characters, populated ONLY for Plajah-only accounts (`plajahStudio: true`).
 */
export function partitionLibraryLooks<T extends Pick<Look, 'id' | 'role' | 'source'>>(
  looks: readonly T[],
  ctx: CharacterIpAccessContext,
): { publicLooks: T[]; studioVaultLooks: T[] } {
  const publicLooks: T[] = [];
  const studioVaultLooks: T[] = [];
  for (const l of looks) {
    if (isPlajahStudioIpLook(l)) {
      if (ctx.plajahStudio) studioVaultLooks.push(l);
    } else {
      publicLooks.push(l);
    }
  }
  return { publicLooks, studioVaultLooks };
}

/**
 * Returns true if the current session is permitted to load a given look ID:
 *   • Any public platform template look (or Woman Rig Template) → always allowed.
 *   • Any Plajah Studio IP look → allowed ONLY for Plajah-only studio accounts OR when that exact character
 *     was explicitly opened for a supervised build session (`ctx.supervisedLookId === id`).
 */
export function canLoadLookId(
  id: string | null | undefined,
  ctx: CharacterIpAccessContext,
  look?: Pick<Look, 'id' | 'role' | 'source'> | null,
): boolean {
  if (!id) return true;
  const isStudio = isPlajahStudioIpLook(look ?? id);
  if (!isStudio) return true;
  return ctx.plajahStudio || ctx.supervisedLookId === id;
}

/**
 * Sanitizes legacy single-photo `lookFits.json` looks (looks without a verified 360° turntable head texture)
 * so raw un-symmetrized single-photo vertex noise, blotchy `faceTint` smears, and 40+ maxed-out face sculpt
 * sliders never pop eyeballs, bubble foreheads, or disfigure public platform templates.
 */
export function sanitizeCatalogLookSculpt(
  sculpt: Record<string, number> | undefined,
  hasVerifiedTurnaroundHead: boolean,
  isFaceSculpt: (id: string) => boolean,
): Record<string, number> {
  if (!sculpt) return {};
  const out: Record<string, number> = {};
  for (const [k, raw] of Object.entries(sculpt)) {
    if (!Number.isFinite(raw) || raw === 0) continue;
    if (!hasVerifiedTurnaroundHead && isFaceSculpt(k)) {
      // Moderate legacy single-photo face sculpts to clean anatomical bounds so features stay distinct without distortion
      out[k] = Math.max(-0.45, Math.min(0.45, raw * 0.55));
    } else {
      out[k] = Math.max(-0.9, Math.min(0.9, raw));
    }
  }
  return out;
}

/** Only verified 360° turntable/multi-view heads carry calibrated `likeness` & eye sockets; legacy single-photo fits do not. */
export function lookHasVerifiedFaceFit(look: Pick<Look, 'head' | 'likeness'> | null | undefined): boolean {
  if (!look) return false;
  return Boolean(look.head?.tex && look.likeness);
}

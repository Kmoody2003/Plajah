/**
 * services/sfx/rights.ts — Rights, licensing, provenance, and redistribution guardrails.
 *
 * Enforces FABULA_SOUND_DESIGN_SPEC.md §8:
 *  - Every playable SFX asset carries a machine-readable `RightsManifest`.
 *  - Unknown-rights or ordinary user-imported files can NEVER enter Plajah Essentials.
 *  - User imports are honestly badged "User supplied — rights not verified by Plajah".
 *  - Attribution strings for CC-BY open assets are preserved and exportable for film credits.
 */

import type { RightsManifest, SfxLibraryAsset, SfxLicenseType } from './types';

export interface RightsBadge {
  label: string;
  tone: 'emerald' | 'cyan' | 'amber' | 'rose' | 'slate';
  commercialCleared: boolean;
  attributionRequired: boolean;
  tooltip: string;
}

export function createPlajahOwnedRights(assetId: string): RightsManifest {
  return {
    sourceProvider: 'plajah-essentials',
    sourceAssetId: assetId,
    creator: 'Plajah Sound Studio',
    licenseType: 'owned',
    licenseVersion: 'Plajah Original DSP',
    acquiredAt: new Date().toISOString(),
    redistributionAllowed: true,
    commercialUse: 'allowed',
    attribution: { required: false },
    aiTraining: 'prohibited',
    notice: '100% Plajah procedural/physical synthesis — royalty-free for commercial projects.',
  };
}

export function createOpenPublicDomainRights(opts: {
  provider: 'wikimedia' | 'internet-archive' | 'openverse' | 'freesound';
  sourceAssetId: string;
  sourceUrl: string;
  creator?: string;
  licenseType: 'CC0' | 'PD' | 'CC-BY';
  licenseVersion?: string;
  licenseSnapshotUrl?: string;
}): RightsManifest {
  const isCcBy = opts.licenseType === 'CC-BY';
  const creator = opts.creator?.trim() || 'Open Contributor';
  return {
    sourceProvider: opts.provider,
    sourceAssetId: opts.sourceAssetId,
    sourceUrl: opts.sourceUrl,
    creator,
    licenseType: opts.licenseType,
    licenseVersion: opts.licenseVersion || (opts.licenseType === 'CC0' ? '1.0' : opts.licenseType === 'CC-BY' ? '4.0' : 'Public Domain'),
    licenseSnapshotUrl: opts.licenseSnapshotUrl,
    acquiredAt: new Date().toISOString(),
    redistributionAllowed: true,
    commercialUse: 'allowed',
    attribution: isCcBy
      ? { required: true, text: `"${opts.sourceAssetId}" by ${creator} (${opts.licenseType} ${opts.licenseVersion || '4.0'}) via ${opts.provider}` }
      : { required: false },
    aiTraining: 'prohibited',
    notice: isCcBy
      ? `Open CC-BY recording — credit ${creator} in project credits.`
      : `Verified ${opts.licenseType} public-domain dedication via ${opts.provider}.`,
  };
}

export function createUserSuppliedRights(fileName: string): RightsManifest {
  return {
    sourceProvider: 'user',
    sourceAssetId: fileName,
    licenseType: 'user-attested',
    acquiredAt: new Date().toISOString(),
    redistributionAllowed: false,
    commercialUse: 'unknown',
    attribution: { required: false },
    aiTraining: 'prohibited',
    notice: 'User supplied — rights not verified by Plajah. Verify your own commercial clearance.',
  };
}

export function createAiGeneratedRights(opts: {
  provider: 'local-ai' | 'plajah-cloud' | 'elevenlabs-byok' | 'kera-clone';
  engineId: string;
  requestId?: string;
  sourceRights?: RightsManifest;
}): RightsManifest {
  if (opts.provider === 'kera-clone') {
    const inheritedUnknown = opts.sourceRights && opts.sourceRights.commercialUse !== 'allowed';
    return {
      sourceProvider: 'kera-clone',
      sourceAssetId: opts.requestId || opts.engineId,
      licenseType: inheritedUnknown ? 'user-attested' : 'owned',
      acquiredAt: new Date().toISOString(),
      redistributionAllowed: !inheritedUnknown,
      commercialUse: inheritedUnknown ? 'unknown' : 'allowed',
      attribution: opts.sourceRights?.attribution ?? { required: false },
      aiTraining: 'prohibited',
      notice: inheritedUnknown
        ? 'KERA resynthesized from user-supplied audio — verify clearance of the source clip.'
        : 'KERA generative acoustic resynthesis.',
    };
  }
  return {
    sourceProvider: opts.provider,
    sourceAssetId: opts.requestId || opts.engineId,
    licenseType: 'ai-generated',
    acquiredAt: new Date().toISOString(),
    redistributionAllowed: false,
    commercialUse: 'unknown',
    attribution: { required: false },
    aiTraining: 'prohibited',
    receiptId: opts.requestId,
    notice:
      opts.provider === 'local-ai'
        ? 'Generated locally via open-weights audio model — check model weight license for commercial terms.'
        : 'Generated via cloud audio model — subject to provider commercial usage terms.',
  };
}

/**
 * Strict ingestion gate: only Plajah-owned or verified CC0/PD assets with
 * `redistributionAllowed === true` and `commercialUse === 'allowed'` may enter Essentials.
 */
export function canEnterEssentials(rights: RightsManifest | undefined | null): {
  allowed: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (!rights) return { allowed: false, reasons: ['Missing RightsManifest'] };
  const okLicenses: SfxLicenseType[] = ['owned', 'CC0', 'PD'];
  if (!okLicenses.includes(rights.licenseType)) {
    reasons.push(`License "${rights.licenseType}" cannot enter Essentials (requires owned, CC0, or PD).`);
  }
  if (!rights.redistributionAllowed) {
    reasons.push('Redistribution is not permitted.');
  }
  if (rights.commercialUse !== 'allowed') {
    reasons.push(`Commercial use is "${rights.commercialUse}" (must be "allowed").`);
  }
  if (rights.attribution?.required) {
    reasons.push('Essentials requires attribution-free clearance (owned/CC0/PD).');
  }
  return { allowed: reasons.length === 0, reasons };
}

export function describeRightsBadge(rights: RightsManifest): RightsBadge {
  switch (rights.licenseType) {
    case 'owned':
      return {
        label: 'PLAJAH OWNED · CC0-EQ',
        tone: 'emerald',
        commercialCleared: true,
        attributionRequired: false,
        tooltip: rights.notice || 'Plajah original procedural sound — commercially cleared.',
      };
    case 'CC0':
    case 'PD':
      return {
        label: rights.licenseType === 'CC0' ? 'CC0 PUBLIC DOMAIN' : 'PUBLIC DOMAIN',
        tone: 'emerald',
        commercialCleared: true,
        attributionRequired: false,
        tooltip: rights.notice || 'Public domain / CC0 dedication — no attribution required.',
      };
    case 'CC-BY':
      return {
        label: 'CC-BY · CREDIT REQ',
        tone: 'cyan',
        commercialCleared: true,
        attributionRequired: true,
        tooltip: rights.attribution?.text || rights.notice || 'Creative Commons Attribution — credit creator.',
      };
    case 'ai-generated':
      return {
        label: rights.sourceProvider === 'local-ai' ? 'LOCAL AI GEN' : 'CLOUD AI GEN',
        tone: 'amber',
        commercialCleared: false,
        attributionRequired: false,
        tooltip: rights.notice || 'AI-generated audio — review model/provider license.',
      };
    case 'user-attested':
      return {
        label: 'USER SUPPLIED',
        tone: 'slate',
        commercialCleared: false,
        attributionRequired: false,
        tooltip: 'User supplied — rights not verified by Plajah.',
      };
    default:
      return {
        label: 'RIGHTS UNKNOWN',
        tone: 'rose',
        commercialCleared: false,
        attributionRequired: false,
        tooltip: 'Rights unknown — do not redistribute without clearance.',
      };
  }
}

/** Build a film/DAW cue-sheet credits export for all assets used in a project. */
export function buildAttributionCueSheet(assets: Pick<SfxLibraryAsset, 'title' | 'rights'>[]): string {
  const lines: string[] = ['# Plajah Sound Studio — Rights & Attribution Cue Sheet'];
  const seen = new Set<string>();
  for (const a of assets) {
    const key = `${a.rights.sourceProvider}:${a.rights.sourceAssetId || a.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const credit = a.rights.attribution?.required
      ? `ATTRIBUTION REQUIRED: ${a.rights.attribution.text || a.rights.creator || 'See source'}`
      : 'No attribution required';
    lines.push(
      `- ${a.title} | ${a.rights.licenseType} | Provider: ${a.rights.sourceProvider} | Commercial: ${a.rights.commercialUse} | ${credit}${a.rights.sourceUrl ? ` | ${a.rights.sourceUrl}` : ''}`,
    );
  }
  return lines.join('\n');
}

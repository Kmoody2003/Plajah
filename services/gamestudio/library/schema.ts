// The Game Studio asset library (plan phase C): one shelf for every prop, character, motion and material the
// rooms make, with where each came from (its art, the pipeline, the job), its fidelity score against the art,
// and every version. Pure module: the record, its checks, and how versions and search work.

export type AssetKind = 'character' | 'prop' | 'motion' | 'material';
export const ASSET_KINDS: AssetKind[] = ['character', 'prop', 'motion', 'material'];

export interface AssetVersion {
  n: number;
  /** File name inside the asset's version folder. */
  file: string;
  bytes: number;
  at: number;
  /** Score against the art, 0–100, when the pipeline measured one. */
  score?: number;
  /** The job that made it. */
  jobId?: string;
  note?: string;
}

export interface Asset {
  id: string;
  kind: AssetKind;
  name: string;
  /** Where it came from: the art it was made from and the pipeline that made it. */
  source: { pipeline: string; art?: string[]; settings?: Record<string, unknown>; forgeCharacter?: string };
  tags: string[];
  versions: AssetVersion[];
  createdAt: number;
  updatedAt: number;
  /** Locked to first-party development (our games' cast and props); not offered to creators. */
  firstParty?: boolean;
}

export const latest = (a: Asset): AssetVersion | undefined => a.versions[a.versions.length - 1];

const SLUG = /[^a-z0-9]+/g;
export const slug = (s: string) => s.toLowerCase().replace(SLUG, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'asset';

/** File types each kind keeps. */
export const KIND_FILES: Record<AssetKind, string[]> = {
  character: ['.glb', '.vrm'],
  prop: ['.glb'],
  motion: ['.json', '.bvh', '.glb'],
  material: ['.png', '.jpg', '.ktx2', '.json'],
};

export function checkNewAsset(x: { kind?: unknown; name?: unknown; file?: string }): string[] {
  const errors: string[] = [];
  if (!ASSET_KINDS.includes(x.kind as AssetKind)) errors.push('Pick what it is: character, prop, motion or material.');
  if (typeof x.name !== 'string' || !x.name.trim() || x.name.length > 80) errors.push('Give it a name (up to 80 characters).');
  if (x.file && ASSET_KINDS.includes(x.kind as AssetKind)) {
    const ext = x.file.slice(x.file.lastIndexOf('.')).toLowerCase();
    if (!KIND_FILES[x.kind as AssetKind].includes(ext)) errors.push(`A ${x.kind} is saved as ${KIND_FILES[x.kind as AssetKind].join(' or ')}, not ${ext}.`);
  }
  return errors;
}

/** Add a version: the next number, newest last. */
export function withVersion(a: Asset, v: Omit<AssetVersion, 'n'>): Asset {
  const n = (latest(a)?.n ?? 0) + 1;
  return { ...a, versions: [...a.versions, { ...v, n }], updatedAt: v.at };
}

/** Filter the shelf: by kind, by words in the name or tags; newest first. */
export function searchAssets(all: Asset[], q: { kind?: AssetKind; text?: string; firstParty?: boolean } = {}): Asset[] {
  const words = (q.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return all
    .filter(a => !q.kind || a.kind === q.kind)
    .filter(a => q.firstParty === undefined || !!a.firstParty === q.firstParty)
    .filter(a => words.every(w => a.name.toLowerCase().includes(w) || a.tags.some(t => t.includes(w)) || a.source.pipeline.includes(w)))
    .sort((x, y) => y.updatedAt - x.updatedAt);
}

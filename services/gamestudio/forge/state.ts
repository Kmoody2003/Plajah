// Character Forge as seen from the Characters room (plan phase D): each Forge character's art, which stages
// have run, the last report's gates, and where the finished model is. Also: start a NEW character from art,
// which writes the same forge.json a person used to write by hand (scripts/eraclash3d/forgeSpec.ts).

import fs from 'node:fs';
import path from 'node:path';
import { FORGE_STAGES, forgeSpecFile, insideRoots, type JobEnv } from '../jobs/kinds';

export interface ForgeGate { gate: string; target: string; now: string; short?: string; met: boolean }
export interface ForgeReport { date?: string; gates: ForgeGate[]; overall?: number }
export interface ForgeCharacterState {
  id: string; name: string; note?: string; kit: string;
  art: { portrait?: string; turnaround?: string; flatLay?: string };
  artReady: { portrait: boolean; turnaround: boolean; flatLay: boolean };
  stagesDone: string[];
  report: ForgeReport | null;
  model: { path: string; exists: boolean; bytes?: number; updatedAt?: number };
}

/** Where a character's big rebuildable files go (same rule as forgeSpec.ts WORK_DIR). */
export const forgeWorkDir = (id: string, e: Record<string, string | undefined> = process.env) => path.join(e.FORGE_WORK_ROOT ?? 'D:/Plajah Runtime/eraclash3d/forge', id);
/** Where a new character's art is kept (beside the existing characters' reference art). */
export const forgeArtDir = (id: string, e: Record<string, string | undefined> = process.env) => path.join(e.FORGE_ART_ROOT ?? 'D:/Plajah Runtime/forge', `${id}-ref`);

/** Pure: read the "Against the gates" table of report.md. */
export function parseForgeReport(md: string): ForgeReport {
  const date = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/m.exec(md)?.[1];
  const gates: ForgeGate[] = [];
  const sec = md.split(/^## /m).find(s => s.startsWith('Against the gates'));
  for (const line of (sec ?? '').split('\n')) {
    const cells = line.split('|').map(c => c.trim());
    if (cells.length < 5 || !cells[1] || cells[1] === 'Gate' || /^-+$/.test(cells[1])) continue;
    const short = /\*\*(.+?)\*\*/.exec(cells[4] ?? '')?.[1];
    gates.push({ gate: cells[1], target: cells[2], now: cells[3], short, met: !short });
  }
  const overall = Number(/([\d.]+)%/.exec(gates.find(g => /^Overall/.test(g.gate))?.now ?? '')?.[1]);
  return { date, gates, overall: Number.isFinite(overall) ? overall : undefined };
}

const readJson = (f: string) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

export function forgeCharacterState(env: JobEnv, id: string): ForgeCharacterState | null {
  const spec = readJson(forgeSpecFile(env, id));
  if (!spec) return null;
  const dataDir = path.dirname(forgeSpecFile(env, id));
  const stamps = readJson(path.join(forgeWorkDir(id), 'stages.json')) ?? {};
  let report: ForgeReport | null = null;
  try { report = parseForgeReport(fs.readFileSync(path.join(dataDir, 'report.md'), 'utf8')); } catch { /* not scored yet */ }
  const modelPath = path.resolve(env.repo, spec.out?.character ?? '');
  const st = fs.existsSync(modelPath) ? fs.statSync(modelPath) : null;
  const art = { portrait: spec.art?.portrait, turnaround: spec.art?.turnaround, flatLay: spec.art?.flatLay };
  return {
    id, name: spec.name ?? id, note: spec.note, kit: typeof spec.kit === 'string' ? spec.kit : spec.kit?.preset ?? 'custom',
    art,
    artReady: { portrait: !!art.portrait && fs.existsSync(art.portrait), turnaround: !!art.turnaround && fs.existsSync(art.turnaround), flatLay: !!art.flatLay && fs.existsSync(art.flatLay) },
    stagesDone: FORGE_STAGES.filter(s => stamps[s]),
    report,
    model: { path: modelPath, exists: !!st, bytes: st?.size, updatedAt: st?.mtimeMs },
  };
}

export interface NewForgeCharacter {
  id: string; name: string; kit: string; note?: string;
  body?: { height?: number; build?: number; musculature?: number; weight?: number; age?: number };
  /** Images as data URLs (png/jpg). Portrait and turnaround are required. */
  images: { portrait: string; turnaround: string; flatLay?: string };
}

const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const DATA_URL = /^data:image\/(png|jpe?g);base64,([A-Za-z0-9+/=]+)$/;

/** Pure: check a new character request. */
export function checkNewCharacter(x: Partial<NewForgeCharacter>, kits: string[], existing: string[]): string[] {
  const errors: string[] = [];
  if (!x.id || !ID.test(x.id)) errors.push('Give it a short id: lowercase letters, numbers and dashes, like "lyra" or "old-fisherman".');
  else if (existing.includes(x.id)) errors.push(`There's already a character called ${x.id}.`);
  if (!x.name?.trim()) errors.push('Give it a name.');
  if (!x.kit || !kits.includes(x.kit)) errors.push('Pick an outfit to start from.');
  if (!x.images?.portrait || !DATA_URL.test(x.images.portrait)) errors.push('Add a portrait (PNG or JPG).');
  if (!x.images?.turnaround || !DATA_URL.test(x.images.turnaround)) errors.push('Add a turnaround sheet: front, side and back in one image (PNG or JPG).');
  if (x.images?.flatLay && !DATA_URL.test(x.images.flatLay)) errors.push('The flat-lay must be a PNG or JPG.');
  for (const [k, v] of Object.entries(x.body ?? {})) if (!Number.isFinite(Number(v))) errors.push(`Body ${k} must be a number.`);
  return errors;
}

/** Write the art and the forge.json; returns the new character's state. */
export function createForgeCharacter(env: JobEnv, x: NewForgeCharacter): ForgeCharacterState {
  const artDir = forgeArtDir(x.id);
  fs.mkdirSync(artDir, { recursive: true });
  const save = (name: string, url?: string) => {
    if (!url) return undefined;
    const m = DATA_URL.exec(url)!;
    const file = path.join(artDir, `${name}.${m[1] === 'png' ? 'png' : 'jpg'}`);
    fs.writeFileSync(file, Buffer.from(m[2], 'base64'));
    return file.replace(/\\/g, '/');
  };
  const portrait = save('front', x.images.portrait)!;
  const turnaround = save('sheet', x.images.turnaround)!;
  const flatLay = save('outfit-props', x.images.flatLay);
  const spec = {
    id: x.id, name: x.name.trim(), note: x.note ?? 'Made in the Game Studio Characters room.',
    art: { portrait, turnaround, views: ['front', 'side', 'back'], ...(flatLay ? { flatLay } : {}) },
    body: { height: 1.74, build: 1, musculature: 0.5, weight: 0.2, age: 30, ...(x.body ?? {}) },
    head: { forward: 0.02, up: 0.01, scale: 1.05, width: 0.95, neck: 1.1 },
    kit: { preset: x.kit },
    out: { character: `public/games/studio/characters/${x.id}.glb`, kit: `public/games/studio/characters/${x.id}-kit` },
    gates: { overall: 0.95, part: 0.8, head: 0.85 },
  };
  const file = forgeSpecFile(env, x.id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(spec, null, 2) + '\n');
  return forgeCharacterState(env, x.id)!;
}

/** Only serve art files that live where art is kept. */
export const artServable = (env: JobEnv, p?: string) => !!p && insideRoots(p, [...env.roots, path.dirname(forgeArtDir('x'))]) && fs.existsSync(p);

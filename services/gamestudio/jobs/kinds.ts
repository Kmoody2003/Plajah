// Studio jobs: every step of our asset pipeline that can't run in the browser (Character Forge, Python
// rigging and cut-out tools, KTX2 packing, the Tela 3D GPU server) as a job the Game Studio rooms start
// and watch (plan phase B; memory game_studio_suite_direction). Each kind WRAPS the existing script rather
// than rewriting it, so the CLI and the room always produce the same result.
//
// Pure module: definitions, input checks, the command to run, and how to read progress from its output.
// The queue (queue.ts) runs them; routes/gamestudioJobs.ts serves them to admins.

import fs from 'node:fs';
import path from 'node:path';

export type JobRoom = 'characters' | 'props' | 'motion' | 'world' | 'any';
export type InputType = 'id' | 'path' | 'int' | 'number' | 'bool' | 'choice' | 'choices' | 'text';

export interface InputSpec {
  key: string;
  label: string;
  type: InputType;
  required?: boolean;
  default?: unknown;
  /** For choice/choices; 'forge-characters' is filled in by the server from the Forge's character folders. */
  options?: string[] | 'forge-characters';
  /** For int: how many numbers (e.g. a crop box is 4). */
  count?: number;
  help?: string;
}

export interface JobCommand { cmd: string; args: string[]; env?: Record<string, string>; cwd?: string }
export interface JobProgress { stage?: string; pct?: number; score?: number; note?: string }
export interface JobOutput { label: string; path: string }

export interface JobKind {
  id: string;
  title: string;
  /** One plain sentence: what you get. */
  blurb: string;
  room: JobRoom;
  /** Needs the GPU (one GPU job runs at a time on an 8 GB card). */
  gpu: boolean;
  inputs: InputSpec[];
  command(inputs: Record<string, any>, env: JobEnv): JobCommand;
  /** Read one output line; return what changed, or null. */
  progress?(line: string, prev: JobProgress): JobProgress | null;
  outputs?(inputs: Record<string, any>, env: JobEnv): JobOutput[];
  /** What a finished job puts on the library shelf (services/gamestudio/library). */
  library?(inputs: Record<string, any>, env: JobEnv, done: { progress: JobProgress; jobId: string }): LibraryEntry[];
}

export interface LibraryEntry { kind: 'character' | 'prop' | 'motion' | 'material'; name: string; file: string; source: { pipeline: string; art?: string[]; settings?: Record<string, unknown>; forgeCharacter?: string }; score?: number; tags?: string[]; firstParty?: boolean }

/** Where things live on the machine that runs jobs. */
export interface JobEnv {
  repo: string;
  /** Python env with trimesh/scipy/rembg/torch (Tela 3D). */
  python: string;
  /** Node for running TypeScript scripts through tsx. */
  node: string;
  /** Folders job paths may point into. */
  roots: string[];
}

export function defaultJobEnv(repo = process.cwd(), e: Record<string, string | undefined> = process.env): JobEnv {
  const runtime = e.TELA_RUNTIME_ROOT || 'D:\\Plajah Runtime';
  return {
    repo,
    python: e.STUDIO_JOBS_PYTHON || path.join(runtime, 'tela3d-py', 'Scripts', 'python.exe'),
    node: process.execPath,
    roots: [repo, ...(e.STUDIO_JOBS_ROOTS || 'D:\\plajah-tmp;D:\\plajah game assets deign from promtps;D:\\Plajah Runtime\\forge;D:\\Plajah Runtime\\eraclash3d;D:\\Plajah Runtime\\photo3d;D:\\Plajah Studio').split(';').filter(Boolean)],
  };
}

const tsx = (env: JobEnv, script: string, args: string[]): JobCommand =>
  ({ cmd: env.node, args: [path.join(env.repo, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(env.repo, script), ...args], cwd: env.repo });
const py = (env: JobEnv, script: string, args: string[]): JobCommand =>
  ({ cmd: env.python, args: ['-u', path.join(env.repo, script), ...args], cwd: env.repo, env: { PYTHONIOENCODING: 'utf-8' } });

export const FORGE_STAGES = ['intake', 'context', 'build', 'fit-head', 'parts', 'fit-body', 'fit-armour', 'paint', 'score'] as const;
export const forgeSpecFile = (env: JobEnv, id: string) => path.join(env.repo, 'scripts', 'eraclash3d', 'characters', id, 'forge.json');

/** Character Forge prints `[forge <id> <s>s] <stage>: …` and `<stage> done in N s`. */
export function forgeProgress(line: string, prev: JobProgress): JobProgress | null {
  const m = /^\[forge [^\]]+\]\s+(.*)$/.exec(line.trim());
  if (!m) return null;
  const msg = m[1];
  const stage = FORGE_STAGES.find(s => msg.startsWith(`${s}:`) || msg.startsWith(`${s} `));
  const out: JobProgress = { ...prev, note: msg };
  if (stage) {
    const i = FORGE_STAGES.indexOf(stage);
    const done = /\bdone in\b|unchanged, skipped/.test(msg);
    out.stage = stage;
    out.pct = Math.round(((i + (done ? 1 : 0.5)) / FORGE_STAGES.length) * 100);
  }
  const score = /score: overall ([\d.]+)%/.exec(msg);
  if (score) out.score = Number(score[1]);
  return out;
}

const CHECK_PY = [
  'import sys, importlib',
  'print("python", sys.version.split()[0])',
  'for m in ("torch", "trimesh", "scipy", "rembg"):',
  '    try:',
  '        x = importlib.import_module(m); print(m, getattr(x, "__version__", "ok"))',
  '    except Exception as e:',
  '        print(m, "MISSING", type(e).__name__)',
  'try:',
  '    import torch',
  '    print("cuda", torch.cuda.is_available(), torch.cuda.get_device_name(0) if torch.cuda.is_available() else "-")',
  'except Exception:',
  '    pass',
].join('\n');

/** Where a photo prop's rounds are written (photo3dLoop.ts --out). */
export const photoOutDir = (name: string, e: Record<string, string | undefined> = process.env) => path.join(e.PHOTO3D_ROOT ?? 'D:/Plajah Runtime/photo3d', name);

/** photo3dLoop prints `[12.3s] round N: 87.4%  […]` per round and `done: …` at the end. */
export function photoProgress(line: string, prev: JobProgress): JobProgress | null {
  const r = /round (\d+): ([\d.]+)%/.exec(line);
  if (r) return { ...prev, stage: `round ${r[1]}`, score: Number(r[2]), pct: Math.min(95, 15 + Number(r[1]) * 15), note: `Round ${r[1]}: ${r[2]}% like the photo` };
  if (/\]\s+done:/.test(line)) return { ...prev, stage: 'done', pct: 100, note: line.replace(/^\[[^\]]+\]\s*/, '') };
  if (/\]\s+\S/.test(line) && !prev.stage) return { ...prev, stage: 'scan', pct: Math.max(prev.pct ?? 0, 8), note: line.replace(/^\[[^\]]+\]\s*/, '') };
  return null;
}

export const JOB_KINDS: JobKind[] = [
  {
    id: 'runtime.check', title: 'Check the GPU tools', room: 'any', gpu: false,
    blurb: 'See whether this machine has the Python tools and the graphics card the pipeline jobs need.',
    inputs: [],
    command: (_i, env) => ({ cmd: env.python, args: ['-u', '-c', CHECK_PY], cwd: env.repo, env: { PYTHONIOENCODING: 'utf-8' } }),
    progress: (line, prev) => /^cuda /.test(line) ? { ...prev, note: line, pct: 100 } : null,
  },
  {
    id: 'forge.run', title: 'Character Forge', room: 'characters', gpu: true,
    blurb: 'Build, fit, paint, score and rig a character from its portrait and turnaround.',
    inputs: [
      { key: 'character', label: 'Character', type: 'choice', options: 'forge-characters', required: true },
      { key: 'stages', label: 'Only these stages', type: 'choices', options: [...FORGE_STAGES], help: 'Leave empty to run every stage that changed.' },
      { key: 'force', label: 'Run even if nothing changed', type: 'bool', default: false },
    ],
    command: (i, env) => ({ ...tsx(env, 'scripts/eraclash3d/forge.ts', [...(i.stages ?? []), ...(i.force ? ['--force'] : [])]), env: { FORGE_SPEC: forgeSpecFile(env, i.character) } }),
    progress: forgeProgress,
    library: (i, env, done) => {
      let spec: any;
      try { spec = JSON.parse(fs.readFileSync(forgeSpecFile(env, i.character), 'utf8')); } catch { return []; }
      const file = path.resolve(env.repo, spec.out?.character ?? '');
      if (!spec.out?.character || !fs.existsSync(file)) return [];
      // Characters made for our games (anything not under public/games/studio) stay first-party.
      const firstParty = !/public[\\/]games[\\/]studio[\\/]/.test(spec.out.character);
      return [{ kind: 'character', name: spec.name ?? i.character, file, score: done.progress.score, firstParty, tags: ['forge', typeof spec.kit === 'string' ? spec.kit : spec.kit?.preset ?? 'custom'],
        source: { pipeline: 'character-forge', forgeCharacter: i.character, art: [spec.art?.portrait, spec.art?.turnaround, spec.art?.flatLay].filter(Boolean), settings: { stages: i.stages ?? 'changed' } } }];
    },
  },
  {
    id: 'forge.rigMesh', title: 'Rig a model', room: 'characters', gpu: false,
    blurb: 'Put any generated character model on the Forge’s 58-joint skeleton, optionally holding weapons.',
    inputs: [
      { key: 'in', label: 'Model (.glb)', type: 'path', required: true },
      { key: 'out', label: 'Save as (.glb)', type: 'path', required: true },
      { key: 'hold', label: 'Holding', type: 'text', help: 'e.g. Right:dagger,Left:dagger' },
      { key: 'name', label: 'Name', type: 'id' },
    ],
    command: (i, env) => tsx(env, 'scripts/eraclash3d/forgeRigMesh.ts', [i.in, i.out, ...(i.hold ? ['--hold', i.hold] : []), ...(i.name ? ['--name', i.name] : [])]),
    outputs: i => [{ label: 'Rigged model', path: i.out }],
    library: i => [{ kind: 'character', name: i.name ?? path.basename(i.out, '.glb'), file: i.out, tags: ['rigged'], source: { pipeline: 'forge-rig-mesh', settings: { in: i.in, hold: i.hold } } }],
  },
  {
    id: 'props.photo', title: 'Prop from a photo', room: 'props', gpu: true,
    blurb: 'Turn a photo into a 3D prop, then refine it round by round until it matches the photo.',
    inputs: [
      { key: 'photo', label: 'Photo', type: 'path', required: true },
      { key: 'name', label: 'Name', type: 'id', required: true, help: 'Lowercase letters, numbers and dashes, like stone-lantern.' },
      { key: 'backend', label: 'Shape maker', type: 'choice', options: ['hunyuan_mini', 'triposr', 'sf3d'], default: 'hunyuan_mini' },
      { key: 'rounds', label: 'Refine rounds', type: 'int', default: 5 },
      { key: 'lane', label: 'Who judges each round', type: 'choice', options: ['local', 'gemini', 'rules'], default: 'local', help: 'local = the model on this PC; rules = no AI.' },
      { key: 'subject', label: 'What it is', type: 'text', help: 'e.g. a stone lantern from a shrine' },
    ],
    command: (i, env) => tsx(env, 'scripts/gamestudio/photo3dLoop.ts', [i.photo, '--backend', i.backend ?? 'hunyuan_mini', '--rounds', String(Math.max(1, Math.min(8, i.rounds ?? 5))), '--lane', i.lane ?? 'local', '--out', photoOutDir(i.name), ...(i.subject ? ['--subject', i.subject] : [])]),
    progress: photoProgress,
    outputs: i => [{ label: 'Prop folder', path: photoOutDir(i.name) }],
    library: (i, _env, done) => {
      const file = path.join(photoOutDir(i.name), `scan_${i.backend ?? 'hunyuan_mini'}.glb`);
      if (!fs.existsSync(file)) return [];
      return [{ kind: 'prop', name: i.subject?.trim() ? i.subject.trim().slice(0, 80) : i.name, file, score: done.progress.score, tags: ['photo'], source: { pipeline: 'photo-to-prop', art: [i.photo], settings: { backend: i.backend, rounds: i.rounds, lane: i.lane } } }];
    },
  },
  {
    id: 'props.vehicleViews', title: 'Vehicle from turntable views (cloud)', room: 'props', gpu: false,
    blurb: 'Send exact front, side, back and three-quarter views to the best 3D engines on fal at once, and keep every result for scoring.',
    inputs: [
      { key: 'views', label: 'Views folder', type: 'path', required: true, help: 'front_*.png, left_*.png, back_*.png, right_*.png (and left_front_ / right_front_), cut out.' },
      { key: 'out', label: 'Results folder', type: 'path', required: true },
      { key: 'engines', label: 'Engines', type: 'choices', options: ['hunyuan31pro', 'tripoh31', 'rodin2', 'trellismulti'], default: ['hunyuan31pro', 'tripoh31', 'rodin2', 'trellismulti'] },
      { key: 'cap', label: 'Spend cap (USD)', type: 'number', default: 5, help: 'Nothing is sent when the estimate is over this.' },
      { key: 'tag', label: 'Try name', type: 'id', default: 'r1' },
    ],
    command: (i, env) => tsx(env, 'scripts/gamestudio/vehicleBakeoff.ts', ['--views', i.views, '--out', i.out, '--engines', (i.engines ?? []).join(','), '--cap', String(i.cap ?? 5), '--tag', i.tag ?? 'r1']),
    outputs: i => [{ label: 'Results folder', path: i.out }],
  },
  {
    id: 'props.cutPale', title: 'Cut a figure from a sheet', room: 'props', gpu: true,
    blurb: 'Cut one drawing out of a concept sheet with a clean edge, even pale wings and glow.',
    inputs: [
      { key: 'sheet', label: 'Sheet image', type: 'path', required: true },
      { key: 'out', label: 'Save as (.png)', type: 'path', required: true },
      { key: 'box', label: 'Box (x0 y0 x1 y1)', type: 'int', count: 4, required: true },
      { key: 'up', label: 'Upscale', type: 'int', default: 2 },
      { key: 'thr', label: 'Edge threshold', type: 'number', default: 14 },
    ],
    command: (i, env) => py(env, 'scripts/riftrealm/cut_pale.py', [i.sheet, i.out, ...i.box.map(String), '--up', String(i.up ?? 2), '--thr', String(i.thr ?? 14)]),
    outputs: i => [{ label: 'Cut-out', path: i.out }],
    library: i => [{ kind: 'material', name: path.basename(i.out, '.png'), file: i.out, tags: ['cut-out'], source: { pipeline: 'cut-pale', art: [i.sheet], settings: { box: i.box } } }],
  },
  {
    id: 'rig.autoRig', title: 'Auto-rig on a template skeleton', room: 'characters', gpu: false,
    blurb: 'Fit a rigged template’s skeleton and clips onto an unrigged model.',
    inputs: [
      { key: 'rig', label: 'Template rig (.glb)', type: 'path', required: true },
      { key: 'mesh', label: 'Model (.glb)', type: 'path', required: true },
      { key: 'out', label: 'Save as (.glb)', type: 'path', required: true },
    ],
    command: (i, env) => py(env, 'scripts/ravencrest/autoRig.py', ['--rig', i.rig, '--mesh', i.mesh, '--out', i.out]),
    outputs: i => [{ label: 'Rigged model', path: i.out }],
    library: i => [{ kind: 'character', name: path.basename(i.out, '.glb'), file: i.out, tags: ['auto-rig'], source: { pipeline: 'auto-rig', settings: { rig: i.rig, mesh: i.mesh } } }],
  },
  {
    id: 'export.ktxPack', title: 'Pack textures for the GPU (KTX2)', room: 'any', gpu: false,
    blurb: 'Compress character models and texture sets so games load faster and use less memory.',
    inputs: [{ key: 'what', label: 'Pack', type: 'choice', options: ['all', 'chars', 'pbr'], default: 'all' }],
    command: (i, env) => py(env, 'scripts/riftrealm/ktxPack.py', i.what && i.what !== 'all' ? [i.what] : []),
  },
];

export const jobKindById = (id: string) => JOB_KINDS.find(k => k.id === id);

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const HOLD = /^[A-Za-z]+:[a-z0-9_-]+(,[A-Za-z]+:[a-z0-9_-]+)*$/;

/** Is `p` inside one of the allowed folders? Compares resolved paths, case-insensitively on Windows. */
export function insideRoots(p: string, roots: string[]): boolean {
  const norm = (x: string) => { const r = path.resolve(x); return process.platform === 'win32' ? r.toLowerCase() : r; };
  const target = norm(p);
  return roots.some(r => { const root = norm(r); return target === root || target.startsWith(root.endsWith(path.sep) ? root : root + path.sep); });
}

/** Check and normalise a job's inputs. Returns the clean inputs or a list of problems a person can fix. */
export function validateInputs(kind: JobKind, raw: Record<string, unknown>, env: JobEnv, forgeCharacters: string[] = []): { ok: true; inputs: Record<string, any> } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const out: Record<string, any> = {};
  for (const s of kind.inputs) {
    let v = raw?.[s.key];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length && s.type !== 'choices')) v = s.default;
    if (v === undefined || v === null || v === '') { if (s.required) errors.push(`${s.label} is needed.`); continue; }
    const opts = s.options === 'forge-characters' ? forgeCharacters : s.options;
    switch (s.type) {
      case 'id': if (typeof v !== 'string' || !ID.test(v)) errors.push(`${s.label} can use lowercase letters, numbers and dashes.`); else out[s.key] = v; break;
      case 'text':
        if (typeof v !== 'string' || v.length > 200) { errors.push(`${s.label} is too long.`); break; }
        if (s.key === 'hold' && !HOLD.test(v)) { errors.push('Holding looks like Right:dagger,Left:dagger.'); break; }
        out[s.key] = v; break;
      case 'path':
        if (typeof v !== 'string' || !v.trim()) { errors.push(`${s.label} needs a file path.`); break; }
        if (!insideRoots(v, env.roots)) { errors.push(`${s.label} must be inside the project or the asset folders on D:.`); break; }
        out[s.key] = path.resolve(v); break;
      case 'int': {
        const list = s.count ? (Array.isArray(v) ? v : String(v).trim().split(/[\s,]+/)) : [v];
        const nums = list.map(Number);
        if (nums.some(n => !Number.isInteger(n)) || (s.count && nums.length !== s.count)) { errors.push(`${s.label} needs ${s.count ?? 1} whole number${(s.count ?? 1) > 1 ? 's' : ''}.`); break; }
        out[s.key] = s.count ? nums : nums[0]; break;
      }
      case 'number': { const n = Number(v); if (!Number.isFinite(n)) errors.push(`${s.label} must be a number.`); else out[s.key] = n; break; }
      case 'bool': out[s.key] = v === true || v === 'true'; break;
      case 'choice': if (!opts?.includes(String(v))) errors.push(`${s.label}: pick one of ${opts?.join(', ') || 'the listed options'}.`); else out[s.key] = String(v); break;
      case 'choices': {
        const list = Array.isArray(v) ? v.map(String) : [];
        const bad = list.filter(x => !opts?.includes(x));
        if (bad.length) errors.push(`${s.label}: ${bad.join(', ')} isn't an option.`); else if (list.length) out[s.key] = list;
        break;
      }
    }
  }
  return errors.length ? { ok: false, errors } : { ok: true, inputs: out };
}

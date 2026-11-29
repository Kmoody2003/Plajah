// The Studio's server-side tools, shared by its routes: one job queue and one asset library per process.
// Finished jobs land in the library automatically (kinds.ts `library`).

import fs from 'node:fs';
import path from 'node:path';
import { defaultJobEnv, jobKindById, type JobEnv } from './jobs/kinds';
import { createJobQueue, type JobQueue } from './jobs/queue';
import { createLibraryStore, type LibraryStore } from './library/store';

export interface StudioHost { env: JobEnv; queue: JobQueue; library: LibraryStore; enabled: boolean }

export function listForgeCharacters(env: JobEnv): string[] {
  const dir = path.join(env.repo, 'scripts', 'eraclash3d', 'characters');
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter(d => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'forge.json')))
      .map(d => d.name).sort();
  } catch { return []; }
}

/** Build a host (tests pass their own env, library and spawner through `createJobQueue` options). */
export function createStudioHost(o: { env?: JobEnv; library?: LibraryStore; enabled?: boolean; queueOptions?: Partial<Parameters<typeof createJobQueue>[0]> } = {}): StudioHost {
  const env = o.env ?? defaultJobEnv();
  const library = o.library ?? createLibraryStore();
  const queue = createJobQueue({
    env, forgeCharacters: () => listForgeCharacters(env), ...o.queueOptions,
    onDone: (job) => {
      const entries = jobKindById(job.kind)?.library?.(job.inputs, env, { progress: job.progress, jobId: job.id }) ?? [];
      const ids: string[] = []; const notes: string[] = [];
      for (const e of entries) {
        const r = library.addFile({ ...e, jobId: job.id });
        if ('errors' in r) notes.push(r.errors.join(' ')); else ids.push(r.asset.id);
      }
      return { ids, note: notes.length ? `Not added to the library: ${notes.join(' ')}` : undefined };
    },
  });
  return { env, queue, library, enabled: o.enabled ?? (!process.env.K_SERVICE || process.env.STUDIO_JOBS === '1') };
}

let shared: StudioHost | null = null;
export const studioHost = () => (shared ??= createStudioHost());

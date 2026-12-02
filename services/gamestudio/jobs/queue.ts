// The Studio job queue: runs job kinds (kinds.ts) as child processes on the machine that has the GPU and
// the Python envs (the admin's PC through the local server or desktop app). One GPU job at a time — the
// 4070 has 8 GB and Hunyuan/SAM/the Forge each want most of it; CPU jobs run alongside (up to 2).
// No shell: commands are an executable plus an argument list, so paths with spaces are safe.

import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { jobKindById, validateInputs, type JobEnv, type JobKind, type JobOutput, type JobProgress } from './kinds';

export type JobStatus = 'queued' | 'running' | 'done' | 'failed' | 'cancelled';

export interface JobRecord {
  id: string;
  kind: string;
  title: string;
  gpu: boolean;
  inputs: Record<string, any>;
  status: JobStatus;
  progress: JobProgress;
  /** Last lines of output, newest last. */
  log: string[];
  outputs: JobOutput[];
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  exitCode?: number | null;
  error?: string;
  by?: string;
  /** Library assets this job added (services/gamestudio/library). */
  libraryIds?: string[];
  /** Why it didn't reach the library, when it should have. */
  libraryNote?: string;
}

export type JobEvent =
  | { type: 'snapshot'; job: JobRecord }
  | { type: 'log'; id: string; line: string }
  | { type: 'progress'; id: string; progress: JobProgress }
  | { type: 'status'; id: string; status: JobStatus; exitCode?: number | null; error?: string; /** The whole job once it has finished (outputs, library ids). */ job?: JobRecord };

export type Spawner = (cmd: string, args: string[], opts: { cwd?: string; env?: NodeJS.ProcessEnv }) => Pick<ChildProcess, 'stdout' | 'stderr' | 'on' | 'kill' | 'pid'>;

export interface QueueOptions {
  env: JobEnv;
  spawn?: Spawner;
  /** Kill a process and everything it started. Default: taskkill /T on Windows, SIGTERM elsewhere. */
  killTree?: (pid: number) => void;
  forgeCharacters?: () => string[];
  maxCpu?: number;
  logLines?: number;
  /** Keep this many finished jobs in the list. */
  keep?: number;
  /** A finished job hands its results to the library; returns the asset ids it added. */
  onDone?: (job: JobRecord, kind: JobKind) => { ids: string[]; note?: string };
}

const defaultKill = (pid: number) => {
  if (process.platform === 'win32') nodeSpawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ }
};

export function createJobQueue(o: QueueOptions) {
  const spawn: Spawner = o.spawn ?? ((cmd, args, opts) => nodeSpawn(cmd, args, { ...opts, windowsHide: true }));
  const killTree = o.killTree ?? defaultKill;
  const maxCpu = o.maxCpu ?? 2;
  const logLines = o.logLines ?? 400;
  const keep = o.keep ?? 50;
  const jobs = new Map<string, JobRecord>();
  const procs = new Map<string, Pick<ChildProcess, 'kill' | 'pid'>>();
  const listeners = new Set<(e: JobEvent) => void>();
  const emit = (e: JobEvent) => { for (const l of listeners) { try { l(e); } catch { /* a listener's problem */ } } };

  const setStatus = (j: JobRecord, status: JobStatus, extra: Partial<JobRecord> = {}) => {
    Object.assign(j, extra, { status });
    if (status === 'running') j.startedAt = Date.now();
    if (status === 'done' || status === 'failed' || status === 'cancelled') j.endedAt = Date.now();
    const final = status === 'done' || status === 'failed' || status === 'cancelled';
    emit({ type: 'status', id: j.id, status, exitCode: j.exitCode, error: j.error, ...(final ? { job: { ...j, log: j.log.slice(-60) } } : {}) });
  };

  const pushLine = (j: JobRecord, kind: JobKind, line: string) => {
    j.log.push(line);
    if (j.log.length > logLines) j.log.splice(0, j.log.length - logLines);
    emit({ type: 'log', id: j.id, line });
    const p = kind.progress?.(line, j.progress);
    if (p) { j.progress = p; emit({ type: 'progress', id: j.id, progress: p }); }
  };

  const run = (j: JobRecord) => {
    const kind = jobKindById(j.kind)!;
    const c = kind.command(j.inputs, o.env);
    setStatus(j, 'running');
    let child: ReturnType<Spawner>;
    try {
      child = spawn(c.cmd, c.args, { cwd: c.cwd, env: { ...process.env, ...(c.env ?? {}) } });
    } catch (e: any) {
      setStatus(j, 'failed', { error: `Couldn't start ${kind.title}: ${e?.message ?? e}` });
      return pump();
    }
    procs.set(j.id, child);
    const reader = () => { let buf = ''; return (chunk: Buffer | string) => { buf += chunk.toString(); const parts = buf.split(/\r?\n/); buf = parts.pop() ?? ''; for (const l of parts) if (l.trim()) pushLine(j, kind, l); }; };
    child.stdout?.on('data', reader());
    child.stderr?.on('data', reader());
    child.on('error', (e: any) => { if (j.status === 'running') setStatus(j, 'failed', { error: e?.code === 'ENOENT' ? `${c.cmd} isn't installed on this machine.` : String(e?.message ?? e) }); });
    child.on('close', (code: number | null) => {
      procs.delete(j.id);
      if (j.status === 'running') {
        if (code === 0) {
          j.outputs = kind.outputs?.(j.inputs, o.env) ?? [];
          j.progress = { ...j.progress, pct: 100 };
          if (o.onDone) { try { const r = o.onDone(j, kind); j.libraryIds = r.ids; j.libraryNote = r.note; } catch (e: any) { j.libraryNote = `Not added to the library: ${e?.message ?? e}`; } }
          setStatus(j, 'done', { exitCode: code });
        }
        else setStatus(j, 'failed', { exitCode: code, error: `${kind.title} stopped with exit code ${code}. The last lines of its log say why.` });
      }
      pump();
    });
  };

  /** Start whatever can start: one GPU job, up to maxCpu others, oldest first. */
  const pump = () => {
    const running = [...jobs.values()].filter(j => j.status === 'running');
    let gpuBusy = running.some(j => j.gpu);
    let cpu = running.filter(j => !j.gpu).length;
    for (const j of [...jobs.values()].filter(x => x.status === 'queued').sort((a, b) => a.createdAt - b.createdAt)) {
      if (j.gpu ? gpuBusy : cpu >= maxCpu) continue;
      if (j.gpu) gpuBusy = true; else cpu++;
      run(j);
    }
    const done = [...jobs.values()].filter(j => j.endedAt).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
    for (const old of done.slice(keep)) jobs.delete(old.id);
  };

  return {
    /** Queue a job. Returns the record, or the problems with its inputs. */
    start(kindId: string, rawInputs: Record<string, unknown>, by?: string): { ok: true; job: JobRecord } | { ok: false; errors: string[] } {
      const kind = jobKindById(kindId);
      if (!kind) return { ok: false, errors: [`There's no job called ${kindId}.`] };
      const v = validateInputs(kind, rawInputs, o.env, o.forgeCharacters?.() ?? []);
      if ('errors' in v) return { ok: false, errors: v.errors };
      const j: JobRecord = { id: randomUUID(), kind: kind.id, title: kind.title, gpu: kind.gpu, inputs: v.inputs, status: 'queued', progress: {}, log: [], outputs: [], createdAt: Date.now(), by };
      jobs.set(j.id, j);
      emit({ type: 'snapshot', job: j });
      pump();
      return { ok: true, job: j };
    },
    cancel(id: string): boolean {
      const j = jobs.get(id);
      if (!j || (j.status !== 'queued' && j.status !== 'running')) return false;
      const p = procs.get(id);
      setStatus(j, 'cancelled', { error: 'Stopped.' });
      if (p?.pid) killTree(p.pid); else p?.kill();
      procs.delete(id);
      pump();
      return true;
    },
    get: (id: string) => jobs.get(id),
    list: () => [...jobs.values()].sort((a, b) => b.createdAt - a.createdAt),
    subscribe(fn: (e: JobEvent) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}

export type JobQueue = ReturnType<typeof createJobQueue>;

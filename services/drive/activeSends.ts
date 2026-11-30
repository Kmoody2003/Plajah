// services/drive/activeSends.ts — sends uploading in this tab right now. Lives outside React so an
// upload keeps going (and keeps reporting) when the Send window is closed and reopened; the
// manager shows each one live with speed, time left and Stop. The browser warns before the tab
// is closed while anything is still sending (an interrupted send can be resumed later).

import { useEffect, useState } from 'react';
import type { SendStats } from './sendEngine';

export type ActiveStatus = 'sending' | 'done' | 'failed' | 'stopped';

export interface ActiveSend {
  key: string;
  /** Known once the server has made the transfer (or from the start when resuming). */
  transferId?: string;
  title: string;
  fileCount: number;
  totalBytes: number;
  pct: number;
  label: string;
  stats: SendStats | null;
  status: ActiveStatus;
  error?: string;
  shareUrl?: string;
  startedAt: number;
  resumed: boolean;
  stop: () => void;
}

export interface SendCallbacks {
  onProgress: (pct: number, label: string) => void;
  onStats: (s: SendStats) => void;
  onTransferId: (id: string) => void;
  signal: AbortSignal;
}

let sends: ActiveSend[] = [];
const subs = new Set<(s: ActiveSend[]) => void>();
let seq = 0;

const emit = () => { const snap = [...sends]; subs.forEach(fn => fn(snap)); };
const patch = (key: string, p: Partial<ActiveSend>) => {
  sends = sends.map(s => (s.key === key ? { ...s, ...p } : s));
  emit();
};

const onBeforeUnload = (e: BeforeUnloadEvent) => {
  if (sends.some(s => s.status === 'sending')) { e.preventDefault(); e.returnValue = ''; }
};
if (typeof window !== 'undefined') window.addEventListener('beforeunload', onBeforeUnload);

/**
 * Run a send in the background and track it. `run` gets progress callbacks and a stop signal and
 * resolves with the finished link. Resolves/rejects like `run`, so callers can still await it.
 */
export function startSend(
  meta: { title: string; fileCount: number; totalBytes: number; transferId?: string; resumed?: boolean },
  run: (cb: SendCallbacks) => Promise<{ transferId: string; shareUrl: string }>,
): { key: string; done: Promise<{ transferId: string; shareUrl: string }>; stop: () => void } {
  const key = `send_${Date.now()}_${++seq}`;
  const ctl = new AbortController();
  sends = [{
    key, transferId: meta.transferId, title: meta.title, fileCount: meta.fileCount, totalBytes: meta.totalBytes,
    pct: 0, label: 'Starting…', stats: null, status: 'sending', startedAt: Date.now(), resumed: Boolean(meta.resumed),
    stop: () => ctl.abort(),
  }, ...sends];
  emit();
  let lastEmit = 0;
  const done = run({
    signal: ctl.signal,
    onProgress: (pct, label) => patch(key, { pct, label }),
    onTransferId: id => patch(key, { transferId: id }),
    onStats: s => {
      // Progress events fire per chunk; 4 updates a second is plenty for the UI.
      const t = Date.now();
      if (t - lastEmit < 250 && s.sentBytes < s.totalBytes) return;
      lastEmit = t;
      patch(key, { stats: s });
    },
  }).then(res => {
    patch(key, { status: 'done', pct: 100, label: 'Link ready', transferId: res.transferId, shareUrl: res.shareUrl });
    return res;
  }, err => {
    patch(key, ctl.signal.aborted ? { status: 'stopped', label: 'Stopped' } : { status: 'failed', error: err?.message || 'Send failed', label: 'Stopped by an error' });
    throw err;
  });
  done.catch(() => { /* handled by the caller or shown in the list */ });
  return { key, done, stop: () => ctl.abort() };
}

/** Forget a finished, failed or stopped row. */
export function dismissSend(key: string) {
  sends = sends.filter(s => s.key !== key || s.status === 'sending');
  emit();
}

export function useActiveSends(): ActiveSend[] {
  const [list, setList] = useState<ActiveSend[]>(sends);
  useEffect(() => {
    subs.add(setList);
    setList([...sends]);
    return () => { subs.delete(setList); };
  }, []);
  return list;
}

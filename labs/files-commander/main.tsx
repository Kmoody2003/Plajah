// Files lab: the real Plajah Files dual-pane commander on a fake Windows bridge.
//   npx vite --config files-lab.vite.config.mjs -> http://127.0.0.1:3244/files-lab.html
// The fake window.chrome.webview answers the same FILES_* / CONNECTOR_* messages the WinUI app does, over an
// in-memory "C:\" disk and an in-memory FTP server, plus an in-memory Plajah Drive. window.__fs exposes them.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../index.css';
import { FileCommander } from '../../components/files/FileCommander';
import { PlajahMediaStage } from '../../components/media/PlajahMediaStage';
import type { DriveApi, DriveItem } from '../../services/drive/client';
import type { ConnectedLocationMeta, StageMediaItem, StorageRoot } from '../../services/files/unifiedVfs';

// ── In-memory trees ──────────────────────────────────────────────────────────────────────────────────
type Node = { dir: true; mtime: number } | { data: number; mtime: number };
const now = Date.now();
const disk = new Map<string, Node>();   // keys like C:\Users\Kenne\Videos\a.mp4
const ftp = new Map<string, Node>();    // keys like /shows/ep1.mpg
const MB = 1024 * 1024;

function put(m: Map<string, Node>, sep: string, path: string, size?: number) {
  const parts = path.split(sep).filter(Boolean);
  let acc = sep === '\\' ? '' : '';
  for (let i = 0; i < parts.length; i++) {
    acc = sep === '\\' ? (i === 0 ? `${parts[0]}\\` : `${acc.replace(/\\$/, '')}\\${parts[i]}`) : `${acc}/${parts[i]}`;
    const last = i === parts.length - 1;
    if (last && size !== undefined) m.set(acc, { data: size, mtime: now - Math.random() * 9e8 });
    else if (!m.has(acc)) m.set(acc, { dir: true, mtime: now - 5e8 });
  }
}
['C:\\Users\\Kenne\\Videos\\Sunday Service 11-23.mp4:1800', 'C:\\Users\\Kenne\\Videos\\Choir rehearsal.mpg:950',
  'C:\\Users\\Kenne\\Videos\\B-roll\\drone 01.mov:420', 'C:\\Users\\Kenne\\Videos\\B-roll\\drone 02.mov:380',
  'C:\\Users\\Kenne\\Pictures\\Flyer.png:3', 'C:\\Users\\Kenne\\Documents\\Run sheet.txt:0.01', 'C:\\Users\\Kenne\\Music\\Anthem.mp3:9',
].forEach(s => { const [p, sz] = s.split(/:(?=[\d.]+$)/); put(disk, '\\', p, Number(sz) * MB); });
['/shows/Episode 101.mpg:2100', '/shows/Episode 102.mxf:2600', '/shows/promo.mp4:120', '/shows/captions/ep101.scc:0.05',
  '/archive/2025/Christmas.ts:3100', '/incoming/README.txt:0.002',
].forEach(s => { const [p, sz] = s.split(/:(?=[\d.]+$)/); put(ftp, '/', p, Number(sz) * MB); });
(window as any).__fs = { disk, ftp };

const parentOf = (p: string, sep: string) => {
  const i = p.replace(/[\\/]$/, '').lastIndexOf(sep);
  if (sep === '\\') return i <= 2 ? p.slice(0, 3) : p.slice(0, i);
  return i <= 0 ? '/' : p.slice(0, i);
};
const childrenOf = (m: Map<string, Node>, dir: string, sep: string) => {
  const base = sep === '\\' ? dir.replace(/\\$/, '') : dir === '/' ? '' : dir.replace(/\/$/, '');
  return [...m.keys()].filter(k => k !== dir && k.startsWith(base + sep) && !k.slice(base.length + 1).includes(sep));
};
const raw = (m: Map<string, Node>, p: string, sep: string) => {
  const n = m.get(p)!;
  const name = p.split(sep).pop()!;
  return { name, fullPath: p, isDirectory: 'dir' in n, size: 'data' in n ? n.data : 0, lastModified: n.mtime, extension: name.includes('.') ? `.${name.split('.').pop()}` : '' };
};
const moveTree = (from: Map<string, Node>, fromPath: string, to: Map<string, Node>, toPath: string, keep: boolean) => {
  for (const k of [...from.keys()]) {
    if (k === fromPath || k.startsWith(fromPath + (from === disk ? '\\' : '/'))) {
      const n = from.get(k)!;
      const rest = k.slice(fromPath.length).replace(/[\\/]/g, to === disk ? '\\' : '/');
      to.set(toPath + rest, { ...n });
      if (!keep) from.delete(k);
    }
  }
};
const uniqueDest = (m: Map<string, Node>, p: string) => {
  if (!m.has(p)) return p;
  const dot = p.lastIndexOf('.');
  const stem = dot > p.lastIndexOf('\\') ? p.slice(0, dot) : p;
  const ext = dot > p.lastIndexOf('\\') ? p.slice(dot) : '';
  let i = 2;
  while (m.has(`${stem} (${i})${ext}`)) i++;
  return `${stem} (${i})${ext}`;
};

// ── Fake WebView2 bridge ─────────────────────────────────────────────────────────────────────────────
const listeners = new Set<(e: MessageEvent) => void>();
const reply = (type: string, requestId: string | undefined, payload: object, delay = 60) =>
  setTimeout(() => {
    const data = JSON.stringify({ type, requestId, ...payload });
    listeners.forEach(l => l(new MessageEvent('message', { data })));
  }, delay);

const log: string[] = [];
(window as any).__bridgeLog = log;

function handle(msg: any) {
  const t: string = msg.type;
  const id = msg.requestId;
  const R = `${t}_RESULT`;
  log.push(`${t} ${msg.op || ''} ${msg.path || msg.remotePath || ''}`.trim());
  switch (t) {
    case 'FILES_GET_ROOTS': return reply(R, id, { success: true, roots: roots });
    case 'FILES_LIST_DIR': {
      if (!disk.has(msg.path)) return reply(R, id, { success: false, path: msg.path, error: 'Folder not found' });
      return reply(R, id, { success: true, path: msg.path, entries: childrenOf(disk, msg.path, '\\').map(p => raw(disk, p, '\\')) });
    }
    case 'FILES_CREATE_FOLDER': { const p = `${msg.parentPath.replace(/\\$/, '')}\\${msg.name}`; disk.set(p, { dir: true, mtime: Date.now() }); return reply(R, id, { success: true, path: p }); }
    case 'FILES_RENAME': { const to = `${parentOf(msg.path, '\\')}\\${msg.newName}`; moveTree(disk, msg.path, disk, to, false); return reply(R, id, { success: true, newPath: to }); }
    case 'FILES_COPY': case 'FILES_MOVE': {
      for (const p of msg.paths) {
        const dest = uniqueDest(disk, `${msg.targetDir.replace(/\\$/, '')}\\${p.split('\\').pop()}`);
        moveTree(disk, p, disk, dest, t === 'FILES_COPY');
      }
      return reply(R, id, { success: true }, 300);
    }
    case 'FILES_DELETE_BATCH': { for (const p of msg.paths) for (const k of [...disk.keys()]) if (k === p || k.startsWith(`${p}\\`)) disk.delete(k); return reply(R, id, { success: true }); }
    case 'FILES_TEMP_DIR': { const p = `C:\\Temp\\PlajahTransfer\\${Math.random().toString(36).slice(2, 8)}`; put(disk, '\\', p); return reply(R, id, { success: true, path: p }); }
    case 'FILES_DOWNLOAD_TO_LOCAL': { put(disk, '\\', msg.targetPath, 5 * MB); return reply(R, id, { success: true, path: msg.targetPath }, 400); }
    case 'CONNECTOR_GET_SECRET': return reply(R, id, { success: true, secret: 'lab' });
    case 'CONNECTOR_STREAM_REGISTER': return reply(R, id, { success: true, token: 'labtoken', smbRoot: null });
    case 'FILES_RESOLVE_DROP': return reply('FILES_RESOLVE_DROP_RESULT', id, { success: true, paths: [] });
    case 'CONNECTOR_OP': {
      const p: string = msg.remotePath || '/';
      switch (msg.op) {
        case 'list':
          if (!ftp.has(p) && p !== '/') return reply(R, id, { success: false, error: '550 No such directory' });
          return reply(R, id, { success: true, entries: childrenOf(ftp, p, '/').map(k => raw(ftp, k, '/')) }, 250);
        case 'mkdir': ftp.set(p, { dir: true, mtime: Date.now() }); return reply(R, id, { success: true });
        case 'rename': { const to = msg.newName.startsWith('/') ? msg.newName : `${parentOf(p, '/')}/${msg.newName}`.replace('//', '/'); moveTree(ftp, p, ftp, to, false); return reply(R, id, { success: true }); }
        case 'delete': {
          if ('dir' in (ftp.get(p) || {}) && childrenOf(ftp, p, '/').length) return reply(R, id, { success: false, error: '550 Directory not empty' });
          ftp.delete(p); return reply(R, id, { success: true });
        }
        case 'download_to_local': { const n = ftp.get(p) as any; disk.set(msg.localPath, { data: n?.data || 0, mtime: Date.now() }); return reply(R, id, { success: true, localPath: msg.localPath }, 500); }
        case 'upload_from_local': { const n = disk.get(msg.localPath) as any; ftp.set(p, { data: n?.data || 0, mtime: Date.now() }); return reply(R, id, { success: true }, 500); }
      }
      return reply(R, id, { success: false, error: 'unsupported' });
    }
  }
}

(window as any).__PLAJAH_WINUI__ = true;
(window as any).chrome = {
  webview: {
    addEventListener: (_: string, l: any) => listeners.add(l),
    removeEventListener: (_: string, l: any) => listeners.delete(l),
    postMessage: (m: any) => handle(typeof m === 'string' ? JSON.parse(m) : m),
    postMessageWithAdditionalObjects: (m: any) => handle(typeof m === 'string' ? JSON.parse(m) : m),
  },
};

// ── Fake Drive ───────────────────────────────────────────────────────────────────────────────────────
const drive: DriveItem[] = [];
let did = 0;
const dItem = (kind: 'file' | 'folder', name: string, parentId: string | null, size = 0, owner = 'me'): DriveItem => {
  const it: DriveItem & { owner?: string } = { owner, id: `d${++did}`, kind, name, parentId, departmentId: null, size, mime: null, createdAt: now, updatedAt: now, trashedAt: null, purgeAt: null, uploadedBy: 'me', scan: null };
  drive.push(it);
  return it;
};
const f = dItem('folder', 'Deliverables', null);
dItem('file', 'Final cut v3.mp4', f.id, 840 * MB);
dItem('file', 'Logo pack.zip', null, 14 * MB);
(window as any).__drive = drive;
const driveApi: DriveApi = {
  usage: async () => ({ allowance: 1e12, liveBytes: 0, trashBytes: 0, reservedBytes: 0, state: 'ok' }),
  list: async (o, parent) => ({ items: drive.filter(d => d.parentId === parent && !d.trashedAt && (d as any).owner === (o || 'me')), path: [] }),
  createFolder: async (o, name, parentId) => dItem('folder', name, parentId, 0, o || 'me'),
  update: async (_o, idv, patch) => { const it = drive.find(d => d.id === idv)!; Object.assign(it, patch); return it; },
  trash: async (_o, idv) => { const it = drive.find(d => d.id === idv)!; it.trashedAt = Date.now(); return { count: 1, bytes: it.size }; },
  restore: async () => ({ count: 0, bytes: 0 }),
  deleteForever: async () => ({ count: 0, bytes: 0 }),
  downloadUrl: async () => 'data:text/plain,lab',
  upload: async (sc, file, parentId, onProgress) => {
    for (let i = 1; i <= 5; i++) { await new Promise(r => setTimeout(r, 120)); onProgress((file.size * i) / 5); }
    return dItem('file', file.name, parentId, file.size, sc.kind === 'o' ? sc.orgId : 'me');
  },
};

const roots: StorageRoot[] = [
  { id: 'win:c', label: 'Local Disk (C:)', kind: 'local', path: 'C:\\', writable: true, totalBytes: 1e12, freeBytes: 4e11 },
  { id: 'win:videos', label: 'Videos', kind: 'local', path: 'C:\\Users\\Kenne\\Videos', writable: true },
];
const connectors: ConnectedLocationMeta[] = [
  { id: 'ftp1', name: 'Studio FTP', protocol: 'ftpes', host: 'ftp.example.test', port: 21, user: 'studio', remoteDir: '/', source: 'manual', hasSecret: true },
];

function App() {
  const [toast, setToast] = useState('');
  const [preview, setPreview] = useState<{ item: StageMediaItem; list: StageMediaItem[] } | null>(null);
  return (
    <div className="h-screen flex bg-[#07080d] text-white">
      <div className="flex-1 min-w-0 flex flex-col">
        <FileCommander
          localRoots={roots}
          connectors={connectors}
          orgs={[{ id: 'org1', name: 'Grace Church' }]}
          driveApi={driveApi}
          signedIn
          initialLeft={{ kind: 'local', root: roots[1], path: roots[1].path }}
          flash={m => { setToast(m); setTimeout(() => setToast(t => (t === m ? '' : t)), 3500); }}
          onPreview={(item, list) => setPreview({ item, list })}
        />
      </div>
      {preview && (
        <aside className="w-80 shrink-0">
          <PlajahMediaStage activeItem={preview.item} playlist={preview.list} mode="embedded" onSelectItem={it => setPreview(p => (p ? { ...p, item: it } : p))} onClose={() => setPreview(null)} />
        </aside>
      )}
      {toast && <div id="lab-toast" className="fixed bottom-4 right-4 px-4 py-2 rounded-xl bg-black/90 border border-amber-400/40 text-xs">{toast}</div>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

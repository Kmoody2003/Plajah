// components/files/TransferFilePreview.tsx — look at a sent file in place: images, video and audio
// (with player controls), PDFs (rendered page by page with pdf.js, so phones work too), Word
// (.docx, our own dependency-free reader), spreadsheets and CSV (SheetJS), and text / code.
// Everything else gets a clear "download to open". Heavy readers load only when needed.
//
// `getUrl` returns a short-lived inline link (B2, CORS allows plajah.com reads with ranges).

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Download, ChevronLeft, ChevronRight, FileText, Loader2, AlertTriangle } from 'lucide-react';
import { formatBytes } from '../../services/drive/client';
import { pdfAssetOptions } from '../../services/pdfjsAssets';

export type PreviewKind = 'image' | 'video' | 'audio' | 'pdf' | 'docx' | 'sheet' | 'text' | 'none';

const ext = (name: string) => (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '');
const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'log', 'json', 'xml', 'yml', 'yaml', 'srt', 'vtt', 'ini', 'cfg', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'py', 'cs', 'java', 'c', 'cpp', 'h', 'sh', 'ps1', 'sql', 'fountain', 'rtf']);
const SHEET_EXT = new Set(['xlsx', 'xls', 'xlsm', 'ods', 'csv', 'tsv']);
const IMAGE_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'svg', 'heic']);
const VIDEO_EXT = new Set(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'ogv']);
const AUDIO_EXT = new Set(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus']);

/** Size caps for readers that pull the whole file into the page. */
const DOC_MAX = 25 * 1024 * 1024;
const TEXT_BYTES = 256 * 1024;

export function previewKind(name: string, mime = ''): PreviewKind {
  const e = ext(name);
  const m = mime.toLowerCase();
  if (m.startsWith('image/') || IMAGE_EXT.has(e)) return 'image';
  if (m.startsWith('video/') || VIDEO_EXT.has(e)) return 'video';
  if (m.startsWith('audio/') || AUDIO_EXT.has(e)) return 'audio';
  if (m === 'application/pdf' || e === 'pdf') return 'pdf';
  if (e === 'docx') return 'docx';
  if (SHEET_EXT.has(e) || m.includes('spreadsheet') || m === 'text/csv') return 'sheet';
  if (m.startsWith('text/') || TEXT_EXT.has(e) || m === 'application/json') return 'text';
  return 'none';
}

export const canPreview = (name: string, mime = '') => previewKind(name, mime) !== 'none';

export interface PreviewFile { fileId: string; name: string; size: number; mime: string }

const Msg: React.FC<{ icon?: React.ReactNode; children: React.ReactNode }> = ({ icon, children }) => (
  <div className="h-full min-h-[240px] flex flex-col items-center justify-center gap-2 text-center text-sm text-white/65 p-6">
    {icon}
    <div className="max-w-sm">{children}</div>
  </div>
);

const Spinner = () => <Msg icon={<Loader2 className="animate-spin text-amber-400" size={26} />}>Opening…</Msg>;

/** pdf.js renders each page to a canvas at the box width (phones don't show PDFs in iframes). */
const PdfView: React.FC<{ url: string }> = ({ url }) => {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ pages: number; shown: number; err?: string }>({ pages: 0, shown: 0 });
  const docRef = useRef<any>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const pdfjs: any = await import('pdfjs-dist');
        try { pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString(); } catch { /* set already */ }
        const doc = await pdfjs.getDocument({ ...pdfAssetOptions(), url, rangeChunkSize: 1 << 20 }).promise;
        if (!alive) return;
        docRef.current = doc;
        setState({ pages: doc.numPages, shown: Math.min(doc.numPages, 5) });
      } catch (e: any) {
        if (alive) setState({ pages: 0, shown: 0, err: e?.message || 'Could not open this PDF.' });
      }
    })();
    return () => { alive = false; docRef.current?.destroy?.(); };
  }, [url]);

  useEffect(() => {
    const doc = docRef.current;
    const el = box.current;
    if (!doc || !el) return;
    let alive = true;
    (async () => {
      const width = Math.max(240, el.clientWidth - 16);
      for (let n = 1; n <= state.shown && alive; n++) {
        if (el.querySelector(`canvas[data-page="${n}"]`)) continue;
        const page = await doc.getPage(n);
        const vp1 = page.getViewport({ scale: 1 });
        const scale = width / vp1.width;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const vp = page.getViewport({ scale: scale * dpr });
        const c = document.createElement('canvas');
        c.dataset.page = String(n);
        c.width = vp.width; c.height = vp.height;
        c.style.width = `${vp.width / dpr}px`; c.style.height = `${vp.height / dpr}px`;
        c.className = 'block mx-auto mb-2 rounded bg-white shadow';
        el.appendChild(c);
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
    })();
    return () => { alive = false; };
  }, [state.shown, state.pages]);

  if (state.err) return <Msg icon={<AlertTriangle className="text-amber-400" />}>{state.err}</Msg>;
  return (
    <div className="h-full overflow-y-auto p-2">
      {!state.pages && <Spinner />}
      <div ref={box} />
      {state.shown < state.pages && (
        <button onClick={() => setState(s => ({ ...s, shown: Math.min(s.pages, s.shown + 10) }))}
          className="mx-auto block my-3 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs cursor-pointer">
          Show more pages ({state.shown} of {state.pages})
        </button>
      )}
    </div>
  );
};

/** Pulls the file once (capped) for readers that need the bytes. */
function useBytes(url: string, size: number, enabled: boolean) {
  const [st, setSt] = useState<{ buf?: ArrayBuffer; err?: string }>({});
  useEffect(() => {
    if (!enabled) return;
    if (size > DOC_MAX) { setSt({ err: `This file is ${formatBytes(size)}; previews open files up to ${formatBytes(DOC_MAX)}. Download it to open.` }); return; }
    let alive = true;
    fetch(url).then(r => { if (!r.ok) throw new Error(`Couldn’t load the file (${r.status}).`); return r.arrayBuffer(); })
      .then(buf => { if (alive) setSt({ buf }); })
      .catch(e => { if (alive) setSt({ err: e?.message || 'Couldn’t load the file.' }); });
    return () => { alive = false; };
  }, [url, size, enabled]);
  return st;
}

const DocxView: React.FC<{ url: string; file: PreviewFile }> = ({ url, file }) => {
  const { buf, err } = useBytes(url, file.size, true);
  const [html, setHtml] = useState<string | null>(null);
  const [e2, setE2] = useState<string | null>(null);
  useEffect(() => {
    if (!buf) return;
    let alive = true;
    import('../../services/documentImport').then(async m => {
      const doc = await m.extractDocument(new File([buf], file.name));
      // The reader builds this HTML itself (<p>/<h1..3>, <strong>/<em>) from the document's XML,
      // escaping every text run, so no outside markup reaches the page.
      const out = doc.paragraphs.map(p => p.html || '<p>&nbsp;</p>').join('');
      if (alive) setHtml(out);
    }).catch(x => { if (alive) setE2(x?.message || 'Couldn’t read this document.'); });
    return () => { alive = false; };
  }, [buf, file.name]);
  if (err || e2) return <Msg icon={<AlertTriangle className="text-amber-400" />}>{err || e2}</Msg>;
  if (html === null) return <Spinner />;
  return (
    <div className="h-full overflow-y-auto bg-white text-neutral-900 rounded-xl p-6 sm:p-10 text-[15px] leading-relaxed [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mt-5 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mt-4 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:mt-3 [&_p]:my-2"
      dangerouslySetInnerHTML={{ __html: html }} />
  );
};

const SheetView: React.FC<{ url: string; file: PreviewFile }> = ({ url, file }) => {
  const { buf, err } = useBytes(url, file.size, true);
  const [data, setData] = useState<{ sheets: string[]; active: number; rows: string[][] } | null>(null);
  const [e2, setE2] = useState<string | null>(null);
  const wbRef = useRef<any>(null);
  const xlsxRef = useRef<any>(null);
  const load = (i: number) => {
    const XLSX = xlsxRef.current, wb = wbRef.current;
    const ws = wb.Sheets[wb.SheetNames[i]];
    const rows = (XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, blankrows: false }) as any[][])
      .slice(0, 300).map(r => r.slice(0, 40).map(c => (c === null || c === undefined ? '' : String(c))));
    setData({ sheets: wb.SheetNames, active: i, rows });
  };
  useEffect(() => {
    if (!buf) return;
    let alive = true;
    import('xlsx').then(XLSX => {
      if (!alive) return;
      xlsxRef.current = XLSX;
      wbRef.current = XLSX.read(new Uint8Array(buf), { type: 'array', dense: true });
      load(0);
    }).catch(x => { if (alive) setE2(x?.message || 'Couldn’t read this spreadsheet.'); });
    return () => { alive = false; };
  }, [buf]);
  if (err || e2) return <Msg icon={<AlertTriangle className="text-amber-400" />}>{err || e2}</Msg>;
  if (!data) return <Spinner />;
  return (
    <div className="h-full flex flex-col gap-2">
      {data.sheets.length > 1 && (
        <div className="flex gap-1 overflow-x-auto shrink-0">
          {data.sheets.map((s, i) => (
            <button key={s + i} onClick={() => load(i)}
              className={`px-2.5 py-1 rounded-lg text-[11px] whitespace-nowrap cursor-pointer ${i === data.active ? 'bg-amber-500 text-black font-semibold' : 'bg-white/10 text-white/70'}`}>{s}</button>
          ))}
        </div>
      )}
      <div className="flex-1 overflow-auto rounded-xl border border-white/10 bg-black/30">
        <table className="text-[12px] border-collapse">
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i} className={i === 0 ? 'bg-white/10 font-semibold' : 'odd:bg-white/[0.03]'}>
                <td className="px-2 py-1 text-white/35 text-right border-r border-white/10 sticky left-0 bg-[#10121b]">{i + 1}</td>
                {r.map((c, j) => <td key={j} className="px-2 py-1 border-r border-white/5 whitespace-nowrap max-w-[320px] truncate">{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="text-[10px] text-white/40 shrink-0">Showing up to 300 rows × 40 columns.</div>
    </div>
  );
};

const TextView: React.FC<{ url: string; size: number }> = ({ url, size }) => {
  const [text, setText] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    fetch(url, { headers: size > TEXT_BYTES ? { Range: `bytes=0-${TEXT_BYTES - 1}` } : {} })
      .then(r => { if (!r.ok && r.status !== 206) throw new Error(`Couldn’t load the file (${r.status}).`); return r.text(); })
      .then(t => { if (alive) setText(t); })
      .catch(e => { if (alive) setErr(e?.message || 'Couldn’t load the file.'); });
    return () => { alive = false; };
  }, [url, size]);
  if (err) return <Msg icon={<AlertTriangle className="text-amber-400" />}>{err}</Msg>;
  if (text === null) return <Spinner />;
  return (
    <div className="h-full overflow-auto rounded-xl bg-black/40 border border-white/10">
      <pre className="p-4 text-[12px] leading-relaxed whitespace-pre-wrap break-words font-mono text-white/85">{text}</pre>
      {size > TEXT_BYTES && <div className="px-4 pb-3 text-[10px] text-white/40">Showing the first {formatBytes(TEXT_BYTES)} of {formatBytes(size)}.</div>}
    </div>
  );
};

/** The viewer body for one file once its link is known. */
export const FilePreviewBody: React.FC<{ file: PreviewFile; url: string }> = ({ file, url }) => {
  const kind = previewKind(file.name, file.mime);
  const [mediaErr, setMediaErr] = useState(false);
  useEffect(() => setMediaErr(false), [url]);
  const cantPlay = <Msg icon={<AlertTriangle className="text-amber-400" />}>This browser can’t play this format. Download it to play it in an app (VLC plays nearly everything).</Msg>;
  switch (kind) {
    case 'image':
      return <div className="h-full flex items-center justify-center"><img src={url} alt={file.name} className="max-w-full max-h-full object-contain rounded-lg" /></div>;
    case 'video':
      return mediaErr ? cantPlay : (
        <div className="h-full flex items-center justify-center bg-black rounded-xl overflow-hidden">
          <video key={url} src={url} controls playsInline preload="metadata" className="max-w-full max-h-full" onError={() => setMediaErr(true)} />
        </div>
      );
    case 'audio':
      return mediaErr ? cantPlay : (
        <Msg icon={<div className="w-20 h-20 rounded-3xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-3xl">♪</div>}>
          <div className="font-semibold text-white mb-3 break-all">{file.name}</div>
          <audio key={url} src={url} controls preload="metadata" className="w-[min(420px,80vw)]" onError={() => setMediaErr(true)} />
        </Msg>
      );
    case 'pdf': return <PdfView url={url} />;
    case 'docx': return <DocxView url={url} file={file} />;
    case 'sheet': return <SheetView url={url} file={file} />;
    case 'text': return <TextView url={url} size={file.size} />;
    default:
      return <Msg icon={<FileText className="text-white/40" size={30} />}>No preview for this kind of file yet{ext(file.name) ? ` (.${ext(file.name)})` : ''}. Download it to open.</Msg>;
  }
};

/**
 * Full-screen viewer with previous / next across the send's files.
 * `getUrl(file)` fetches a fresh inline link; `onDownload(file)` starts a download.
 */
export const TransferPreviewModal: React.FC<{
  files: PreviewFile[];
  startId: string;
  getUrl: (f: PreviewFile) => Promise<string>;
  onDownload?: (f: PreviewFile) => void;
  onClose: () => void;
  note?: string;
}> = ({ files, startId, getUrl, onDownload, onClose, note }) => {
  const [idx, setIdx] = useState(() => Math.max(0, files.findIndex(f => f.fileId === startId)));
  const file = files[idx];
  const [url, setUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const cache = useMemo(() => new Map<string, string>(), []);

  useEffect(() => {
    if (!file) return;
    let alive = true;
    setErr(null);
    const hit = cache.get(file.fileId);
    if (hit) { setUrl(hit); return; }
    setUrl(null);
    if (!canPreview(file.name, file.mime)) { setUrl(''); return; }
    getUrl(file).then(u => { cache.set(file.fileId, u); if (alive) setUrl(u); })
      .catch(e => { if (alive) setErr(e?.message || 'Couldn’t open this file.'); });
    return () => { alive = false; };
  }, [file?.fileId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIdx(i => Math.min(files.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIdx(i => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [files.length, onClose]);

  if (!file) return null;
  return (
    <div className="fixed inset-0 z-[160] bg-black/90 backdrop-blur-sm flex flex-col text-white" role="dialog" aria-label={`Preview ${file.name}`}>
      <div className="flex items-center gap-2 px-3 sm:px-5 py-3 border-b border-white/10">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold truncate">{file.name}</div>
          <div className="text-[11px] text-white/50">{formatBytes(file.size)}{files.length > 1 ? ` · ${idx + 1} of ${files.length}` : ''}{note ? ` · ${note}` : ''}</div>
        </div>
        {onDownload && (
          <button onClick={() => onDownload(file)} className="px-3 py-1.5 rounded-xl bg-amber-500 text-black text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-amber-400">
            <Download size={14} /> Download
          </button>
        )}
        <button onClick={onClose} aria-label="Close preview" className="p-2 rounded-lg hover:bg-white/10 cursor-pointer"><X size={18} /></button>
      </div>
      <div className="flex-1 min-h-0 relative p-3 sm:p-6">
        {err ? <Msg icon={<AlertTriangle className="text-amber-400" />}>{err}</Msg>
          : url === null ? <Spinner />
          : <FilePreviewBody file={file} url={url} />}
        {files.length > 1 && (
          <>
            <button aria-label="Previous file" disabled={idx === 0} onClick={() => setIdx(i => i - 1)}
              className="absolute left-1 sm:left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-20 cursor-pointer"><ChevronLeft /></button>
            <button aria-label="Next file" disabled={idx === files.length - 1} onClick={() => setIdx(i => i + 1)}
              className="absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black/80 disabled:opacity-20 cursor-pointer"><ChevronRight /></button>
          </>
        )}
      </div>
    </div>
  );
};

export default TransferPreviewModal;

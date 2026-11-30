// Small pieces the Drive views share: icons by type, dates, status chips, thumbnails.
import React, { useEffect, useRef, useState } from 'react';
import {
  File as FileIcon, FileArchive, FileAudio, FileImage, FileText, FileVideo, Folder,
} from 'lucide-react';
import { ASSET_STATUS_LABEL, type AssetStatus, type DriveItem } from '../../services/drive/client';

export const DAY = 86_400_000;

export function iconFor(it: Pick<DriveItem, 'kind' | 'mime'>) {
  if (it.kind === 'folder') return Folder;
  const m = it.mime ?? '';
  if (m.startsWith('image/')) return FileImage;
  if (m.startsWith('video/')) return FileVideo;
  if (m.startsWith('audio/')) return FileAudio;
  if (m.includes('zip') || m.includes('compressed') || m.includes('tar')) return FileArchive;
  if (m.startsWith('text/') || m.includes('pdf') || m.includes('document') || m.includes('sheet') || m.includes('presentation')) return FileText;
  return FileIcon;
}

export function typeLabel(it: Pick<DriveItem, 'kind' | 'mime' | 'name'>): string {
  if (it.kind === 'folder') return 'Folder';
  const ext = it.name.match(/\.([a-z0-9]{1,8})$/i)?.[1]?.toUpperCase();
  const m = it.mime ?? '';
  const kind = m.startsWith('image/') ? 'Image' : m.startsWith('video/') ? 'Video' : m.startsWith('audio/') ? 'Audio'
    : m.includes('pdf') ? 'PDF' : m.includes('zip') ? 'Archive' : m.includes('sheet') ? 'Spreadsheet' : m.includes('presentation') ? 'Presentation'
    : m.includes('document') || m.includes('msword') ? 'Document' : m.startsWith('text/') ? 'Text' : 'File';
  return ext && kind !== ext ? `${kind} · ${ext}` : kind;
}

export function when(t: number) {
  if (!t) return '';
  const d = new Date(t), now = Date.now();
  if (now - t < DAY && d.getDate() === new Date(now).getDate()) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}) });
}

export const fullDate = (t: number) => (t ? new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export function StatusChip({ status }: { status?: AssetStatus | null }) {
  if (!status) return null;
  return <span className={`pd-status is-${status.toLowerCase()}`}>{ASSET_STATUS_LABEL[status]}</span>;
}

export const isImage = (it: Pick<DriveItem, 'kind' | 'mime' | 'size'>) => it.kind === 'file' && (it.mime ?? '').startsWith('image/') && it.size <= 25 * 1024 ** 2;

/** Signed preview links last 10 minutes; reuse them for 8. */
const thumbCache = new Map<string, { url: string; at: number }>();

/** An image file's own picture, loaded only once it scrolls into view. */
export function Thumb({ item, getUrl, className, fallback }: {
  item: DriveItem; getUrl?: (it: DriveItem) => Promise<string>; className?: string; fallback: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(() => {
    const c = thumbCache.get(item.id);
    return c && Date.now() - c.at < 8 * 60_000 ? c.url : null;
  });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (url || failed || !getUrl || !isImage(item) || !ref.current) return;
    let live = true;
    const io = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      io.disconnect();
      getUrl(item).then(u => { if (!live) return; thumbCache.set(item.id, { url: u, at: Date.now() }); setUrl(u); }).catch(() => live && setFailed(true));
    }, { rootMargin: '200px' });
    io.observe(ref.current);
    return () => { live = false; io.disconnect(); };
  }, [item, getUrl, url, failed]);
  return (
    <div ref={ref} className={className}>
      {url && !failed ? <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} /> : fallback}
    </div>
  );
}

export function useOutsideClose(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);
}

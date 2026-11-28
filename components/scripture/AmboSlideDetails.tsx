// AmboSlideDetails — the right-click "Details" panel for a deck slide. The card's name is the
// operator's label; the file it was made from (name + full path) lives here, so renaming a
// slide never loses its source. Also: colour label, Show in File Explorer, Open in Plajah Files.

import React, { useEffect, useState } from 'react';
import { X, FolderOpen, HardDrive, Copy, Check } from 'lucide-react';
import type { Slide } from '../../services/ambo/showModel';
import { isWindowsApp, showInExplorer } from '../../services/windowsBridgeService';

/** Colour labels for categorising cards (none = no label). */
export const SLIDE_COLORS: Array<{ name: string; hex: string }> = [
  { name: 'Red', hex: '#EF4444' },
  { name: 'Orange', hex: '#F97316' },
  { name: 'Yellow', hex: '#EAB308' },
  { name: 'Green', hex: '#22C55E' },
  { name: 'Teal', hex: '#14B8A6' },
  { name: 'Blue', hex: '#3B82F6' },
  { name: 'Purple', hex: '#A855F7' },
  { name: 'Pink', hex: '#EC4899' },
  { name: 'Gray', hex: '#9CA3AF' },
];

export interface SlideSourceFile {
  fileName?: string;
  filePath?: string;
  url?: string;
}

const MEDIA_KINDS = new Set(['VIDEO', 'IMAGE', 'AUDIO', 'LOTTIE']);

/** The file a slide came from: saved on the slide, else recovered from its media layer's URL. */
export function slideSourceFile(s: Slide): SlideSourceFile {
  const media = s.layers.find(l => MEDIA_KINDS.has(l.content.kind) && (l.content as { src?: string }).src)?.content as { src?: string } | undefined;
  const url = media?.src;
  let filePath = s.filePath;
  let fileName = s.fileName;
  if (url) {
    try {
      const u = new URL(url);
      if (!filePath && u.hostname === 'localmedia.plajah') filePath = u.searchParams.get('path') || undefined;
      if (!fileName && !url.startsWith('blob:') && !url.startsWith('data:')) fileName = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '') || undefined;
    } catch { /* not a URL */ }
  }
  if (!fileName && filePath) fileName = filePath.split(/[\\/]/).pop();
  return { fileName, filePath, url };
}

/** Ask the app to open Plajah Files at this file's folder. */
export function openInPlajahFiles(filePath: string): void {
  const folderPath = filePath.replace(/[\\/][^\\/]*$/, '');
  try { sessionStorage.setItem('plajah:pending-files-target', JSON.stringify({ folderPath, fullPath: filePath })); } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent('plajah:openFiles', { detail: { folderPath, fullPath: filePath } }));
}

export function revealSlideFile(filePath: string): void {
  if (isWindowsApp()) void showInExplorer(filePath);
}

const kindLabel = (s: Slide): string => {
  const kinds = new Set(s.layers.map(l => l.content.kind));
  if (kinds.has('SCRIPTURE')) return 'Scripture';
  if (kinds.has('VIDEO')) return 'Video';
  if (kinds.has('IMAGE')) return 'Image';
  if (kinds.has('AUDIO')) return 'Audio';
  if (kinds.has('LYRICS')) return 'Lyrics';
  if (kinds.has('TELA_TEMPLATE')) return 'Template';
  if (kinds.has('TEXT')) return 'Text';
  return s.layers.length ? 'Slide' : 'Empty slide';
};

interface Props {
  slide: Slide;
  index: number;
  onClose: () => void;
  onRename: (label: string) => void;
  onColor: (hex: string | undefined) => void;
}

export const AmboSlideDetails: React.FC<Props> = ({ slide, index, onClose, onRename, onColor }) => {
  const src = slideSourceFile(slide);
  const [name, setName] = useState(slide.label || '');
  const [copied, setCopied] = useState(false);
  useEffect(() => setName(slide.label || ''), [slide.id, slide.label]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);

  const commit = () => { const v = name.trim(); if (v !== (slide.label || '')) onRename(v); };
  const row = (label: string, value: React.ReactNode) => (
    <div className="grid grid-cols-[92px_1fr] gap-2 py-1.5 border-b border-white/[0.06] text-[11.5px]">
      <span className="text-white/45">{label}</span>
      <span className="text-white/85 break-all">{value}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[130] flex justify-end" onMouseDown={onClose}>
      <aside className="w-[360px] max-w-[92vw] h-full flex flex-col border-l border-white/10 backdrop-blur-xl" style={{ background: 'rgba(10,7,17,0.94)' }} onMouseDown={e => e.stopPropagation()}>
        <header className="flex items-center gap-2 px-4 py-3 border-b border-white/10">
          <span className="w-3 h-3 rounded-full border border-white/25" style={{ background: slide.color || 'transparent' }} />
          <span className="font-semibold tracking-tight">Slide {index + 1} details</span>
          <div className="flex-1" />
          <button onClick={onClose} className="w-8 h-8 grid place-items-center rounded-lg text-white/60 hover:text-white hover:bg-white/5" aria-label="Close"><X size={16} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          <label className="block text-[10px] uppercase tracking-[0.12em] text-white/40 mb-1">Name</label>
          <input value={name} onChange={e => setName(e.target.value)} onBlur={commit}
            onKeyDown={e => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).blur(); } }}
            placeholder={src.fileName?.replace(/\.[^/.]+$/, '') || `Slide ${index + 1}`}
            className="w-full h-9 px-2.5 rounded-lg bg-white/[0.05] border border-white/10 text-[13px] text-white outline-none focus:border-[#7CC8FF]/60" />

          <label className="block text-[10px] uppercase tracking-[0.12em] text-white/40 mt-4 mb-1.5">Colour label</label>
          <div className="flex flex-wrap gap-1.5">
            <button onClick={() => onColor(undefined)} title="No colour"
              className="w-6 h-6 rounded-full border border-white/25 grid place-items-center text-white/50 text-[11px]"
              style={{ outline: !slide.color ? '2px solid #fff' : undefined, outlineOffset: 2 }}>∅</button>
            {SLIDE_COLORS.map(c => (
              <button key={c.hex} onClick={() => onColor(c.hex)} title={c.name} aria-label={c.name}
                className="w-6 h-6 rounded-full border border-black/30"
                style={{ background: c.hex, outline: slide.color === c.hex ? '2px solid #fff' : undefined, outlineOffset: 2 }} />
            ))}
          </div>

          <div className="mt-5">
            {row('File name', src.fileName || <span className="text-white/35">— (not made from a file)</span>)}
            {row('Location', src.filePath || <span className="text-white/35">{src.url?.startsWith('blob:') ? 'Dropped from the browser (no path)' : '—'}</span>)}
            {row('Type', kindLabel(slide))}
            {slide.group && row('Group', slide.group)}
            {row('Layers', slide.layers.length ? slide.layers.map(l => `${l.slot}: ${l.content.kind.toLowerCase()}`).join(', ') : 'none')}
            {row('Advance', slide.advanceAfterSec ? `${slide.advanceAfterSec}s` : 'manual')}
            {src.url && !src.filePath && row('Source', <span className="font-mono text-[10px]">{src.url.length > 140 ? `${src.url.slice(0, 140)}…` : src.url}</span>)}
          </div>
        </div>

        <footer className="px-4 py-3 border-t border-white/10 flex flex-col gap-2">
          {src.filePath && isWindowsApp() && (
            <button onClick={() => revealSlideFile(src.filePath!)} className="h-9 rounded-lg text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 border border-white/10 bg-white/[0.04] text-white/85 hover:bg-white/[0.08]">
              <FolderOpen size={14} /> Show in File Explorer
            </button>
          )}
          {src.filePath && (
            <button onClick={() => { openInPlajahFiles(src.filePath!); onClose(); }} className="h-9 rounded-lg text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 border border-white/10 bg-white/[0.04] text-white/85 hover:bg-white/[0.08]">
              <HardDrive size={14} /> Open in Plajah Files
            </button>
          )}
          {src.filePath && (
            <button onClick={() => { void navigator.clipboard?.writeText(src.filePath!).then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1200); }); }}
              className="h-8 rounded-lg text-[11.5px] inline-flex items-center justify-center gap-2 text-white/60 hover:text-white">
              {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copied' : 'Copy path'}
            </button>
          )}
        </footer>
      </aside>
    </div>
  );
};

export default AmboSlideDetails;

// The open source, scrolled to the cited passage with it highlighted.
import React, { useEffect, useRef } from 'react';
import type { SourceDoc } from '../../services/grounding/types';

export interface OpenPassage { sourceId: string; start: number; end: number }

export default function PassageViewer({ doc, passage, onClose }: { doc?: SourceDoc; passage: OpenPassage; onClose: () => void }) {
  const mark = useRef<HTMLElement>(null);
  useEffect(() => { mark.current?.scrollIntoView({ block: 'center' }); }, [passage, doc]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const page = doc?.pages?.find(p => passage.start >= p.start && passage.start < p.end)?.page;
  return (
    <aside aria-label="Source passage" className="flex h-full min-h-0 flex-col">
      <header className="flex items-start gap-3 border-b border-white/10 p-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-[family-name:Outfit] text-base font-bold text-white">{doc?.source.title ?? 'Source removed'}</h2>
          {doc && (
            <p className="text-xs text-white/45">
              {page ? `Page ${page} · ` : ''}Added {new Date(doc.source.fetchedAt).toLocaleDateString()}
              {doc.source.url ? <> · <a className="underline" href={doc.source.url} target="_blank" rel="noreferrer">original</a></> : null}
            </p>
          )}
        </div>
        <button type="button" onClick={onClose} className="rounded-full border border-white/10 px-3 py-1 text-xs text-white/70 hover:bg-white/10">Close</button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap p-4 text-sm leading-relaxed text-white/65">
        {doc ? (
          <>
            {doc.text.slice(0, passage.start)}
            <mark ref={mark} data-testid="cited-passage" className="rounded bg-[color:var(--pj-magenta)]/35 px-0.5 text-white ring-1 ring-[color:var(--pj-magenta)]">
              {doc.text.slice(passage.start, passage.end)}
            </mark>
            {doc.text.slice(passage.end)}
          </>
        ) : 'This source is no longer in the pack.'}
      </div>
    </aside>
  );
}

// Chat with sources: pack on the left, questions in the middle, the cited passage on the right.
// Narrow screens show one at a time.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Viewer } from '../../services/grounding/types';
import CitedAnswer from './CitedAnswer';
import PassageViewer, { type OpenPassage } from './PassageViewer';
import SourcePackPanel from './SourcePackPanel';
import { useGroundedChat, type UseGroundedChatOptions } from './useGroundedChat';

export type SourceChatProps = UseGroundedChatOptions & { viewer: Viewer };

export default function SourceChat(props: SourceChatProps) {
  const chat = useGroundedChat(props);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState<OpenPassage | null>(null);
  const [showSources, setShowSources] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const titleOf = (id: string) => chat.docs.find(d => d.source.id === id)?.source.title ?? 'Removed source';
  const close = useCallback(() => setOpen(null), []);

  useEffect(() => { setOpen(null); }, [chat.packId]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [chat.turns]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || chat.busy) return;
    void chat.send(draft);
    setDraft('');
  };

  const panel = 'min-h-0 rounded-3xl border border-white/10 bg-white/[0.035] backdrop-blur-xl';

  return (
    <div className="flex h-full min-h-0 w-full gap-3 bg-[#020202] p-3 font-[family-name:Inter] text-white">
      <section aria-label="Sources" className={`${panel} ${showSources ? 'flex-1' : 'hidden'} md:block md:w-72 md:flex-none`}>
        <SourcePackPanel
          chat={chat} uid={props.viewer.uid}
          onOpenSource={id => { setOpen({ sourceId: id, start: 0, end: 0 }); setShowSources(false); }}
        />
      </section>

      <section aria-label="Chat with sources" className={`${panel} min-w-0 flex-1 flex-col ${showSources || open ? 'hidden md:flex' : 'flex'}`}>
        <header className="flex items-center gap-3 border-b border-white/10 p-4">
          <div className="min-w-0 flex-1">
            <h1 className="font-[family-name:Outfit] text-lg font-extrabold">Ask your sources</h1>
            <p className="truncate text-xs text-white/45">
              {chat.pack?.name ?? 'Loading'} · {chat.docs.length} source{chat.docs.length === 1 ? '' : 's'} · every answer points at a passage
            </p>
          </div>
          <button type="button" onClick={() => setShowSources(true)} className="rounded-full border border-white/10 px-3 py-1.5 text-xs md:hidden">Sources</button>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4" aria-live="polite">
          {chat.loadError && <p role="alert" className="text-sm text-[color:var(--pj-danger)]">{chat.loadError}</p>}
          {!chat.turns.length && <p className="text-sm text-white/45">Ask something your sources should answer. If they don’t, you’ll be told.</p>}
          {chat.turns.map(t => (
            <div key={t.id} className="space-y-2">
              <p className="ml-auto w-fit max-w-[85%] rounded-3xl bg-[image:var(--pj-grad-brand)] px-4 py-2 text-sm">{t.question}</p>
              <div className="max-w-2xl rounded-3xl border border-white/10 bg-black/40 p-4">
                {t.answer ? <CitedAnswer answer={t.answer} titleOf={titleOf} onOpen={setOpen} />
                  : t.error ? <p role="alert" className="text-sm text-white/70">{t.error}</p>
                  : <p className="animate-pulse text-sm text-white/50">{chat.status || 'Searching your sources'}…</p>}
              </div>
            </div>
          ))}
          <div ref={end} />
        </div>

        <form onSubmit={submit} className="flex gap-2 border-t border-white/10 p-3">
          <input
            aria-label="Question" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Ask about this pack"
            className="min-w-0 flex-1 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm placeholder:text-white/30 focus:border-white/30 focus:outline-none"
          />
          {chat.busy
            ? <button type="button" onClick={chat.stop} className="rounded-full border border-white/15 px-5 text-sm font-semibold">Stop</button>
            : <button type="submit" disabled={!draft.trim() || !chat.docs.length} className="rounded-full bg-[image:var(--pj-grad-brand)] px-5 text-sm font-bold disabled:opacity-40">Ask</button>}
        </form>
      </section>

      {open && (
        <section className={`${panel} ${showSources ? 'hidden md:block' : 'flex-1 md:flex-none'} md:w-[26rem]`}>
          <PassageViewer doc={chat.docs.find(d => d.source.id === open.sourceId)} passage={open} onClose={close} />
        </section>
      )}
    </div>
  );
}

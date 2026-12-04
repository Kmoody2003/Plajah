// Packs and their sources: add, remove, local-only, and how search and answering run.
import React, { useRef, useState } from 'react';
import { cardsToSources, type CardLike } from '../../services/grounding/adapters/exerciseCards';
import { EMBED_DOWNLOAD_LABEL } from '../../services/grounding/embedModel';
import type { IngestInput } from '../../services/grounding/ingest';
import type { GroundedChat } from './useGroundedChat';

const MAX_BYTES = 2_000_000;
const field = 'w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-white/30 focus:outline-none';
const quiet = 'rounded-full border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/80 hover:bg-white/10 disabled:opacity-40';

const looksLikeCard = (c: any): c is CardLike => c && typeof c.id === 'string' && Array.isArray(c.checkpoints) && Array.isArray(c.sources);

async function readFile(file: File, uid: string): Promise<Omit<IngestInput, 'ownerUid'>[]> {
  if (file.size > MAX_BYTES) throw new Error(`${file.name} is over 2 MB.`);
  const text = await file.text();
  if (text.includes('\u0000')) throw new Error(`${file.name} is not a text file.`);
  if (/\.json$/i.test(file.name)) {
    try {
      const data = JSON.parse(text);
      const cards = (Array.isArray(data) ? data : [data]).filter(looksLikeCard);
      if (cards.length) return cardsToSources(cards, uid);
    } catch { /* not cards: keep it as plain text */ }
  }
  return [{ title: file.name, text }];
}

export default function SourcePackPanel({ chat, uid, onOpenSource }: { chat: GroundedChat; uid: string; onOpenSource: (sourceId: string) => void }) {
  const [pasting, setPasting] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  const addFiles = async (files: FileList | null) => {
    setError('');
    const inputs: Omit<IngestInput, 'ownerUid'>[] = [];
    for (const f of Array.from(files ?? [])) {
      try { inputs.push(...await readFile(f, uid)); } catch (e: any) { setError(e.message); }
    }
    await chat.addSources(inputs);
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4">
      <div className="flex gap-2">
        <select aria-label="Source pack" value={chat.packId} onChange={e => chat.setPackId(e.target.value)} className={`pj-quiet-select ${field}`}>
          {chat.packs.map(p => <option key={p.id} value={p.id} className="bg-black">{p.name}</option>)}
        </select>
        <button type="button" className={quiet} onClick={() => void chat.createPack(`Pack ${chat.packs.length + 1}`)}>New</button>
      </div>

      <ul className="space-y-1.5">
        {chat.docs.map(d => (
          <li key={d.source.id} className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
            <button type="button" onClick={() => onOpenSource(d.source.id)} className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm text-white/90">{d.source.title}</span>
              <span className="block text-[11px] text-white/40">{Math.max(1, Math.round(d.text.length / 5.5)).toLocaleString()} words</span>
            </button>
            <button type="button" aria-label={`Remove ${d.source.title}`} onClick={() => void chat.removeSource(d.source.id)} className="text-xs text-white/40 hover:text-white">Remove</button>
          </li>
        ))}
        {!chat.docs.length && <li className="text-sm text-white/45">No sources yet. Add a text file or paste some text.</li>}
      </ul>

      <div className="flex gap-2">
        <button type="button" className={quiet} onClick={() => picker.current?.click()}>Add file</button>
        <button type="button" className={quiet} onClick={() => setPasting(p => !p)}>{pasting ? 'Cancel paste' : 'Paste text'}</button>
        <input ref={picker} type="file" multiple hidden accept=".txt,.md,.markdown,.csv,.json,text/plain,text/markdown" onChange={e => { void addFiles(e.target.files); e.target.value = ''; }} />
      </div>
      {error && <p role="alert" className="text-xs text-[color:var(--pj-danger)]">{error}</p>}

      {pasting && (
        <form
          className="space-y-2"
          onSubmit={e => {
            e.preventDefault();
            if (!text.trim()) return;
            void chat.addSources([{ title: title.trim() || 'Pasted text', text }]);
            setTitle(''); setText(''); setPasting(false);
          }}
        >
          <input aria-label="Source title" className={field} placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} />
          <textarea aria-label="Source text" className={`${field} h-32 resize-y`} placeholder="Paste the text" value={text} onChange={e => setText(e.target.value)} />
          <button type="submit" disabled={!text.trim()} className={quiet}>Add to pack</button>
        </form>
      )}

      <div className="mt-auto space-y-2 border-t border-white/10 pt-3 text-xs text-white/60">
        <p>Sources are saved on this device only. They are not synced yet.</p>
        {chat.pack && (
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={chat.pack.localOnly} onChange={e => void chat.savePack({ ...chat.pack!, localOnly: e.target.checked })} />
            <span>Keep this pack off the cloud. Cloud answers are not built yet, so nothing is sent either way.</span>
          </label>
        )}
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={chat.prefs.meaningSearch} onChange={e => chat.setPrefs({ meaningSearch: e.target.checked })} />
          <span>Search by meaning (English). Downloads a model to this device, {EMBED_DOWNLOAD_LABEL}.</span>
        </label>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={chat.prefs.browserModel} onChange={e => chat.setPrefs({ browserModel: e.target.checked })} />
          <span>Write answers with a small model in this browser. A large download (1 GB or more) and it can be wrong. The desktop app uses your graphics card instead.</span>
        </label>
      </div>
    </div>
  );
}

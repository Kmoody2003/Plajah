// Preview of the draft exercise illustrations. Mounted only for accounts that pass canSeeDrafts().
import React, { useState } from 'react';
import { EXERCISES } from '../../../services/vigor/exercises';
import { reportBug } from '../../../services/errorReporting';
import { DRAFTS, DRAFT_LABEL, PULLED_HASHES, REVIEW_STATUS, type DraftPicture } from './drafts';

const SEEN_KEY = 'plajahVigorDraftsNoticeSeen';
const FLAGGED_KEY = 'plajahVigorDraftsFlagged';

const read = (key: string): string[] => {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
};
const write = (key: string, value: string[]) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
};

const button = 'px-3 py-1.5 rounded-full border border-white/20 text-[10px] font-bold text-white/70 hover:text-white hover:border-white/40 disabled:opacity-40';

const Picture: React.FC<{ exercise: string; picture: DraftPicture; onFlagged: () => void }> = ({ exercise, picture, onFlagged }) => {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);

  const send = async () => {
    setSending(true);
    setFailed(false);
    const ok = await reportBug({
      message: `Draft illustration looks wrong: ${exercise}, ${picture.phase}, hash ${picture.hash}. ${note.trim()}`,
      currentView: 'Health & Fitness',
      context: 'vigor-draft-looks-wrong',
    });
    setSending(false);
    if (ok) onFlagged(); else setFailed(true);
  };

  return (
    <figure className="space-y-1.5">
      <img src={picture.src} alt={`Draft illustration: ${exercise}, ${picture.phase.toLowerCase()} position`} className="w-full rounded-xl bg-white" />
      <figcaption className="text-[10px] leading-snug text-amber-200">
        <span className="font-bold">{picture.phase}.</span> {DRAFT_LABEL}
      </figcaption>
      {open ? (
        <div className="space-y-1.5">
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={500} aria-label="What looks wrong?"
            placeholder="What looks wrong?" className="w-full rounded-lg border border-white/15 bg-black/40 p-2 text-xs text-white" />
          <div className="flex gap-2">
            <button type="button" className={button} disabled={sending} onClick={send}>{sending ? 'Sending…' : 'Send report'}</button>
            <button type="button" className={button} onClick={() => setOpen(false)}>Cancel</button>
          </div>
          {failed && <p role="alert" className="text-[10px] text-red-300">The report did not send. Please try again.</p>}
        </div>
      ) : (
        <button type="button" className={button} onClick={() => setOpen(true)}>Looks wrong</button>
      )}
    </figure>
  );
};

const DraftIllustrations: React.FC = () => {
  const [seen, setSeen] = useState(() => read(SEEN_KEY).length > 0);
  const [flagged, setFlagged] = useState(() => read(FLAGGED_KEY));

  const flag = (hash: string) => {
    const next = [...new Set([...flagged, hash])];
    setFlagged(next);
    write(FLAGGED_KEY, next);
  };

  return (
    <section className="rounded-[1.5rem] border border-amber-300/30 bg-amber-300/[0.04] p-4 space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-black text-white">Draft illustrations (preview)</h3>
        <p className="text-[10px] font-bold uppercase tracking-widest text-amber-200">{REVIEW_STATUS}</p>
      </div>

      {!seen ? (
        <div className="space-y-2">
          <p className="text-xs text-white/70 leading-relaxed">
            These pictures were made by AI and are drafts. No fitness professional has reviewed them, so they may show poor
            or unsafe form. Please do not copy them as exercise instruction. Tell us what looks wrong.
          </p>
          <button type="button" className={button} onClick={() => { setSeen(true); write(SEEN_KEY, ['yes']); }}>
            I understand, show the drafts
          </button>
        </div>
      ) : DRAFTS.map(draft => {
        const info = EXERCISES[draft.id];
        const shown = draft.pictures.filter(p => !flagged.includes(p.hash) && !PULLED_HASHES.includes(p.hash));
        return (
          <article key={draft.id} className="space-y-2 border-t border-white/10 pt-3">
            <h4 className="text-xs font-black text-white">{info.name}</h4>
            {shown.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {shown.map(p => <Picture key={p.hash} exercise={info.name} picture={p} onFlagged={() => flag(p.hash)} />)}
              </div>
            ) : (
              <p className="text-[10px] text-white/45">Hidden after your report.</p>
            )}
            <ul className="list-disc pl-4 text-[11px] text-white/60">{info.cues.map(c => <li key={c}>{c}</li>)}</ul>
            <p className="text-[11px] text-white/60"><span className="font-bold text-white/80">Safety:</span> {info.safety}</p>
          </article>
        );
      })}
    </section>
  );
};

export default DraftIllustrations;

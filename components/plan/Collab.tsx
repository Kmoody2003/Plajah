// Plajah Plan — working together: comments + cheers on a task, and sharing a project with people.
import React, { useEffect, useRef, useState } from 'react';
import { X, Send, Trash2, UserPlus } from 'lucide-react';
import type { PlanComment, PlanMember, PlanPerson, PlanProject, PlanTask } from '../../services/plan/model';
import type { PlanStore } from '../../services/plan/store';
import { rankNames } from '../../services/plan/quickAdd';
import { PersonAvatar } from './PersonAvatar';

const ago = (ts: number) => {
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

/** Comments + cheer, inside the task drawer. Needs a connection (signed-out plans have neither). */
export function TaskTalk({ task, store, online }: { task: PlanTask; store: PlanStore; online: boolean }) {
  const [comments, setComments] = useState<PlanComment[] | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const cheered = task.cheerUids?.includes(store.uid);

  useEffect(() => {
    if (!online) { setComments([]); return; }
    let live = true;
    setComments(null);
    store.comments(task.id).then(c => { if (live) setComments(c); }).catch(e => { if (live) { setComments([]); setErr(e?.message ?? 'Comments didn’t load.'); } });
    return () => { live = false; };
  }, [task.id, task.commentCount, online, store]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [comments?.length]);

  async function send() {
    const t = text.trim(); if (!t) return;
    setBusy(true); setErr(null);
    try { const c = await store.addComment(task.id, t); setComments(cs => [...(cs ?? []), c]); setText(''); }
    catch (e: any) { setErr(e?.message ?? 'Comment didn’t send. Try again.'); }
    finally { setBusy(false); }
  }

  if (!online) return <p className="pl-hint">Sign in to comment and cheer with your team.</p>;
  return (
    <div className="pl-field">
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <label>Talk {task.commentCount ? `· ${task.commentCount}` : ''}</label>
        <button type="button" className={`pl-cheer${cheered ? ' on' : ''}`} aria-pressed={cheered} id="plan-task-cheer"
          onClick={() => store.cheer(task.id).catch(e => setErr(e?.message ?? 'Cheer didn’t go through.'))}>
          👏 {task.cheerUids?.length ? task.cheerUids.length : ''} {cheered ? 'Cheered' : 'Cheer'}
        </button>
      </div>
      <div className="pl-comments" ref={list}>
        {comments === null && <span className="pl-hint">Loading…</span>}
        {comments?.length === 0 && <span className="pl-hint">No comments yet. Say how it’s going, ask a question, or thank someone.</span>}
        {comments?.map(c => (
          <div key={c.id} className="pl-comment">
            <PersonAvatar person={{ name: c.authorName, uid: c.authorUid, photoURL: c.authorPhoto }} size={26} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="who">{c.authorName} <span>{ago(c.createdAt)}</span></div>
              <div className="txt">{c.text}</div>
            </div>
            {c.authorUid === store.uid && (
              <button type="button" className="pl-ghost" aria-label="Delete comment"
                onClick={() => store.deleteComment(task.id, c.id).then(() => setComments(cs => (cs ?? []).filter(x => x.id !== c.id))).catch(e => setErr(e?.message ?? 'Couldn’t delete.'))}><Trash2 size={12} /></button>
            )}
          </div>
        ))}
      </div>
      <form style={{ display: 'flex', gap: 8 }} onSubmit={e => { e.preventDefault(); void send(); }}>
        <input type="text" id="plan-task-comment" placeholder="Write a comment" value={text} onChange={e => setText(e.target.value)} disabled={busy} />
        <button type="submit" className="pl-iconbtn" aria-label="Send comment" disabled={busy || !text.trim()}><Send size={15} /></button>
      </form>
      {err && <p className="pl-hint" role="alert" style={{ color: 'var(--pj-danger, #EF4444)' }}>{err}</p>}
    </div>
  );
}

/** Share a project with people (inside or outside the org) as viewers or editors. */
export function ShareDialog({ project, onSave, onClose, searchPeople, recentPeople }: {
  project: PlanProject;
  onSave: (members: PlanMember[]) => void;
  onClose: () => void;
  searchPeople?: (q: string) => Promise<PlanPerson[]>;
  recentPeople: PlanPerson[];
}) {
  const [members, setMembers] = useState<PlanMember[]>(project.members ?? []);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<PlanPerson[]>([]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => {
    if (!q.trim() || !searchPeople) { setFound([]); return; }
    let live = true;
    const h = setTimeout(() => { searchPeople(q.trim()).then(r => { if (live) setFound(r); }).catch(() => {}); }, 180);
    return () => { live = false; clearTimeout(h); };
  }, [q, searchPeople]);
  const pool = rankNames([...recentPeople, ...found].filter((p, i, all) => p.uid && all.findIndex(x => x.uid === p.uid) === i && !members.some(m => m.uid === p.uid)), q, 6);
  const add = (p: PlanPerson) => { setMembers(ms => [...ms, { uid: p.uid!, name: p.name, role: 'editor', ...(p.photoURL ? { photoURL: p.photoURL } : {}) }]); setQ(''); };

  return (
    <>
      <div className="pl-scrim" onClick={onClose} />
      <div className="pl-dialog" role="dialog" aria-modal="true" aria-label={`Share ${project.name}`}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div>
            <p className="pl-eyebrow">Share project</p>
            <h2 style={{ margin: '4px 0 0', font: '700 22px var(--pl-display)' }}>{project.name}</h2>
          </div>
          <button type="button" className="pl-iconbtn" style={{ marginLeft: 'auto' }} aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>
        <p className="pl-hint" style={{ margin: 0 }}>Everyone in this project’s Space can already see it. Add people from anywhere on Plajah: volunteers, vendors, a guest speaker.</p>
        <div style={{ position: 'relative' }}>
          <input type="text" id="plan-share-search" placeholder="Add someone by name" value={q} onChange={e => setQ(e.target.value)} autoFocus />
          {q.trim() && pool.length > 0 && (
            <div className="pl-suggest" style={{ left: 0, top: 'calc(100% + 6px)' }} role="listbox" aria-label="People">
              {pool.map(p => (
                <button type="button" key={p.uid} role="option" aria-selected={false} className="pl-card" onClick={() => add(p)}>
                  <PersonAvatar person={p} size={28} /><span className="nm">{p.name}</span><UserPlus size={14} style={{ marginLeft: 'auto', opacity: .6 }} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {members.length === 0 && <span className="pl-hint">Not shared with anyone outside the Space yet.</span>}
          {members.map(m => (
            <div key={m.uid} className="pl-member">
              <PersonAvatar person={m} size={30} />
              <span style={{ flex: 1, fontWeight: 600 }}>{m.name}</span>
              <select aria-label={`${m.name} can`} value={m.role} onChange={e => setMembers(ms => ms.map(x => (x.uid === m.uid ? { ...x, role: e.target.value as PlanMember['role'] } : x)))}>
                <option value="editor">Can edit</option>
                <option value="viewer">Can view</option>
              </select>
              <button type="button" className="pl-ghost" aria-label={`Remove ${m.name}`} onClick={() => setMembers(ms => ms.filter(x => x.uid !== m.uid))}><X size={13} /></button>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button type="button" className="pl-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="pl-primary" onClick={() => { onSave(members); onClose(); }}>Save sharing</button>
        </div>
      </div>
    </>
  );
}

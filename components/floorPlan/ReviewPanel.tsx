import { useEffect, useMemo, useState } from 'react';
import { Video, Send, GitCommit, CheckCircle2, PenLine, Upload, Paperclip, FileText, Loader2, MessageSquare, Users } from 'lucide-react';
import { diffPlans, reviewState, ROLE_CAN, type PlanAttachment, type ReviewEntry, type ReviewRole } from '../../services/floorPlan/review';
import type { FloorPlan, Pt } from '../../services/floorPlan/model';
import { Btn, Empty, Field, Section, inputCls } from './ui';

/**
 * Everything about sharing lives in the plan's review thread (a normal Plajah group chat), so the client sees
 * versions, comments, files and the meeting link in their Messages too.
 */
export default function ReviewPanel({ plan, onChange, signedIn, onStartMeeting, pendingPin, clearPin, entries, setEntries, exportsFor }: {
  plan: FloorPlan;
  onChange: (p: FloorPlan, label?: string) => void;
  signedIn: boolean;
  onStartMeeting: (roomId: string) => Promise<void>;
  pendingPin: { at: Pt; itemId?: string } | null;
  clearPin: () => void;
  entries: ReviewEntry[];
  setEntries: (e: ReviewEntry[]) => void;
  exportsFor: () => { name: string; blob: Blob; kind: PlanAttachment['kind'] }[];
}) {
  const [busy, setBusy] = useState(''); const [err, setErr] = useState('');
  const [invite, setInvite] = useState(''); const [note, setNote] = useState('');
  const [role, setRole] = useState<ReviewRole>('PLANNER'); const [comment, setComment] = useState('');
  const st = useMemo(() => reviewState(entries), [entries]);
  const roomId = plan.reviewRoomId;
  const svc = () => import('../../services/floorPlan/reviewService');
  const run = async (label: string, fn: () => Promise<void>) => { setBusy(label); setErr(''); try { await fn(); } catch (e: any) { setErr(e?.message || String(e)); } finally { setBusy(''); } };

  useEffect(() => {
    if (!roomId || !signedIn) return;
    let unsub: (() => void) | undefined;
    svc().then(s => { unsub = s.watchReview(roomId, raw => setEntries(s.inflate(raw)), e => setErr(e.message)); });
    return () => unsub?.();
  }, [roomId, signedIn]);

  if (!signedIn) return <Empty>Sign in to open a review thread: invite your client, venue manager and vendors, hold the review meeting, send files, and collect approvals — all in Plajah Messages.</Empty>;

  const latestDiff = st.latest ? diffPlans(st.latest.plan, plan) : null;
  const dirty = !!latestDiff && latestDiff.lines.length > 0;

  return (
    <div className="space-y-5">
      {!roomId ? (
        <Section title="Start a review thread">
          <Field label="Invite (Plajah user IDs, comma separated)" hint="You can add more people from the thread in Messages at any time."><input className={inputCls} value={invite} onChange={e => setInvite(e.target.value)} placeholder="uid1, uid2" /></Field>
          <Btn kind="primary" className="w-full" disabled={!!busy} onClick={() => run('Creating thread…', async () => { const s = await svc(); const id = await s.ensureReviewRoom(plan, invite.split(/[,\s]+/).filter(Boolean)); onChange({ ...plan, reviewRoomId: id }, 'Review thread'); })}><MessageSquare size={12} /> Create review thread</Btn>
        </Section>
      ) : (
        <>
          <div className={`rounded-xl border p-2.5 text-[12px] ${st.status === 'APPROVED' ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200' : st.status === 'CHANGES_REQUESTED' ? 'border-amber-500/40 bg-amber-500/10 text-amber-200' : 'border-white/10 bg-white/[0.03] text-white/75'}`}>
            {st.status === 'DRAFT' ? 'No version shared yet.' : st.status === 'APPROVED' ? `v${st.latest!.number} approved by ${st.approvedBy.join(', ')}.` : st.status === 'CHANGES_REQUESTED' ? `Changes requested on v${st.latest!.number}.` : `v${st.latest!.number} in review · ${st.openComments} open comment(s).`}
            {dirty && <div className="mt-1 text-[11px] text-white/55">Unshared edits: {latestDiff!.lines.slice(0, 4).join(' · ')}</div>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Btn kind="primary" disabled={!!busy} onClick={() => run('Ringing everyone…', () => onStartMeeting(roomId))}><Video size={12} /> Start review meeting</Btn>
            <Btn disabled={!!busy} onClick={() => run('Adding…', async () => { const s = await svc(); await s.ensureReviewRoom(plan, invite.split(/[,\s]+/).filter(Boolean)); setInvite(''); })}><Users size={12} /> Add people</Btn>
          </div>
          <input className={inputCls} value={invite} onChange={e => setInvite(e.target.value)} placeholder="Add by Plajah user ID…" />

          <Section title="Share a version">
            <input className={inputCls} placeholder="What changed? (e.g. moved bar, 12 more seats)" value={note} onChange={e => setNote(e.target.value)} />
            <Btn kind="primary" className="w-full" disabled={!!busy || (!!st.latest && !dirty)} onClick={() => run('Publishing…', async () => { const s = await svc(); await s.publishVersion(roomId, plan, note, st.latest); setNote(''); })}><GitCommit size={12} /> Publish v{(st.latest?.number || 0) + 1} to the thread</Btn>
            <p className="text-[10px] text-white/35">Posts a native Tutto document (plan + materials + rule check) and the change list. Everyone in the thread can open it in Tutto.</p>
          </Section>

          <Section title="Files">
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.06] px-2.5 py-1.5 text-[11px] font-bold text-white/85 hover:bg-white/[0.12]"><Upload size={12} /> Add file<input type="file" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void run('Uploading…', async () => { const s = await svc(); const att = await s.uploadPlanFile(plan.id, f, f.name, f.type.startsWith('image/') ? 'PHOTO' : f.type.startsWith('video/') ? 'VIDEO' : /pdf/.test(f.type) ? 'VENUE_DIAGRAM' : 'OTHER', p => setBusy(`Uploading… ${Math.round(p * 100)}%`)); onChange({ ...plan, attachments: [...(plan.attachments || []), att] }, 'Attach file'); }); }} /></label>
              <Btn disabled={!!busy} onClick={() => run('Sending setup packet…', async () => { const s = await svc(); const out: PlanAttachment[] = []; for (const x of exportsFor()) { const att = await s.uploadPlanFile(plan.id, x.blob, x.name, x.kind); out.push(att); await s.sendFileToThread(roomId, att); } onChange({ ...plan, attachments: [...(plan.attachments || []), ...out] }, 'Send packet'); })}><FileText size={12} /> Send crew sheet + materials</Btn>
            </div>
            {(plan.attachments || []).length ? (
              <ul className="space-y-1">
                {(plan.attachments || []).slice().reverse().map(a => (
                  <li key={a.id} className="flex items-center gap-2 rounded-lg border border-white/[0.07] bg-white/[0.03] px-2 py-1.5 text-[11px]">
                    <Paperclip size={11} className="text-white/40" /><a href={a.url} target="_blank" rel="noreferrer" className="flex-1 truncate text-white/80 hover:underline">{a.name}</a>
                    <span className="text-white/30">{a.kind.toLowerCase().replace('_', ' ')}</span>
                    <button type="button" title="Send to thread" aria-label={`Send ${a.name} to thread`} className="text-white/50 hover:text-[#FF8C00]" onClick={() => run('Sending…', async () => { const s = await svc(); await s.sendFileToThread(roomId, a); })}><Send size={11} /></button>
                  </li>
                ))}
              </ul>
            ) : <Empty>Venue diagrams, walkthrough videos, contracts, inspiration and renders you add while planning collect here, ready to send.</Empty>}
          </Section>

          <Section title="Comments & approval">
            <div className="grid grid-cols-2 gap-2">
              <Field label="You are reviewing as"><select className={inputCls} value={role} onChange={e => setRole(e.target.value as ReviewRole)}>{(['PLANNER', 'CLIENT', 'VENUE', 'VENDOR'] as ReviewRole[]).map(r => <option key={r} value={r}>{r.toLowerCase()}</option>)}</select></Field>
              <div className="flex items-end text-[10px] text-white/35">{pendingPin ? 'Pin placed on the plan ✓' : 'Use the comment tool to pin on the plan.'}</div>
            </div>
            <textarea className={`${inputCls} h-16`} placeholder="Comment…" value={comment} onChange={e => setComment(e.target.value)} />
            <div className="flex flex-wrap gap-2">
              <Btn disabled={!comment.trim() || !st.latest || !!busy} onClick={() => run('Posting…', async () => { const s = await svc(); await s.addComment(roomId, { versionId: st.latest!.id, role, text: comment, at: pendingPin?.at, itemId: pendingPin?.itemId }); setComment(''); clearPin(); })}><MessageSquare size={12} /> Comment</Btn>
              {ROLE_CAN[role].approve && <>
                <Btn kind="primary" disabled={!st.latest || !!busy} onClick={() => run('Approving…', async () => { const s = await svc(); await s.decide(roomId, { versionId: st.latest!.id, role, decision: 'APPROVED', note: comment || undefined }); setComment(''); })}><CheckCircle2 size={12} /> Approve v{st.latest?.number ?? ''}</Btn>
                <Btn disabled={!st.latest || !!busy} onClick={() => run('Sending…', async () => { const s = await svc(); await s.decide(roomId, { versionId: st.latest!.id, role, decision: 'CHANGES_REQUESTED', note: comment || undefined }); setComment(''); })}><PenLine size={12} /> Request changes</Btn>
              </>}
            </div>
            <ul className="space-y-1.5">
              {st.comments.slice().reverse().slice(0, 30).map((c, k) => (
                <li key={c.id} className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 text-[11px]"><b className="text-white/85">{c.authorName}</b> <span className="text-white/35">({c.role.toLowerCase()}, v{st.versions.find(v => v.id === c.versionId)?.number ?? '?'}){c.at ? ` · pin ${st.comments.length - k}` : ''}</span><div className="text-white/70">{c.text}</div></li>
              ))}
            </ul>
          </Section>

          <Section title="Versions">
            <ul className="space-y-1.5">
              {st.versions.slice().reverse().map((v, k, arr) => {
                const prev = arr[k + 1];
                const d = prev ? diffPlans(prev.plan, v.plan) : null;
                return (
                  <li key={v.id} className="rounded-lg border border-white/[0.07] bg-white/[0.03] p-2 text-[11px]">
                    <div className="flex justify-between"><b className="text-white/85">v{v.number}{v.fingerprint ? <span className="ml-1 font-mono text-[10px] font-normal text-white/35">#{v.fingerprint}</span> : null}</b><span className="text-white/35">{new Date(v.createdAt).toLocaleString()}</span></div>
                    {v.note && <div className="text-white/65">{v.note}</div>}
                    {d && <div className="text-[10px] text-white/40">{d.lines.slice(0, 6).join(' · ') || 'No changes'}</div>}
                    <button type="button" className="mt-1 text-[10px] font-bold text-[#FF8C00]" onClick={() => onChange({ ...v.plan, reviewRoomId: roomId, attachments: plan.attachments }, `Restore v${v.number}`)}>Restore this version</button>
                  </li>
                );
              })}
            </ul>
          </Section>
        </>
      )}
      {busy && <p className="flex items-center gap-2 text-[11px] text-white/60"><Loader2 size={12} className="animate-spin" /> {busy}</p>}
      {err && <p role="alert" className="text-[11px] text-red-300">{err}</p>}
    </div>
  );
}

/**
 * Plan review on Plajah's chat backbone — one thread per plan holds everything:
 *   - the review meeting (VideoChat / CallContext ring the thread's participants; meeting controls, breakouts,
 *     recording all come with it),
 *   - versions sent as native Tela documents (encrypted per room, open in Tela, render inline in chat),
 *   - files from the workspace (renders, crew sheet, materials CSV, venue PDFs, walkthrough video) uploaded to the
 *     sender's storage and posted as messages,
 *   - an append-only review log (chat_rooms/{room}/floorPlanReviews): versions, pinned comments, approvals.
 * Thread members are the planner plus whoever they invite (client, venue manager, vendors, crew).
 */
import { addDoc, collection, doc, getDoc, onSnapshot, orderBy, query, setDoc, arrayUnion, limit } from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { auth, db, storage } from '../firebase';
import { sendMessage } from '../backendService';
import { encryptText } from '../cryptoService';
import { planToTelaDoc } from './export';
import { normalizePlan, planFingerprintOf } from './integrity';
import { diffPlans, type PlanAttachment, type PlanComment, type PlanDecision, type PlanVersion, type ReviewEntry, type ReviewRole } from './review';
import type { FloorPlan } from './model';

const me = () => { const u = auth.currentUser; if (!u || u.isAnonymous) throw new Error('Sign in to share and review plans.'); return u; };
export const reviewRoomIdFor = (planId: string) => `fpreview_${planId.replace(/[^a-zA-Z0-9_-]/g, '_')}`.slice(0, 120);

/** Create (or join) the plan's review thread. Participants: the planner + invitees (uids). */
export async function ensureReviewRoom(plan: FloorPlan, inviteUids: string[] = []): Promise<string> {
  const u = me();
  const roomId = plan.reviewRoomId || reviewRoomIdFor(plan.id);
  const snap = await getDoc(doc(db, 'chat_rooms', roomId)).catch(() => null);
  if (!snap?.exists()) {
    await setDoc(doc(db, 'chat_rooms', roomId), {
      type: 'GROUP', name: `${plan.brief.title} · Floor plan review`.slice(0, 190), ownerId: u.uid,
      participants: [...new Set([u.uid, ...inviteUids])].slice(0, 256), updatedAt: Date.now(),
      lastMessage: 'Floor plan review thread created',
    });
  } else if (inviteUids.length) {
    await setDoc(doc(db, 'chat_rooms', roomId), { participants: arrayUnion(...inviteUids), updatedAt: Date.now() }, { merge: true });
  }
  return roomId;
}

const reviews = (roomId: string) => collection(db, 'chat_rooms', roomId, 'floorPlanReviews');

export function watchReview(roomId: string, cb: (entries: ReviewEntry[]) => void, onError?: (e: Error) => void) {
  return onSnapshot(query(reviews(roomId), orderBy('createdAt', 'asc'), limit(500)), s => cb(s.docs.map(d => ({ id: d.id, ...(d.data() as any) }))), e => onError?.(e));
}

/** Publish a version: log entry with the full plan, plus a Tela snapshot and a change list in the thread. */
export async function publishVersion(roomId: string, plan: FloorPlan, note: string, previous?: PlanVersion): Promise<PlanVersion> {
  const u = me();
  const number = (previous?.number || 0) + 1;
  const { attachments: _drop, ...planData } = plan;
  const json = JSON.stringify(planData);
  if (json.length > 800_000) throw new Error('This plan is too large to version (over 800 KB). Remove loose chairs or split rooms.');
  const fingerprint = planFingerprintOf(plan);
  const entry = { kind: 'VERSION', number, note: note.slice(0, 500), authorUid: u.uid, authorName: u.displayName || 'Planner', createdAt: Date.now(), planJson: json, fingerprint };
  const r = await addDoc(reviews(roomId), entry);
  const changes = previous ? diffPlans(previous.plan, plan).lines.slice(0, 12) : [];
  const text = `📐 v${number} of ${plan.brief.title} (#${fingerprint})${note ? ` — ${note}` : ''}${changes.length ? `\nChanges: ${changes.join(' · ')}` : ''}`;
  const tela = planToTelaDoc(plan, u.uid);
  const telaJson = JSON.stringify(tela);
  await sendMessage(roomId, {
    senderId: u.uid, senderName: u.displayName || 'Planner', senderPhoto: u.photoURL || '', type: 'MEDIA', mediaType: 'TELA',
    text: await encryptText(text.slice(0, 1800), roomId),
    ...(telaJson.length < 600_000 ? { telaDocument: await encryptText(telaJson, roomId) } : {}),
  } as any);
  return { id: r.id, number, note, authorUid: u.uid, authorName: entry.authorName, createdAt: entry.createdAt, plan, fingerprint };
}

export async function addComment(roomId: string, c: Omit<PlanComment, 'id' | 'authorUid' | 'authorName' | 'createdAt'>): Promise<void> {
  const u = me();
  await addDoc(reviews(roomId), { kind: 'COMMENT', ...clean(c), text: c.text.slice(0, 2000), authorUid: u.uid, authorName: u.displayName || 'Reviewer', createdAt: Date.now() });
}

export async function decide(roomId: string, d: { versionId: string; role: ReviewRole; decision: PlanDecision['decision']; note?: string }): Promise<void> {
  const u = me();
  await addDoc(reviews(roomId), { kind: 'DECISION', ...clean(d), authorUid: u.uid, authorName: u.displayName || 'Reviewer', createdAt: Date.now() });
  await sendMessage(roomId, { senderId: u.uid, senderName: u.displayName || 'Reviewer', senderPhoto: u.photoURL || '', type: 'TEXT', text: await encryptText(d.decision === 'APPROVED' ? `✅ Approved the floor plan${d.note ? ` — ${d.note}` : ''}` : `✏️ Requested changes${d.note ? `: ${d.note}` : ''}`, roomId) } as any);
}

/** Entries arrive with planJson; inflate versions for the UI. */
export function inflate(entries: any[]): ReviewEntry[] {
  // Versions read back from the thread go through the same integrity guard as every other plan source.
  return entries.map(e => (e.kind === 'VERSION' && e.planJson ? { ...e, plan: normalizePlan(JSON.parse(e.planJson)).plan } : e));
}

// ── Files ──────────────────────────────────────────────────────────────────────────────────────────────────

export async function uploadPlanFile(planId: string, file: Blob, name: string, kind: PlanAttachment['kind'], onProgress?: (p: number) => void): Promise<PlanAttachment> {
  const u = me();
  const safe = name.replace(/[^\w.\-]+/g, '_').slice(0, 120);
  const path = `users/${u.uid}/floorplans/${planId.replace(/[^\w-]/g, '_')}/${Date.now()}_${safe}`;
  const mime = file.type || 'application/octet-stream';
  await new Promise<void>((ok, bad) => {
    const t = uploadBytesResumable(ref(storage, path), file, { contentType: mime, customMetadata: { ownerUid: u.uid } });
    t.on('state_changed', s => onProgress?.(s.bytesTransferred / Math.max(1, s.totalBytes)), bad, () => ok());
  });
  return { id: `att_${Date.now().toString(36)}`, name, url: await getDownloadURL(ref(storage, path)), mime, size: file.size, kind, addedAt: Date.now() };
}

/** Post a workspace file into the review thread (images inline; everything else as a link). */
export async function sendFileToThread(roomId: string, att: PlanAttachment, caption = ''): Promise<void> {
  const u = me();
  const isImg = att.mime.startsWith('image/');
  await sendMessage(roomId, {
    senderId: u.uid, senderName: u.displayName || 'Planner', senderPhoto: u.photoURL || '',
    type: isImg ? 'IMAGE' : 'TEXT',
    ...(isImg ? { imageUrl: att.url } : {}),
    text: await encryptText(`${isImg ? '🖼️' : '📎'} ${caption || att.name}${isImg ? '' : `\n${att.url}`}`, roomId),
    metadata: { action: 'FLOORPLAN_FILE', url: att.url },
  } as any);
}

const clean = <T extends Record<string, any>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Thread room object for CallContext.placeCall / joinMeeting. */
export async function reviewRoom(roomId: string) {
  const s = await getDoc(doc(db, 'chat_rooms', roomId));
  if (!s.exists()) throw new Error('Create the review thread first.');
  return { id: s.id, ...(s.data() as any) };
}

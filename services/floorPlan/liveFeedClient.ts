/**
 * Fetches the live sources for a plan — the host's Plajah Evite (RSVPs) and ticketed event (sales, tiers,
 * check-ins) — through the existing host-only endpoints, and shapes them for liveFeed.ts.
 *   /api/evite/mine, /api/evite/guests        (services/evite/eviteServer.ts — host / co-host only)
 *   /api/events/creator/:uid, /api/events/:id/attendees   (server.ts — event creator only)
 */
import type { EviteSnapshot, TicketSnapshot } from './liveFeed';

export interface SourceOption { id: string; title: string; startsAt?: number; kind: 'evite' | 'event'; detail: string }

export async function listSources(): Promise<SourceOption[]> {
  const out: SourceOption[] = [];
  const { auth } = await import('../firebase');
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in to link your invitations and ticketed events.');
  try {
    const { myInvites } = await import('../evite/eviteHostClient');
    for (const m of await myInvites()) out.push({ id: m.invite.id, kind: 'evite', title: m.invite.fields.headline || 'Invitation', startsAt: m.invite.fields.startsAt, detail: `${m.counts.headcount} coming · ${m.counts.maybe} maybe · ${m.invite.status}` });
  } catch { /* evites unavailable */ }
  try {
    const { fetchCreatorEvents } = await import('../backendService');
    for (const e of await fetchCreatorEvents(uid)) out.push({ id: String(e.id), kind: 'event', title: e.title || 'Event', startsAt: Number(e.startDate) || undefined, detail: `${Number(e.totalSold) || 0} sold${e.totalCapacity ? ` of ${e.totalCapacity}` : ''} · ${String(e.status || '').toLowerCase()}` });
  } catch { /* ticketing unavailable */ }
  return out.sort((a, b) => (b.startsAt || 0) - (a.startsAt || 0));
}

export async function fetchEviteSnapshot(id: string): Promise<EviteSnapshot> {
  const { myInvites, inviteGuests } = await import('../evite/eviteHostClient');
  const [mine, guests] = await Promise.all([myInvites(), inviteGuests(id)]);
  const inv = mine.find(m => m.invite.id === id)?.invite;
  return {
    id, title: inv?.fields.headline || 'Invitation', startsAt: inv?.fields.startsAt, venueName: inv?.fields.venueName, address: inv?.fields.address,
    capacity: guests.counts.spotsLeft != null ? guests.counts.headcount + guests.counts.spotsLeft : null,
    questions: (inv?.questions || []).map(q => ({ id: q.id, label: q.label })),
    rsvps: guests.rsvps.map(r => ({ id: r.id, name: r.name, status: r.status, adults: r.adults, kids: r.kids, answers: r.answers, note: r.note })),
  };
}

export async function fetchTicketSnapshot(eventId: string): Promise<TicketSnapshot> {
  const [{ auth }, { fetchCreatorEvents, fetchEventAttendees }] = await Promise.all([import('../firebase'), import('../backendService')]);
  const uid = auth.currentUser?.uid; if (!uid) throw new Error('Sign in to read ticket sales.');
  const [events, attendees] = await Promise.all([fetchCreatorEvents(uid), fetchEventAttendees(eventId)]);
  const e = events.find((x: any) => String(x.id) === eventId) || {};
  return {
    id: eventId, title: e.title || 'Event', startsAt: Number(e.startDate) || undefined, venueName: e.venueName, address: e.venueAddress,
    capacity: Number(e.totalCapacity) || undefined, totalSold: Number(e.totalSold) || 0,
    tiers: (e.tiers || []).map((t: any) => ({ id: String(t.id), name: String(t.name || 'Ticket'), quantity: Number(t.quantity) || 0, sold: Number(t.sold) || 0, priceCents: Number(t.priceCents) || 0 })),
    attendees: attendees.map((a: any) => ({ id: String(a.id), name: a.holderName || 'Guest', tierName: a.tierName, quantity: Number(a.quantity) || 1, status: a.status, checkedInAt: a.checkedInAt })),
  };
}

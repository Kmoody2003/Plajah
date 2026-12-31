/**
 * Gathers SourceFacts for a workspace from the systems it links (browser side). Each source is optional and
 * failures are isolated — a closed ticketing endpoint never blanks the whole event.
 */
import type { EventWorkspace, SourceFacts } from './model';
import type { FloorPlan } from '../floorPlan/model';

export async function planFacts(plans: FloorPlan[]): Promise<SourceFacts['plan'] | undefined> {
  if (!plans.length) return undefined;
  const [{ checkPlan }, { buildBom }, { seatsAt }] = await Promise.all([import('../floorPlan/validate'), import('../floorPlan/materials'), import('../floorPlan/layout')]);
  // The primary plan is the most recently edited one.
  const p = [...plans].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const report = checkPlan(p);
  return {
    guestCount: p.brief.guestCount,
    seats: p.items.reduce((n, i) => n + seatsAt(i), 0),
    checksPass: !report.issues.some(i => i.severity === 'ERROR'),
    approved: false, // set from the plan's review thread when it's open (ReviewPanel), see EventWorkspaceView
    quotesSent: (p.quoteRequests || []).length,
    estimateCents: Math.round(buildBom(p).total * 100),
    seatedGuests: 0,
  };
}

export async function gatherFacts(ws: EventWorkspace, plans: FloorPlan[]): Promise<SourceFacts> {
  const out: SourceFacts = {};
  const tasks: Promise<void>[] = [];
  if (ws.links.eviteId) tasks.push((async () => {
    const { myInvites } = await import('../evite/eviteHostClient');
    const m = (await myInvites()).find(x => x.invite.id === ws.links.eviteId);
    if (m) out.evite = { title: m.invite.fields.headline, startsAt: m.invite.fields.startsAt, endsAt: m.invite.fields.endsAt, venueName: m.invite.fields.venueName, address: m.invite.fields.address, status: m.invite.status, headcount: m.counts.headcount };
  })().catch(() => undefined));
  if (ws.links.ticketEventId) tasks.push((async () => {
    const [{ auth }, { fetchCreatorEvents }] = await Promise.all([import('../firebase'), import('../backendService')]);
    const uid = auth.currentUser?.uid; if (!uid) return;
    const e = (await fetchCreatorEvents(uid)).find((x: any) => String(x.id) === ws.links.ticketEventId);
    if (e) out.tickets = { title: e.title, startsAt: Number(e.startDate) || undefined, endsAt: Number(e.endDate) || undefined, venueName: e.venueName, address: e.venueAddress, status: e.status, sold: Number(e.totalSold) || 0, capacity: Number(e.totalCapacity) || undefined };
  })().catch(() => undefined));
  if (ws.links.productionId) tasks.push((async () => {
    // Event Production Studio keeps productions on this device.
    const raw = JSON.parse(localStorage.getItem('plajah_eps_v1') || '[]');
    const prod = Array.isArray(raw) ? raw.find((x: any) => x?.setup?.id === ws.links.productionId || x?.id === ws.links.productionId) : null;
    if (prod?.setup) out.production = { title: prod.setup.title, date: prod.setup.date, venue: prod.setup.venue, city: [prod.setup.city, prod.setup.state].filter(Boolean).join(', '), capacity: prod.setup.capacity };
  })().catch(() => undefined));
  tasks.push(planFacts(plans).then(p => { out.plan = p; }).catch(() => undefined));
  out.contractsSigned = ws.contracts.filter(c => c.status === 'COMPLETED').length;
  await Promise.all(tasks);
  return out;
}

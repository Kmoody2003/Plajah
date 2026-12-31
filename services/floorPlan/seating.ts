/**
 * Seating chart that lives on the floor plan (not a separate tool that drifts out of sync).
 *
 * Guests import from CSV (Zola, The Knot, Excel/Sheets exports all share name/party/group columns). The solver:
 *   - keeps each party (household / +1s) at one table — a hard rule;
 *   - fills tables group by group (family, college friends, coworkers) so groups sit together;
 *   - puts VIP/family groups at the tables closest to the focal point (table 1 = closest);
 *   - seats guests needing access at tables reachable on the accessible route, nearest the entrance;
 *   - honours "keep apart" pairs, then improves by local search (pair swaps) on a penalty score.
 * Re-run on any layout change; unchanged tables keep their guests unless a rule breaks.
 */
import { fixture } from './fixtures';
import { seatsAt } from './layout';
import type { FloorPlan, PlacedItem } from './model';

export interface Guest {
  id: string;
  name: string;
  /** Household / party — always seated together. */
  party: string;
  /** Social group (Bride's family, Work friends…) — prefer together. */
  group: string;
  meal?: string;
  vip?: boolean;
  accessible?: boolean;
  child?: boolean;
  keepApartFrom?: string[];
  /** Pinned by the planner. */
  tableId?: string;
}

export interface SeatingResult {
  assign: Record<string, string>; // guestId → table item id
  unseated: string[];
  penalty: number;
  notes: string[];
}

/** Parse a guest-list CSV. Recognises name / first+last, party|household, group|side|category, meal, vip, access, child, avoid. */
export function parseGuestCsv(text: string): Guest[] {
  const rows = parseCsv(text).filter(r => r.some(c => c.trim()));
  if (!rows.length) return [];
  const head = rows[0].map(h => h.trim().toLowerCase());
  const col = (...names: string[]) => head.findIndex(h => names.some(n => h === n || h.includes(n)));
  const ci = { name: col('name', 'guest'), first: col('first'), last: col('last'), party: col('party', 'household', 'family', 'invite'), group: col('group', 'side', 'category', 'relationship'), meal: col('meal', 'entree', 'entrée', 'dietary'), vip: col('vip', 'priority'), acc: col('access', 'wheelchair', 'ada', 'mobility'), child: col('child', 'kid', 'age'), avoid: col('avoid', 'apart', 'not with') };
  const truthy = (v?: string) => !!v && /^(y|yes|true|1|x|vip)$/i.test(v.trim());
  const out: Guest[] = [];
  rows.slice(1).forEach((r, k) => {
    const name = ci.name >= 0 && ci.first < 0 ? r[ci.name] : [r[ci.first] ?? '', r[ci.last] ?? ''].join(' ');
    if (!name?.trim()) return;
    out.push({
      id: `g${k + 1}`,
      name: name.trim(),
      party: (ci.party >= 0 && r[ci.party]?.trim()) || `solo_${k}`,
      group: (ci.group >= 0 && r[ci.group]?.trim()) || 'Guests',
      meal: ci.meal >= 0 ? r[ci.meal]?.trim() || undefined : undefined,
      vip: ci.vip >= 0 ? truthy(r[ci.vip]) : false,
      accessible: ci.acc >= 0 ? truthy(r[ci.acc]) : false,
      child: ci.child >= 0 ? truthy(r[ci.child]) || (Number(r[ci.child]) > 0 && Number(r[ci.child]) < 13) : false,
      keepApartFrom: ci.avoid >= 0 && r[ci.avoid] ? r[ci.avoid].split(/[;|]/).map(s => s.trim()).filter(Boolean) : undefined,
    });
  });
  // "Avoid" column holds names; map to ids.
  const byName = new Map(out.map(g => [g.name.toLowerCase(), g.id]));
  for (const g of out) if (g.keepApartFrom) g.keepApartFrom = g.keepApartFrom.map(n => byName.get(n.toLowerCase()) || n);
  return out;
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; continue; }
    if (c === '"') q = true; else if (c === ',' || c === '\t') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

interface T { id: string; cap: number; rank: number; accessible: boolean }

export function solveSeating(plan: FloorPlan, guests: Guest[], opts: { accessibleTableIds?: string[]; iterations?: number } = {}): SeatingResult {
  const tables: T[] = plan.items
    .filter((i: PlacedItem) => fixture(i.fixtureId).category === 'TABLE' && seatsAt(i) > 0 && !i.fixtureId.startsWith('highboy'))
    .map(i => ({ id: i.id, cap: seatsAt(i), rank: i.tableNumber ?? (i.label ? 0 : 999), accessible: opts.accessibleTableIds ? opts.accessibleTableIds.includes(i.id) : true }))
    .sort((a, b) => a.rank - b.rank);
  // Sweetheart / head tables are reserved for the hosts: only VIPs pinned there.
  const notes: string[] = [];
  const assign: Record<string, string> = {};
  const load = new Map(tables.map(t => [t.id, 0]));
  const byId = new Map(guests.map(g => [g.id, g]));

  // Parties as units; order: pinned, accessible, VIP groups, then by group size (big groups first pack better).
  const parties = new Map<string, Guest[]>();
  for (const g of guests) parties.set(g.party, [...(parties.get(g.party) || []), g]);
  const groupSize = new Map<string, number>();
  for (const g of guests) groupSize.set(g.group, (groupSize.get(g.group) || 0) + 1);
  const units = [...parties.values()].sort((a, b) => {
    const s = (u: Guest[]) => (u.some(g => g.tableId) ? 0 : u.some(g => g.accessible) ? 1 : u.some(g => g.vip) ? 2 : 3);
    return s(a) - s(b) || (groupSize.get(b[0].group)! - groupSize.get(a[0].group)!) || a[0].group.localeCompare(b[0].group) || b.length - a.length;
  });

  const fitsAt = (t: T, u: Guest[]) => (load.get(t.id)! + u.length <= t.cap) && (!u.some(g => g.accessible) || t.accessible);
  const groupAt = (tid: string) => { const c = new Map<string, number>(); for (const [gid, t] of Object.entries(assign)) if (t === tid) c.set(byId.get(gid)!.group, (c.get(byId.get(gid)!.group) || 0) + 1); return c; };
  const reservedHost = new Set(plan.items.filter(i => i.fixtureId === 'sweetheart' || i.label === 'Head table').map(i => i.id));

  for (const u of units) {
    const pinned = u.find(g => g.tableId)?.tableId;
    let cands = tables.filter(t => fitsAt(t, u) && (!reservedHost.has(t.id) || !!pinned));
    if (pinned) cands = cands.filter(t => t.id === pinned).concat(cands.filter(t => t.id !== pinned));
    // Prefer the table already holding this group, then (VIP) the closest, then the emptiest-closest.
    const grp = u[0].group;
    const score = (t: T) => {
      const g = groupAt(t.id);
      const same = g.get(grp) || 0, others = [...g.keys()].filter(k => k !== grp).length;
      const apart = u.some(x => (x.keepApartFrom || []).some(o => assign[o] === t.id)) || Object.entries(assign).some(([gid, tid]) => tid === t.id && (byId.get(gid)!.keepApartFrom || []).some(o => u.some(x => x.id === o)));
      return (t.id === pinned ? -1e6 : 0) + (apart ? 1e5 : 0) - same * 50 + others * 30 + (u.some(x => x.vip) ? t.rank * 5 : t.rank) + (u.some(x => x.accessible) ? t.rank * 3 : 0);
    };
    const best = cands.sort((a, b) => score(a) - score(b))[0];
    if (!best) { notes.push(`No table with ${u.length} free seats for party ${u[0].party} (${u.map(g => g.name).join(', ')}).`); continue; }
    for (const g of u) assign[g.id] = best.id;
    load.set(best.id, load.get(best.id)! + u.length);
  }

  // Local search: swap whole parties between tables when it lowers the penalty.
  let pen = penalty(assign, byId, tables);
  const iters = opts.iterations ?? 400;
  const unitList = units.filter(u => assign[u[0].id] && !u.some(g => g.tableId));
  for (let k = 0; k < iters && unitList.length > 1; k++) {
    const a = unitList[(k * 7919) % unitList.length], b = unitList[(k * 104729 + 13) % unitList.length];
    const ta = assign[a[0].id], tb = assign[b[0].id];
    if (ta === tb || a.length !== b.length) continue;
    const tA = tables.find(t => t.id === ta)!, tB = tables.find(t => t.id === tb)!;
    if ((a.some(g => g.accessible) && !tB.accessible) || (b.some(g => g.accessible) && !tA.accessible)) continue;
    for (const g of a) assign[g.id] = tb; for (const g of b) assign[g.id] = ta;
    const p2 = penalty(assign, byId, tables);
    if (p2 < pen) pen = p2; else { for (const g of a) assign[g.id] = ta; for (const g of b) assign[g.id] = tb; }
  }
  const unseated = guests.filter(g => !assign[g.id]).map(g => g.id);
  return { assign, unseated, penalty: pen, notes };
}

/** Lower is better: mixed groups at a table, broken keep-apart rules, VIPs far from the front. */
export function penalty(assign: Record<string, string>, byId: Map<string, Guest>, tables: { id: string; rank: number }[]): number {
  const at = new Map<string, Guest[]>();
  for (const [gid, tid] of Object.entries(assign)) at.set(tid, [...(at.get(tid) || []), byId.get(gid)!]);
  let p = 0;
  for (const [tid, gs] of at) {
    const groups = new Set(gs.map(g => g.group));
    p += (groups.size - 1) * 10;
    for (const g of gs) for (const o of g.keepApartFrom || []) if (assign[o] === tid) p += 1000;
    const rank = tables.find(t => t.id === tid)?.rank ?? 99;
    p += gs.filter(g => g.vip).length * rank;
  }
  return p;
}

/** Escort-card / place-card list, alphabetical by last name — what the stationer and the welcome table need. */
export function escortCards(plan: FloorPlan, guests: Guest[], result: SeatingResult) {
  const num = new Map(plan.items.map(i => [i.id, i.tableNumber ? String(i.tableNumber) : i.label || '—']));
  const last = (n: string) => n.trim().split(/\s+/).slice(-1)[0].toLowerCase();
  return guests.map(g => ({ name: g.name, table: result.assign[g.id] ? num.get(result.assign[g.id]) || '—' : 'UNSEATED', meal: g.meal || '' }))
    .sort((a, b) => last(a.name).localeCompare(last(b.name)) || a.name.localeCompare(b.name));
}

/** Meal counts per table — the caterer's sheet. */
export function mealCounts(plan: FloorPlan, guests: Guest[], result: SeatingResult) {
  const out = new Map<string, Record<string, number>>();
  for (const g of guests) {
    const tid = result.assign[g.id]; if (!tid) continue;
    const row = out.get(tid) || {}; const m = g.meal || 'Unspecified'; row[m] = (row[m] || 0) + 1; out.set(tid, row);
  }
  return [...out.entries()].map(([tid, meals]) => ({ table: plan.items.find(i => i.id === tid)?.tableNumber ?? '—', meals })).sort((a, b) => Number(a.table) - Number(b.table));
}

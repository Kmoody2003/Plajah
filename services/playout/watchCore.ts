// watchCore — who is told when a station's machines need a person (routes/fastWatch.ts). Pure: a document in, a document
// and messages out. Three rules keep the phone quiet: what mends itself within seconds never rings, everything that goes
// wrong at once is one message, and whoever says "I've got it" stops it for everybody else.
export type Level = 'now' | 'today' | 'know';
export type How = 'sending' | 'app' | 'email' | 'text' | 'nobody';
export interface Trouble { key: string; level: Level; title: string; text: string; due?: number | null }
export interface Person { id: string; name: string; email?: string; phone?: string; /** 0 is Sunday. */ days: number[]; from: string; to: string; morning?: boolean }
export interface Machine { id: string; name: string; kind: string; made: number; seen: number; /** It said it was being switched off. */ bye?: number }
export interface Told { who: string; name: string; at: number; level: Level; how: How }
export interface Alarm extends Trouble { id: string; machine: string; since: number; seen: number; told: Told[]; took?: { who: string; name: string; at: number } | null; ended?: number | null; times: number }
export interface Past { at: number; to: number; machine: string; title: string; level: Level; took?: string; told: number }
export interface Watch { v: 1; name: string; tz: string; wait: number; morning: string; people: Person[]; machines: Machine[]; open: Alarm[]; log: Past[]; invites: Array<{ code: string; until: number }>; lastMorning?: string }
export interface Send { who: string; how: 'alarm' | 'fixed' | 'morning'; level: Level; title: string; body: string; alarms: string[] }

const MIN = 60_000; /** How long something must last before a phone rings. */ export const SETTLE = 20_000; /** A machine checks in every half minute. */ export const SILENT = 100_000;
export const emptyWatch = (name: string, tz: string): Watch => ({ v: 1, name, tz, wait: 5, morning: '07:30', people: [], machines: [], open: [], log: [], invites: [] });
const parts = (at: number, tz: string) => { const f = (z: string) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: z, hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at).map((p) => [p.type, p.value])); let p; try { p = f(tz); } catch { p = f('UTC'); } return { day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` }; };
export const clockIn = (at: number, tz: string): string => { const o = { hour: 'numeric', minute: '2-digit' } as const; try { return new Date(at).toLocaleTimeString('en-US', { ...o, timeZone: tz }); } catch { return new Date(at).toLocaleTimeString('en-US', { ...o, timeZone: 'UTC' }); } };
/** Are these somebody's hours? 22:00 to 06:00 belongs to the day it begins on; the same time twice is the whole day. */
export const onDuty = (p: Person, at: number, tz: string): boolean => { const n = parts(at, tz); if (p.from === p.to) return p.days.includes(n.day); if (p.from < p.to) return p.days.includes(n.day) && n.hm >= p.from && n.hm < p.to; return n.hm >= p.from ? p.days.includes(n.day) : n.hm < p.to && p.days.includes((n.day + 6) % 7); };
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)); const live = (a: Alarm) => !a.ended;
const lasted = (ms: number) => ms < 90_000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : ms < 90 * MIN ? `${Math.round(ms / MIN)} minutes` : `${Math.round(ms / (60 * MIN))} hours`;

/** What a machine says is wrong with it now. Whatever it no longer mentions is over. */
export function checkIn(was: Watch, machine: string, t: Trouble[], now: number, bye = false): Watch {
  const w = clone(was); const m = w.machines.find((x) => x.id === machine); if (!m) return w; m.seen = now; m.bye = bye ? now : undefined; const said = new Map((bye ? [] : t).map((x) => [`${machine}:${x.key}`, x]));
  for (const a of w.open.filter((x) => x.machine === machine)) { const n = said.get(a.id); if (!n) { if (live(a)) a.ended = now; continue; } said.delete(a.id); if (a.ended) { a.ended = null; a.times++; } Object.assign(a, { title: n.title, text: n.text, level: n.level, due: n.due ?? null, seen: now }); }
  for (const [id, n] of said) w.open.push({ ...n, due: n.due ?? null, id, machine, since: now, seen: now, told: [], times: 1 }); return w;
}
/** Looks at the clock: who has to be told what. `awake`: since when this server has been able to hear anybody. */
export function step(was: Watch, now: number, awake: number): { watch: Watch; sends: Send[] } {
  const w = clone(was); const out: Send[] = []; const person = (id: string) => w.people.find((p) => p.id === id); const tell = (p: Person, how: Send['how'], level: Level, a: Alarm[], title: string, body: string) => { out.push({ who: p.id, how, level, title, body, alarms: a.map((x) => x.id) }); if (how === 'alarm') for (const x of a) x.told.push({ who: p.id, name: p.name, at: now, level, how: 'sending' }); };
  for (const m of w.machines) { const id = `${m.id}:gone`; const a = w.open.find((x) => x.id === id); const gone = m.seen > 0 && !m.bye && now - Math.max(m.seen, awake) > SILENT; if (gone && (!a || a.ended)) { if (a) { a.ended = null; a.times++; a.seen = now; } else w.open.push({ id, key: 'gone', machine: m.id, level: 'now', title: `${m.name} does not answer`, text: 'It may be off, or have no internet. What it sends may be off the air.', due: null, since: m.seen, seen: now, told: [], times: 1 }); } else if (!gone && a && live(a) && now - m.seen <= SILENT) a.ended = now; }
  // One that said it had it, and an hour later it is still there.
  for (const a of w.open) if (live(a) && a.took && now - a.took.at > 60 * MIN && a.level === 'now') a.took = null;
  const duty = w.people.filter((p) => onDuty(p, now, w.tz)); const ring = duty.length ? duty : w.people; const wait = w.wait * MIN;
  const due = new Map<string, Alarm[]>(); for (const a of w.open) {
    // A machine that is gone has one thing wrong with it.
    if (a.key !== 'gone' && w.open.some((x) => x.id === `${a.machine}:gone` && live(x))) continue;
    if (!live(a) || a.took || now - a.since < (a.key === 'gone' ? 0 : SETTLE)) continue; if (a.level === 'now' && ring.length) { const t = a.told.filter((x) => x.level === 'now'); const last = t[t.length - 1]; const gap = !last || last.how === 'nobody' && t.length < ring.length ? 0 : t.length < ring.length ? wait : 3 * wait; if (last && now - last.at < gap || t.length >= 40) continue; const p = ring[t.length % ring.length]; due.set(p.id, [...(due.get(p.id) ?? []), a]); }
    else if (a.level === 'today' && duty.length && !a.told.length) due.set(duty[0].id, [...(due.get(duty[0].id) ?? []), a]);
  }
  const words = (a: Alarm) => `${a.text}${a.due && a.due > now ? ` At ${clockIn(a.due, w.tz)}.` : ''}`; const order = (v: Alarm[]) => v.sort((x, y) => Number(y.level === 'now') - Number(x.level === 'now') || Number(y.key === 'gone') - Number(x.key === 'gone') || (x.due ?? 0) - (y.due ?? 0));
  for (const [id, l] of due) { const v = order(l); const a = v[0]; tell(person(id)!, 'alarm', a.level, v, `${w.name}: ${a.title}`, v.length > 1 ? `${words(a)} Also: ${v.slice(1, 4).map((x) => x.title).join('. ')}${v.length > 4 ? `, and ${v.length - 4} more` : ''}.` : words(a)); }
  // It is over: whoever was woken is told, once, and it goes to the log.
  const over = w.open.filter((a) => a.ended && now - a.ended > 60_000); const glad = new Map<string, Alarm[]>(); for (const a of over) for (const p of new Set(a.told.filter((t) => t.level === 'now' && t.how !== 'nobody').map((t) => t.who))) if (person(p)) glad.set(p, [...(glad.get(p) ?? []), a]);
  for (const [id, v] of glad) tell(person(id)!, 'fixed', 'know', v, `${w.name}: fine again`, `${v.map((a) => a.title).slice(0, 3).join('. ')}. It lasted ${lasted(Math.max(...v.map((a) => a.ended! - a.since)))}.`);
  if (over.length) { w.log = [...over.map((a) => ({ at: a.since, to: a.ended!, machine: w.machines.find((m) => m.id === a.machine)?.name ?? '', title: a.title, level: a.level, ...(a.took ? { took: a.took.name } : {}), told: a.told.length })), ...w.log].slice(0, 200); w.open = w.open.filter((a) => !over.includes(a)); }
  const n = parts(now, w.tz); if (n.hm >= w.morning && w.lastMorning !== n.date) { const first = !w.lastMorning; w.lastMorning = n.date; const night = w.log.filter((x) => x.to > now - 24 * 60 * MIN), still = w.open.filter(live); if (!first && (night.length || still.length)) for (const p of w.people.filter((x) => x.morning)) tell(p, 'morning', 'know', [], `${w.name}: the last day`, `${night.length ? `${night.length === 1 ? 'One thing went' : `${night.length} things went`} wrong and ${night.length === 1 ? 'is' : 'are'} fine again` : 'Nothing new went wrong'}. ${still.length ? `Still open: ${order(still).slice(0, 3).map((a) => a.title).join('. ')}.` : 'Nothing is waiting for you.'}`); }
  return { watch: w, sends: out };
}
/** How a message arrived. "nobody": the next person is asked at once. */
export function delivered(was: Watch, s: Send, at: number, how: How): Watch { const w = clone(was); for (const a of w.open) if (s.alarms.includes(a.id)) for (const t of a.told) if (t.who === s.who && t.at === at && t.how === 'sending') t.how = how; return w; }
/** "I've got it." */
export function take(was: Watch, who: { id: string; name: string }, now: number, ids?: string[]): Watch { const w = clone(was); for (const a of w.open) if (live(a) && !a.took && (!ids || ids.includes(a.id))) a.took = { who: who.id, name: who.name, at: now }; return w; }

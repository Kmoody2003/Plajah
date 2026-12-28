// series — episodes in their order, and days and weeks to use again.
import { DAY_SEC, abs, addDays, airingsOf, at12, copyOf, forbids, nextUp, settle, showOf, weekdayOf, type Ads, type Airing, type Block, type Day, type Film, type PlanSlot, type Rules, type Series } from './weekPlan';

// ---- finding them
const EPISODE: RegExp[] = [/^(.*?)[\s:,(_-]*\bs(?:eason)?\s*(\d{1,2})\s*[.\-_ ]?\s*e(?:p(?:isode)?)?\s*(\d{1,3})\b/i, /^(.*?)[\s:,(_-]*\b(\d{1,2})x(\d{1,3})\b/i, /^(.*?)[\s:,(_-]*\b(?:episode|ep|chapter|part|folge|teil|cap[ií]tulo|no|#)[\s.#]*(\d{1,3})\b/i];
/** Which number of which series a title says it is. */
export function episodeOf(title: string): { name: string; n: number } | null { for (const re of EPISODE) { const m = re.exec(title); if (m && m[1].trim().length > 1) return { name: m[1].replace(/[\s:,(_-]+$/, '').trim(), n: m[3] ? +m[2] * 1000 + +m[3] : +m[2] }; } return null; }
/** Series the titles give away, that nobody made yet. */
export function likely(films: Film[], have: Series[] = []): Array<{ name: string; eps: string[] }> { const used = new Set(have.flatMap((s) => s.eps)); const m = new Map<string, Array<{ n: number; f: Film; name: string }>>(); for (const f of films) { const e = !used.has(f.id) && episodeOf(f.title); if (e) m.set(e.name.toLowerCase(), [...(m.get(e.name.toLowerCase()) ?? []), { ...e, f }]); } return [...m.values()].filter((l) => l.length > 1).map((l) => ({ name: l[0].name, eps: l.sort((a, b) => a.n - b.n || a.f.title.localeCompare(b.f.title)).map((x) => x.f.id) })).sort((a, b) => b.eps.length - a.eps.length); }

// ---- into the days
const mark = (b: Block, s: Series, run: 1 | 2): Block => ({ ...b, series: s.id, run, pin: b.start, slots: b.slots.map((x, i) => (i ? x : { ...x, planSeries: s.id, planRun: run })) });
export interface LayOptions { films: Film[]; rules: Rules; adsFor: (f: Film) => Ads; /** Airings outside these days. */ other: Airing[]; now?: { date: string; sec: number }; /** Shows without a time of their own give way. */ clear?: boolean; /** Only this one. */ only?: string }
/** Puts the right episode in every place of every series. A place somebody moved stays moved; only what is in it changes. */
export function lay(days: Day[], o: LayOptions): { days: Day[]; added: number; notes: string[] } {
  const lib = new Map(o.films.map((f) => [f.id, f])); const plan = [...days].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ ...d, blocks: [...d.blocks] })); const notes = new Set<string>(); let added = 0; const begun = (d: string, t: number) => !!o.now && (d < o.now.date || d === o.now.date && t < o.now.sec);
  for (const s of o.rules.series ?? []) {
    if (o.only && s.id !== o.only || !s.eps.length) continue; const mine = (d: Day, run: 1 | 2) => d.blocks.filter((b) => b.series === s.id && b.run === run); const air = [...o.other, ...plan.flatMap((d) => airingsOf([{ ...d, blocks: d.blocks.filter((b) => b.series !== s.id || b.run !== 1 || begun(d.date, b.start)) }]))].filter((a) => a.series === s.id);
    const put = (d: Day, f: Film, at: number, run: 1 | 2, old?: Block): boolean => {
      const b = mark(showOf(f, o.adsFor(f), d.date, at), s, run); if (old) b.pin = old.pin ?? at; const rest = d.blocks.filter((x) => x.key !== old?.key); const way = rest.filter((x) => x.start < at + b.sec && x.start + x.sec > at); const hard = way.find((x) => !o.clear || x.fixed || x.pin != null || x.kind !== 'show' || begun(d.date, x.start)); const when = `${new Date(`${d.date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long' })}, ${at12(at)}`;
      if (at + b.sec > DAY_SEC) { notes.add(`${f.title} is too long for ${when}: it would run past midnight.`); return false; } const no = forbids(f, o.rules, d.date, at, 0); if (no) { notes.add(`${f.title} ${no}, so ${s.name} is missing on ${when}.`); return false; }
      if (hard && !old) { notes.add(`${hard.title} is in the way of ${s.name} on ${when}.`); return false; } if (old && old.id === f.id) return true; d.blocks = settle([...rest.filter((x) => !way.includes(x) || (old && (!o.clear || x.fixed || x.pin != null || x.kind !== 'show' || begun(d.date, x.start)))), b]); added++; return true; };
    for (const d of plan) {
      const on = s.days.includes(weekdayOf(d.date)); const there = mine(d, 1).sort((a, b) => a.start - b.start); let t = s.at; const spots: Array<{ at: number; old?: Block }> = there.filter((b) => !begun(d.date, b.start)).map((b) => ({ at: b.start, old: b })); if (on && there.length) t = Math.max(t, ...there.map((b) => b.start + b.sec)); const want = on ? s.count - there.length : 0;
      for (let i = 0; i < Math.max(0, want); i++) spots.push({ at: -1 });
      for (const p of spots) { const at = p.old ? p.at : t; if (begun(d.date, at)) continue; const n = nextUp(s, abs(d.date, at) + 0.5, air); if (n < 0) { if (p.old) d.blocks = d.blocks.filter((x) => x.key !== p.old!.key); notes.add(`${s.name} is over: all ${s.eps.length} episodes have aired.`); continue; } const f = lib.get(s.eps[n]); if (!f?.url) { notes.add(`Episode ${n + 1} of ${s.name} is not in your library any more.`); continue; }
        if (put(d, f, at, 1, p.old)) { air.push({ id: f.id, at: abs(d.date, at), series: s.id, run: 1 }); const b = mine(d, 1).find((x) => x.id === f.id && x.start >= at); if (!p.old && b) t = b.start + b.sec; } }
    }
    if (s.rerun) for (const d of plan) { const from = abs(addDays(d.date, -s.rerun.after), 0); const l = air.filter((a) => a.run === 1 && a.at >= from && a.at < from + DAY_SEC).sort((a, b) => a.at - b.at); const old = mine(d, 2).filter((b) => !begun(d.date, b.start)).sort((a, b) => a.start - b.start); const gone = mine(d, 2).length - old.length; let t = s.rerun.at; l.slice(gone).forEach((a, i) => { const f = lib.get(a.id), at = old[i]?.start ?? t; if (!f?.url || begun(d.date, at) || abs(d.date, at) <= a.at) return; if (put(d, f, at, 2, old[i])) { const b = mine(d, 2).find((x) => x.id === f.id); if (b) t = b.start + b.sec; } }); const more = new Set(old.slice(Math.max(0, l.length - gone)).map((b) => b.key)); if (more.size) d.blocks = d.blocks.filter((b) => !more.has(b.key)); }
  }
  return { days: plan, added, notes: [...notes] };
}

// ---- days and weeks to use again
/** A show with breaks that fit the room it had, so that nothing after it moves. */
function roomy(f: Film, ads: Ads, date: string, at: number, room?: number): Block { const b = showOf(f, ads, date, at); if (!room || b.sec <= room || !b.breaks) return b; const each = Math.floor((room - Math.ceil(f.sec)) / b.breaks); return showOf(f, { ...ads, breakSec: each >= 10 ? each : 0 }, date, at); }
/** A show by its film and its time; music and idents as they are. */
export interface Piece { at: number; /** How long it was with its breaks: a copy takes no more. */ sec?: number; id?: string; pin?: 1; series?: string; run?: 1 | 2; slots?: PlanSlot[]; title?: string }
export interface Mould { id: string; name: string; /** One day, or a week by weekday. */ days: Array<{ wd: number | null; l: Piece[] }> }
/** Fan votes and live shows belong to their date and are not part of it. */
export function mouldOf(name: string, days: Day[]): Mould { return { id: `t${Date.now().toString(36)}`, name, days: days.map((d) => ({ wd: days.length > 1 ? weekdayOf(d.date) : null, l: settle(d.blocks).filter((b) => !b.fixed).map((b): Piece => ({ at: b.start, ...(b.pin != null ? { pin: 1 as const } : {}), ...(b.kind === 'show' && b.id ? { id: b.id, sec: b.sec } : { slots: b.slots, title: b.title }), ...(b.series ? { series: b.series, run: b.run } : {}) })) })) }; }
export function cast(m: Mould, dates: string[], o: { films: Film[]; adsFor: (f: Film) => Ads; day: (d: string) => Day; now?: { date: string; sec: number } }): { days: Day[]; missing: number } {
  const lib = new Map(o.films.map((f) => [f.id, f])); let missing = 0; const days = dates.flatMap((date): Day[] => { const from = m.days.find((d) => d.wd == null || d.wd === weekdayOf(date)); if (!from || o.now && date < o.now.date) return []; const least = o.now?.date === date ? o.now.sec : 0; const keep = o.day(date).blocks.filter((b) => b.fixed || b.start < least); const l: Block[] = [];
    for (const p of from.l) { if (p.at < least) continue; const f = p.id ? lib.get(p.id) : undefined; let b: Block; if (p.id) { if (!f) { missing++; continue; } b = roomy(f, o.adsFor(f), date, p.at, p.sec); if (p.series) b = { ...b, series: p.series, run: p.run, slots: b.slots.map((x, i) => (i ? x : { ...x, planSeries: p.series, planRun: p.run })) }; } else { const sec = (p.slots ?? []).reduce((n, s) => n + (s.videoDurationSeconds || s.adDurationSeconds || s.bumperDurationSeconds || 0), 0); b = copyOf({ key: '', kind: p.slots?.[0]?.type === 'FM_BLOCK' || p.slots?.[0]?.type === 'GENERATIVE' ? 'music' : 'break', title: p.title ?? '', start: p.at, sec, film: sec, breaks: 0, slots: p.slots ?? [] }, date, p.at); } if (p.pin) b.pin = p.at; if (keep.some((k) => k.start < b.start + b.sec && k.start + k.sec > b.start)) continue; l.push(b); }
    return [{ date, blocks: settle([...keep, ...l]), from: 'date' }]; }); return { days, missing };
}

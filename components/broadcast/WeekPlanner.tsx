import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Check, Clock, CopyPlus, FileInput, HeartHandshake, ListOrdered, Library, ListChecks, Minus, Music2, Pin, Plus, Radio, RefreshCw, Shuffle, SlidersHorizontal, Sparkles, Trash2, Undo2, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { FastChannelSchedule } from '../../types';
import { Button, IconButton, Input } from '../ui';
import { zonedDateKey } from '../../services/fast/voteSchedule';
import { now as clockNow, secondsSinceZonedMidnight, zonesDiffer } from '../../services/platformClock';
import {
  DAY_SEC, RULES, addDays, ago, airingsOf, at12, check, closeUp, compare, copyOf, dayOf, fillSoftly, forbids, holes, instead, partAt, place, publish, remove, showOf, snap, tagsOf, weekdayOf,
  type Airing, type Block, type Day, type Film, type FilmRule, type Filled, type Hole, type Part, type Rules, type Trouble,
} from '../../services/fast/weekPlan';
import { Chip, Over, Sheet } from './Sheet';
import ListSheet from './ListSheet';
import ReuseSheet from './ReuseSheet';
import SeriesSheet from './SeriesSheet';
import { cast, lay, type Mould } from '../../services/fast/series';
import './controlRoom.css';
import './weekPlanner.css';

/**
 * WeekPlanner — a channel's week, to scale, and the rules that fill it.
 *
 * Everything here is a draft until it is published: the channel, the guide and the playout server keep following the
 * published schedule. The rules only propose; a person keeps the proposal, asks for another or takes it back.
 */

/** Private to the station: rules can hold what was paid for, so they do not belong in the public schedule. */
type Air = [string, number, (1 | 2)?, string?];
export interface PlannerMemory { rules?: Rules; draft?: Record<string, Day>; /** What aired, by date: [film, second]. */ aired?: Record<string, Air[]>; /** Days and weeks to use again. */ moulds?: Mould[]; /** Which film a name in somebody else's list means; '': none of ours. */ names?: Record<string, string> }
export interface PlannerStore { load: () => Promise<PlannerMemory | null>; save: (m: PlannerMemory) => Promise<void> }
interface Props {
  schedule: FastChannelSchedule; films: Film[]; store: PlannerStore; name?: string;
  /** Applies the change to the newest schedule there is, so that nobody else's work is lost, and saves it. */
  onPublish: (change: (latest: FastChannelSchedule) => FastChannelSchedule) => Promise<void>;
}
interface Picked { date: string; key: string }
interface Drag { block: Block; from?: string; x: number; y: number; at?: { date: string; sec: number } }

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const dayNo = (d: string) => Number(d.slice(8)); const monthOf = (d: string) => MONTHS[Number(d.slice(5, 7)) - 1];
const longDate = (d: string) => `${DAYS[weekdayOf(d)]} ${dayNo(d)} ${monthOf(d)}`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const hhmmss = (t: number) => [t / 3600, (t % 3600) / 60, t % 60].map((x) => String(Math.floor(x)).padStart(2, '0')).join(':');
const secOf = (v: string) => { const [h, m, s] = v.split(':').map(Number); return (h || 0) * 3600 + (m || 0) * 60 + (s || 0); };
const length = (s: number) => { const m = Math.round(s / 60); return s < 90 ? `${Math.round(s)} s` : m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`; };
const ZOOMS = [30, 46, 72, 120];

const Poster: React.FC<{ src?: string; name?: string }> = ({ src, name }) => <span className="cr-thumb wk-poster">{name && <b aria-hidden="true">{name.replace(/^(the|a|an) /i, '')[0]}</b>}{src && <img src={src} alt="" loading="lazy" draggable={false} onError={(e) => { e.currentTarget.style.display = 'none'; }} />}</span>;

const WeekPlanner: React.FC<Props> = ({ schedule, films: library, store, name, onPublish }) => {
  const tz = schedule.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [tick, setTick] = useState(() => clockNow()); useEffect(() => { const t = setInterval(() => setTick(clockNow()), 15_000); return () => clearInterval(t); }, []);
  const today = zonedDateKey(tick, tz), nowSec = Math.floor(secondsSinceZonedMidnight(tick, tz));
  const [from, setFrom] = useState(today); const [one, setOne] = useState(0);
  const [rules, setRules] = useState<Rules>(() => ({ ...RULES, ads: { breakSec: schedule.commercialFree ? 0 : schedule.adDurationSeconds || 60, everySec: (schedule.adFrequencyMinutes || 25) * 60 } }));
  const [draft, setDraft] = useState<Record<string, Day>>({}); const [past, setPast] = useState<Array<{ draft: Record<string, Day>; what: string }>>([]);
  const [aired, setAired] = useState<NonNullable<PlannerMemory['aired']>>({}); const [ready, setReady] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null); const [gap, setGap] = useState<{ date: string; hole: Hole } | null>(null);
  const [sheet, setSheet] = useState<'rules' | 'publish' | 'fill' | 'library' | 'look' | 'lists' | 'series' | 'reuse' | null>(null); const [moulds, setMoulds] = useState<Mould[]>([]); const [names, setNames] = useState<Record<string, string>>({});
  const [idea, setIdea] = useState<{ before: Record<string, Day>; dates: string[]; redo: boolean; n: number; got: Filled } | null>(null); const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(1); const [q, setQ] = useState(''); const [drag, setDrag] = useState<Drag | null>(null); const [say, setSay] = useState<{ text: string; bad?: boolean } | null>(null);
  const [narrow, setNarrow] = useState(false); const root = useRef<HTMLDivElement>(null); const board = useRef<HTMLDivElement>(null); const px = ZOOMS[zoom];
  useLayoutEffect(() => { const o = new ResizeObserver(([e]) => setNarrow(e.contentRect.width < 820)); if (root.current) o.observe(root.current); return () => o.disconnect(); }, []);
  useEffect(() => { if (!say) return; const t = setTimeout(() => setSay(null), 6000); return () => clearTimeout(t); }, [say]);

  // ---- what is published, and the draft over it
  const live = useMemo(() => { const m = new Map<string, Day>(); return (d: string) => { let x = m.get(d); if (!x) m.set(d, (x = dayOf(schedule, d))); return x; }; }, [schedule]);
  const day = useCallback((d: string): Day => draft[d] ?? live(d), [draft, live]);
  const dates = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(from, i)), [from]); const week = useMemo(() => dates.map(day), [dates, day]); const shown = narrow ? [dates[one]] : dates;
  const begun = useCallback((date: string, b: { start: number }) => date < today || (date === today && b.start <= nowSec), [today, nowSec]);

  // What was planned once stays known: yesterday's plan is what aired, even after the schedule changes.
  useEffect(() => { let on = true; store.load().catch(() => null).then((m) => { if (!on) return; if (m?.rules) setRules({ ...RULES, ...m.rules }); if (m?.names) setNames(m.names); if (m?.moulds) setMoulds(m.moulds); if (m?.draft) setDraft(Object.fromEntries(Object.entries(m.draft as Record<string, Day>).filter(([d]) => d >= today))); const a = { ...(m?.aired ?? {}) }; const last = Object.keys(a).sort().pop(); for (let d = last && last > addDays(today, -30) ? addDays(last, 1) : addDays(today, -14); d < today; d = addDays(d, 1)) a[d] = live(d).blocks.filter((b) => b.id && b.kind === 'show').map((b) => (b.series ? [b.id!, b.start, b.run, b.series] : [b.id!, b.start])); for (const d of Object.keys(a)) if (d < addDays(today, -400)) delete a[d]; setAired(a); setReady(true); }); return () => { on = false; }; }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = useRef<PlannerMemory>({}); keep.current = { rules, draft: idea ? idea.before : draft, aired, names, moulds };
  useEffect(() => { if (!ready) return; const t = setTimeout(() => store.save(keep.current).catch(() => setSay({ text: 'Your draft could not be kept. Publish it before you close this page.', bad: true })), 900); return () => clearTimeout(t); }, [rules, draft, aired, names, moulds, ready, store, idea]);

  // Films the schedule plays count as the library's too, so that a channel without one can still be planned.
  const films = useMemo(() => {
    const m = new Map(library.map((f) => [f.id, f]));
    for (const list of [schedule.slots ?? [], ...Object.values(schedule.weeklySlots ?? {}), ...Object.values(schedule.dateSlots ?? {})]) { const total = new Map<string, number>(); for (const s of list) if (s?.videoId && s.videoUrl && !(s as any).voteRoundId) total.set(s.videoId, Math.max(total.get(s.videoId) ?? 0, ((s as any).videoStartSec || 0) + (Number(s.videoDurationSeconds) || 0))); for (const s of list) if (s?.videoId && total.has(s.videoId) && !m.has(s.videoId)) m.set(s.videoId, { id: s.videoId, title: s.videoTitle || 'Programme', sec: total.get(s.videoId)!, url: s.videoUrl!, thumb: s.videoThumbnail, tags: [], publicDomain: s.type === 'PUBLIC_DOMAIN', adFree: (s as any).commercialFree }); }
    return [...m.values()].sort((a, b) => a.title.localeCompare(b.title));
  }, [library, schedule]);
  const allTags = useMemo(() => [...new Set(films.flatMap((f) => tagsOf(f, rules)))].sort(), [films, rules]);
  /** Every airing these dates have to live with: what aired, what is planned, and later days somebody planned on purpose. */
  const around = useCallback((not: string[]): Airing[] => { const out: Airing[] = []; for (const [d, l] of Object.entries(aired)) if (d < today && !not.includes(d)) for (const [id, sec, run, series] of l) out.push({ id, at: Date.parse(`${d}T00:00:00Z`) / 1000 + sec, ...(series ? { run, series } : {}) }); const first = not[0] < today ? not[0] : today; for (let d = today, n = 0; n < 60; d = addDays(d, 1), n++) if (!not.includes(d) && (draft[d] || schedule.dateSlots?.[d] || d < (first > today ? first : not[0]))) out.push(...airingsOf([day(d)])); return out; }, [aired, today, draft, day, schedule]);
  const found = useMemo(() => check(week.filter((d) => d.date >= today), rules, films, around(dates)).filter((t) => { const b = t.key && day(t.date).blocks.find((x) => x.key === t.key); return b ? !begun(t.date, b) : !t.hole || !(t.date === today && t.hole.start + t.hole.sec <= nowSec); }), [week, rules, films, around, dates, today, nowSec, day, begun]);
  /** On a channel of one kind, "two of a kind" is the channel, not a fault: said once in the rules, not at every show. */
  const oneKind = found.filter((t) => t.kind === 'alike').length > week.filter((d) => d.date >= today).reduce((n, d) => n + d.blocks.filter((b) => b.kind === 'show').length, 0) * 0.4;
  const troubles = useMemo(() => (oneKind ? found.filter((t) => t.kind !== 'alike') : found), [found, oneKind]);
  const act = troubles.filter((t) => t.level === 'act'), look = troubles.filter((t) => t.level === 'look'); const bad = useMemo(() => new Map(troubles.filter((t) => t.key).map((t) => [t.key!, t])), [troubles]);
  const changed = useMemo(() => Object.keys(draft).filter((d) => d >= today).sort().filter((d) => compare([live(d)], [draft[d]]).length || draft[d].blocks.some((b) => b.pin !== live(d).blocks.find((x) => x.start === b.start && x.title === b.title)?.pin)), [draft, live, today]);

  // ---- changing it
  const set = (next: Record<string, Day>, what: string) => { setPast((p) => [...p.slice(-60), { draft: idea ? idea.before : draft, what }]); setDraft(next); setIdea(null); };
  const edit = (date: string, blocks: Block[], what: string, more: Record<string, Day> = {}) => set({ ...draft, ...more, [date]: { date, blocks, from: 'date' } }, what);
  const undo = () => { const l = past[past.length - 1]; if (!l) return; setDraft(l.draft); setPast(past.slice(0, -1)); setIdea(null); setPicked(null); setGap(null); };
  const earliest = (date: string) => { if (date > today) return 0; if (date < today) return DAY_SEC; const on = day(date).blocks.find((b) => b.start <= nowSec && b.start + b.sec > nowSec); return on ? on.start + on.sec : nowSec + 60; };
  const fitsAt = (date: string, sec: number) => Math.max(snap(day(date).blocks, sec), earliest(date));
  const put = (b: Block, date: string, sec: number, was?: string) => {
    if (date < today) return; const at = Math.max(sec, earliest(date)); if (at >= DAY_SEC) return;
    if (was === date) { edit(date, place(day(date).blocks, { ...b, why: undefined, ...(b.pin != null ? { pin: at } : {}) }, at), `moved ${b.title}`); setPicked({ date, key: b.key }); }
    else { const c = was ? { ...copyOf(b, date, at), ...(b.pin != null ? { pin: at } : {}) } : b; edit(date, place(day(date).blocks, c, at), was ? `moved ${b.title}` : `added ${b.title}`, was ? { [was]: { date: was, blocks: remove(day(was).blocks, b.key), from: 'date' } } : {}); setPicked({ date, key: c.key }); }
    setGap(null);
  };
  const adsFor = (f: Film) => (rules.films[f.id]?.adFree || f.adFree ? { breakSec: 0, everySec: 0 } : rules.ads);
  const add = (f: Film, date: string, sec: number) => put(showOf(f, adsFor(f), date, sec), date, sec);

  const suggest = async (redo: boolean, again = false) => {
    const before = again && idea ? idea.before : draft; const get = (d: string) => before[d] ?? live(d); const list = (again && idea ? idea.dates : narrow ? [dates[one]] : dates).filter((d) => d >= today); if (!list.length) return;
    setBusy(true); setSheet(null); setPicked(null); setGap(null);
    try {
      const n = again && idea ? idea.n + 1 : 0; const eps = lay(list.map(get), { films, rules, adsFor, other: around(list), now: { date: today, sec: earliest(today) }, clear: redo });
      const got = await fillSoftly(eps.days, { films, rules, redo, other: around(list), now: { date: today, sec: earliest(today) }, seed: `${list[0]}:${n}` }); got.added += eps.added; got.short ||= eps.notes[0] ?? '';
      if (!got.added && !redo) { setSay({ text: eps.notes[0] ?? (films.length ? 'Nothing in your library fits what is empty by your rules.' : 'There are no films in your library yet.'), bad: true }); return; }
      if (!again) setPast((p) => [...p.slice(-60), { draft, what: redo ? 'a new plan' : 'filled the empty time' }]);
      setDraft({ ...before, ...Object.fromEntries(got.days.map((d) => [d.date, { ...d, from: 'date' as const }])) }); setIdea({ before, dates: list, redo, n, got });
    } finally { setBusy(false); }
  };

  const now = { date: today, sec: earliest(today) };
  const episodes = (id: string) => { const r = lay(dates.filter((d) => d >= today).map(day), { films, rules, adsFor, other: around(dates), now, clear: true, only: id }); const s = rules.series?.find((x) => x.id === id)?.name ?? 'It'; if (r.added) { set({ ...draft, ...Object.fromEntries(r.days.filter((d) => d.blocks.some((b) => b.series === id)).map((d) => [d.date, { ...d, from: 'date' as const }])) }, s); setSheet(null); setPicked(null); setGap(null); } setSay({ text: [r.added ? `${plural(r.added, 'episode')} of ${s} ${r.added === 1 ? 'is' : 'are'} in your draft.` : r.notes.length ? '' : `${s} is already in this week.`, ...r.notes.slice(0, 2)].filter(Boolean).join(' '), bad: !r.added && !!r.notes.length }); };
  const again = (m: Mould, to: string[]) => { const list = [...to].sort(); const c = cast(m, list, { films, adsFor, day, now }); const r = lay(c.days, { films, rules, adsFor, other: around(list), now, clear: true }); set({ ...draft, ...Object.fromEntries(r.days.map((d) => [d.date, { ...d, from: 'date' as const }])) }, 'a copy'); setSheet(null); setPicked(null); setGap(null); setFrom(list[0]); setOne(0); setSay({ text: [`${plural(r.days.length, 'day')} ${r.days.length === 1 ? 'is' : 'are'} in your draft.`, c.missing ? `${plural(c.missing, 'show')} left out: not in your library any more.` : '', ...r.notes.slice(0, 1)].filter(Boolean).join(' ') }); };

  const send = async (how: 'dates' | 'weekly') => {
    const list = changed.map((d) => draft[d]); setBusy(true);
    try { await onPublish((latest) => publish(latest, list, how, today)); setDraft({}); setPast([]); setIdea(null); setSheet(null); setPicked(null); setSay({ text: how === 'weekly' ? 'Published. This is the plan for every week now.' : `Published: ${plural(list.length, 'day')}.` }); }
    catch (e: any) { setSay({ text: e?.message || 'It could not be published. Your draft is still here.', bad: true }); } finally { setBusy(false); }
  };

  // ---- dragging
  const where = (x: number, y: number): { date: string; sec: number } | undefined => { for (const el of board.current?.querySelectorAll<HTMLElement>('[data-date]') ?? []) { const r = el.getBoundingClientRect(); if (x >= r.left && x < r.right && y >= r.top - 40 && y <= r.bottom) return { date: el.dataset.date!, sec: Math.max(0, Math.min(DAY_SEC - 60, ((y - r.top) / px) * 3600)) }; } };
  const grab = (e: React.PointerEvent, block: Block, date?: string) => {
    if (e.button || e.pointerType === 'touch' || block.fixed || (date && begun(date, block))) return; const x0 = e.clientX, y0 = e.clientY; const box = (e.currentTarget as HTMLElement).getBoundingClientRect(); const lift = date ? y0 - box.top : 0; let on: Drag | null = null, frame = 0, last = { x: x0, y: y0 };
    const show = () => { const w = where(last.x, last.y - lift); const at = w && w.date >= today ? { date: w.date, sec: Math.max(snap(day(w.date).blocks.filter((b) => b.key !== block.key), w.sec), earliest(w.date)) } : undefined; on = { block, from: date, x: last.x, y: last.y, at }; setDrag(on); };
    const roll = () => { const s = board.current; if (on && s) { const r = s.getBoundingClientRect(); const v = last.y < r.top + 90 ? -14 : last.y > Math.min(r.bottom, innerHeight) - 60 ? 14 : 0; if (v) { s.scrollTop += v; show(); } } frame = requestAnimationFrame(roll); };
    const move = (m: PointerEvent) => { last = { x: m.clientX, y: m.clientY }; if (!on && Math.hypot(last.x - x0, last.y - y0) < 6) return; if (!on) frame = requestAnimationFrame(roll); m.preventDefault(); show(); };
    const stop = (go: boolean) => { cancelAnimationFrame(frame); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('keydown', esc, true); removeEventListener('pointercancel', no); setDrag(null); if (on) { const eat = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 0); if (go && on.at) put(date ? block : { ...block, start: on.at.sec }, on.at.date, on.at.sec, date); } };
    const up = () => stop(true), no = () => stop(false), esc = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); stop(false); } };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', no); addEventListener('keydown', esc, true);
  };
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !(e.target as HTMLElement)?.closest?.('input, textarea, select') && root.current?.offsetParent) { e.preventDefault(); undoRef.current(); } }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, []);
  const undoRef = useRef(undo); undoRef.current = undo;
  useEffect(() => { const s = board.current; if (s) s.scrollTop = Math.max(0, (dates.includes(today) ? nowSec / 3600 - 1.5 : 6) * px); }, [from, ready]); // eslint-disable-line react-hooks/exhaustive-deps
  const goTo = (t: Trouble) => { setOne(Math.max(0, dates.indexOf(t.date))); if (t.key) { setPicked({ date: t.date, key: t.key }); setGap(null); } else if (t.hole) { setGap({ date: t.date, hole: t.hole }); setPicked(null); } const b = t.key ? day(t.date).blocks.find((x) => x.key === t.key)?.start : t.hole?.start; if (board.current && b != null) board.current.scrollTo({ top: Math.max(0, (b / 3600) * px - 120), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

  /** What the plan just made could not keep, in one line. */
  const kept = () => { const g = idea!.got; if (g.short) return g.short; const a = troubles.filter((t) => t.kind === 'alike' && idea!.dates.includes(t.date)).length; const l = [g.early && `${plural(g.early, 'show')} return${g.early === 1 ? 's' : ''} sooner than you asked`, oneKind ? 'two of a kind often follow each other, as most of your films are one kind' : a && `${plural(a, 'show')} follow${a === 1 ? 's' : ''} one of the same kind`].filter(Boolean).join(', and '); return l ? `${l[0].toUpperCase()}${l.slice(1)}. The rest keeps your rules.` : 'It keeps every one of your rules.'; };
  const sel = picked && day(picked.date).blocks.find((b) => b.key === picked.key); const planned = week.filter((d) => d.date >= today); const free = planned.reduce((n, d) => n + holes(d.blocks, 300).reduce((x, h) => x + (d.date === today ? Math.max(0, h.start + h.sec - Math.max(h.start, nowSec)) : h.sec), 0), 0);
  const first = act[0] ?? (free > 3600 ? look.find((t) => t.kind === 'hole') : undefined);
  const range = `${dayNo(dates[0])}${dates[0].slice(5, 7) === dates[6].slice(5, 7) ? '' : ` ${monthOf(dates[0])}`} to ${dayNo(dates[6])} ${monthOf(dates[6])}`;

  const panel = sel && picked ? <Details key={sel.key} b={sel} date={picked.date} locked={begun(picked.date, sel)} trouble={bad.get(sel.key)} dates={dates.filter((d) => d >= today)} film={films.find((f) => f.id === sel.id)} rules={rules} allTags={allTags}
      others={() => instead(week, picked.date, sel, { films, rules, other: around(dates) })}
      onRules={(r) => setRules({ ...rules, films: { ...rules.films, [sel.id!]: r } })} onClose={() => setPicked(null)}
      onMove={(d, t) => put(sel, d, t, picked.date)} onPin={(p) => { const { pin, why, ...x } = sel; edit(picked.date, day(picked.date).blocks.map((b) => (b.key === sel.key ? { ...x, ...(p ? { pin: sel.start } : {}) } : b)), p ? `pinned ${sel.title}` : `unpinned ${sel.title}`); }}
      onDrop={() => { edit(picked.date, remove(day(picked.date).blocks, sel.key), `took out ${sel.title}`); setPicked(null); }}
      onSwap={(f) => { const b = { ...showOf(f, adsFor(f), picked.date, sel.start), ...(sel.pin != null ? { pin: sel.start } : {}) }; edit(picked.date, place(remove(day(picked.date).blocks, sel.key), b, sel.start), `swapped ${sel.title}`); setPicked({ date: picked.date, key: b.key }); }} />
    : <Shelf films={films} rules={rules} q={q} setQ={setQ} gap={gap} date={gap?.date ?? shown.find((d) => d >= today)} other={around([])} airings={airingsOf(planned)} today={today} onClear={() => setGap(null)}
      onGrab={(e, f) => grab(e, showOf(f, adsFor(f), today, 0))} canDrag={!narrow} lengthOf={(f) => showOf(f, adsFor(f), today, 0).sec}
      onAdd={(f) => { if (gap) add(f, gap.date, Math.max(gap.hole.start, earliest(gap.date))); else { const len = showOf(f, adsFor(f), today, 0).sec; for (const d of shown.filter((x) => x >= today)) { const h = holes(day(d).blocks, 60).find((x) => x.start + x.sec - Math.max(x.start, earliest(d)) >= len); if (h) { add(f, d, Math.max(h.start, earliest(d))); if (narrow) setSheet(null); return; } } setSay({ text: `No empty stretch is long enough for ${f.title}. Drag it to where you want it, or make room first.`, bad: true }); } if (narrow) setSheet(null); }}
      onUp={gap ? () => { edit(gap.date, closeUp(day(gap.date).blocks, gap.hole), 'closed a gap'); setGap(null); } : undefined} />;

  return (
    <div className="cr wk" ref={root} data-drag={drag ? '1' : undefined}>
      <div className="cr-in wk-in">
        <header className="cr-top">
          <div><span className="cr-eyebrow">Schedule</span><h1>{name || 'Your channel'}</h1></div>
          <div className="wk-nav"><IconButton variant="secondary" aria-label="Seven days back" onClick={() => setFrom(addDays(from, -7))}><ChevronLeft /></IconButton><strong>{range}</strong><IconButton variant="secondary" aria-label="Seven days on" onClick={() => setFrom(addDays(from, 7))}><ChevronRight /></IconButton>
            {from !== today && <Button size="sm" variant="ghost" onClick={() => { setFrom(today); setOne(0); }}>Today</Button>}<IconButton variant="secondary" aria-label="Use it again: copy a day or a week, or keep a template" title="Copy and templates" onClick={() => setSheet('reuse')}><CopyPlus /></IconButton><IconButton variant="secondary" aria-label="Lists: bring one in, or take this week along" title="Lists" onClick={() => setSheet('lists')}><FileInput /></IconButton></div>
        </header>

        <section className="cr-say" data-t={act.length ? 'act' : undefined} aria-live="polite">
          <span className="cr-dot" data-t={act.length ? 'act' : undefined} />
          <div><h2>{act.length ? act[0].text : free > 3600 ? `${length(free)} of this week ${free < 7200 ? 'is' : 'are'} still empty` : planned.length ? 'This week is planned' : 'This week is over'}</h2>
            <p className="cr-soft">{act.length > 1 ? `And ${plural(act.length - 1, 'more thing')} to put right.` : act.length ? 'Nothing goes on air like this until you publish.' : free > 3600 ? 'Plajah FM plays where nothing is planned.' : look.length ? `${plural(look.length, 'small thing')} worth a look.` : planned.length ? 'Every show starts on time.' : 'Go to a later week to plan.'}</p></div>
          {first ? <Button variant="secondary" onClick={() => (act.length > 1 ? setSheet('look') : goTo(first))}>Show me</Button> : look.length > 0 && <Button variant="secondary" onClick={() => setSheet('look')}>Show me</Button>}
          <Button variant="secondary" icon={<SlidersHorizontal />} onClick={() => setSheet('rules')}>Rules</Button>
          <Button variant="secondary" icon={<ListOrdered />} onClick={() => setSheet('series')}>Series</Button>
          <Button variant="primary" icon={<Sparkles />} loading={busy && !sheet} disabled={!planned.length} onClick={() => setSheet('fill')}>{narrow ? 'Fill it' : 'Fill the week'}</Button>
        </section>

        {narrow && <div className="wk-days" role="tablist" aria-label="Day">{dates.map((d, i) => <button key={d} role="tab" aria-selected={i === one} data-today={d === today ? '1' : undefined} onClick={() => { setOne(i); setPicked(null); setGap(null); }}><span>{DAYS[weekdayOf(d)].slice(0, 3)}</span><b>{dayNo(d)}</b>{draft[d] && <i />}</button>)}</div>}

        <div className="wk-main">
          <section className="cr-river wk-river" aria-label="The week, to scale">
            <div className="wk-board" ref={board} style={{ '--h': `${px}px` } as React.CSSProperties}>
              <div className="wk-heads"><span className="wk-zoom"><button aria-label="Smaller" disabled={!zoom} onClick={() => setZoom(zoom - 1)}><ZoomOut size={16} /></button><button aria-label="Bigger" disabled={zoom === ZOOMS.length - 1} onClick={() => setZoom(zoom + 1)}><ZoomIn size={16} /></button></span>
                {shown.map((d) => { const x = day(d), t = troubles.find((y) => y.date === d && y.level === 'act'); const full = x.blocks.reduce((n, b) => n + b.sec, 0); return <div key={d} className="wk-head" data-today={d === today ? '1' : undefined} data-past={d < today ? '1' : undefined}><strong>{DAYS[weekdayOf(d)]} <b>{dayNo(d)}</b></strong><span className={t ? 'cr-warn' : 'cr-soft'}>{t ? 'Needs a look' : d < today ? 'Aired' : full >= DAY_SEC - 600 ? 'Full' : `${length(DAY_SEC - full)} empty`}{draft[d] && changed.includes(d) ? ', draft' : ''}</span></div>; })}</div>
              <div className="wk-grid">
                <div className="wk-hours" aria-hidden="true">{Array.from({ length: 24 }, (_, h) => <span key={h} style={{ top: `calc(var(--h) * ${h})` }}>{h ? `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}` : ''}</span>)}</div>
                {shown.map((d) => <Column key={d} d={day(d)} past={d < today} now={d === today ? nowSec : null} px={px} bad={bad} picked={picked?.date === d ? picked.key : null} gap={gap?.date === d ? gap.hole.start : null} fresh={!!idea} rules={rules} drag={drag} begun={begun}
                  onPick={(b) => { setPicked({ date: d, key: b.key }); setGap(null); }} onGap={(h) => { setGap({ date: d, hole: h }); setPicked(null); if (narrow) setSheet('library'); }} onGrab={grab} />)}
              </div>
            </div>
          </section>
          {!narrow && <aside className="cr-panel wk-side">{panel}</aside>}
        </div>
      </div>

      {(idea || changed.length > 0 || past.length > 0) && <div className="wk-bar" role="region" aria-label="Your draft">
        {idea ? <><div><strong>{idea.got.added ? `A plan with ${plural(idea.got.added, 'show')}` : 'Nothing more fits'}</strong><span>{kept()}{idea.got.empty > 600 ? ` ${length(idea.got.empty)} left empty.` : ''}</span></div>
          <Button size="sm" variant="ghost" onClick={undo}>Take it back</Button><Button size="sm" variant="secondary" icon={<Shuffle />} loading={busy} onClick={() => suggest(idea.redo, true)}>Another one</Button><Button size="sm" variant="primary" icon={<Check />} onClick={() => setIdea(null)}>Keep it</Button></>
          : <><div><strong>{changed.length ? `Draft: ${plural(changed.length, 'day')} changed` : 'Nothing to publish'}</strong><span>{changed.length ? 'Your channel does not change until you publish.' : 'Your draft is the same as what is on air.'}</span></div>
            <Button size="sm" variant="ghost" icon={<Undo2 />} disabled={!past.length} onClick={undo}>{past.length && !narrow ? `Undo: ${past[past.length - 1].what}` : 'Undo'}</Button><Button size="sm" variant="primary" icon={<ListChecks />} disabled={!changed.length} onClick={() => setSheet('publish')}>Check and publish</Button></>}
      </div>}
      {narrow && !idea && <button className="wk-add" onClick={() => { setGap(null); setPicked(null); setSheet('library'); }}><Library size={18} />Library</button>}

      {narrow && sel && <Sheet title={sel.title} onClose={() => setPicked(null)}>{panel}</Sheet>}
      {narrow && !sel && sheet === 'library' && <Sheet title={gap ? `Fill ${length(gap.hole.sec)}` : 'Library'} sub={gap ? `${longDate(gap.date)}, from ${at12(gap.hole.start)}` : undefined} onClose={() => { setSheet(null); setGap(null); }}>{panel}</Sheet>}
      {sheet === 'fill' && <Sheet title={narrow ? `Fill ${DAYS[weekdayOf(dates[one])]}` : 'Fill the week'} sub="You see it before anything is kept." onClose={() => setSheet(null)}>
        <button className="cr-act" onClick={() => suggest(false)}><i><Plus size={22} /></i><div><strong>Fill what is empty</strong><span className="cr-soft">Everything already planned stays where it is.</span></div></button>
        <button className="cr-act" onClick={() => suggest(true)}><i><RefreshCw size={22} /></i><div><strong>Plan it again</strong><span className="cr-soft">Replaces shows without a fixed time. Fan votes, live shows, music and what is on now stay.</span></div></button>
        <p className="cr-soft">By your rules: {rules.restHours ? `a film rests ${ago(rules.restHours * 3600)}` : 'a film may return at any time'}, {rules.vary ? 'no two of a kind in a row' : 'two of a kind may follow each other'}{rules.parts.length ? `, ${plural(rules.parts.length, 'part')} of the day with its own films` : ''}.</p>
        <Button variant="ghost" icon={<SlidersHorizontal />} onClick={() => setSheet('rules')}>Change the rules</Button></Sheet>}
      {sheet === 'look' && <Sheet title="Worth a look" sub="Press one to go there." onClose={() => setSheet(null)}>{dates.filter((d) => troubles.some((t) => t.date === d)).map((d) => <section key={d} className="wk-diff"><h3>{longDate(d)}</h3>{troubles.filter((t) => t.date === d).map((t, i) => <button key={i} className={t.level === 'act' ? 'cr-warn' : undefined} onClick={() => { setSheet(null); goTo(t); }}>{t.text}<ArrowRight size={16} /></button>)}</section>)}</Sheet>}
      {sheet === 'rules' && <RulesSheet oneKind={oneKind} rules={rules} tags={allTags} films={films} onChange={setRules} onClose={() => setSheet(null)} />}
      {sheet === 'series' && <SeriesSheet rules={rules} films={films} airings={around([])} now={{ date: today, sec: nowSec }} onChange={setRules} onLay={episodes} onClose={() => setSheet(null)} />}
      {sheet === 'reuse' && <ReuseSheet week={week} moulds={moulds} today={today} onKeep={setMoulds} onCast={again} onClose={() => setSheet(null)} />}
      {sheet === 'lists' && <ListSheet films={films} rules={rules} names={names} today={today} from={from < today ? today : from} earliest={earliest(today)} name={name || 'Channel'} week={week} day={day} adsFor={adsFor} onClose={() => setSheet(null)}
        onBring={(d, known) => { setNames({ ...names, ...known }); set({ ...draft, ...Object.fromEntries(d.days.map((x) => [x.date, x])) }, 'a list'); setSheet(null); setPicked(null); setGap(null); if (d.first) { setFrom(d.first); setOne(0); } setSay({ text: `${plural(d.shows, 'show')} from the list ${d.shows === 1 ? 'is' : 'are'} in your draft.` }); }} />}
      {sheet === 'publish' && <PublishSheet before={changed.map(live)} after={changed.map((d) => draft[d])} troubles={check(changed.map((d) => draft[d]), rules, films, around(changed)).filter((t) => t.level === 'act')} now={{ date: today, sec: nowSec }} busy={busy} onClose={() => setSheet(null)} onSend={send} />}
      {drag && createPortal(<div className="cr wk-over"><div className="wk-ghost" style={{ transform: `translate(${drag.x + 14}px, ${drag.y + 10}px)` }}><strong>{drag.block.title}</strong><span>{drag.at ? `${DAYS[weekdayOf(drag.at.date)]}, ${at12(drag.at.sec)}` : 'Not here'}</span></div></div>, document.body)}
      {say && <Over><div className="cr-toast wk-toast" data-ok={say.bad ? undefined : '1'} role="status">{say.text}</div></Over>}
      {zonesDiffer(schedule.timezone) && <p className="wk-zone cr-soft"><Clock size={14} /> Times are the station's own, {schedule.timezone!.replace(/_/g, ' ').replace('/', ', ')}.</p>}
    </div>
  );
};

// ---- one day
const ICON = { live: Radio, music: Music2, break: Minus } as const;
const Column: React.FC<{ d: Day; past: boolean; now: number | null; px: number; bad: Map<string, Trouble>; picked: string | null; gap: number | null; fresh: boolean; rules: Rules; drag: Drag | null; begun: (d: string, b: Block) => boolean; onPick: (b: Block) => void; onGap: (h: Hole) => void; onGrab: (e: React.PointerEvent, b: Block, d: string) => void }> = ({ d, past, now, px, bad, picked, gap, fresh, rules, drag, begun, onPick, onGap, onGrab }) => {
  const y = (s: number) => (s / 3600) * px; const wd = weekdayOf(d.date);
  return <div className="wk-col" data-date={d.date} data-past={past ? '1' : undefined} style={{ height: 24 * px }}>
    {rules.parts.filter((p) => p.days.includes(wd)).map((p) => <u key={p.id} className="wk-part" style={{ top: y(p.from), height: y((p.to > p.from ? p.to : DAY_SEC) - p.from) }}><span>{p.name}</span></u>)}
    {holes(d.blocks, 120).map((h) => { const gone = past || (now != null && h.start + h.sec <= now); return <button key={`h${h.start}`} className="wk-hole" data-on={gap === h.start ? '1' : undefined} disabled={gone} style={{ top: y(h.start), height: Math.max(3, y(h.sec) - 2) }} aria-label={`Nothing planned from ${at12(h.start)}, ${length(h.sec)}`} onClick={() => onGap(h)}>{y(h.sec) > 26 && <span>{!gone && <Plus size={14} />}{length(h.sec)}</span>}</button>; })}
    {d.blocks.map((b) => { const h = y(b.sec), t = bad.get(b.key), I = b.fixed === 'vote' ? HeartHandshake : b.kind === 'show' ? null : ICON[b.kind]; const old = begun(d.date, b), on = now != null && b.start <= now && b.start + b.sec > now;
      let at = 0; const cuts = h > 34 ? b.slots.flatMap((s, i) => { const l = s.type === 'AD_BREAK' ? s.adDurationSeconds || 0 : s.type === 'BUMPER' ? s.bumperDurationSeconds || 10 : s.type === 'LIVE_INTERRUPT' ? 0 : s.videoDurationSeconds || 0; const x = at; at += l; return s.type === 'AD_BREAK' && i ? [<i key={i} style={{ top: y(x), height: Math.max(1.5, y(l)) }} />] : []; }) : null;
      return <button key={b.key} className="wk-show" data-kind={b.fixed === 'vote' ? 'vote' : b.kind} data-picked={picked === b.key ? '1' : undefined} data-new={fresh && b.why ? '1' : undefined} data-bad={t?.level === 'act' ? '1' : undefined} data-old={old && !on ? '1' : undefined} data-live={on ? '1' : undefined} data-lift={drag?.block.key === b.key ? '1' : undefined} data-tiny={h < 17 ? '1' : undefined}
        style={{ top: y(b.start), height: Math.max(3, h - 2) }} title={`${b.title}, ${at12(b.start)}, ${length(b.sec)}`} aria-label={`${b.title}, ${longDate(d.date)}, ${at12(b.start)}, ${length(b.sec)}${t ? `. ${t.text}` : ''}`} onClick={() => onPick(b)} onPointerDown={(e) => onGrab(e, b, d.date)}>
        {b.thumb && h > 62 && <img src={b.thumb} alt="" loading="lazy" draggable={false} onError={(e) => { e.currentTarget.style.display = 'none'; }} />}{cuts}
        {h >= 17 && <span className="wk-words" data-one={h < 40 ? '1' : undefined} data-two={h < 58 ? '1' : undefined}><strong>{I && <I size={13} />}{b.pin != null && !b.fixed && <Pin size={12} />}{b.title}</strong><em>{at12(b.start)}{h > 56 ? `, ${length(b.sec)}` : ''}</em></span>}</button>; })}
    {now != null && <b className="wk-now" style={{ top: y(now) }} />}
    {drag?.at?.date === d.date && <b className="wk-drop" style={{ top: y(drag.at.sec), height: Math.max(4, y(drag.block.sec)) }}><span>{at12(drag.at.sec)}</span></b>}
  </div>;
};

// ---- the library
const Shelf: React.FC<{ films: Film[]; rules: Rules; q: string; setQ: (v: string) => void; gap: { date: string; hole: Hole } | null; date?: string; other: Airing[]; airings: Airing[]; today: string; onClear: () => void; onAdd: (f: Film) => void; onUp?: () => void; onGrab: (e: React.PointerEvent, f: Film) => void; canDrag: boolean; lengthOf: (f: Film) => number }> = ({ films, rules, q, setQ, gap, date, other, airings, today, onClear, onAdd, onUp, onGrab, canDrag, lengthOf }) => {
  const [most, setMost] = useState(40); const planned = useMemo(() => { const m = new Map<string, number>(); for (const a of airings) m.set(a.id, (m.get(a.id) ?? 0) + 1); return m; }, [airings]);
  const list = useMemo(() => { const w = q.trim().toLowerCase(); const part = gap && partAt(rules.parts, weekdayOf(gap.date), gap.hole.start); return films.filter((f) => !w || f.title.toLowerCase().includes(w) || tagsOf(f, rules).some((t) => t.includes(w))).map((f) => { const len = lengthOf(f); const at = gap ? Date.parse(`${gap.date}T00:00:00Z`) / 1000 + gap.hole.start : 0; const near = Math.min(Infinity, ...[...other, ...airings].filter((a) => a.id === f.id).map((a) => Math.abs(a.at - at))); const no = date ? forbids(f, rules, gap?.date ?? date, gap?.hole.start ?? 12 * 3600, 0) : ''; const wrong = !!part?.tags.length && !part.tags.some((t) => tagsOf(f, rules).includes(t.toLowerCase())); const over = gap ? len - gap.hole.sec : 0; return { f, len, no, over, note: no || (over > 0 ? `${length(over)} too long` : wrong ? `Not for ${part!.name}` : gap && near < rules.restHours * 3600 ? `Airs ${ago(near)} from here` : ''), c: (no ? 1e7 : 0) + (over > 0 ? 1e6 + over : 0) + (wrong ? 5e5 : 0) + (gap ? Math.max(0, rules.restHours * 3600 - near) + -over / 10 : 0) }; }).sort((a, b) => (gap ? a.c - b.c : 0)); }, [films, rules, q, gap, other, airings, date, lengthOf]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="wk-shelf">
    {canDrag && <div className="cr-head"><h2>{gap ? `Fill ${length(gap.hole.sec)}` : 'Library'}</h2>{gap ? <IconButton size="sm" variant="ghost" aria-label="Back to the library" onClick={onClear}><X /></IconButton> : <span className="cr-soft">{plural(films.length, 'film')}</span>}</div>}
    {gap && canDrag && <p className="cr-soft wk-p">{longDate(gap.date)}, from {at12(gap.hole.start)}. What fits best comes first.</p>}
    <div className="wk-p"><Input type="search" placeholder="Search by name or kind" aria-label="Search the library" value={q} onChange={(e) => setQ(e.target.value)} />{onUp && <Button size="sm" variant="ghost" onClick={onUp}>Move what follows up instead</Button>}</div>
    <div className="wk-films">{list.slice(0, most).map(({ f, len, no, note, over }) => <button key={f.id} className="wk-film" disabled={!!no || (!!gap && over > 0)} onClick={() => onAdd(f)} onPointerDown={(e) => { if (canDrag && !no) onGrab(e, f); }}><Poster src={f.thumb} name={f.title} /><div><strong>{f.title}</strong><span className="cr-soft">{length(len)}{planned.get(f.id) ? `, ${planned.get(f.id) === 1 ? 'once' : planned.get(f.id) === 2 ? 'twice' : `${planned.get(f.id)} times`} this week` : ''}</span>{note && <span className="cr-warn">{note[0].toUpperCase() + note.slice(1)}</span>}</div><Plus size={18} /></button>)}
      {!list.length && <p className="cr-soft wk-p">{films.length ? `Nothing called “${q}”.` : 'Films you add to your channel appear here.'}</p>}{list.length > most && <Button variant="ghost" fullWidth onClick={() => setMost(most + 60)}>Show more</Button>}</div>
    {canDrag && !gap && <p className="cr-soft wk-p wk-tip">Drag a film to a day, or press it to put it in the first empty place{date === today ? '' : ' of the week'}.</p>}
  </div>;
};

// ---- one show
const Details: React.FC<{ b: Block; date: string; locked: boolean; trouble?: Trouble; dates: string[]; film?: Film; rules: Rules; allTags: string[]; others: () => ReturnType<typeof instead>; onRules: (r: FilmRule) => void; onClose: () => void; onMove: (date: string, sec: number) => void; onPin: (p: boolean) => void; onDrop: () => void; onSwap: (f: Film) => void }> = ({ b, date, locked, trouble, dates, film, rules, allTags, others, onRules, onClose, onMove, onPin, onDrop, onSwap }) => {
  const [time, setTime] = useState(hhmmss(b.start)); const [swap, setSwap] = useState<ReturnType<typeof instead> | null>(null); const [own, setOwn] = useState(false); const still = locked || !!b.fixed; const r = (b.id && rules.films[b.id]) || {};
  useEffect(() => setTime(hhmmss(b.start)), [b.start]); const go = () => { const t = secOf(time); if (t !== b.start) onMove(date, t); };
  return <div className="wk-details">
    <div className="cr-head"><h2>{b.title}</h2><IconButton size="sm" variant="ghost" aria-label="Back to the library" onClick={onClose}><X /></IconButton></div>
    <div className="wk-p">{b.thumb && <Poster src={b.thumb} />}
      <p className="cr-num"><strong>{longDate(date)}</strong><br />{at12(b.start)} to {at12(b.start + b.sec)}. {length(b.film)}{b.breaks ? ` and ${plural(b.breaks, 'break')}` : ', no breaks'}.</p>
      {trouble && <p className="cr-warn">{trouble.text}</p>}{b.why && <p className="cr-soft">Chosen by your rules. {b.why}.</p>}
      {b.fixed === 'vote' ? <p className="cr-soft">Your viewers choose what airs here. Its time is set under Fan Vote.</p> : b.fixed === 'live' ? <p className="cr-soft">A live show. Its time is set in the day list.</p> : locked ? <p className="cr-soft">This has already begun, so it stays.</p> : null}</div>
    {!still && <><div className="wk-p wk-form">
      <label>Day<select value={date} onChange={(e) => onMove(e.target.value, b.start)}>{(dates.includes(date) ? dates : [date, ...dates]).map((d) => <option key={d} value={d}>{DAYS[weekdayOf(d)]} {dayNo(d)}</option>)}</select></label>
      <label>Starts at<input type="time" step={1} value={time} onChange={(e) => setTime(e.target.value)} onBlur={go} onKeyDown={(e) => { if (e.key === 'Enter') go(); }} /></label>
      <label className="wk-switch"><input type="checkbox" checked={b.pin != null} onChange={(e) => onPin(e.target.checked)} /><span><b>Always start on time</b><small className="cr-soft">Shows before it give way, and the rules leave it alone.</small></span></label></div>
      <div className="wk-p wk-row"><Button size="sm" variant="secondary" icon={<Shuffle />} onClick={() => setSwap(swap ? null : others())}>Swap</Button><Button size="sm" variant="ghost" icon={<Trash2 />} onClick={onDrop}>Take out</Button></div>
      {swap && <div className="wk-films">{swap.map(({ film: f, gap, early, over }) => <button key={f.id} className="wk-film" onClick={() => onSwap(f)}><Poster src={f.thumb} name={f.title} /><div><strong>{f.title}</strong><span className="cr-soft">{length(f.sec)}</span><span className={early || over ? 'cr-warn' : 'cr-soft'}>{over ? `Moves what follows by ${length(over)}` : Number.isFinite(gap) ? `Airs ${ago(gap)} from here` : 'Not aired lately'}</span></div><ArrowRight size={18} /></button>)}{!swap.length && <p className="cr-soft wk-p">Nothing else fits here by your rules.</p>}</div>}</>}
    {b.id && !b.fixed && film && <div className="wk-p"><Button size="sm" variant="ghost" icon={<SlidersHorizontal />} aria-expanded={own} onClick={() => setOwn(!own)}>Rules for this film</Button>{own && <FilmRules r={r} film={film} tags={allTags} rules={rules} onChange={onRules} />}</div>}
  </div>;
};
const FilmRules: React.FC<{ r: FilmRule; film: Film; tags: string[]; rules: Rules; onChange: (r: FilmRule) => void }> = ({ r, film, tags, rules, onChange }) => {
  const mine = tagsOf(film, rules); const [fresh, setFresh] = useState(''); const some = (v: string) => v || undefined; const flip = (t: string) => onChange({ ...r, tags: mine.includes(t) ? mine.filter((x) => x !== t) : [...mine, t] });
  return <div className="wk-form">
    <fieldset><legend>Kind</legend><div className="cr-chips">{[...new Set([...mine, ...tags])].slice(0, 16).map((t) => <Chip key={t} on={mine.includes(t)} onClick={() => flip(t)}>{t}</Chip>)}</div><form onSubmit={(e) => { e.preventDefault(); const t = fresh.trim().toLowerCase(); if (t && !mine.includes(t)) flip(t); setFresh(''); }}><input aria-label="A new kind" placeholder="Add a kind, then Enter" value={fresh} onChange={(e) => setFresh(e.target.value)} /></form></fieldset>
    <label>May air from<input type="date" value={r.first ?? ''} onChange={(e) => onChange({ ...r, first: some(e.target.value) })} /></label><label>May air until<input type="date" value={r.last ?? ''} onChange={(e) => onChange({ ...r, last: some(e.target.value) })} /></label>
    <label>Airings allowed<input type="number" min={0} placeholder="No limit" value={r.runs ?? ''} onChange={(e) => onChange({ ...r, runs: e.target.value === '' ? undefined : Math.max(0, Math.round(Number(e.target.value))) })} /></label>
    <label>House number<input value={r.house ?? ''} maxLength={60} placeholder="As other systems call it" onChange={(e) => onChange({ ...r, house: some(e.target.value) })} /></label>
    <label className="wk-switch"><input type="checkbox" checked={r.from != null} onChange={(e) => onChange({ ...r, from: e.target.checked ? 22 * 3600 : undefined, to: e.target.checked ? 5 * 3600 : undefined })} /><span><b>Only at certain hours</b></span></label>
    {r.from != null && <><label>From<input type="time" value={hhmmss(r.from).slice(0, 5)} onChange={(e) => onChange({ ...r, from: secOf(e.target.value) })} /></label><label>Until<input type="time" value={hhmmss(r.to ?? 0).slice(0, 5)} onChange={(e) => onChange({ ...r, to: secOf(e.target.value) })} /></label></>}
    <label className="wk-switch"><input type="checkbox" checked={!!r.adFree || !!film.adFree} disabled={!!film.adFree} onChange={(e) => onChange({ ...r, adFree: e.target.checked || undefined })} /><span><b>No breaks in this film</b><small className="cr-soft">From the next time it is put in.</small></span></label>
    <label className="wk-switch"><input type="checkbox" checked={!!r.never} onChange={(e) => onChange({ ...r, never: e.target.checked || undefined })} /><span><b>Keep it off the channel</b></span></label></div>;
};

// ---- the rules
const RulesSheet: React.FC<{ oneKind: boolean; rules: Rules; tags: string[]; films: Film[]; onChange: (r: Rules) => void; onClose: () => void }> = ({ oneKind, rules: r, tags, films, onChange, onClose }) => {
  const part = (id: string, x: Partial<Part>) => onChange({ ...r, parts: r.parts.map((p) => (p.id === id ? { ...p, ...x } : p)) }); const rest = [0, 24, 72, 168, 336]; const hours = Math.round(films.reduce((n, f) => n + f.sec, 0) / 3600);
  return <Sheet title="Rules" sub="They fill empty time and warn you. You always have the last word." onClose={onClose} foot={<Button variant="primary" fullWidth onClick={onClose}>Done</Button>}>
    <fieldset><legend>A film may return after</legend><div className="cr-chips">{rest.map((h) => <Chip key={h} on={r.restHours === h} onClick={() => onChange({ ...r, restHours: h })}>{h ? (h === 24 ? '1 day' : `${h / 24} days`) : 'Any time'}</Chip>)}</div>{r.restHours > hours && <p className="cr-warn">Your library lasts about {plural(hours, 'hour')}, so films will have to return sooner than this.</p>}</fieldset>
    <label className="wk-switch"><input type="checkbox" checked={r.vary} onChange={(e) => onChange({ ...r, vary: e.target.checked })} /><span><b>Never two of a kind in a row</b><small className="cr-soft">{r.vary && oneKind ? 'Most of your films are one kind, so this cannot be kept here.' : 'By the kinds you give your films.'}</small></span></label>
    <fieldset><legend>Films begin</legend><div className="cr-chips">{([[0, 'One after another'], [5, 'Every 5 minutes'], [15, 'On the quarter'], [30, 'On the half hour']] as const).map(([m, t]) => <Chip key={m} on={r.round === m} onClick={() => onChange({ ...r, round: m })}>{t}</Chip>)}</div></fieldset>
    <fieldset><legend>Breaks</legend><div className="cr-chips">{[0, 30, 60, 90, 120, 180].map((s) => <Chip key={s} on={r.ads.breakSec === s} onClick={() => onChange({ ...r, ads: { ...r.ads, breakSec: s } })}>{!s ? 'None' : s % 60 ? `${s} s` : `${s / 60} min`}</Chip>)}</div>{r.ads.breakSec > 0 && <><p className="cr-soft">One after every film, and inside it:</p><div className="cr-chips">{[0, 600, 900, 1200, 1500, 1800].map((s) => <Chip key={s} on={r.ads.everySec === s} onClick={() => onChange({ ...r, ads: { ...r.ads, everySec: s } })}>{s ? `Every ${s / 60} min` : 'None'}</Chip>)}</div></>}</fieldset>
    <fieldset><legend>Parts of the day</legend><p className="cr-soft">Give a part its own kind of film: family in the morning, horror late at night.</p>
      {r.parts.map((p) => <div key={p.id} className="wk-partbox"><div className="wk-row"><input aria-label="Name" value={p.name} onChange={(e) => part(p.id, { name: e.target.value })} /><IconButton size="sm" variant="ghost" aria-label={`Remove ${p.name}`} onClick={() => onChange({ ...r, parts: r.parts.filter((x) => x.id !== p.id) })}><Trash2 /></IconButton></div>
        <div className="wk-form"><label>From<input type="time" value={hhmmss(p.from).slice(0, 5)} onChange={(e) => part(p.id, { from: secOf(e.target.value) })} /></label><label>Until<input type="time" value={hhmmss(p.to % DAY_SEC).slice(0, 5)} onChange={(e) => part(p.id, { to: secOf(e.target.value) })} /></label></div>
        <div className="cr-chips wk-week">{[1, 2, 3, 4, 5, 6, 0].map((d) => <Chip key={d} on={p.days.includes(d)} onClick={() => part(p.id, { days: p.days.includes(d) ? p.days.filter((x) => x !== d) : [...p.days, d] })}>{DAYS[d].slice(0, 3)}</Chip>)}</div>
        {tags.length ? <div className="cr-chips">{tags.slice(0, 24).map((t) => <Chip key={t} on={p.tags.includes(t)} onClick={() => part(p.id, { tags: p.tags.includes(t) ? p.tags.filter((x) => x !== t) : [...p.tags, t] })}>{t}</Chip>)}</div> : <p className="cr-soft">Your films have no kinds yet. Press a film in the week, then “Rules for this film”.</p>}</div>)}
      <Button size="sm" variant="secondary" icon={<Plus />} onClick={() => onChange({ ...r, parts: [...r.parts, { id: `p${Date.now().toString(36)}`, name: r.parts.length ? 'Another part' : 'Late night', days: [0, 1, 2, 3, 4, 5, 6], from: 22 * 3600, to: 2 * 3600, tags: [] }] })}>Add a part</Button></fieldset>
  </Sheet>;
};

// ---- publishing
const PublishSheet: React.FC<{ before: Day[]; after: Day[]; troubles: Trouble[]; now: { date: string; sec: number }; busy: boolean; onClose: () => void; onSend: (how: 'dates' | 'weekly') => void }> = ({ before, after, troubles, now, busy, onClose, onSend }) => {
  const [how, setHow] = useState<'dates' | 'weekly'>('dates'); const list = useMemo(() => compare(before, after), [before, after]); const twice = new Set(after.map((d) => weekdayOf(d.date))).size < after.length; const n = (k: string) => list.filter((c) => c.kind === k).length;
  const on = (l: Day[]) => l.find((d) => d.date === now.date)?.blocks.find((b) => b.start <= now.sec && b.start + b.sec > now.sec); const a = on(before), b = on(after); const cuts = after.some((d) => d.date === now.date) && (a?.id !== b?.id || a?.start !== b?.start);
  return <Sheet title="Check and publish" sub={[n('new') && `${n('new')} new`, n('moved') && `${n('moved')} moved`, n('gone') && `${n('gone')} taken out`].filter(Boolean).join(', ')} onClose={onClose} foot={<Button variant="primary" fullWidth loading={busy} disabled={how === 'weekly' && twice} onClick={() => onSend(how)}>{how === 'dates' ? `Publish ${plural(after.length, 'day')}` : 'Publish for every week'}</Button>}>
    {cuts && <p className="wk-note" data-t="now">This changes what is on air right now: {a?.title ?? 'the filler'} stops for {b?.title ?? 'filler'}.</p>}
    {troubles.length > 0 && <div className="wk-note"><strong>{plural(troubles.length, 'thing')} would go wrong</strong><ul>{troubles.slice(0, 6).map((t, i) => <li key={i}>{DAYS[weekdayOf(t.date)]}: {t.text}</li>)}</ul></div>}
    <fieldset><legend>Where it goes</legend><div className="cr-chips"><Chip on={how === 'dates'} onClick={() => setHow('dates')}>Only these dates</Chip><Chip on={how === 'weekly'} onClick={() => setHow('weekly')}>Every week from now on</Chip></div><p className="cr-soft">{how === 'dates' ? 'After these days the channel goes back to its usual week.' : twice ? 'Your draft holds the same weekday twice, so it cannot be the plan for every week.' : `Every ${after.map((d) => DAYS[weekdayOf(d.date)]).join(', ')} will look like this.`}</p>{how === 'weekly' && after.some((d) => d.blocks.some((b) => b.series)) && <p className="cr-warn">Your draft has series in it. Every week would air the same episodes, so publish these dates only.</p>}</fieldset>
    {after.map((d) => <section key={d.date} className="wk-diff"><h3>{longDate(d.date)}</h3>{list.filter((c) => c.date === d.date).map((c, i) => <p key={i} data-k={c.kind}><b>{c.kind === 'new' ? '+' : c.kind === 'gone' ? '−' : '↕'}</b><span>{c.title}</span><em>{c.kind === 'moved' ? `${at12(c.was!)} to ${at12(c.start)}` : at12(c.start)}</em></p>)}</section>)}
  </Sheet>;
};

export default WeekPlanner;

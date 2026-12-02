// Plajah Plan — one-line quick add.
//   "Print programs by Fri at 3pm @Dana Moore #Easter 2027 !high"
//   → title "Print programs", due next Friday 15:00, person Dana Moore, project Easter 2027, high priority.
// Also: the @ / # completion helpers the QuickAdd input uses (Tab, Enter or click finishes the name).

import { addDays, toYmd, type PlanPriority, type PlanPerson } from './model';

export interface QuickAddProject { id: string; name: string }
export interface ParsedQuickAdd {
  title: string;
  dueDate: string | null;
  dueTime: string | null;
  people: PlanPerson[];
  projectId: string | null;
  projectName: string | null;
  priority: PlanPriority;
  /** Parts of the text that became chips, for highlighting. */
  tokens: { kind: 'date' | 'time' | 'person' | 'project' | 'priority'; text: string }[];
}

const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function nextWeekday(today: Date, wd: number, forceNextWeek: boolean): Date {
  let diff = (wd - today.getDay() + 7) % 7;
  if (diff === 0) diff = 7;                // "fri" on a Friday means next Friday
  if (forceNextWeek && diff < 7) diff += 7; // "next fri"
  return addDays(today, diff);
}

/** Match a date phrase. Returns the date and the exact text matched. */
function findDate(text: string, today: Date): { date: Date; text: string } | null {
  const rules: { re: RegExp; to: (m: RegExpMatchArray) => Date | null }[] = [
    { re: /\b(?:by |on |due )?(today|tonight)\b/i, to: () => today },
    { re: /\b(?:by |on |due )?(tomorrow|tmrw)\b/i, to: () => addDays(today, 1) },
    { re: /\b(?:by |on |due )?in (\d{1,3}) (day|days|week|weeks)\b/i, to: m => addDays(today, Number(m[1]) * (m[2].startsWith('week') ? 7 : 1)) },
    { re: /\b(?:by |on |due )?next week\b/i, to: () => nextWeekday(today, 1, false) },
    { re: /\b(?:by |on |due )?(next )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|sday|urday)?\b/i, to: m => nextWeekday(today, WD.indexOf(m[2].slice(0, 3).toLowerCase()), !!m[1]) },
    {
      re: /\b(?:by |on |due )?(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/i,
      to: m => { const d = new Date(today.getFullYear(), MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()), Number(m[2])); if (d < today) d.setFullYear(d.getFullYear() + 1); return d; },
    },
    {
      re: /\b(?:by |on |due )?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/,
      to: m => {
        const mo = Number(m[1]) - 1, da = Number(m[2]); if (mo > 11 || da < 1 || da > 31) return null;
        const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : today.getFullYear();
        const d = new Date(y, mo, da); if (!m[3] && d < today) d.setFullYear(d.getFullYear() + 1); return d;
      },
    },
  ];
  for (const r of rules) {
    const m = text.match(r.re);
    if (m) { const date = r.to(m); if (date) return { date, text: m[0] }; }
  }
  return null;
}

function findTime(text: string): { time: string; text: string } | null {
  const m = text.match(/\b(?:at )?(\d{1,2})(?::(\d{2}))? ?(am|pm|a|p)\b/i) || text.match(/\bat (\d{1,2}):(\d{2})\b/i);
  if (!m) return null;
  let h = Number(m[1]); const min = m[2] ? Number(m[2]) : 0;
  const ap = (m[3] || '').toLowerCase();
  if (h > 23 || min > 59) return null;
  if (ap.startsWith('p') && h < 12) h += 12;
  if (ap.startsWith('a') && h === 12) h = 0;
  return { time: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`, text: m[0] };
}

/**
 * Parse a quick-add line. `known.people` are names already completed in the input (they may contain
 * spaces); a bare `@word` that wasn't completed still counts as a typed name. Project names with spaces
 * match when they were completed or typed in full.
 */
export function parseQuickAdd(
  input: string,
  today: Date,
  known: { projects?: QuickAddProject[]; people?: PlanPerson[] } = {},
): ParsedQuickAdd {
  let text = ` ${input} `;
  const tokens: ParsedQuickAdd['tokens'] = [];
  const cut = (piece: string) => { text = text.replace(piece, ' '); };

  // people: completed names first (longest first), then bare @words
  const people: PlanPerson[] = [];
  for (const p of [...(known.people ?? [])].sort((a, b) => b.name.length - a.name.length)) {
    const re = new RegExp(`(^|\\s)@${escapeRe(p.name)}(?=\\s|$)`, 'i');
    const m = text.match(re);
    if (m && !people.some(x => x.name.toLowerCase() === p.name.toLowerCase())) { people.push(p); tokens.push({ kind: 'person', text: `@${p.name}` }); cut(m[0].trimStart()); }
  }
  text = text.replace(/(^|\s)@([^\s@#!]+)/g, (all, sp, name) => {
    if (!people.some(x => x.name.toLowerCase() === name.toLowerCase())) { people.push({ name }); tokens.push({ kind: 'person', text: `@${name}` }); }
    return sp;
  });

  // project: longest known name wins; else a bare #word that matches the start of a project name
  let projectId: string | null = null, projectName: string | null = null;
  for (const p of [...(known.projects ?? [])].sort((a, b) => b.name.length - a.name.length)) {
    const m = text.match(new RegExp(`(^|\\s)#${escapeRe(p.name)}(?=\\s|$)`, 'i'));
    if (m) { projectId = p.id; projectName = p.name; tokens.push({ kind: 'project', text: `#${p.name}` }); cut(m[0].trimStart()); break; }
  }
  if (!projectId) {
    const m = text.match(/(^|\s)#([^\s@#!]+)/);
    if (m) {
      const hit = (known.projects ?? []).find(p => p.name.toLowerCase().startsWith(m[2].toLowerCase()) || p.name.toLowerCase().replace(/\s+/g, '').startsWith(m[2].toLowerCase()));
      projectName = hit ? hit.name : m[2];
      projectId = hit ? hit.id : null;
      tokens.push({ kind: 'project', text: `#${m[2]}` });
      cut(m[0].trimStart());
    }
  }

  // priority
  let priority: PlanPriority = 'none';
  const pm = text.match(/(^|\s)(!!+|!(urgent|high|low|med|medium)\b|!)(?=\s|$)/i);
  if (pm) {
    const w = (pm[3] || '').toLowerCase();
    priority = pm[2].startsWith('!!') || w === 'urgent' ? 'urgent' : w === 'low' ? 'low' : w === 'med' || w === 'medium' ? 'none' : 'high';
    tokens.push({ kind: 'priority', text: pm[2] });
    cut(pm[0].trimStart());
  }

  // time before date ("fri at 3pm")
  let dueTime: string | null = null;
  const tm = findTime(text);
  if (tm) { dueTime = tm.time; tokens.push({ kind: 'time', text: tm.text }); cut(tm.text); }

  let dueDate: string | null = null;
  const dm = findDate(text, today);
  if (dm) { dueDate = toYmd(dm.date); tokens.push({ kind: 'date', text: dm.text }); cut(dm.text); }
  if (dueTime && !dueDate) dueDate = toYmd(today);

  const title = text.replace(/\s{2,}/g, ' ').replace(/\s+([,.;:])/g, '$1').trim().replace(/^[,;:-]\s*/, '').replace(/\s*[,;:-]$/, '');
  return { title, dueDate, dueTime, people, projectId, projectName, priority, tokens };
}

// ── @ / # completion ─────────────────────────────────────────────────────────────────────────────────

export interface ActiveTrigger { trigger: '@' | '#'; query: string; start: number; end: number }

/**
 * The @name or #project being typed at the caret, if any. Up to three words are allowed so
 * "@Dana Mo" keeps suggesting "Dana Moore".
 */
export function activeTrigger(text: string, caret: number): ActiveTrigger | null {
  const before = text.slice(0, caret);
  const m = before.match(/(^|\s)([@#])([^\s@#!]*(?: [^\s@#!]+){0,2})$/);
  if (!m) return null;
  const start = caret - m[3].length - 1;
  // A word after the caret that is glued to the query belongs to it ("@Da|na").
  const tail = text.slice(caret).match(/^[^\s@#!]*/)?.[0] ?? '';
  return { trigger: m[2] as '@' | '#', query: m[3], start, end: caret + tail.length };
}

/** Replace the active trigger with the finished name and a trailing space. Returns new text + caret. */
export function completeTrigger(text: string, t: ActiveTrigger, name: string): { text: string; caret: number } {
  const insert = `${t.trigger}${name} `;
  const after = text.slice(t.end).replace(/^ /, '');
  const next = text.slice(0, t.start) + insert + after;
  return { text: next, caret: t.start + insert.length };
}

/** Rank names for a query: word-prefix matches first, then contains. Empty query keeps the given order. */
export function rankNames<T extends { name: string }>(items: T[], query: string, max = 6): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items.slice(0, max);
  const scored: { it: T; s: number }[] = [];
  for (const it of items) {
    const n = it.name.toLowerCase();
    let s = -1;
    if (n.startsWith(q)) s = 0;
    else if (n.split(/\s+/).some(w => w.startsWith(q))) s = 1;
    else if (n.replace(/\s+/g, '').startsWith(q.replace(/\s+/g, ''))) s = 2;
    else if (n.includes(q)) s = 3;
    if (s >= 0) scored.push({ it, s });
  }
  return scored.sort((a, b) => a.s - b.s || a.it.name.localeCompare(b.it.name)).slice(0, max).map(x => x.it);
}

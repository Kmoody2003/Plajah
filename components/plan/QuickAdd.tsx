// Plajah Plan — one-line quick add with @people and #project cards.
// Type "@" or "#" and name cards appear under the line; Tab, Enter or a click finishes the name.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { PlanPerson, PlanProject } from '../../services/plan/model';
import { dueLabel, formatTime } from '../../services/plan/model';
import { activeTrigger, completeTrigger, parseQuickAdd, rankNames, type ActiveTrigger, type ParsedQuickAdd } from '../../services/plan/quickAdd';
import { PersonAvatar } from './PersonAvatar';

export interface QuickAddProps {
  projects: PlanProject[];
  /** People already used in this plan — offered first, instantly. */
  recentPeople: PlanPerson[];
  /** Plajah people search (debounced by this component). */
  searchPeople?: (q: string) => Promise<PlanPerson[]>;
  /** Project the task lands in when the line names none (the open project). */
  defaultProject?: PlanProject | null;
  onAdd: (p: ParsedQuickAdd) => void;
  autoFocus?: boolean;
}

type Card = { key: string; name: string; sub?: string; person?: PlanPerson; project?: PlanProject };

function Highlight({ name, q }: { name: string; q: string }) {
  const i = q ? name.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return <>{name}</>;
  return <>{name.slice(0, i)}<mark>{name.slice(i, i + q.length)}</mark>{name.slice(i + q.length)}</>;
}

export function QuickAdd({ projects, recentPeople, searchPeople, defaultProject, onAdd, autoFocus }: QuickAddProps) {
  const [text, setText] = useState('');
  const [caret, setCaret] = useState(0);
  const [picked, setPicked] = useState<PlanPerson[]>([]);
  const [found, setFound] = useState<PlanPerson[]>([]);
  const [sel, setSel] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const today = new Date();

  const trig: ActiveTrigger | null = useMemo(() => activeTrigger(text, caret), [text, caret]);
  const trigKey = trig ? `${trig.start}:${trig.trigger}` : null;
  const open = !!trig && closedFor !== trigKey;

  // Plajah people search for @, debounced; recent people show at once.
  useEffect(() => {
    if (!trig || trig.trigger !== '@' || !searchPeople || trig.query.trim().length < 1) { setFound([]); return; }
    let live = true;
    const h = setTimeout(() => { searchPeople(trig.query.trim()).then(r => { if (live) setFound(r); }).catch(() => {}); }, 180);
    return () => { live = false; clearTimeout(h); };
  }, [trig?.trigger, trig?.query, searchPeople]);

  const cards: Card[] = useMemo(() => {
    if (!trig) return [];
    if (trig.trigger === '#') {
      return rankNames(projects.map(p => ({ ...p, name: p.name })), trig.query, 6).map(p => ({ key: p.id, name: p.name, project: p as PlanProject, sub: 'Project' }));
    }
    // one card per person: a Plajah match (with uid) replaces a typed-only name with the same spelling
    const byName = new Map<string, PlanPerson>();
    for (const p of [...recentPeople, ...found]) {
      const k = p.name.trim().toLowerCase(), cur = byName.get(k);
      if (!cur || (!cur.uid && p.uid)) byName.set(k, p);
    }
    const pool = [...byName.values()];
    return rankNames(pool, trig.query, 6).map(p => ({ key: p.uid || p.name, name: p.name, person: p, sub: recentPeople.includes(p) ? 'On your plan' : 'Plajah' }));
  }, [trig, projects, recentPeople, found]);

  useEffect(() => { setSel(0); }, [trigKey, cards.length]);

  const parsed = useMemo(() => parseQuickAdd(text, today, { projects, people: picked }), [text, projects, picked]);

  function finish(card: Card) {
    if (!trig) return;
    const r = completeTrigger(text, trig, card.name);
    if (card.person) setPicked(ps => (ps.some(p => p.name === card.person!.name) ? ps : [...ps, card.person!]));
    setText(r.text);
    setCaret(r.caret);
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(r.caret, r.caret); });
  }

  function submit() {
    const p = parseQuickAdd(text, new Date(), { projects, people: picked });
    if (!p.title && !text.trim()) return;
    if (!p.title) p.title = text.trim();
    if (!p.projectId && !p.projectName && defaultProject) { p.projectId = defaultProject.id; p.projectName = defaultProject.name; }
    onAdd(p);
    setText(''); setCaret(0); setPicked([]); setFound([]);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (open && cards.length) {
      if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => (s + 1) % cards.length); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => (s - 1 + cards.length) % cards.length); return; }
      if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); finish(cards[sel]); return; }
      if (e.key === 'Escape') { e.preventDefault(); setClosedFor(trigKey); return; }
    }
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
  }

  const sync = (el: HTMLInputElement) => setCaret(el.selectionStart ?? el.value.length);
  const projName = parsed.projectName ?? defaultProject?.name ?? null;

  return (
    <form className="pl-add pl-glass" onSubmit={e => { e.preventDefault(); submit(); }} autoComplete="off">
      <div className="pl-add-row">
        <input
          ref={input}
          id="plan-quick-add"
          aria-label="Add a task"
          role="combobox"
          aria-expanded={open && cards.length > 0}
          aria-controls="plan-suggest"
          aria-activedescendant={open && cards[sel] ? `plan-sug-${sel}` : undefined}
          autoFocus={autoFocus}
          placeholder="Add a task… e.g. Print programs by Fri @Dana #Easter !high"
          value={text}
          onChange={e => { setText(e.target.value); sync(e.target); setClosedFor(null); }}
          onKeyDown={onKeyDown}
          onKeyUp={e => sync(e.currentTarget)}
          onClick={e => sync(e.currentTarget)}
          onBlur={() => setTimeout(() => setClosedFor(trigKey), 150)}
          onFocus={() => setClosedFor(null)}
        />
        <button className="pl-primary" type="submit" disabled={!text.trim()}>Add</button>
      </div>

      {open && cards.length > 0 && (
        <div className="pl-suggest" id="plan-suggest" role="listbox" aria-label={trig!.trigger === '@' ? 'People' : 'Projects'}>
          <div className="pl-suggest-head"><span>{trig!.trigger === '@' ? 'People' : 'Projects'}</span><span><kbd>Tab</kbd> to finish</span></div>
          {cards.map((c, i) => (
            <button
              type="button" key={c.key} id={`plan-sug-${i}`} role="option" aria-selected={i === sel} className="pl-card"
              onMouseDown={e => e.preventDefault()} onMouseEnter={() => setSel(i)} onClick={() => finish(c)}
            >
              {c.person ? <PersonAvatar person={c.person} size={30} /> : <span className={`pl-dot pc-${c.project?.color ?? 'none'}`} style={{ width: 14, height: 14 }} />}
              <span style={{ minWidth: 0 }}>
                <div className="nm"><Highlight name={c.name} q={trig!.query} /></div>
                {c.sub && <div className="sub">{c.sub}</div>}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="pl-chips" aria-live="polite">
        {!text.trim() ? (
          <span className="pl-hint">Type naturally. Dates, <kbd>@</kbd> people, <kbd>#</kbd> projects and <kbd>!</kbd> priority turn into chips.</span>
        ) : (
          <>
            <span className={`pl-chip${parsed.dueDate ? ' on' : ''}`}>📅 {parsed.dueDate ? dueLabel(parsed.dueDate, today) : 'No date'}{parsed.dueTime ? ` · ${formatTime(parsed.dueTime)}` : ''}</span>
            <span className={`pl-chip${parsed.people.length ? ' on' : ''}`}>👤 {parsed.people.length ? parsed.people.map(p => p.name).join(', ') : 'You'}</span>
            <span className={`pl-chip${projName ? ' on' : ''}`}># {projName ?? 'No project'}{parsed.projectName && !parsed.projectId ? ' (new)' : ''}</span>
            {parsed.priority !== 'none' && <span className="pl-chip on">! {parsed.priority}</span>}
          </>
        )}
      </div>
    </form>
  );
}

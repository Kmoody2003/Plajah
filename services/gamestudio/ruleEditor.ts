// Writing rules without code (the Logic room, plan phase G). A rule is still the same data, { when, if, do },
// and still reads as one sentence (rules.ts); this file is how a person builds one by picking: start from a
// template, swap the event or an action, fill each blank from a list of the level's own things.

import { ACTIONS, EVENTS, type VerbSpec } from './rules';
import type { GameLevel, GameProject, ParamValue, Rule, RuleAction, RuleCond, RuleWhen } from './schema';

export type ParamKind = NonNullable<VerbSpec['params']>[string];

/** Ready-made rules to start from (the common ones first), each one complete. */
export const RULE_STARTERS: { id: string; label: string; make: () => Omit<Rule, 'id'> }[] = [
  { id: 'clear-to-win', label: 'Win when every enemy is down', make: () => ({ enabled: true, when: { event: 'allEnemiesDown' }, if: [], do: [{ action: 'winLevel' }] }) },
  { id: 'reach-to-win', label: 'Win when a player reaches a place', make: () => ({ enabled: true, when: { event: 'enterZone' }, if: [], do: [{ action: 'winLevel' }] }) },
  { id: 'timer-lose', label: 'Lose when the timer runs out', make: () => ({ enabled: true, when: { event: 'levelStart' }, if: [], do: [{ action: 'startTimer', seconds: 120 }] }) },
  { id: 'intro-text', label: 'Show a message when the level starts', make: () => ({ enabled: true, when: { event: 'levelStart' }, if: [], do: [{ action: 'showText', text: 'Hold the shrine!' }] }) },
  { id: 'wave', label: 'Send a wave when a wave is cleared', make: () => ({ enabled: true, when: { event: 'waveCleared', wave: 1 }, if: [], do: [{ action: 'spawnWave', count: 6 }] }) },
  { id: 'boss', label: 'Bring in a boss', make: () => ({ enabled: true, when: { event: 'waveCleared', wave: 3 }, if: [], do: [{ action: 'spawnBoss' }] }) },
  { id: 'setpiece-clash', label: 'Trigger slow-mo & story beat on clash', make: () => ({ enabled: true, when: { event: 'parryClash' }, if: [], do: [{ action: 'slowMotion', seconds: 2 }, { action: 'recordStoryBeat', beat: 'Mid-fight turn' }] }) },
  { id: 'blank', label: 'Start from scratch', make: () => ({ enabled: true, when: { event: 'levelStart' }, if: [], do: [{ action: 'showText', text: '' }] }) },
];

export function newRuleId(level: GameLevel): string {
  let n = level.rules.length + 1;
  while (level.rules.some(r => r.id === `r${n}`)) n++;
  return `r${n}`;
}

export const ruleFromStarter = (level: GameLevel, starterId: string): Rule => {
  const s = RULE_STARTERS.find(x => x.id === starterId) ?? RULE_STARTERS[RULE_STARTERS.length - 1];
  return { id: newRuleId(level), ...s.make() };
};

/** Keep only the parameters the new verb takes (so swapping "reaches a place" for "levelStart" drops the zone). */
const keep = (spec: VerbSpec | undefined, from: Record<string, ParamValue | undefined>) =>
  Object.fromEntries(Object.entries(from).filter(([k]) => spec?.params && k in spec.params));

export function setEvent(r: Rule, event: string): Rule {
  const { event: _old, ...args } = r.when;
  return { ...r, when: { event, ...keep(EVENTS[event], args) } as RuleWhen };
}
export function setWhenParam(r: Rule, key: string, value: ParamValue | undefined): Rule {
  return { ...r, when: { ...r.when, [key]: value } };
}
export function setAction(r: Rule, i: number, action: string): Rule {
  const { action: _old, ...args } = r.do[i];
  return { ...r, do: r.do.map((a, j) => j === i ? ({ action, ...keep(ACTIONS[action], args) } as RuleAction) : a) };
}
export function setActionParam(r: Rule, i: number, key: string, value: ParamValue | undefined): Rule {
  return { ...r, do: r.do.map((a, j) => j === i ? { ...a, [key]: value } : a) };
}
export const addAction = (r: Rule, action = 'showText'): Rule => ({ ...r, do: [...r.do, { action } as RuleAction] });
export const removeAction = (r: Rule, i: number): Rule => ({ ...r, do: r.do.filter((_, j) => j !== i) });
export const addCondition = (r: Rule, c: RuleCond = { var: 'score', op: '>=', value: 10 }): Rule => ({ ...r, if: [...r.if, c] });
export const setCondition = (r: Rule, i: number, c: RuleCond): Rule => ({ ...r, if: r.if.map((x, j) => j === i ? c : x) });
export const removeCondition = (r: Rule, i: number): Rule => ({ ...r, if: r.if.filter((_, j) => j !== i) });

/** What a blank can be filled with, from this project and level. Free-text kinds return null (type it). */
export function choicesFor(kind: ParamKind | undefined, project: GameProject, level: GameLevel): { id: string; name: string }[] | null {
  switch (kind) {
    case 'level': return project.levels.filter(l => l.id !== level.id).map(l => ({ id: l.id, name: l.name }));
    case 'zone': return level.zones.filter(z => z.kind === 'trigger').map(z => ({ id: z.id, name: z.name ?? z.id }));
    case 'cast': return (project.story?.cast ?? []).map(c => ({ id: c.id, name: c.name }));
    default: return null;
  }
}

/** Blanks still empty, as sentences a person can act on. A rule with problems is saved switched off. */
export function ruleProblems(r: Rule, project: GameProject, level: GameLevel): string[] {
  const out: string[] = [];
  const check = (spec: VerbSpec | undefined, args: Record<string, ParamValue | undefined>, where: string) => {
    for (const [k, kind] of Object.entries(spec?.params ?? {})) {
      const v = args[k];
      if (k === 'next') continue; // "go on to" is optional
      if (v === undefined || v === '') { out.push(`${where}: choose ${kind === 'zone' ? 'a place' : kind === 'cast' ? 'who' : kind === 'seconds' ? 'how long' : kind === 'number' ? 'how many' : `the ${k}`}.`); continue; }
      const list = choicesFor(kind, project, level);
      if (list && list.length && typeof v === 'string' && !list.some(x => x.id === v)) out.push(`${where}: "${v}" isn't in this game any more.`);
    }
  };
  if (!EVENTS[r.when.event]) out.push(`"${r.when.event}" isn't something this Studio knows yet.`);
  check(EVENTS[r.when.event], r.when, 'When');
  if (!r.do.length) out.push('Add at least one thing that happens.');
  r.do.forEach((a, i) => { if (!ACTIONS[a.action]) out.push(`"${a.action}" isn't something this Studio knows yet.`); check(ACTIONS[a.action], a, r.do.length > 1 ? `Do (${i + 1})` : 'Do'); });
  return out;
}

export const EVENT_CHOICES = Object.values(EVENTS).map(e => ({ id: e.id, says: e.says.replace(/\{\w+\}/g, '…') }));
export const ACTION_CHOICES = Object.values(ACTIONS).map(a => ({ id: a.id, says: a.says.replace(/\{\w+\}/g, '…') }));

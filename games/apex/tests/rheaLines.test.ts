import { test as it } from 'node:test'; import assert from 'node:assert/strict';
const describe = (_n: string, f: () => void): void => f();
import { RHEA_LINES, freshest, markRheaSaid, rheaFor, rheaSaid, type RheaBeat } from '../src/broadcast/rheaLines';
import { lineCaption } from '../src/broadcast/rheaLines';
import type { IntroFacts } from '../src/broadcast/introScript';
const COURSES = ['Ironport Grand Circuit', 'Great Lakes Cliff Raceway', 'Pinewood Rally Stage', 'Ironworks Industrial Circuit', 'Harbor District Circuit', 'Civic Riverfront Circuit', 'Riverwalk Arts Short Course', 'Lumina Night Street Circuit', 'Lumina Bay Bridge Loop', 'Superior Range Circuit', 'Escarpment Circuit', 'Belle Isle', "Vintner's Vale", 'Strait Point', 'Fjordgate'];
const facts = (circuit: string, slot: number, n = 12, weather: string | null = null, laps = 3): IntroFacts => ({ format: 'circuit', circuit, tag: '', facts: [], laps, weather,
  grid: Array.from({ length: n }, (_, i) => ({ name: `D${i}`, car: 'C', isPlayer: i === slot - 1 })), player: { name: 'Kai', car: 'C', slot, carNumber: 12 } }) as IntroFacts;
describe("Rhea's lines", () => {
  it('has plenty, each its own recording name, short enough to say on its shot', () => {
    assert.ok(RHEA_LINES.length > 130);
    assert.equal(new Set(RHEA_LINES.map((l) => l.id)).size, RHEA_LINES.length); assert.equal(new Set(RHEA_LINES.map((l) => l.text)).size, RHEA_LINES.length);
    for (const l of RHEA_LINES) { assert.doesNotMatch(l.text, /[{}]|undefined|—/, l.id); assert.ok(l.text.split(/\s+/).length <= 30, l.id); }
  });
  it('has something for every beat, course and grid slot', () => {
    for (const c of COURSES) for (const n of [6, 12]) for (let s = 1; s <= n; s++) for (const b of ['open', 'track', 'lineup', 'hero', 'filler', 'garage', 'sky'] as RheaBeat[]) assert.ok(rheaFor(b, facts(c, s, n)).length >= 1, `${c} P${s}/${n} ${b}`);
  });
  it('only says what is true of the race', () => {
    const t = (f: IntroFacts, b: RheaBeat) => rheaFor(b, f).map((l) => l.text).join(' ');
    assert.doesNotMatch(t(facts('X', 5), 'filler'), /\bwet\b|rain|fog|snow|dry track|dry road/i);
    assert.match(t(facts('X', 5, 12, 'light rain'), 'filler'), /rain/i); assert.doesNotMatch(t(facts('X', 5, 12, 'light rain'), 'filler'), /dry track/i);
    assert.match(t(facts('X', 1), 'hero'), /pole/i); assert.doesNotMatch(t(facts('X', 12), 'hero'), /starts from pole|front row/i);
    assert.match(t(facts('X', 5, 12, null, 1), 'filler'), /single lap/); assert.doesNotMatch(t(facts('X', 5, 12, null, 3), 'filler'), /single lap/);
    assert.match(t(facts('Belle Isle Heritage', 3), 'track'), /short way round/); assert.doesNotMatch(t(facts('Belle Isle', 3), 'track'), /short way round/);
  });
  it('does not repeat a line until the others have been said', () => {
    const mem = new Map<string, string>(), store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }, pool = rheaFor('filler', facts('Strait Point', 4)), heard: string[] = [];
    for (let i = 0; i < pool.length; i++) { const [l] = freshest(pool, 1, rheaSaid(store), () => 0.5); heard.push(l.id); markRheaSaid([l.id], store); }
    assert.equal(new Set(heard).size, pool.length);
  });
  it('puts the driver in the caption', () => {
    assert.equal(lineCaption('Our driver has traffic to clear.', 'Kai', 12), 'Kai, car 12, has traffic to clear.');
    assert.equal(lineCaption('On pole, our driver. Clear road ahead.', 'Kai', 12), 'On pole, Kai, car 12. Clear road ahead.');
  });
});

// Pulse 8.3 variety audit: does each song sound like its own record, and does each song develop?
//
// Simulates real on-air hours (planSet → generatePulseTrack with the broadcast's options) and prints:
//   • patches     how often the same engine+preset sits in a seat across the hour(s)
//   • forms       distinct section sequences (kinds + lengths)
//   • harmony     chords per song, distinct chords, whether sections use different progressions
//   • drums       per drop: distinct 1-bar kick/snare/hat patterns over 16 bars, and the repeat period
//   • melody      per drop: distinct lead bars, repeat period, and whether drop 2 differs from drop 1
//
// Usage:  npx tsx scripts/pulse/variety.ts [hours=3] [--json out.json]

import { planSet } from '../../services/pulse/schedule';
import { generatePulseTrack, type PulseTrack } from '../../services/pulse/trackGenerator';
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const hours = Number(args.find((a) => !a.startsWith('--')) ?? 3);
const jsonIdx = args.indexOf('--json');
const jsonOut = jsonIdx >= 0 ? args[jsonIdx + 1] : undefined;

const T0 = Date.UTC(2026, 11, 13, 18);
const tracks: PulseTrack[] = [];
for (let h = 0; h < hours; h++) {
  const set = planSet(T0 + h * 3_600_000);
  for (const plan of set.tracks) {
    tracks.push(generatePulseTrack(plan, { deviceSeed: 1234, enableUniqueSection: false }));
  }
}

const count = <T,>(xs: T[]) => { const m = new Map<T, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return m; };
const pct = (a: number, b: number) => (b ? Math.round((100 * a) / b) : 0);

/** Smallest p in {1,2,4,8} such that bar i equals bar i-p for every i (else 16 = no loop). */
function period(bars: string[]): number {
  for (const p of [1, 2, 4, 8]) if (bars.every((b, i) => i < p || b === bars[i - p])) return p;
  return 16;
}

interface SongRow {
  title: string; style: string; arrangement: string; artist: string | null; lead: string;
  form: string; chords: number; distinctChords: number; progId: string;
  seats: Record<string, string>;
  drop1DrumPatterns: number; drop1DrumPeriod: number;
  drop1LeadBars: number; drop1LeadPeriod: number; drop2SameAsDrop1: boolean | null;
  councilChanges: string[]; dares: string[];
}

const rows: SongRow[] = [];
for (const t of tracks) {
  const drops = t.sections.filter((s) => s.section === 'drop' || s.label.toLowerCase().includes('drop'));
  const barKey = (startBar: number, n: number, f: (b: number) => string) => Array.from({ length: n }, (_, i) => f(startBar + i));
  const drumBar = (bar: number) => t.hits
    .filter((h) => h.beat >= bar * 4 && h.beat < bar * 4 + 4 && h.drum !== 'crash')
    .map((h) => `${h.drum}@${Math.round((h.beat - bar * 4) * 4)}`).sort().join(',');
  const leadBar = (bar: number) => t.notes
    .filter((n) => n.seat === 'lead' && n.beat >= bar * 4 && n.beat < bar * 4 + 4)
    .map((n) => `${n.midi}@${Math.round((n.beat - bar * 4) * 4)}`).join(',');
  const d1 = drops[0], d2 = drops[1];
  const n1 = d1 ? Math.min(16, d1.bars) : 0;
  const drums = d1 ? barKey(d1.startBar, n1, drumBar) : [];
  const lead = d1 ? barKey(d1.startBar, n1, leadBar) : [];
  const lead2 = d2 ? barKey(d2.startBar, Math.min(n1, d2.bars), leadBar) : null;
  const chordNames = t.progression.chords.map((c) => c.roman);
  rows.push({
    title: t.title, style: t.style.id, arrangement: t.arrangement, artist: t.artist?.name ?? null,
    lead: t.council?.lead?.name ?? '-',
    form: t.sections.map((s) => `${s.section}${s.bars}`).join(' '),
    chords: new Set(chordNames).size, distinctChords: new Set(chordNames.map((x) => x.replace(/[0-9a-z]*$/i, (m) => m))).size, progId: t.progression.id,
    seats: Object.fromEntries(Object.entries(t.seats).map(([k, v]) => [k, `${v.engine}:${v.preset}`])),
    drop1DrumPatterns: new Set(drums).size, drop1DrumPeriod: period(drums),
    drop1LeadBars: new Set(lead).size, drop1LeadPeriod: period(lead),
    drop2SameAsDrop1: lead2 ? lead2.join('|') === lead.slice(0, lead2.length).join('|') : null,
    councilChanges: (t.council?.changes ?? []).map((c) => c.what),
    dares: (t.character?.dares ?? []).map((d: { id?: string } | string) => (typeof d === 'string' ? d : d.id ?? '?')),
  });
}

const N = rows.length;
console.log(`\n${N} songs over ${hours} on-air hour(s)\n`);
for (const r of rows) {
  console.log(`${r.style.padEnd(18)} ${r.arrangement.padEnd(14)} artist=${(r.artist ?? '-').padEnd(15)} lead=${r.lead.padEnd(16)} chords=${r.chords}/${r.distinctChords} drums ${r.drop1DrumPatterns}pat p${r.drop1DrumPeriod} lead ${r.drop1LeadBars}bars p${r.drop1LeadPeriod} d2=d1:${r.drop2SameAsDrop1}`);
  console.log(`   form: ${r.form}`);
}

console.log('\n── seats: most repeated engine:preset ──');
for (const seat of ['bass', 'harmony', 'lead', 'pad', 'keys']) {
  const c = count(rows.map((r) => r.seats[seat]).filter(Boolean));
  const top = [...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ×${v}`);
  console.log(`${seat.padEnd(8)} distinct ${c.size}/${N}   top: ${top.join(' · ')}`);
}
const engines = count(rows.flatMap((r) => Object.values(r.seats).map((s) => s.split(':')[0])));
console.log('engines used:', [...engines.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));

const forms = count(rows.map((r) => r.form.replace(/\d+/g, '')));
console.log(`\n── forms: ${forms.size} distinct section orders / ${N} songs; exact layouts ${new Set(rows.map((r) => r.form)).size}`);
console.log(`── harmony: median distinct chords per song ${rows.map((r) => r.chords).sort((a, b) => a - b)[N >> 1]}, songs with ≤4 chords ${pct(rows.filter((r) => r.chords <= 4).length, N)}%`);
console.log(`── drums (drop 1): loop period ≤4 bars in ${pct(rows.filter((r) => r.drop1DrumPeriod <= 4).length, N)}% of songs; median distinct bar patterns ${rows.map((r) => r.drop1DrumPatterns).sort((a, b) => a - b)[N >> 1]}`);
const withLead = rows.filter((r) => !(r.drop1LeadBars === 1 && r.drop1LeadPeriod === 1));
console.log(`── melody (drop 1): no lead at all in ${pct(N - withLead.length, N)}%; of the rest, loop period ≤2 bars in ${pct(withLead.filter((r) => r.drop1LeadPeriod <= 2).length, withLead.length)}%, ≤4 bars in ${pct(withLead.filter((r) => r.drop1LeadPeriod <= 4).length, withLead.length)}%; drop 2 lead == drop 1 lead in ${pct(rows.filter((r) => r.drop2SameAsDrop1).length, rows.filter((r) => r.drop2SameAsDrop1 !== null).length)}%`);
const arr = count(rows.map((r) => r.arrangement));
console.log('── arrangers:', [...arr.entries()].map(([k, v]) => `${k} ${v}`).join(', '));
const ch = count(rows.flatMap((r) => r.councilChanges));
console.log('── council changes (top):', [...ch.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ×${v}`).join(' · '));

if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2));

// seedElohimWorld: seed Plajah's official Legend of Elohim world (worlds/legend-of-elohim) from what is already WRITTEN
// in the repo, through the games ↔ Worlds bridge (services/gameWorldBridge.ts). Admin only.
//
//   npx tsx scripts/seedElohimWorld.ts                               DRY RUN: build every entry, print counts + drafts, write nothing
//   npx tsx scripts/seedElohimWorld.ts --json out.json               DRY RUN, and save the full payload for review
//   npx tsx scripts/seedElohimWorld.ts --write --owner <uid> [--database <dbId>]
//                                                                    write (creates the world as a DRAFT if missing; re-running
//                                                                    updates the same entries, never duplicates)
//
// Canon rule: Legend of Elohim is Kenne's. This script never writes story of its own: every text is lifted from a source
// below, and anything its source calls a placeholder, "(proposed)", a working title or undecided is tagged draft-canon
// (and stays private when entries are published, unless an admin asks for drafts too). New entries are private.
//
//   Vesselbound   docs/rift-realm-campaign.md §0 (Kenne's canon) · games/rift-realm/src/campaign/data.ts (chapters; PH cards)
//   Era Clash     games/era-clash-3d/src/tale.ts (The Falling Petal; names proposed)
//   Ravencrest    docs/ravencrest-campaign.md §1, §2, §4, §8 (design draft v0.2; names proposed)
//   Apex          data/plajahGamesCatalog.ts prose · public/games/apex/region/festival.json (Chora Fest sites)
//   Firstlight    data/plajahGamesCatalog.ts prose
//
// Auth for --write: ADMIN_REST_ACCESS_TOKEN, else GOOGLE_SERVICE_ACCOUNT_JSON, else the signed-in gcloud user.
// --database defaults to plajah-prod: point it at a scratch database to rehearse.

import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import {
  campaignTimelineId, festivalToWorld, mergePayloads, syncGameToWorld, DRAFT_CANON_TAG, isDraftText,
  type GameCharacterIn, type GameLoreIn, type GameTimelineIn, type GameWorldPayload, type GameSyncReport, type WorldDocStore, type FestivalSiteLite,
} from '../services/gameWorldBridge';
import { LEGEND_OF_ELOHIM_WORLD_ID } from '../data/officialWorlds';
import { PLAJAH_GAMES_CATALOG } from '../data/plajahGamesCatalog';
import { CAMPAIGNS } from '../games/rift-realm/src/campaign/data';
import { FALLING_PETAL } from '../games/era-clash-3d/src/tale';

export interface ElohimSeed {
  world: Record<string, unknown>;
  games: Array<{ gameId: string; title: string; payload: GameWorldPayload }>;
  notes: string[];
}

// ── markdown helpers ─────────────────────────────────────────────────────────

/** Section text between a `## <n>.` heading and the next `## ` heading. */
export function mdSection(doc: string, n: string): string {
  const lines = doc.split(/\r?\n/);
  const start = lines.findIndex(l => l.startsWith(`## ${n}.`));
  if (start < 0) throw new Error(`section ${n} not found`);
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}
/** Markdown → plain text: bold/italics/code marks dropped, wrapped lines joined, bullets kept one per line. */
export function plain(md: string): string {
  return md.replace(/\r/g, '').split(/\n(?=- )/).map(b => b.replace(/\n\s*/g, ' ')).join('\n')
    .replace(/\*\*|__|`/g, '').replace(/(^|[\s(])\*([^*]+)\*/g, '$1$2').replace(/[ \t]+/g, ' ').trim();
}
/** Paragraphs that open with a bold lead ("**The enemy**" / "**Titans.** …"): lead → body. */
export function boldBlocks(section: string): Array<{ lead: string; body: string }> {
  return section.split(/\n\s*\n/).map(p => p.trim()).filter(p => p.startsWith('**')).map(p => {
    const m = /^\*\*([^*]+)\*\*\s*/.exec(p)!;
    return { lead: m[1].replace(/[.:]\s*$/, '').trim(), body: plain(p.slice(m[0].length)) };
  });
}
/** Markdown table rows (cells), header and divider skipped. */
export function mdTable(section: string, firstHeaderCell: string): string[][] {
  const lines = section.split(/\r?\n/);
  const h = lines.findIndex(l => l.trim().startsWith('|') && l.split('|')[1]?.trim() === firstHeaderCell);
  if (h < 0) throw new Error(`table "${firstHeaderCell}" not found`);
  const rows: string[][] = [];
  for (const l of lines.slice(h + 2)) {
    if (!l.trim().startsWith('|')) break;
    rows.push(l.trim().replace(/^\||\|$/g, '').split('|').map(c => plain(c.trim())));
  }
  return rows;
}
/** Sentences of `text` that mention `name` (for a character's bio, straight from the source). */
export function sentencesWith(text: string, name: string, max = 2): string {
  return (text.match(/[^.!?]+[.!?]+["”’)]*/g) || []).filter(s => s.includes(name)).slice(0, max).map(s => s.trim()).join(' ');
}

// ── per-game builders ────────────────────────────────────────────────────────

function vesselbound(root: string): GameWorldPayload {
  const g = 'rift-realm';
  const doc = readFileSync(path.join(root, 'docs/rift-realm-campaign.md'), 'utf8');
  const canon = boldBlocks(mdSection(doc, '0'));
  const block = (lead: string) => { const b = canon.find(x => x.lead.toLowerCase() === lead.toLowerCase()); if (!b) throw new Error(`§0 block "${lead}" missing`); return b.body; };
  const src = 'Source: Kenne\'s canon, docs/rift-realm-campaign.md §0 (2026-11-23).';
  const tags = ['vesselbound', 'canon'];

  const lore: GameLoreIn[] = [
    { refId: `${g}:canon:premise`, title: 'The Rift tournament', type: 'BACKSTORY', content: `${block('The premise')}\n\n${src}`, tags },
    { refId: `${g}:canon:timelines`, title: 'The Void and the three timelines', type: 'BACKSTORY', content: `${block('The three timelines')}\n\n${src}`, tags },
    { refId: `${g}:canon:enemy`, title: "Lucifer's demons", type: 'FACTION', content: `${block('The enemy')}\n\n${src}`, tags },
    { refId: `${g}:canon:light-dark`, title: 'Light souls and dark souls', type: 'BACKSTORY', content: `${block('Light and dark')}\n\n${src}`, tags },
    { refId: `${g}:canon:titans`, title: 'Titans', type: 'CREATURE', content: `${block('Titans')}\n\n${src}`, tags },
    { refId: `${g}:canon:grovewardens`, title: 'The Grovewardens', type: 'CREATURE', content: `${block('Grovewardens')}\n\n${src}`, tags },
  ];
  const premise = block('The premise');
  const angelLine = premise.split('\n').find(l => l.includes('Banished Angel')) ?? '';
  const characters: GameCharacterIn[] = [
    { refId: `${g}:canon:banished-angel`, name: 'The Banished Angel', role: 'Governs the Rift', tags, bio: `${angelLine.replace(/^- /, '')}\n\nHis name is still an open question for Kenne (docs/rift-realm-campaign.md, "Still open" 3).\n\n${src}` },
    { refId: `${g}:canon:lucifer`, name: 'Lucifer', role: 'Antagonist', tags, bio: `${block('The enemy').replace(/^- /gm, '')}\n\n${src}` },
  ];
  const structure = block('Structure');
  const timeline: GameTimelineIn[] = [];
  for (const c of CAMPAIGNS) {
    if (!c.vessel) continue;                       // vessel still in the forge: nothing but placeholders yet
    const origin = c.chapters[0]?.intro[0];
    characters.push({
      refId: `${g}:vessel:${c.id}`, name: c.name, role: 'Vessel (playable)', tags: ['vesselbound', 'vessel'],
      bio: [c.title, c.id === 'stalker' ? sentencesWith(structure, 'Void Stalker', 3) : '', origin?.ph ? `Origin: ${origin.lines.join(' ')}` : ''].filter(Boolean).join('\n\n'),
    });
    for (const ch of c.chapters) {
      timeline.push({
        refId: `${g}:campaign:${c.id}:${ch.n}`, timelineId: campaignTimelineId(g), year: ch.n,
        title: `${c.name} ${ch.n}: ${ch.title}`, draft: true,
        description: `${ch.summary}\n\nWorking title (proposed); the chapter's story cards are placeholders until Kenne writes them. From games/rift-realm/src/campaign/data.ts.`,
        significance: ch.n === c.chapters.length ? 'PIVOTAL' : ch.n === 1 ? 'MAJOR' : 'MINOR',
        characterRefs: [`${g}:vessel:${c.id}`, `${g}:canon:banished-angel`], loreRefs: [`${g}:canon:titans`],
        tags: ['vesselbound', c.id],
      });
    }
  }
  return { characters, lore, timeline, timelines: [{ id: campaignTimelineId(g), name: 'VESSELBOUND: campaigns', color: '#e879f9', description: 'Each vessel\'s campaign in chapter order (year = chapter number). Each campaign is its own story.' }] };
}

function eraClash(): GameWorldPayload {
  const g = 'era-clash-3d';
  const t = FALLING_PETAL;
  const note = 'Retold in the Legend of Elohim through the time seam (Kenne, 2026-11-11); names proposed, to check against the Elohim canon. Source: games/era-clash-3d/src/tale.ts.';
  const all = [...t.intro, ...t.chapters.flatMap(c => c.story), ...t.finale].join(' ');
  const tags = ['era-clash', 'the-falling-petal'];
  const people: Array<[string, string, string]> = [
    ['haru', 'Haru', 'Protagonist'], ['chen', 'Chen', 'Ally'], ['roland', 'Roland', 'Ally'],
    ['takamine', 'Lord Takamine', 'Lord of Otsu-no-ura'], ['kuroda', 'Kuroda', 'Magistrate of Otsu-no-ura'],
  ];
  const characters: GameCharacterIn[] = people.filter(([, n]) => all.includes(n)).map(([id, name, role]) => ({
    refId: `${g}:char:${id}`, name, role, tags, draft: true, bio: `${sentencesWith(all, name)}\n\n${note}`,
  }));
  const placeRef = (p: string) => `${g}:place:${p.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const places = [...new Set(t.chapters.map(c => c.place))];
  const lore: GameLoreIn[] = [
    { refId: `${g}:tale:prologue`, title: `${t.title}: prologue`, type: 'BACKSTORY', tags, draft: true, content: `${t.era}\n\n${t.intro.join('\n\n')}\n\n${note}` },
    ...places.map(p => ({ refId: placeRef(p), title: p, type: 'LOCATION' as const, tags, draft: true, content: `${sentencesWith(all, p.replace(/^The /, ''), 2) || p}\n\n${note}` })),
  ];
  const timeline: GameTimelineIn[] = [
    ...t.chapters.map((c, i) => ({
      refId: `${g}:tale:ch${i + 1}`, timelineId: campaignTimelineId(g), year: i + 1, title: `${t.title} ${i + 1}: ${c.title}`, draft: true,
      description: `${c.story.join('\n\n')}`.slice(0, 4400) + `\n\n${note}`, significance: (i === t.chapters.length - 1 ? 'PIVOTAL' : 'MINOR') as 'PIVOTAL' | 'MINOR',
      locationRef: placeRef(c.place), characterRefs: characters.filter(ch => c.story.join(' ').includes(ch.name)).map(ch => ch.refId), tags,
    })),
    { refId: `${g}:tale:finale`, timelineId: campaignTimelineId(g), year: t.chapters.length + 1, title: `${t.title}: finale`, draft: true, description: `${t.finale.join('\n\n')}\n\n${note}`, significance: 'MAJOR', tags },
  ];
  return { characters, lore, timeline, timelines: [{ id: campaignTimelineId(g), name: `Era Clash: ${t.title}`, color: '#f59e0b', description: 'The Falling Petal in chapter order (year = chapter number).' }] };
}

function ravencrest(root: string): GameWorldPayload {
  const g = 'ravencrest';
  const doc = readFileSync(path.join(root, 'docs/ravencrest-campaign.md'), 'utf8');
  const note = 'From the Ravencrest campaign design draft (docs/ravencrest-campaign.md, v0.2): nothing is built yet and names marked (proposed) are placeholders until checked against the Legend of Elohim canon.';
  const tags = ['ravencrest'];
  const setting = boldBlocks(mdSection(doc, '1'));
  const s = (lead: string) => setting.find(b => b.lead === lead)?.body ?? '';
  const lore: GameLoreIn[] = [
    { refId: `${g}:setting:world`, title: 'Ravencrest: the world', type: 'BACKSTORY', content: `${s('The world')}\n\n${note}`, tags, draft: true },
    { refId: `${g}:setting:lantern-office`, title: 'The Lantern Office', type: 'FACTION', content: `${s("The Church's answer")}\n\n${note}`, tags, draft: true },
    { refId: `${g}:setting:province`, title: 'Ravencrest (the province)', type: 'LOCATION', content: `${s('The province')}\n\n${note}`, tags, draft: true },
    { refId: `${g}:story:outline`, title: 'Ravencrest: the liberation (outline)', type: 'PLOT_POINT', content: `${plain(mdSection(doc, '2').replace(/^-{3,}$/m, ''))}\n\n${note}`, tags, draft: true },
    { refId: 'elohim:tehom-lance', title: 'The Tehom Lance', type: 'ITEM', content: `${sentencesWith(s('The world'), 'Tehom Lance', 2)}\n\n${note}`, tags: ['elohim', 'ravencrest', 'era-clash'], draft: true },
  ];
  // Cast table rows: one person each, except group rows ("Troll, kraken", "Zombie, werewolf, …", "Survivors (…)"),
  // which go in as lore (creatures when they fight, otherwise backstory) instead of pretending to be one character.
  const cast = mdTable(mdSection(doc, '8'), 'Character');
  const characters: GameCharacterIn[] = [];
  for (const [name, role] of cast) {
    const clean = name.replace(/\s*\(proposed\)\s*/g, '').trim();
    const key = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    const group = /^survivors\b/i.test(clean) || (clean.includes(',') && !clean.includes(', the '));
    if (group) lore.push({ refId: `${g}:cast:${key}`, title: clean, type: /boss|enem|warden/i.test(role) ? 'CREATURE' : 'BACKSTORY', content: `${role}\n\n${note}`, tags, draft: true });
    else characters.push({ refId: `${g}:cast:${key}`, name: clean, role: role.replace(/\s*\(proposed\)\s*/g, '').slice(0, 180), tags, draft: true, bio: `${role}\n\n${note}` });
  }
  const levels = mdTable(mdSection(doc, '4'), '#');
  const timeline: GameTimelineIn[] = levels.map(([n, act, level, min]) => ({
    refId: `${g}:level:${n}`, timelineId: campaignTimelineId(g), year: Number(n) + 1, title: `Act ${act}: ${level}`, draft: true,
    description: `Level ${n}, about ${min} minutes on a first run.\n\n${note}`, significance: /Count's Night|Hexmother/.test(level) ? 'PIVOTAL' : 'MINOR', tags,
  }));
  return { characters, lore, timeline, timelines: [{ id: campaignTimelineId(g), name: 'Ravencrest: the liberation campaign', color: '#ef4444', description: 'The 13 planned levels in order (year = level number + 1).' }] };
}

function catalogEntries(): GameWorldPayload {
  const ids = ['rift-realm', 'era-clash-3d', 'ravencrest', 'apex-elohim', 'firstlight'];
  const undecided = new Set(['apex-elohim', 'firstlight']);
  return {
    lore: PLAJAH_GAMES_CATALOG.filter(g => ids.includes(g.id)).map(g => ({
      refId: `game:${g.id}`, title: `${g.title} (game)`, type: 'BACKSTORY' as const, tags: ['games-catalog', g.id], draft: true,
      content: [g.description, g.longDescription, 'Games catalog prose (data/plajahGamesCatalog.ts), not story canon.',
        undecided.has(g.id) ? "Linked to this world in the games catalog; its place in the Legend of Elohim canon is not decided yet." : ''].filter(Boolean).join('\n\n'),
    })),
  };
}

function apexFestival(root: string, notes: string[]): GameWorldPayload {
  const f = path.join(root, 'public/games/apex/region/festival.json');
  if (!existsSync(f)) { notes.push('Apex: public/games/apex/region/festival.json not on disk (sparse checkout?), Chora Fest sites skipped.'); return {}; }
  const sites = (JSON.parse(readFileSync(f, 'utf8')).sites || []) as FestivalSiteLite[];
  return festivalToWorld('apex-elohim', sites, { draft: true });
}

/** Everything the seed would write, built from the repo at `root`. Pure apart from reading those files. */
export function buildElohimSeed(root: string): ElohimSeed {
  const notes: string[] = [];
  const catalog = catalogEntries();
  const pick = (id: string) => ({ lore: (catalog.lore || []).filter(l => l.refId === `game:${id}`) });
  const title = (id: string) => PLAJAH_GAMES_CATALOG.find(g => g.id === id)?.title ?? id;
  return {
    world: {
      id: LEGEND_OF_ELOHIM_WORLD_ID, name: 'Legend of Elohim', worldType: 'FICTION', status: 'DRAFT',
      description: "Kenne's shared universe across three timelines. The games, films and stories set in it link here.",
      coverImage: '', timelineConfig: { startYear: 0, endYear: 0, unitName: 'Year' },
      themeConfig: { primaryColor: '#a855f7', secondaryColor: '#0f172a', backgroundId: 'default' },
      assetIds: [], characterIds: [], loreIds: [], timelineIds: [], storyListIds: [], moduleIds: [], associatedClubIds: [], graphConnections: [],
    },
    games: [
      { gameId: 'rift-realm', title: title('rift-realm'), payload: mergePayloads(vesselbound(root), pick('rift-realm')) },
      { gameId: 'era-clash-3d', title: title('era-clash-3d'), payload: mergePayloads(eraClash(), pick('era-clash-3d')) },
      { gameId: 'ravencrest', title: title('ravencrest'), payload: mergePayloads(ravencrest(root), pick('ravencrest')) },
      { gameId: 'apex-elohim', title: title('apex-elohim'), payload: mergePayloads(apexFestival(root, notes), pick('apex-elohim')) },
      { gameId: 'firstlight', title: title('firstlight'), payload: pick('firstlight') },
    ],
    notes,
  };
}

const isDraft = (x: { draft?: boolean; tags?: string[] }, ...t: Array<string | undefined>) => !!x.draft || (x.tags || []).includes(DRAFT_CANON_TAG) || t.some(isDraftText);
export function summarize(seed: ElohimSeed) {
  return seed.games.map(({ gameId, payload: p }) => ({
    gameId,
    characters: p.characters?.length ?? 0, lore: p.lore?.length ?? 0, timeline: p.timeline?.length ?? 0,
    draft: [...(p.characters || []).filter(c => isDraft(c, c.bio)), ...(p.lore || []).filter(l => isDraft(l, l.content)), ...(p.timeline || []).filter(e => isDraft(e, e.description))].length,
  }));
}

// ── CLI ───────────────────────────────────────────────────────────────────────

async function main() {
  const args = process.argv.slice(2);
  const arg = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const seed = buildElohimSeed(root);
  console.table(summarize(seed));
  for (const n of seed.notes) console.log('note:', n);
  const out = arg('--json');
  if (out) { writeFileSync(out, JSON.stringify(seed, null, 2)); console.log(`payload written to ${out}`); }
  if (!args.includes('--write')) { console.log('DRY RUN: nothing written. Add --write --owner <uid> to seed.'); return; }

  const owner = arg('--owner');
  if (!owner || !/^[\w-]{6,128}$/.test(owner)) throw new Error('--write needs --owner <uid> (the admin who owns the world).');
  const db = arg('--database');
  if (db) process.env.FIREBASE_DB_ID = db;
  if (!process.env.ADMIN_REST_ACCESS_TOKEN && !process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    const gcloud = path.join(process.env.LOCALAPPDATA || '', 'Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd');
    process.env.ADMIN_REST_ACCESS_TOKEN = execSync(`"${existsSync(gcloud) ? gcloud : 'gcloud'}" auth print-access-token`, { shell: true } as never).toString().trim();
  }
  // imported after FIREBASE_DB_ID is set: the module reads it on load
  const fs = await import('../services/firebaseAdminRest');
  const store: WorldDocStore = {
    get: fs.fsGetStrict,
    list: c => fs.fsList(c, { maxDocs: 5000, strict: true }),
    set: async (p, d) => { if (!(await fs.fsSet(p, d))) throw new Error(`write ${p} failed`); },
    patch: async (p, d) => { if (!(await fs.fsPatch(p, d))) throw new Error(`write ${p} failed`); },
  };
  const worldPath = `worlds/${LEGEND_OF_ELOHIM_WORLD_ID}`;
  if (!(await store.get(worldPath))) {
    await store.set(worldPath, { ...seed.world, creatorId: owner, createdAt: Date.now() });
    console.log(`created ${worldPath} (DRAFT, owner ${owner})`);
  }
  const reports: GameSyncReport[] = [];
  for (const g of seed.games) reports.push(await syncGameToWorld(store, LEGEND_OF_ELOHIM_WORLD_ID, g.gameId, g.payload));
  console.table(reports.map((r, i) => ({ game: seed.games[i].gameId, ...r.created, updated: Object.values(r.updated).reduce((a, b) => a + b, 0), skipped: r.skippedDiscarded, unresolved: r.unresolvedLinks.length })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(e => { console.error(e?.message || e); process.exit(1); });
}

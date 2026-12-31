// Plajah Plan — app adapters. Each one starts a real piece of work in its app and returns the PlanLink that
// reopens it. Loaded on demand by workLauncher (they pull in Tela, Fabula and Chora code).
//
//   Tela      saveTelaDoc() (device + cloud manifest)          open: 'plajah:openTela' { docId }
//   Fabula    idb 'studio:prod:<id>' + index (+ cloud copy)    open: 'studio:handoff' + 'OPEN_FABULA'
//   Chora     createProduction() + putSong() (Firestore)       open: launchChoraEnvironment({ productionId, songId, room, padMode })
//   Build     no saved project yet — a launch request          open: sessionStorage 'plajah:pendingBuild' + 'plajah:openBuild'
//   Academia  Course Studio                                    open: NAVIGATE CREATOR_COURSES
//   Business  business dashboard                               open: NAVIGATE BUSINESS_DASHBOARD

import type { PlanLink } from '../../services/plan/model';
import type { WorkApp, WorkLaunch, WorkSeed } from '../../services/plan/intent';
import type { TelaBlock, TelaDoc, TelaWriterDevice } from '../../types';
import { CANVAS_BRAND } from '../../services/tela/telaBrand';

/** Which app a view belongs to (for the companion panel). */
const VIEW_APP: Record<string, WorkApp> = {
  TELA: 'tela', FABULA: 'fabula', MELOS: 'chora', MELOS_BEATS: 'chora', PLAJAH_BUILD: 'build',
  ACADEMIA_COURSES: 'academia', CREATOR_COURSES: 'academia', BUSINESS_DASHBOARD: 'business', PUBLICATION_STUDIO: 'newsstand', JOURNALIST_DESK: 'newsstand',
};
export const appForView = (view: string): WorkApp | null => VIEW_APP[view] ?? null;

interface Ctx { planProjectId: string }
const link = (app: WorkApp, kind: string, id: string, label: string, extra: Partial<PlanLink> = {}): PlanLink =>
  ({ app, kind, id, label, createdAt: Date.now(), ...extra });
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const uidNow = () => (import('../../services/firebase').then(m => m.auth.currentUser?.uid || 'local'));

// ── Tela ──────────────────────────────────────────────────────────────────────────────────────────
type Row = [TelaBlock['kind'], string] | TelaBlock;

function telaBody(kind: WorkLaunch['kind'], s: WorkSeed): Row[] {
  const t = s.workTitle;
  const notes: Row[] = s.notes ? [['h2', 'From the calendar'], ['p', s.notes]] : [];
  switch (kind) {
    case 'tela-manuscript':
      return [['h1', t], ['p', 'Genre · length · who it is for'], ['h2', 'Logline'], ['p', 'Protagonist, pursuit, obstacle, stakes — in one sentence.'],
        ['h2', 'The world'], ['p', 'Place, rules, emotional weather.'], ['h2', 'Story beats'], ['p', 'Opening · turn · escalation · crisis · resolution'],
        ['h2', 'Chapter 1'], ['p', ''], ...notes];
    case 'tela-characters': {
      const cast = s.characters?.length ? s.characters : ['Lead', 'Opponent', 'Ally'];
      return [['h1', `${t} — Characters`], ['p', 'One page per person: what they want, what they fear, how they talk.'],
        ...cast.flatMap((c): Row[] => [['h2', c], ['p', 'Want: '], ['p', 'Wound: '], ['p', 'Voice (a line only they would say): '], ['p', 'Arc: ']])];
    }
    case 'tela-sermon':
      return [['h1', t], ['p', 'Passage · date · series'], ['h2', 'Big idea'], ['p', 'One sentence people will carry home.'], ['h2', 'Points'], ['p', '1. '], ['p', '2. '], ['p', '3. '],
        ['h2', 'Illustrations'], ['p', ''], ['h2', 'Application'], ['p', ''], ...notes];
    case 'tela-lesson':
      return [['h1', t], ['p', 'Audience · duration · subject'], ['h2', 'Learning objectives'], ['p', 'By the end, learners will be able to…'], ['h2', 'Materials'], ['p', ''],
        ['h2', 'Learning sequence'], ['p', 'Opening · exploration · practice · reflection'], ['h2', 'Assessment'], ['p', ''], ...notes];
    case 'tela-business-plan':
      return [['h1', t], ['h2', 'Customer'], ['p', 'Who, exactly, and what problem do they pay to solve?'], ['h2', 'Offer + price'], ['p', ''],
        ['h2', 'Money'], ['p', 'Start-up costs · monthly costs · first 90 days of sales'], ['h2', 'Next steps'], ['p', ''], ...notes];
    case 'tela-show-notes':
      return [['h1', t], ['p', 'Guest · date · length'], ['h2', 'Run of show'], ['p', 'Cold open · intro · segment 1 · segment 2 · close'], ['h2', 'Questions'], ['p', '1. '], ['h2', 'Show notes + links'], ['p', ''], ...notes];
    case 'tela-flyer':
      return [['h1', t], ['p', 'Date · time · place'], ['h2', 'The one line'], ['p', ''], ['p', 'Details, contact, QR'], ...notes];
    case 'tela-deck':
      return [['h1', t], ['h2', 'Slide 1 — The hook'], ['p', ''], ['h2', 'Slide 2 — The problem'], ['p', ''], ['h2', 'Slide 3 — The answer'], ['p', ''], ['h2', 'Slide 4 — The ask'], ['p', ''], ...notes];
    default:
      return [['h1', t], ['p', ''], ...notes];
  }
}

/** A screenplay is one Lorea script (scripts/{id}) with a Tela page bound to it — both edit the same lines. */
async function makeScreenplay(l: WorkLaunch): Promise<PlanLink> {
  const [{ starterScript }, { createScript }, { openLoreaScriptInTela, scriptTelaDocId }] = await Promise.all([
    import('../../services/script/screenplay'), import('../../services/script/scriptStore'), import('../../services/telaDomainAdapters'),
  ]);
  const uid = await uidNow();
  if (uid === 'local') throw new Error('Sign in to start a screenplay.');
  const script = await createScript(starterScript({ title: l.seed.workTitle, ownerId: uid, characters: l.seed.characters, notes: l.seed.notes }));
  await openLoreaScriptInTela(script, uid);
  const docId = scriptTelaDocId(script.id);
  return link('tela', l.kind, docId, 'Script', { params: { docId, scriptId: script.id } });
}

async function makeTela(l: WorkLaunch): Promise<PlanLink> {
  if (l.kind === 'tela-screenplay') return makeScreenplay(l);
  const [{ makeBlock }, { storyFromBlocks }, { saveTelaDoc, newTelaId }, { PRESETS }] = await Promise.all([
    import('../tela/TelaWriter'), import('../../services/text/document/blocks'), import('../../services/telaStore'), import('../tela/telaOps'),
  ]);
  const rows = telaBody(l.kind, l.seed);
  const blocks: TelaBlock[] = rows.map(r => (Array.isArray(r) ? makeBlock(r[0], esc(r[1])) : r));
  const wid = `dev_${Math.random().toString(36).slice(2, 10)}`;
  const writer: TelaWriterDevice = { id: wid, type: 'WRITER', blocks, story: storyFromBlocks(blocks) };
  const p = PRESETS.LETTER;
  const now = Date.now();
  const doc: TelaDoc = {
    id: newTelaId(), ownerId: await uidNow(), title: l.title,
    frames: [{ id: `frame_${Math.random().toString(36).slice(2, 10)}`, kind: 'PAPER', preset: 'LETTER', x: 0, y: 0, w: p.w, h: p.h, deviceIds: [wid], label: 'Page 1' }],
    devices: { [wid]: writer }, bindings: [], createdAt: now, updatedAt: now,
  };
  const r = await saveTelaDoc(doc);
  if (!r.ok) throw new Error(`${CANVAS_BRAND} could not save on this device.`);
  const label = l.kind === 'tela-characters' ? 'Characters' : l.kind === 'tela-manuscript' ? 'Manuscript' : `${CANVAS_BRAND} document`;
  return link('tela', l.kind, doc.id, label, { params: { docId: doc.id } });
}

// ── Fabula ────────────────────────────────────────────────────────────────────────────────────────
async function makeFabula(l: WorkLaunch, ctx: Ctx): Promise<PlanLink> {
  const [{ get: idbGet, set: idbSet }, { studioKey }] = await Promise.all([import('idb-keyval'), import('../../services/fabula/fabulaSync')]);
  const id = Math.random().toString(36).slice(2, 10);
  const u = () => Math.random().toString(36).slice(2, 10);
  const now = Date.now();
  const cast = (l.seed.characters ?? []).map(name => ({ id: u(), name, description: '' }));
  const scene = (title: string) => ({ id: u(), title, slugline: '', mode: 'dialogue', script: '', tone: '', environment: '', styleNotes: '', bible: null, shots: [], timeline: { clips: [] } });
  const prod = {
    id, title: l.title, type: 'film', description: l.seed.notes ?? '', themes: '', world: '', cast, mediaPool: [],
    defaults: { style: '', aspect: '2.39:1', service: 'kling', stillTarget: 'mj_magnific' },
    acts: [1, 2, 3].map(n => ({ id: u(), number: n, title: 'ACT ' + ['I', 'II', 'III'][n - 1], scenes: n === 1 ? [scene('Opening')] : [] })),
    worldCats: {}, design: {}, planProjectId: ctx.planProjectId, createdAt: now, updatedAt: now,
  };
  await idbSet(studioKey('studio:prod:' + id), prod);
  const idx = (await idbGet(studioKey('studio:index'))) as { list?: any[] } | undefined;
  await idbSet(studioKey('studio:index'), { list: [{ id, title: prod.title, type: prod.type, updated: now, sceneCount: 1 }, ...((idx?.list || []).filter((x: any) => x.id !== id))] });
  // cloud copy so the project follows the person to other devices (signed out → device only)
  void import('../../services/fabulaProjects.js').then((m: any) => m.saveProjectCloud?.(prod)).catch(() => {});
  return link('fabula', 'fabula-project', id, 'Fabula project', { params: { prodId: id } });
}

// ── Chora ─────────────────────────────────────────────────────────────────────────────────────────
async function makeChora(l: WorkLaunch): Promise<PlanLink> {
  const m = await import('../../services/melosService');
  const uid = await uidNow();
  if (uid === 'local') throw new Error('Sign in to start a Chora production.');
  const s = l.seed;
  const facts = { ...(s.tempo ? { tempo: s.tempo } : {}), ...(s.key ? { keySig: s.key } : {}), timeSig: s.timeSignature ?? '4/4' };
  if (l.kind === 'chora-album') {
    const songs = s.songs?.length ? s.songs : ['Song idea 1'];
    const prod = await m.createProduction(uid, { title: s.workTitle, intent: s.notes?.slice(0, 600) || `Album started from Plajah Plan.`, targetTrackCount: songs.length } as any);
    let first: string | undefined;
    for (const [i, title] of songs.entries()) {
      const song = m.newSong(i, { title, ...facts, notes: i === 0 && s.notes ? s.notes : undefined, tags: ['plan', ...(s.genre ? [s.genre] : [])] } as any);
      first ??= song.id;
      await m.putSong(prod.id, song);
    }
    return link('chora', 'chora-album', prod.id, `Album · ${songs.length} songs`, { params: { productionId: prod.id, ...(first ? { songId: first } : {}), room: 'tracklist' } });
  }
  const prod = await m.createProduction(uid, { title: s.workTitle, intent: s.notes?.slice(0, 600) || 'Song started from Plajah Plan.', targetTrackCount: 1 } as any);
  const song = m.newSong(0, {
    title: s.workTitle, ...facts, notes: s.notes, tags: ['plan', ...(s.genre ? [s.genre] : [])],
    lyrics: s.lyrics ? m.parseLyrics(s.lyrics) : m.parseLyrics('[Verse 1]\n\n[Chorus]\n\n[Verse 2]\n\n[Bridge]\n'),
  } as any);
  await m.putSong(prod.id, song);
  return link('chora', 'chora-song', song.id, 'Song · staff pad', { params: { productionId: prod.id, songId: song.id, room: 'pad', padMode: 'split' } });
}

// ── Build / Academia / Business ───────────────────────────────────────────────────────────────────
async function makeBuild(l: WorkLaunch): Promise<PlanLink> {
  const { routeIdea } = await import('../../services/build/launch');
  const r = routeIdea(`${l.seed.workTitle} ${l.seed.notes ?? ''}`);
  return link('build', 'build-project', `b_${Date.now().toString(36)}`, 'Build room', { params: { room: r.room, prompt: `${l.seed.workTitle}${l.seed.notes ? ` — ${l.seed.notes}` : ''}`.slice(0, 1800), ...(r.template ? { template: r.template } : {}), ...(r.starter ? { starter: r.starter } : {}) } });
}
const makeNav = (app: WorkApp, view: string, label: string) => async (l: WorkLaunch): Promise<PlanLink> =>
  link(app, l.kind, `${app}_${Date.now().toString(36)}`, label, { view, params: { title: l.seed.workTitle } });

const ADAPTERS: Record<WorkLaunch['kind'], (l: WorkLaunch, ctx: Ctx) => Promise<PlanLink | null>> = {
  'tela-screenplay': makeTela, 'tela-manuscript': makeTela, 'tela-characters': makeTela, 'tela-sermon': makeTela, 'tela-lesson': makeTela,
  'tela-business-plan': makeTela, 'tela-show-notes': makeTela, 'tela-flyer': makeTela, 'tela-deck': makeTela,
  'fabula-project': makeFabula,
  'chora-song': makeChora, 'chora-album': makeChora,
  'build-project': makeBuild,
  'academia-lesson': makeNav('academia', 'CREATOR_COURSES', 'Course Studio'),
  'business-workspace': makeNav('business', 'BUSINESS_DASHBOARD', 'Business dashboard'),
};

export async function runLaunch(l: WorkLaunch, ctx: Ctx): Promise<PlanLink | null> {
  const fn = ADAPTERS[l.kind];
  return fn ? fn(l, ctx) : null;
}

/** Open a linked piece of work in its own app. */
export async function openLink(l: PlanLink): Promise<void> {
  const p = l.params ?? {};
  switch (l.app) {
    case 'tela':
      window.dispatchEvent(new CustomEvent('plajah:openTela', { detail: { docId: p.docId ?? l.id, returnTo: { label: 'Plan' } } }));
      return;
    case 'fabula': {
      const [{ set: idbSet }, { studioKey }] = await Promise.all([import('idb-keyval'), import('../../services/fabula/fabulaSync')]);
      await idbSet(studioKey('studio:handoff'), { prodId: p.prodId ?? l.id });
      window.dispatchEvent(new Event('OPEN_FABULA'));
      return;
    }
    case 'chora': {
      const m = await import('../../services/melosService');
      m.launchChoraEnvironment({ productionId: p.productionId, ...(p.songId ? { songId: p.songId } : {}), room: (p.room as any) || 'pad', ...(p.padMode ? { padMode: p.padMode as any } : {}) });
      return;
    }
    case 'build': {
      const { PENDING_BUILD_KEY, OPEN_BUILD_EVENT } = await import('../../services/build/launch');
      const req = { room: p.room || 'cad', ...(p.prompt ? { prompt: p.prompt } : {}), ...(p.template ? { template: p.template } : {}), ...(p.starter ? { starter: p.starter } : {}) };
      try { sessionStorage.setItem(PENDING_BUILD_KEY, JSON.stringify(req)); } catch { /* private mode */ }
      window.dispatchEvent(new CustomEvent(OPEN_BUILD_EVENT, { detail: req }));
      return;
    }
    case 'newsstand':
      window.dispatchEvent(new CustomEvent('plajah:openPublicationStudio', { detail: { tier: p.tier, start: { publicationId: p.publicationId, issueId: p.issueId ?? l.id } } }));
      return;
    default:
      if (l.view) window.dispatchEvent(new CustomEvent('NAVIGATE', { detail: { target: l.view, params: p } }));
  }
}

// tests/actionCouncilAndStoryCraft.test.ts
//
// Verifies:
//   1. The 5-seat Stunt Coordinator & Action Designer Council + Aria registration
//   2. Story Intelligence handshake (fleshing out scope into character/story layers)
//   3. Fabula Edit prompt compilation across model dialects + storyboards + SLATE shots
//   4. Interactive Set-Piece programming -> Game Studio undoable Ops + live RulePlayer execution
//   5. Story Intelligence running live on Games (co-crafting, discovery, bare GameProject seeding,
//      cross-medium bridging, and first-class 'game' source filing into Worlds)
//   6. Express routes: /api/action-council, /api/gamestudio (discover/develop/cross-medium),
//      and /api/story-intel (game source + /craft)

import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';

import {
  ACTION_COUNCIL_LIST,
  ACTION_COUNCIL_SEATS,
  actionCouncilDeliberateTask,
  actionStoryFleshOutTask,
  buildDeterministicActionSequence,
  buildDeterministicFleshOut,
  buildSetPieceOps,
  compileActionStoryboards,
  compileFabulaActionPrompts,
  compileFabulaShotsFromBlueprint,
  compileInteractiveSetPiece,
  normalizeActionSequence,
  normalizeActionStoryFleshOut,
  type ActionSceneScope,
} from '../services/actionCouncil';
import { ARIA_ACTION_STUNT_COUNCIL, resolveAriaCreativeRole } from '../services/aria/ariaCreativeRoles';
import { connectorById } from '../services/fabula/genAgent';
import { directScene, discoverStoryTask, normalizeFabulaDiscovery } from '../services/fabula/story';
import { applyOp, History } from '../services/gamestudio/ops';
import { newProjectFor } from '../services/gamestudio/runtime';
import { validateProject } from '../services/gamestudio/validate';
import { ruleSentence } from '../services/gamestudio/rules';
import { RulePlayer, type RuleHost } from '../services/gamestudio/rulePlayer';
import { buildFromStory, builtLevelId, storyNames } from '../services/gamestudio/story/build';
import { RAVENCREST_STORY } from '../services/gamestudio/story/samples/ravencrest';
import { validateGameStory } from '../services/gamestudio/story/schema';
import {
  actionScopeFromFabulaScene,
  actionScopeFromGameLevel,
  craftContextFromGameStory,
  deterministicBeatDevelopment,
  deterministicCrossMediumAdaptation,
  deterministicStoryDiscovery,
  discoverStoryFromGameProject,
} from '../services/storyIntel/storyCraft';
import { gameFindings } from '../services/storyIntel/sources';
import { createActionCouncilRouter } from '../routes/actionCouncil';
import { createGameStoryRouter } from '../routes/gameStory';
import { createStoryIntelRouter, type StoryIntelStore } from '../routes/storyIntelSources';

const SAMPLE_SCOPE: ActionSceneScope = {
  medium: 'hybrid',
  title: 'Bell Tower Reversal',
  location: 'Ashmoor Clockwork Bell Tower',
  timeOfDay: 'Stormy Dusk',
  premise: 'Jack and Elise must reach the bell chain while the Bellwright collapses the timber scaffolding.',
  actionStyle: 'boss_encounter',
  participants: [
    {
      id: 'jack',
      name: 'Jack Thorne',
      role: 'protagonist',
      want: 'break the Hexstone loop',
      need: 'trust Elise instead of rushing ahead alone',
      fear: 'losing another partner in the dark',
      fightingStyle: 'economical blade parries and close-range pivots',
      visualLock: 'Jack Thorne, scarred jaw, dark deputy trench coat, silver-edged blade',
    },
    {
      id: 'bellwright',
      name: 'The Bellwright',
      role: 'boss',
      want: 'keep the town frozen in its loop',
      fear: 'the chime ending his duty',
      fightingStyle: 'sweeping bronze hammer arcs that shake the floorboards',
      visualLock: 'Towering clockwork warden fused with tarnished bronze bells',
    },
  ],
  environmentHazards: ['rotting bell-loft beams', 'swinging bronze counterweight'],
  keyProps: ['Ashmoor Bell Chain', 'The Lantern of Brennan'],
  emotionalStake: 'Jack must choose between forcing the solo killing blow or bracing Elise to ring the bell.',
  targetDurationSec: 32,
  interactive: true,
  levelId: 'ashmoor',
  sceneId: 'sc_tower',
  storyContext: {
    projectTitle: 'Ravencrest',
    themes: ['Trust over lone-wolf survival', 'Breaking cycles of grief'],
    lightingPlan: 'storm lightning from screen-right, warm lantern key from screen-left',
    environmentLock: 'creaking timber clockwork belfry soaked in rain',
  },
};

test('Stunt & Action Design Council has 5 distinct seats and Aria recognizes the role', () => {
  assert.equal(ACTION_COUNCIL_LIST.length, 5);
  assert.equal(ARIA_ACTION_STUNT_COUNCIL.length, 5);
  for (const s of ACTION_COUNCIL_LIST) {
    assert.ok(s.conviction.length > 30, s.id);
    assert.ok(Object.keys(s.tensions).length >= 2, `${s.id} should hold real creative tensions`);
  }
  assert.equal(resolveAriaCreativeRole('stunt choreography fight scene').id, 'ACTION_STUNT_DIRECTOR');
  assert.equal(resolveAriaCreativeRole('interactive set-piece', 'action').id, 'ACTION_STUNT_DIRECTOR');
});

test('Story Intelligence handshake fleshes out scope with character turns, tells, payoffs and cross-medium echoes', () => {
  const task = actionStoryFleshOutTask(SAMPLE_SCOPE);
  assert.match(task.system, /argument conducted with bodies/);
  assert.match(task.user, /Ashmoor Clockwork Bell Tower/);

  const fo = buildDeterministicFleshOut(SAMPLE_SCOPE);
  assert.match(fo.dramaticQuestion, /Jack Thorne/);
  assert.equal(fo.characterArcs.length, 2);
  assert.ok(fo.characterArcs[0].fightingTell.includes('economical blade parries'));
  assert.ok(fo.environmentalPayoffs.length >= 2);
  assert.ok(fo.crossMediumEchoes.fabula && fo.crossMediumEchoes.game && fo.crossMediumEchoes.comic && fo.crossMediumEchoes.worldLore);

  const normalized = normalizeActionStoryFleshOut({ dramaticQuestion: 'Will Jack finally trust Elise?', characterArcs: [{ name: 'Jack Thorne', midFightTurn: 'Drops his blade to catch the bell rope.' }] }, SAMPLE_SCOPE);
  assert.equal(normalized.dramaticQuestion, 'Will Jack finally trust Elise?');
  assert.equal(normalized.source, 'ai');
});

test('Action Council choreographs 5 story-serving beats, storyboards, and model-dialect Fabula prompts', () => {
  const fo = buildDeterministicFleshOut(SAMPLE_SCOPE);
  const delibTask = actionCouncilDeliberateTask(SAMPLE_SCOPE, fo);
  assert.match(delibTask.system, /STUNT_COORDINATOR/);
  assert.match(delibTask.system, /fail-forward/i);

  const bp = buildDeterministicActionSequence(SAMPLE_SCOPE, fo, 1000);
  assert.equal(bp.beats.length, 5);
  assert.deepEqual(bp.beats.map(b => b.phase), ['setup', 'escalation', 'reversal', 'climax', 'aftermath']);
  assert.equal(bp.deliberation.contributions.length, 5);
  assert.ok(ACTION_COUNCIL_SEATS[bp.deliberation.lead]);
  assert.equal(bp.storyboards.length, 5);
  assert.ok(bp.interactiveProgram, 'hybrid/interactive scope compiles an interactive set piece');

  // Every beat compiles cleanly across Fabula video & still generator dialects
  const climax = bp.beats[3];
  for (const id of ['kling', 'veo', 'runway', 'flux', 'midjourney', 'local_wan']) {
    const conn = connectorById(id)!;
    const out = compileFabulaActionPrompts(climax, bp, conn, conn.kind === 'video' ? 'video' : 'still');
    assert.ok(out.prompt.length > 40, id);
    assert.match(out.prompt, /Bell Tower|Ashmoor|Jack Thorne/i, id);
  }
  const boardPanel = compileActionStoryboards(bp)[2];
  const boardPrompt = compileFabulaActionPrompts(bp.beats[2], bp, connectorById('flux')!, 'board');
  assert.match(boardPrompt.prompt, /action storyboard panel/i);
  assert.ok(boardPanel.boardSpec.refs.some(r => r.name === 'Jack Thorne'));

  // Compiles cleanly into Fabula SLATE shots + StagingOverrides + script block
  let i = 0;
  const fabula = compileFabulaShotsFromBlueprint(bp, () => `shot_${++i}`);
  assert.equal(fabula.shots.length, 5);
  assert.equal(Object.keys(fabula.staging.shots || {}).length, 5);
  assert.match(fabula.scriptBlock, /ACTION SEQUENCE: BELL TOWER REVERSAL/);

  // Normalize AI reply cleanly
  const aiBp = normalizeActionSequence({ deliberation: { lead: 'NARRATIVE_DRAMATURG' }, beats: [{ slug: 'B1', phase: 'setup', title: 'Rain on the Beams', choreography: 'Jack steps onto the wet rafter.' }] }, SAMPLE_SCOPE, fo, 2000);
  assert.equal(aiBp.deliberation.lead, 'NARRATIVE_DRAMATURG');
  assert.equal(aiBp.beats[0].title, 'Rain on the Beams');
  assert.equal(aiBp.source, 'ai');
});

test('Interactive set piece programs into a Game Project as one undoable Op and executes in RulePlayer', () => {
  const baseProj = newProjectFor('rift-realm', 'Ravencrest Test', 1000);
  const h = new History(applyOp(baseProj, buildFromStory(RAVENCREST_STORY, baseProj).op!).project);
  const targetLvlId = builtLevelId('ashmoor');
  const beforeZones = h.project.levels.find(l => l.id === targetLvlId)!.zones.length;
  const beforeRules = h.project.levels.find(l => l.id === targetLvlId)!.rules.length;

  const bp = buildDeterministicActionSequence(SAMPLE_SCOPE, undefined, 1000);
  const program = bp.interactiveProgram ?? compileInteractiveSetPiece(bp);
  assert.equal(program.stateMachine.length, 5);
  assert.ok(program.zones.length === 5);
  assert.ok(program.markers.length === 5);
  assert.ok(program.rules.length >= 5);
  assert.match(program.playkitScript, /failForward/);
  assert.match(program.playkitScript, /recordStoryContinuity/);

  const op = buildSetPieceOps(program, targetLvlId);
  h.apply(op);
  assert.ok(validateProject(h.project).ok, JSON.stringify(validateProject(h.project).errors));

  const lvl = h.project.levels.find(l => l.id === targetLvlId)!;
  assert.equal(lvl.zones.length, beforeZones + 5);
  assert.ok(lvl.rules.length >= beforeRules + 5);

  // Every set-piece rule reads cleanly as an English sentence
  const names = storyNames(RAVENCREST_STORY, h.project);
  const sentences = program.rules.map(r => ruleSentence(r, names));
  assert.ok(sentences.some(s => s.includes('start set piece "Bell Tower Reversal"')), sentences.join('\n'));
  assert.ok(sentences.some(s => s.includes('clashes with The Bellwright')), sentences.join('\n'));

  // Execute the compiled set piece live in RulePlayer!
  const events: string[] = [];
  const host: RuleHost = {
    showText: t => events.push(`text:${t.slice(0, 24)}`),
    spawnWave: () => {},
    spawnBoss: () => {},
    giveItem: () => {},
    setTimer: () => {},
    win: () => events.push('win'),
    lose: () => events.push('lose'),
    restartFromCheckpoint: () => {},
    startSetPiece: sp => events.push(`start:${sp}`),
    advanceSetPiece: b => events.push(`beat:${b}`),
    triggerHazard: hz => events.push(`hazard:${hz}`),
    setCameraCue: c => events.push(`cam:${c}`),
    slowMotion: s => events.push(`slowmo:${s}`),
    playActionBeat: b => events.push(`action:${b}`),
    recordStoryBeat: b => events.push(`story:${b.slice(0, 24)}`),
  };
  const player = new RulePlayer(program.rules, program.zones, host, names);
  player.start();
  assert.ok(events.includes('start:Bell Tower Reversal'));
  // Player enters escalation trigger zone -> triggers hazard & action beat
  const escCenter = program.zones[1].box!.center;
  player.tick(0.1, { player: escCenter });
  assert.ok(events.some(e => e.startsWith('beat:A2')));
  assert.ok(events.some(e => e.startsWith('hazard:')));
  // Player clashes with the Bellwright -> climax + chained aftermath beat!
  player.emit('parryClash', { who: 'bellwright' });
  assert.ok(events.includes('beat:A4'));
  assert.ok(events.some(e => e.startsWith('slowmo:')));
  assert.ok(player.storyBeats.length >= 2, 'climax & aftermath both record living story beats');

  // Single undo removes the entire set piece cleanly
  h.undo();
  assert.equal(h.project.levels.find(l => l.id === targetLvlId)!.zones.length, beforeZones);
  assert.equal(h.project.levels.find(l => l.id === targetLvlId)!.rules.length, beforeRules);
});

test('Story Intelligence runs live on Games: discovers story from bare GameProject, co-crafts beats, bridges mediums, and files into Worlds', () => {
  const bare = newProjectFor('rift-realm', 'Shattered Spire', 1000);
  assert.equal(bare.story, undefined);

  const seeded = discoverStoryFromGameProject(bare, 2000);
  const check = validateGameStory(seeded);
  assert.ok(check.ok, JSON.stringify(check.errors));
  assert.equal(seeded.chapters[0].levels.length, bare.levels.length);
  assert.ok((seeded.threads?.length || 0) >= 3);
  assert.ok((seeded.characterArcs?.length || 0) >= 2);

  // Co-craft a Ravencrest level and hand off straight into Action Council
  const ctx = craftContextFromGameStory(RAVENCREST_STORY, 'Deepen Jack and Elise’s dynamic');
  const disc = deterministicStoryDiscovery(ctx, 3000);
  assert.ok(disc.northStar.length > 20);
  assert.ok(disc.actionOpportunities.length >= 1);

  const ashLevel = RAVENCREST_STORY.chapters[0].levels[2];
  const dev = deterministicBeatDevelopment(ctx, { beatId: ashLevel.id, title: ashLevel.title, currentStory: ashLevel.story, beatKind: ashLevel.beat, place: 'Ashmoor Crossing', verb: ashLevel.verb });
  assert.ok(dev.layers.playerChoice?.prompt);
  assert.ok((dev.layers.environmentalTells?.length || 0) >= 2);

  const scopeFromGame = actionScopeFromGameLevel({ ...RAVENCREST_STORY, characterArcs: disc.characterArcs, threads: disc.threads }, ashLevel);
  assert.equal(scopeFromGame.medium, 'game');
  assert.equal(scopeFromGame.interactive, true);
  assert.ok(scopeFromGame.participants.some(p => p.name === 'Jack Thorne'));

  const cm = deterministicCrossMediumAdaptation(ctx, ashLevel.id, 4000);
  assert.equal(cm.notes.length, 4);
  assert.ok(cm.adaptations.game.setPieceHook && cm.adaptations.fabula.openingShotPrompt && cm.adaptations.comic.splashMoment && cm.adaptations.world.timelineEvent);

  // Game Story + Action Set Piece produce Story Intelligence findings for Plajah Worlds
  const bp = buildDeterministicActionSequence(scopeFromGame, undefined, 5000);
  const findings = gameFindings({ ...RAVENCREST_STORY, themes: ['Faith under dread'], actionSetPieces: [bp] }, { gameId: 'ravencrest' });
  assert.ok(findings.some(f => f.kind === 'character' && f.title === 'Jack Thorne'));
  assert.ok(findings.some(f => f.kind === 'lore' && f.title.startsWith('Set Piece:')));
  assert.ok(findings.some(f => f.kind === 'timeline' && f.title.startsWith('Act 1:')));
  assert.ok(findings.some(f => f.kind === 'relation'));
});

test('Fabula Story Intelligence discovery + scene-to-action scope handshake work end-to-end', () => {
  const prod = {
    title: 'Low Tide',
    description: 'A smuggler confronts her father in a flooding boathouse.',
    cast: [{ id: 'c1', name: 'MAYA', looks: 'cropped hair, grey coat' }, { id: 'c2', name: 'ELI', looks: 'white beard, canvas jacket' }],
    acts: [{
      id: 'a1', title: 'ACT I', scenes: [{
        id: 'sc1', slugline: 'INT. BOATHOUSE - NIGHT', script: 'MAYA grabs the ledger as storm water surges under the dock.',
        bible: { intent: 'Maya takes back the ledger', subtext_read: 'She wants him to fight for her', characters: [{ id: 'c1', name: 'MAYA', visual_lock: 'Maya lock', arc_in_scene: 'guarded -> furious' }, { id: 'c2', name: 'ELI', visual_lock: 'Eli lock', arc_in_scene: 'defiant -> broken' }], environment_lock: 'tin boathouse', lighting_plan: 'bare bulb camera-left' },
        shots: [{ id: 's1', slug: '1A', type: 'WIDE', subject: 'MAYA enters', character: '', lines: '' }],
      }],
    }],
  };
  const dTask = discoverStoryTask(prod);
  assert.match(dTask.system, /DISCOVER and CRAFT/);
  const normD = normalizeFabulaDiscovery({ northStar: 'A daughter fighting for her father’s honesty.', threads: [{ kind: 'action_payoff', title: 'Rising Tide Scuffle', prompt: 'Turn the ledger grab into a desperate struggle as the floor floods.', payoff: 'Forces Eli to save her over the boat.', sceneId: 'sc1' }], nextQuestions: ['What is hidden on page 12?'] });
  assert.equal(normD.threads.length, 1);

  const dir = directScene(prod.acts[0].scenes[0], { MAYA: { want: 'the ledger', fear: 'losing him' } });
  const scope = actionScopeFromFabulaScene(prod, prod.acts[0].scenes[0], { MAYA: { want: 'the ledger', fear: 'losing him' } }, dir.ledger);
  assert.equal(scope.medium, 'fabula');
  assert.equal(scope.participants[0].want, 'the ledger');
  assert.ok(scope.storyContext?.continuityNotes?.some(n => /camera-left/.test(n)));
});

// ── Express API Route Integration Tests ──────────────────────────────────────

function memStore(seed: Record<string, any>): StoryIntelStore & { docs: Map<string, any> } {
  const docs = new Map<string, any>(Object.entries(seed));
  return {
    docs,
    async get(p) { return docs.has(p) ? structuredClone(docs.get(p)) : null; },
    async set(p, d) { docs.set(p, structuredClone(d)); return true; },
    async patch(p, d) { docs.set(p, { ...(docs.get(p) || {}), ...structuredClone(d) }); return true; },
    async query(c, f) { return [...docs.entries()].filter(([k, v]) => k.startsWith(`${c}/`) && k.split('/').length === 2 && f.every(x => v[x.field] === x.value)).map(([k, v]) => ({ id: k.split('/')[1], data: v })); },
    async list(c, max) {
      const depth = c.split('/').length + 1;
      return [...docs.entries()].filter(([k]) => k.startsWith(`${c}/`) && k.split('/').length === depth).slice(0, max).map(([k, v]) => ({ id: k.split('/').pop()!, data: v }));
    },
    async storageJson() { return null; },
  };
}

test('HTTP routes: /api/action-council, /api/gamestudio craft endpoints, and /api/story-intel game + craft endpoints', async () => {
  const store = memStore({
    'gameStoryIntel/ravencrest': { ownerId: 'u1', status: 'READY', title: RAVENCREST_STORY.title, story: RAVENCREST_STORY, updatedAt: 50 },
    'worlds/w1': { creatorId: 'u1', name: 'Ravencrest World', assetIds: [] },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/action-council', createActionCouncilRouter({ callerUid: async (req) => req.headers.authorization ? 'u1' : null }));
  app.use('/api/gamestudio', createGameStoryRouter({ callerUid: async () => 'u1' }));
  app.use('/api/story-intel', createStoryIntelRouter({ store, callerUid: async () => 'u1', now: () => 500 }));

  const srv = app.listen(0);
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const post = (p: string, b: unknown, auth = true) =>
    fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ok' } : {}) }, body: JSON.stringify(b) });

  try {
    // Action Council routes
    const seatsRes = await fetch(`${base}/api/action-council/seats`).then(r => r.json() as any);
    assert.equal(seatsRes.seats.length, 5);
    assert.equal((await post('/api/action-council/choreograph', { scope: SAMPLE_SCOPE }, false)).status, 401);

    const foRes = await post('/api/action-council/flesh-out', { scope: SAMPLE_SCOPE, offline: true }).then(r => r.json() as any);
    assert.ok(foRes.fleshOut.dramaticQuestion);

    const chRes = await post('/api/action-council/choreograph', { scope: SAMPLE_SCOPE, offline: true }).then(r => r.json() as any);
    assert.equal(chRes.blueprint.beats.length, 5);
    assert.equal(chRes.blueprint.storyboards.length, 5);
    assert.ok(chRes.blueprint.interactiveProgram.rules.length >= 5);

    // Game Studio Story Intelligence Co-Craft routes
    const bareProj = newProjectFor('rift-realm', 'Sky Citadel', 1000);
    const discProj = await post('/api/gamestudio/discover', { project: bareProj, offline: true }).then(r => r.json() as any);
    assert.ok(discProj.seededStory);
    assert.ok(discProj.discovery.threads.length >= 3);

    const devRes = await post('/api/gamestudio/develop', { story: RAVENCREST_STORY, levelId: 'ashmoor', offline: true }).then(r => r.json() as any);
    assert.equal(devRes.development.beatId, 'ashmoor');
    assert.ok(devRes.development.actionScopeSeed);

    const cmRes = await post('/api/gamestudio/cross-medium', { story: RAVENCREST_STORY, focusLevelId: 'ashmoor', offline: true }).then(r => r.json() as any);
    assert.equal(cmRes.adaptation.notes.length, 4);

    // Cross-medium Story Intelligence sources now include 'game' + filing into World + /craft endpoint
    const srcRes = await fetch(`${base}/api/story-intel/sources`).then(r => r.json() as any);
    const gameSrc = srcRes.sources.find((s: any) => s.kind === 'game' && s.id === 'ravencrest');
    assert.ok(gameSrc, 'game source appears in /api/story-intel/sources');
    const jackKey = gameSrc.findings.find((f: any) => f.title === 'Jack Thorne').key;
    const fileRes = await post('/api/story-intel/game/ravencrest/file', { worldId: 'w1', items: [{ key: jackKey }] }).then(r => r.json() as any);
    assert.equal(fileRes.results[0].ok, true);

    const craftRes = await post('/api/story-intel/craft', { mode: 'discover', context: { medium: 'hybrid', title: 'Ashmoor', premise: 'A town locked in a ten-second bell loop.', characters: [{ name: 'Jack' }], places: [{ name: 'Bell Tower' }], beats: [] }, offline: true }).then(r => r.json() as any);
    assert.ok(craftRes.discovery.threads.length >= 3);
  } finally {
    srv.close();
  }
});

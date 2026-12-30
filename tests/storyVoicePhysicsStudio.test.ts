import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildBodyMap } from '../playkit/avatar/wardrobe/bodyMap';
import { AvatarDresser } from '../playkit/avatar/wardrobe/dress';
import { SOFT_REGIONS, SoftBody } from '../playkit/avatar/softBody';
import { ContractPoser } from '../playkit/avatar/avatarPoser';
import {
  buildHolisticSystemPrompt,
  createDefaultHolisticCharacter,
  validateHolisticCharacter,
} from '../playkit/character/holisticRig';
import {
  NPC_ARCHETYPE_PRESETS,
  addCharacterNotebookEntry,
  applyNpcArchetypePreset,
  buildCharacterWorldSyncPayload,
  deriveRigDirectivesFromStory,
  evaluateNpcBaseInteraction,
  type NpcInteractionEvent,
} from '../playkit/character/characterStoryStudio';
import { GameCharacterDirector } from '../playkit/character/gameCharacterDirector';
import {
  CharacterVoiceStudio,
  VOICE_MODEL_CASTING_PRESETS,
  analyzeRecordedPcmToTake,
  evaluateTakeFrameAtTime,
} from '../services/characterRigger/voiceStudio';
import { RealtimeAudioActingEngine } from '../playkit/character/realtimeAudioActing';
import { MetaHumanActingDirector } from '../playkit/character/actingDirector';
import { PLAYER_TABS, CREATOR_TABS } from '../components/avatar/designer/context';

test('Story tab is exposed cleanly to both Simple (player) and Pro Forge (creator) modes', () => {
  assert.ok(PLAYER_TABS.includes('story'), 'Story tab available in Simple mode');
  assert.ok(CREATOR_TABS.includes('story'), 'Story tab available in Pro Forge mode');
  assert.ok(PLAYER_TABS.includes('voice'), 'Voice tab available in Simple mode');
});

test('SoftBody chestL/chestR calibrate to true h=0.635 breast geometry, cushion smoothly on impact, and couple living breath', async () => {
  const bodyPath = path.resolve(process.cwd(), 'public/games/apex/avatar/body.glb');
  const buf = fs.readFileSync(bodyPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const root = gltf.scene as THREE.Object3D;
  const dresser = new AvatarDresser(root);
  const map = buildBodyMap(dresser.body);

  // Check chestL mask peaks in true bust height band (0.58..0.68), NOT collarbone (0.71+)
  const chestL = SOFT_REGIONS.find((r) => r.name === 'chestL')!;
  let wSum = 0;
  let hWeighted = 0;
  for (let i = 0; i < map.count; i++) {
    const w = chestL.mask(map, i);
    if (w > 0.05) {
      wSum += w;
      hWeighted += map.torsoH[i] * w;
    }
  }
  assert.ok(wSum > 5, 'chestL mask selects bust vertices');
  const meanH = hWeighted / wSum;
  assert.ok(meanH >= 0.60 && meanH <= 0.67, `chestL soft-body centroid aligns to true bust height (meanH=${meanH.toFixed(3)})`);

  // Step SoftBody with strong foot-strike + breath coupling and verify finite bounded displacement
  const soft = new SoftBody(map, [{ mesh: dresser.body, src: null }], { sex: 0.04, age: 28, mass: 0.45, muscle: 0.45 });
  soft.update(1 / 60, 0.5);
  soft.footStrike('left', 2.2);
  for (let step = 0; step < 12; step++) soft.update(1 / 60, 0.5);
  const dict = dresser.body.morphTargetDictionary!;
  const inf = dresser.body.morphTargetInfluences!;
  const chestY = inf[dict.soft_chestL_y];
  const bellyZRest = inf[dict.soft_belly_z];
  assert.ok(Number.isFinite(chestY) && Math.abs(chestY) > 0.0005 && Math.abs(chestY) <= 0.03, `chestL oscillates smoothly (${(chestY * 1000).toFixed(2)} mm)`);

  // Verify diaphragmatic breath phase visibly expands belly/chest equilibrium cleanly
  soft.update(1 / 60, 1.0);
  const bellyZInhale = inf[dict.soft_belly_z];
  soft.update(1 / 60, 0.0);
  const bellyZExhale = inf[dict.soft_belly_z];
  assert.ok(Math.abs(bellyZInhale - bellyZExhale) > 0.002, `Breath phase couples subtly into belly flesh (${((bellyZInhale - bellyZExhale) * 1000).toFixed(2)} mm)`);
  assert.ok(Number.isFinite(bellyZRest));
});

test('ContractPoser supports personality-driven idle poise/openness, sex & gaitStyle walk calibration, and asymmetric speech gestures', async () => {
  const bodyPath = path.resolve(process.cwd(), 'public/games/apex/avatar/body.glb');
  const buf = fs.readFileSync(bodyPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const root = gltf.scene as THREE.Object3D;
  const poser = new ContractPoser(root);

  // Poised open idle vs guarded closed idle must measurably separate chest pitch
  poser.idle(1.2, { poise: 0.9, openness: 0.8 });
  const chestPoised = poser.bones.get('chest')!.quaternion.clone();
  poser.idle(1.2, { poise: -0.7, openness: -0.7 });
  const chestGuarded = poser.bones.get('chest')!.quaternion.clone();
  assert.ok(chestPoised.angleTo(chestGuarded) > 0.03, 'Poised vs guarded story idle changes upper-body posture');

  // Confident stride vs guarded cautious walk must produce distinct shoulder/arm motion
  poser.walk({ phase: 1.6, amp: 0.85, run: false, air: 0, speed: 1.4, t: 1.0, sex: 0.04, gaitStyle: 'confident_stride' });
  const armConfident = poser.bones.get('leftUpperArm')!.quaternion.clone();
  poser.walk({ phase: 1.6, amp: 0.85, run: false, air: 0, speed: 1.4, t: 1.0, sex: 0.95, gaitStyle: 'guarded_cautious' });
  const armGuarded = poser.bones.get('leftUpperArm')!.quaternion.clone();
  assert.ok(armConfident.angleTo(armGuarded) > 0.05, 'Gait style + sex calibration measurably shapes walk kinematics');

  // Speech gestures with both hands are naturally asymmetric (dominant right leads support left)
  poser.idle(2.0);
  poser.speechGesture({ t: 2.0, level: 0.65, talk: 1.0, side: 'both', intensity: 1.0 });
  const lHand = poser.pos('leftHand');
  const rHand = poser.pos('rightHand');
  assert.ok(Number.isFinite(lHand.y) && Number.isFinite(rHand.y), 'Speech gesture hands finite');
  assert.ok(Math.abs(lHand.y - rHand.y) > 0.008, `Conversational hands gesture asymmetrically (L=${lHand.y.toFixed(3)}, R=${rHand.y.toFixed(3)})`);
});

test('Story Studio compiles lore-to-rig directives, persists Writer Notebook into system prompt & World Hub payload, and powers all 8 NPC archetypes', () => {
  assert.equal(NPC_ARCHETYPE_PRESETS.length, 8);
  for (const preset of NPC_ARCHETYPE_PRESETS) {
    const doc = createDefaultHolisticCharacter(`npc-${preset.id}`, preset.label);
    const applied = applyNpcArchetypePreset(doc, preset.id);
    assert.ok(applied, `Applied ${preset.id}`);
    assert.equal(validateHolisticCharacter(doc).length, 0, `${preset.id} validates cleanly`);
    const dir = deriveRigDirectivesFromStory(doc);
    assert.ok(dir.suggestedLines.length === 4, `${preset.id} yields 4 tailored audition script lines`);
    assert.ok(dir.voiceHint.designPrompt.length > 10, `${preset.id} infers voice casting direction`);
  }

  // Verify distinct acting/gait inference between Gate Sentinel vs Market Vendor
  const sentinel = createDefaultHolisticCharacter('npc-guard', 'Marcus');
  applyNpcArchetypePreset(sentinel, 'village-guard');
  const vendor = createDefaultHolisticCharacter('npc-vendor', 'Nadia');
  applyNpcArchetypePreset(vendor, 'street-vendor');

  const guardDir = deriveRigDirectivesFromStory(sentinel);
  const vendorDir = deriveRigDirectivesFromStory(vendor);
  assert.equal(guardDir.gaitStyle, 'confident_stride');
  assert.equal(vendorDir.gaitStyle, 'casual_relaxed');
  assert.notEqual(guardDir.restingEmotion, vendorDir.restingEmotion, 'Distinct lore/attitudes infer distinct resting emotions');
  assert.ok(vendorDir.idleOpenness > guardDir.idleOpenness + 0.3, 'Friendly vendor has noticeably more open idle posture than guarded sentinel');

  // Verify Writer Notebook embeds into compiled AI system prompt & World Hub export
  addCharacterNotebookEntry(vendor, {
    kind: 'acting_note',
    title: 'Harbor Whistle',
    body: 'Taps the counter twice before sharing a secret harbor shortcut.',
    pinned: true,
    tags: ['mannerism', 'harbor'],
  });
  const prompt = buildHolisticSystemPrompt(vendor);
  assert.ok(prompt.includes('Harbor Whistle'), 'Pinned notebook entry flows into compiled character AI prompt');
  assert.ok(prompt.includes('Harbor Market Guild'), 'Faction flows into compiled system prompt');

  const sync = buildCharacterWorldSyncPayload(vendor);
  assert.equal(sync.character.name, 'Nadia');
  assert.ok(sync.lore.some((l) => l.title.includes('Harbor Whistle')), 'World Hub sync includes pinned writer notebook notes');
  assert.ok(sync.lore.some((l) => l.type === 'LOCATION'), 'World Hub sync includes character home zone location');
});

test('GameCharacterDirector triggers trait-driven NPC & background base interactions across all 6 events', () => {
  const vendorDoc = createDefaultHolisticCharacter('npc-nadia', 'Nadia');
  applyNpcArchetypePreset(vendorDoc, 'street-vendor');
  const rivalDoc = createDefaultHolisticCharacter('npc-kael', 'Kael');
  applyNpcArchetypePreset(rivalDoc, 'rival-racer');

  const dir = new GameCharacterDirector('in_game');
  dir.register({ id: 'nadia', role: 'npc', position: [1.5, 0, 2.0], enablePhysics: false, characterDoc: vendorDoc });
  dir.register({ id: 'kael', role: 'npc', position: [-1.5, 0, 2.0], enablePhysics: false, characterDoc: rivalDoc });

  const events: NpcInteractionEvent[] = [
    'player_approach',
    'player_greet',
    'player_bump',
    'combat_or_danger',
    'ask_lore',
    'idle_ambient',
  ];
  for (const ev of events) {
    const rV = dir.triggerNpcEvent('nadia', ev, 0);
    const rR = dir.triggerNpcEvent('kael', ev, 0);
    assert.ok(rV && rV.line.length > 5, `Vendor responds to ${ev}`);
    assert.ok(rR && rR.line.length > 5, `Rival responds to ${ev}`);
  }

  // On player_bump: gruff rival reacts with angry_intense + dominant_hold, while friendly vendor stays warm/forgiving
  const bumpVendor = evaluateNpcBaseInteraction(vendorDoc, 'player_bump', 0);
  const bumpRival = evaluateNpcBaseInteraction(rivalDoc, 'player_bump', 0);
  assert.equal(bumpRival.emotion, 'angry_intense');
  assert.equal(bumpRival.gaze, 'dominant_hold');
  assert.notEqual(bumpVendor.emotion, 'angry_intense');

  // Step director frame and verify live acting outputs are finite
  const summary = dir.stepAll(1 / 60, [0, 1.6, 4.0]);
  assert.equal(summary.totalCharacters, 2);
  assert.ok(dir.get('kael')!.lastActing, 'NPC acting frame computed after interaction trigger');
});

test('Voice Studio applies all 8 model casting presets and extracts 100 Hz FormantTrack lip-sync from recorded PCM audio', () => {
  assert.equal(VOICE_MODEL_CASTING_PRESETS.length, 8);
  const doc = createDefaultHolisticCharacter('hero-layla', 'Layla');
  const studio = new CharacterVoiceStudio(() => doc);
  for (const preset of VOICE_MODEL_CASTING_PRESETS) {
    const applied = studio.applyCastingPreset(preset.id);
    assert.ok(applied, `Applied casting preset ${preset.id}`);
    assert.equal(doc.voice.kokoroFallbackId, preset.kokoroFallbackId);
    assert.equal(doc.voice.ttsProvider, preset.ttsProvider);
  }

  // Synthesize a clean 1.2s mono PCM test clip: 0.45s silence -> 0.75s voiced vowel (820 Hz F1 + 2100 Hz F2)
  const sr = 24000;
  const totalSamples = Math.round(sr * 1.2);
  const pcm = new Float32Array(totalSamples);
  const onsetSample = Math.round(sr * 0.45);
  for (let i = onsetSample; i < totalSamples; i++) {
    const t = i / sr;
    const env = Math.sin(((i - onsetSample) / (totalSamples - onsetSample)) * Math.PI);
    pcm[i] = env * (0.55 * Math.sin(2 * Math.PI * 820 * t) + 0.30 * Math.sin(2 * Math.PI * 2100 * t));
  }

  const take = analyzeRecordedPcmToTake(pcm, sr, {
    cueId: 'cue-intro',
    label: 'Intro Mic Take',
    text: 'Ready on the starting grid.',
    emotion: 'confident',
    source: 'mic_record',
  });
  assert.ok(take.formantTrack, '100 Hz FormantTrack extracted from PCM');
  assert.ok(take.meta.durationSec >= 1.15 && take.meta.durationSec <= 1.25, `Duration measured accurately (${take.meta.durationSec}s)`);

  const engine = new RealtimeAudioActingEngine();
  const director = new MetaHumanActingDirector();
  let sawPreBreath = false;
  let peakJaw = 0;
  for (let step = 0; step < 65; step++) {
    const tSec = step * (1 / 60);
    const frame = evaluateTakeFrameAtTime(take, tSec, 1 / 60, engine, director);
    if (frame.triggeredPreBreath) sawPreBreath = true;
    if ((frame.arkit.jawOpen ?? 0) > peakJaw) peakJaw = frame.arkit.jawOpen ?? 0;
  }
  assert.ok(sawPreBreath, 'Silence-to-speech phrase onset triggers pre-phonation breath anticipation');
  assert.ok(peakJaw > 0.15, `Voiced F1 vowel drives jawOpen cleanly (peakJaw=${peakJaw.toFixed(3)})`);
});

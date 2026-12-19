// Quests for Chapter I in the city of Otsu-no-ura (docs/era-clash-3d-city-plan.md): the main way to the castle and
// the deeds the city needs on the way. Each quest is a list of steps; a step is a place to reach, a band to beat,
// or something to do where you stand (G, the grab key). The tracked quest's step shows on the HUD, as a marker in
// the world with its distance, and as a pin on the compass; the pause menu carries the log.
import * as THREE from 'three/webgpu';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { loadGLB } from './core/character';
import { castUrl, borrowIdle, roleUrl, ROLE } from './core/castRig';
import type { Naval } from './naval';

export interface QuestCtx {
  hero(): THREE.Vector3;
  camera: THREE.Camera;
  scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  /** Spawn a band of raiders around `at`; returns a function counting how many still stand. */
  band(at: THREE.Vector3, n: number, name: string, spread?: number): () => number;
  section(): number;
  waveClear(): boolean;
  /** No raider stands within r of a place (and the section's wave has all landed). */
  clearNear(at: THREE.Vector3, r: number): boolean;
  captives(): { saved: number; total: number };
  card(title: string, sub: string): void;
  sfx(name: string): void;
  heal(frac: number): void;
  /** The castle's main gate swings open (the seal is shown). */
  openGate(): void;
  douse(i: number): void;
  /** The lookout's signal fire goes out. */
  douseSignal(): void;
  /** A spoken scene: the game holds while the lines play (G / Enter / click advances); then `done`. */
  tell(lines: { who: string; line: string; voice?: string }[], done?: () => void): void;
  /** The end of Act I: the crew rides for the mountain. */
  actEnd(): void;
  /** Speak a line from narration.ts (narrator or Haru). */
  voice(id: string): void;
  /** The archangel's spring: the blessing and the Guiding Petals. */
  bless(): void;
  /** The raiders' forest camps (camps.ts): how many burnt, how many there are, the nearest still standing. */
  camps(): { burnt: number; total: number; standing: THREE.Vector3 | null; near(r: number): boolean };
  /** The opening at sea and the harbour (naval.ts): the ships, the landing, the moored ship, the fishermen. */
  naval(): Naval;
}

interface Step {
  text: (q: QuestState) => string;
  /** Where the marker points (null: nowhere). */
  at?: (q: QuestState) => THREE.Vector3 | null;
  /** Something to do here with G. */
  use?: { at: (q: QuestState) => THREE.Vector3 | null; r?: number; label: string; act: (q: QuestState) => void };
  enter?: (q: QuestState) => void;
  done: (q: QuestState) => boolean;
  /** Lines spoken as the step begins (narration.ts ids). */
  voice?: string[];
  /** What the narrator says when the player has been stuck on this step a while. */
  hint?: string;
}
interface QuestDef { id: string; title: string; main?: boolean; /** kept out of the log and the HUD until it opens */ secret?: boolean; /** becomes available */ opens?: (s: Quests) => boolean; steps: Step[]; reward?: (q: QuestState) => void }
export interface QuestState { def: QuestDef; i: number; state: 'hidden' | 'active' | 'done'; vars: Record<string, number>; count?: () => number }

const MAGISTRATE = 'Magistrate Kuroda', BROKER = 'Sōbei the broker', MOTHER = 'Oyone';   // (proposed names; so are Ishida the merchant and his wife on the river bridge)
// Act I's end and Act II (docs/era-clash-3d-act2-volcano.md) — all proposed names
const LORD = 'Lord Kageyama', ABBOT = 'Abbot Ennen', SOTA = 'Sōta', WITCH = 'Kurenai, the Ash Witch', DISCIPLE = 'Gōzan', TEMPLE_NAME = 'Hōrin-ji';
const DEEDS = ['captives', 'boats', 'fishers', 'strongbox', 'children', 'signal', 'camp'];

export class Quests {
  readonly list: QuestState[] = [];
  tracked = 0;
  private markers = new THREE.Group();
  private ringMat = new THREE.MeshBasicNodeMaterial({ color: 0xf2c46a, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide });
  private beamMat = new THREE.MeshBasicNodeMaterial({ color: 0xffd890, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  private el: { obj: HTMLElement; way: HTMLElement; compass: HTMLElement; hint: HTMLElement; log: HTMLElement };
  private t = 0;
  /** Deeds for the city (the magistrate's price for the seal). */
  get deeds() { return DEEDS.filter((id) => this.get(id)?.state === 'done').length; }
  get(id: string) { return this.list.find((q) => q.def.id === id); }
  /** A message shown when no quest action is in reach (e.g. the barred castle gate), and where to point meanwhile. */
  note: { text: string; at: THREE.Vector3 | null } | null = null;

  constructor(private c: QuestCtx, spots: {
    beach: THREE.Vector3; gate: THREE.Vector3; plaza: THREE.Vector3;
    boats: { boat: THREE.Vector3; pier: THREE.Vector3 }[];
    magistrate: { gate: THREE.Vector3; yard: THREE.Vector3; facing: number };
    broker: THREE.Vector3; strongbox: THREE.Vector3; otemon: THREE.Vector3; forecourt: THREE.Vector3;
    /** The residential hill (hillside.ts): the mother at the lane's foot, the hiding places, the temple, the lookout. */
    hill: { mother: THREE.Vector3; hides: THREE.Vector3[]; temple: THREE.Vector3; templeGate: THREE.Vector3; lookoutFoot: THREE.Vector3; brazier: THREE.Vector3 };
    /** The castle on its hill and Hōrin-ji (castleHill.ts). */
    castle: { castleGate: THREE.Vector3; keepDoor: THREE.Vector3; temple: THREE.Vector3; templeGate: THREE.Vector3; bellHouse: THREE.Vector3; abbot: THREE.Vector3; stable: THREE.Vector3 };
    /** The forest road (shrine.ts, river.ts): the ambush, the bridge, the scouts, the camp, the glade. */
    forest: { ambush: THREE.Vector3; bridge: THREE.Vector3; bridgeYaw: number; scouts: THREE.Vector3; camp: THREE.Vector3; campFire: THREE.Vector3; trail: THREE.Vector3; glade: THREE.Vector3; drink: THREE.Vector3 };
  }) {
    c.scene.add(this.markers);
    const $ = (id: string) => document.getElementById(id)!;
    this.el = { obj: $('qObj'), way: $('qWay'), compass: $('qCompass'), hint: $('qHint'), log: $('qLog') };
    const S = spots, K = spots.castle;
    const near = (p: THREE.Vector3, r: number) => c.hero().distanceTo(p) < r;
    const F = spots.forest;

    // ── The main road: out into the fog after the wakō ships, then the harbour, then to the castle ───────
    const N = () => c.naval();
    const QUAY = new THREE.Vector3(-24.5, 1.45, -72 - 400);
    this.add({ id: 'main', title: 'Smoke Over Otsu-no-ura', main: true, steps: [
      // at sea (docs/era-clash-3d-narration.md, proposed): three ships in the fog, boarded and burnt one by one
      { text: () => N().seaObjective().text, at: () => N().seaObjective().at, hint: 'n-hint-sea',
        done: () => N().burnt >= 3 || N().landed || c.section() >= 1 },
      { text: () => 'Row for the harbour through the thinning mist, and land at the quay', at: () => QUAY, done: () => N().landed || c.section() >= 1 },
      { text: () => 'Drive the raiders off the dock', at: () => QUAY, hint: 'n-hint-block',
        done: (q) => { if (!c.waveClear()) q.vars.seen = 1; return c.section() >= 1 || (q.vars.seen === 1 && c.waveClear()); } },
      { text: () => N().portSpawned && N().portCrew.some((m) => m.alive) ? `Cut down the ship's guard (${N().portCrew.filter((m) => !m.alive).length}/${N().portCrew.length}), then fire her` : 'Burn the wakō ship moored at the west pier: board her by the gangplank, set her alight at the mast',
        at: () => N().portAt(), done: () => N().portBurnt || c.section() >= 1 },
      // ── the forest road (docs/era-clash-3d-forest-road.md): an ambush, the bridge rescue, the scouts ──
      { text: (q) => `Raiders hold the forest road: cut through them (${4 - (q.count?.() ?? 4)}/4)`, at: () => F.ambush, voice: ['n-road', 'h-road'],
        enter: (q) => { q.count = c.band(F.ambush, 4, 'Wakō Rearguard', 4); }, done: (q) => (q.count?.() ?? 1) === 0 || c.section() >= 1 },
      { text: (q) => q.vars.seen ? `Save the merchant family on the river bridge (${5 - (q.count?.() ?? 5)}/5)` : 'Follow the road north to the river bridge', at: () => F.bridge,
        enter: (q) => { q.count = c.band(F.bridge, 5, 'Wakō Brigand', 3.5); },
        done: (q) => {
          if (!q.vars.seen && near(F.bridge, 38)) { q.vars.seen = 1; c.voice('n-bridge'); c.voice('h-bridge'); c.card('The River Bridge', 'A family held at blade-point'); }
          return (q.count?.() ?? 1) === 0 || c.section() >= 1;
        } },
      { text: () => 'Speak with the merchant family', at: () => F.bridge,
        use: { at: () => this.family ?? F.bridge, r: 3.4, label: 'Speak with the merchant', act: (q) => {
          c.tell([
            { who: 'Ishida the merchant', line: 'You came out of nowhere. Like the stories. My wife, my boy, we owe you our lives.' },
            { who: 'Haru', line: 'Keep to the road and go north to the wall. We will clear the way ahead of you.', voice: 'h-merchant' },
            { who: 'Ishida’s wife', line: 'Wait. My grandmother walked these woods as a pilgrim. Past the bridge, east of the road, old lanterns lead to a glade. A winged guardian keeps a spring there. She said it shows the lost their way.' },
          ], () => { q.vars.told = 1; this.vars.rumor = 1; c.voice('n-glade-rumor'); c.heal(0.3); });
        } }, done: (q) => q.vars.told === 1 || c.section() >= 1 },
      { text: (q) => q.count ? `Wakō scouts on the road ahead (${3 - (q.count?.() ?? 3)}/3)` : 'Push north through the forest to the Outer Wall', at: () => F.scouts,
        enter: (q) => { q.count = c.band(F.scouts, 3, 'Wakō Scout', 3); }, done: (q) => near(S.gate, 30) || c.section() >= 1 },
      { text: () => 'Break through the Outer Wall: take the gatehouse', at: () => S.gate, voice: ['n-wall', 'h-wall'], done: () => c.section() >= 1 },
      { text: () => 'Clear the Grand Marketplace', at: () => S.plaza, voice: ['n-market'], done: () => c.section() >= 1 && c.clearNear(S.plaza, 24) },
      { text: () => `Find ${MAGISTRATE} in the Samurai District`, at: () => S.magistrate.gate, voice: ['n-magistrate'], done: () => near(S.magistrate.gate, 7) },
      { text: (q) => `Break the siege on the magistrate's house (${4 - (q.count?.() ?? 4)}/4)`, at: () => S.magistrate.yard,
        enter: (q) => { q.count = c.band(S.magistrate.yard, 4, 'Wakō Besieger', 4); }, done: (q) => (q.count?.() ?? 1) === 0 },
      { voice: ['n-deeds'], hint: 'n-hint-deeds', text: () => this.deeds >= 2 ? `Speak with ${MAGISTRATE}` : `${MAGISTRATE} trusts deeds, not strangers: help the city (${this.deeds}/2 deeds)`,
        at: () => this.deeds >= 2 ? S.magistrate.yard : this.nextDeed(),
        use: { at: () => S.magistrate.yard, label: `Speak with ${MAGISTRATE}`, act: (q) => { if (this.deeds >= 2) q.vars.seal = 1; else c.card(MAGISTRATE, 'Free our people, save our boats, find what was stolen, help the hill folk — then come back.'); } },
        done: (q) => q.vars.seal === 1 },
      { voice: ['n-seal'], text: () => "Carry the magistrate's seal to the castle's main gate", at: () => S.otemon, done: () => near(S.otemon, 6),
        enter: () => c.card("The Magistrate's Seal", 'Show it at the castle gate.') },
      { voice: ['n-forecourt'], text: () => 'Take the castle forecourt', at: () => S.forecourt, enter: () => c.openGate(), done: () => c.section() >= 2 && c.clearNear(S.forecourt, 45) },
      // ── the end of Act I: the castle on its hill, the empty keep, the temple ──
      { voice: ['n-castle'], text: () => `The lord's banners are down on the hill. Climb the road to the castle`, at: () => K.castleGate, done: () => near(K.castleGate, 9),
        enter: () => c.card('The Castle Road', `No banner flies over ${LORD}'s keep.`) },
      { text: () => `Search the keep for ${LORD}`, at: () => K.keepDoor,
        use: { at: () => K.keepDoor, r: 3.2, label: 'Search the keep', act: (q) => {
          q.vars.found = 1;
          c.tell([
            { who: 'The keep', line: 'Screens kicked in. Ash trodden into the mats. The lord’s sword-stand stands empty, and nobody answers in the halls.' },
            { who: 'The keep', line: 'On the inner door, written in ash: a mountain, and a cave under its summit.' },
            { who: 'The keep', line: `Below the castle, ${TEMPLE_NAME}'s bell is silent. If anyone saw where they took him, the monks did.` },
          ]);
        } }, done: (q) => q.vars.found === 1 },
      { voice: ['n-temple'], text: (q) => `Raiders hold ${TEMPLE_NAME}: drive them out (${5 - (q.count?.() ?? 5)}/5)`, at: () => K.temple,
        enter: (q) => { q.count = c.band(K.temple, 5, 'Wakō Temple-Raider', 5); }, done: (q) => (q.count?.() ?? 1) === 0 },
      { text: () => 'A soldier is bound in the bell house: cut him free', at: () => K.bellHouse,
        use: { at: () => K.bellHouse, r: 2.6, label: 'Cut the ropes', act: (q) => {
          q.vars.freed = 1; c.sfx('splinter');
          if (this.sota) this.sota.position.copy(K.abbot).add(new THREE.Vector3(0.4, 0, 1.8));
          c.tell([{ who: SOTA, line: `Thank the gods. I'm ${SOTA}, a spearman of the castle guard. The abbot is in the hall. He has to tell you. I can't tell it straight.` }]);
        } }, done: (q) => q.vars.freed === 1 },
      { text: () => `Speak with ${ABBOT}`, at: () => K.abbot,
        use: { at: () => K.abbot, r: 3, label: `Speak with ${ABBOT}`, act: (q) => c.tell([
          { who: ABBOT, line: 'You came up through the burning city. Then you have seen the keep. It is empty.' },
          { who: ABBOT, line: `${LORD} was taken in the night. They carried him up the mountain, to the sacred cave under the summit.` },
          { who: SOTA, line: `It was no raiders' work. A witch did it: ${WITCH}. She laid a hex on the garrison, on the whole army that kept this city.` },
          { who: SOTA, line: 'I watched my brothers lay down their spears and walk off like sleepers. It never took hold of me. I don’t know why.' },
          { who: SOTA, line: `They're in the old mine at the mountain's foot. Her disciple, ${DISCIPLE}, keeps them bound there and works them like oxen.` },
          { who: ABBOT, line: 'Kill the witch and the hex breaks. Fail, and at daybreak she spills the lord’s blood on her altar, and the city’s protectors never wake.' },
          { who: SOTA, line: 'I know the way: the mine first, then up past the snow. The horses in the stable are fresh. On foot the road is long, and she has eyes on it.' },
          { who: ABBOT, line: 'Go now. The night will not wait for you.' },
        ], () => { q.vars.heard = 1; }) }, done: (q) => q.vars.heard === 1 },
      { text: () => 'The horses are saddled: ride for the mountain before dawn', at: () => K.stable, done: () => near(K.stable, 4.5) },
    ], reward: () => c.actEnd() });

    // ── The deeds for the city ─────────────────────────────────────────────────────────────────────
    this.add({ id: 'captives', title: 'The Held', opens: () => c.section() >= 1, steps: [
      { text: () => { const k = c.captives(); return `Free the captives the raiders hold (${k.saved}/${k.total})`; }, done: () => { const k = c.captives(); return k.total > 0 && k.saved >= k.total; } },
    ], reward: () => { c.heal(0.25); c.card('The Held', 'Every captive is free.'); } });

    this.add({ id: 'boats', title: 'The Burning Boats', opens: () => c.naval().landed || c.section() >= 1, steps: [
      { text: (q) => `Save the fishing fleet: douse the burning boats (${q.vars.doused ?? 0}/${S.boats.length})`,
        at: (q) => this.nearestOf(S.boats.filter((_, i) => !(q.vars['b' + i])).map((b) => b.pier)),
        enter: (q) => { if (!q.vars.band) { q.vars.band = 1; c.band(S.boats[1]?.pier.clone().add(new THREE.Vector3(0, 0, 10)) ?? S.beach, 2, 'Wakō Firebrand', 3); } },
        use: { at: (q) => { const h = c.hero(); let best: THREE.Vector3 | null = null; S.boats.forEach((b, i) => { if (!q.vars['b' + i] && (!best || b.pier.distanceTo(h) < best.distanceTo(h))) best = b.pier; }); return best; }, r: 2.6, label: 'Douse the fire',
          act: (q) => { const h = c.hero(); const i = S.boats.findIndex((b, k) => !q.vars['b' + k] && b.pier.distanceTo(h) < 2.6); if (i < 0) return; q.vars['b' + i] = 1; q.vars.doused = (q.vars.doused ?? 0) + 1; c.douse(i); c.sfx('splinter'); } },
        done: (q) => (q.vars.doused ?? 0) >= S.boats.length },
    ], reward: () => { c.heal(0.25); c.card('The Burning Boats', 'The fishing fleet is saved.'); } });

    this.add({ id: 'strongbox', title: "The Broker's Strongbox", opens: () => c.section() >= 1, steps: [
      { text: () => `Speak with ${BROKER} at the market`, at: () => S.broker,
        use: { at: () => S.broker, label: `Speak with ${BROKER}`, act: (q) => { q.vars.asked = 1; c.card(BROKER, 'They took my strongbox into the back alleys — the guild\'s whole year!'); } }, done: (q) => q.vars.asked === 1 },
      { text: () => 'Find the stolen strongbox in the back alleys', at: () => S.strongbox, done: () => near(S.strongbox, 12) },
      { text: (q) => `Defeat the thieves (${3 - (q.count?.() ?? 3)}/3)`, at: () => S.strongbox,
        enter: (q) => { q.count = c.band(S.strongbox, 3, 'Wakō Thief', 3); }, done: (q) => (q.count?.() ?? 1) === 0 },
      { text: () => 'Take the strongbox', at: () => S.strongbox,
        use: { at: () => S.strongbox, label: 'Take the strongbox', act: (q) => { q.vars.box = 1; c.sfx('thud'); } }, done: (q) => q.vars.box === 1 },
      { text: () => `Return the strongbox to ${BROKER}`, at: () => S.broker,
        use: { at: () => S.broker, label: 'Return the strongbox', act: (q) => { q.vars.back = 1; } }, done: (q) => q.vars.back === 1 },
    ], reward: () => { c.heal(0.2); c.card("The Broker's Strongbox", 'Sōbei will tell the magistrate what you did.'); } });

    // ── The fishermen's boats the raiders took with their crews aboard (naval.ts): board them at sea, or fight
    //    for the one by the beach on the dock ─────────────────────────────────────────────────────────────
    this.add({ id: 'fishers', title: "The Fishermen's Boats", opens: () => c.naval().fishersKnown, steps: [
      { text: () => { const n = c.naval(); return `Free the fishing boats the raiders hold, and their crews (${n.freed}/${n.hostages.length})`; },
        at: () => c.naval().fisherObjective(), done: () => { const n = c.naval(); return n.freed >= n.hostages.length; } },
    ], reward: () => { c.heal(0.25); c.voice('h-deed'); c.card("The Fishermen's Boats", 'Every boat is home. The fishermen will tell the magistrate.'); } });

    // ── The hill: the children hiding from the raiders, and the raiders' signal fire on the lookout ──────
    const H = S.hill;
    this.add({ id: 'children', title: 'The Hidden Children', opens: () => c.section() >= 1, steps: [
      { text: () => `Speak with ${MOTHER} at the foot of the hill lane`, at: () => H.mother,
        use: { at: () => H.mother, label: `Speak with ${MOTHER}`, act: (q) => { q.vars.asked = 1; c.card(MOTHER, 'My three ran up the hill when the ships came. They know to hide — find them, send them to the temple!'); } },
        done: (q) => q.vars.asked === 1 },
      { text: (q) => `Find the children hiding on the hill (${q.vars.found ?? 0}/${H.hides.length})`,
        at: (q) => this.nearestOf(H.hides.filter((_, i) => !q.vars['h' + i])),
        enter: (q) => { if (!q.vars.band) { q.vars.band = 1; c.band(H.hides[2].clone().add(new THREE.Vector3(14, 0, 0)), 3, 'Wakō Searcher', 3); } },
        use: { at: (q) => this.nearestOf(H.hides.filter((_, i) => !q.vars['h' + i])), r: 2.4, label: 'Call the child out',
          act: (q) => { const h = c.hero(); const i = H.hides.findIndex((p, k) => !q.vars['h' + k] && p.distanceTo(h) < 2.4); if (i < 0) return; q.vars['h' + i] = 1; q.vars.found = (q.vars.found ?? 0) + 1; this.kids[i]?.removeFromParent(); c.sfx('taikoWave'); c.card('Found', (q.vars.found ?? 0) < H.hides.length ? 'Run for the temple — keep low!' : 'That is all three. To the temple.'); } },
        done: (q) => (q.vars.found ?? 0) >= H.hides.length },
      { text: () => 'Meet the children at the temple on the hilltop', at: () => H.templeGate, done: () => near(H.templeGate, 6) },
    ], reward: () => { c.heal(0.25); c.card('The Hidden Children', 'Safe in the temple. Oyone will tell the magistrate.'); for (let i = 0; i < this.kids.length; i++) { const k = this.kids[i]; if (k) { k.position.copy(H.temple).add(new THREE.Vector3((i - 1) * 0.9, 0, -1.5)); k.rotation.y = Math.PI; c.scene.add(k); } } } });

    this.add({ id: 'signal', title: 'Fire from the Roofs', opens: () => c.section() >= 1, steps: [
      { text: () => 'Smoke on the hilltop lookout: the raiders are signalling their ships. Climb the hill', at: () => H.lookoutFoot, done: () => near(H.lookoutFoot, 12) },
      { text: (q) => `Defeat the raiders at the lookout (${4 - (q.count?.() ?? 4)}/4)`, at: () => H.lookoutFoot,
        enter: (q) => { q.count = c.band(H.lookoutFoot.clone().add(new THREE.Vector3(3, 0, -3)), 4, 'Wakō Signalman', 3.5); }, done: (q) => (q.count?.() ?? 1) === 0 },
      { text: () => 'Climb the lookout and put out the signal fire', at: () => H.brazier,
        use: { at: () => H.brazier, r: 2.2, label: 'Smother the signal fire', act: (q) => { q.vars.out = 1; c.douseSignal(); c.sfx('splinter'); } }, done: (q) => q.vars.out === 1 },
    ], reward: () => { c.heal(0.2); c.card('Fire from the Roofs', 'The signal is dark. No more ships will find the harbour.'); } });

    // ── The forest: the raiders' hidden camp (a deed) and the archangel's glade (a secret the merchant's wife tells of) ──
    this.add({ id: 'camp', title: 'Smoke in the Trees', opens: () => (this.get('main')?.i ?? 0) >= 4 && c.section() === 0, steps: [
      { text: () => 'Smoke rises west of the road, in the lower forest: find the raiders’ camp', at: () => c.camps().standing ?? F.camp, voice: ['n-camp'], done: () => c.camps().near(18) },
      // every camp: cut down its guards, take a torch from its fire, put the tents to the flame
      { text: () => { const k = c.camps(); return `Raid the camps: take a torch from their fire and burn the tents (${k.burnt}/${k.total} burnt)`; },
        at: () => c.camps().standing, done: () => { const k = c.camps(); return k.burnt >= k.total; } },
    ], reward: () => { c.heal(0.25); c.voice('h-deed'); c.card('Smoke in the Trees', 'Every camp is ash. The raiders have nowhere to fall back to.'); } });

    this.add({ id: 'glade', title: "The Archangel's Glade", secret: true, opens: () => this.vars.rumor === 1 || near(F.trail, 22) || near(F.glade, 26), steps: [
      { text: () => 'Find the winged guardian’s glade: past the river bridge, on the east side of the road, moss-grown lanterns lead into the trees',
        at: () => (near(F.trail, 45) || near(F.glade, 45) ? F.glade : null), hint: 'n-hint-shrine',
        done: (q) => { if (!q.vars.near && near(F.trail, 14)) { q.vars.near = 1; c.voice('n-glade-near'); } return near(F.glade, 10); } },
      { text: () => 'Kneel at the spring and drink', at: () => F.drink, voice: ['n-glade-find', 'h-glade'],
        use: { at: () => F.drink, r: 2.8, label: 'Drink from the spring', act: (q) => { q.vars.drank = 1; c.bless(); } }, done: (q) => q.vars.drank === 1 },
    ], reward: () => { c.voice('n-blessing'); c.card('The Guardian’s Blessing', 'Harder blows · wounds close between fights · the Guiding Petals'); } });

    // the people the quests talk to
    void this.npc('/games/era-clash/3d/assets/characters/fisherman.glb', F.bridge.clone().add(new THREE.Vector3(Math.sin(F.bridgeYaw) * 4, 0, Math.cos(F.bridgeYaw) * 4)), F.bridgeYaw + Math.PI, 1.62).then((n) => { this.family = n?.position.clone() ?? null; });
    void this.npc(roleUrl('labourer', '/games/era-clash/3d/assets/characters/peasant.glb'), F.bridge.clone().add(new THREE.Vector3(Math.sin(F.bridgeYaw) * 4.6 + 0.9, 0, Math.cos(F.bridgeYaw) * 4.6 + 0.4)), F.bridgeYaw + Math.PI * 0.8, 1.5);
    void this.npc(roleUrl('townswoman', '/games/era-clash/3d/assets/characters/peasant.glb'), F.bridge.clone().add(new THREE.Vector3(Math.sin(F.bridgeYaw) * 4.4 - 0.8, 0, Math.cos(F.bridgeYaw) * 4.4 - 0.5)), F.bridgeYaw + Math.PI * 1.1, 1.1);
    void this.npc(roleUrl('abbot', '/games/era-clash/3d/assets/characters/monk.glb'), K.abbot, -Math.PI / 2, 1.6);
    void this.npc('/games/era-clash/3d/assets/characters/samurai.glb', K.bellHouse.clone().add(new THREE.Vector3(0.9, 0, 1.2)), Math.PI, 1.66).then((n) => { this.sota = n; });
    void this.npc(roleUrl('magistrate', '/games/era-clash/3d/assets/characters/carpenter.glb'), S.magistrate.yard, S.magistrate.facing + Math.PI, 1.66);
    void this.npc(roleUrl('broker', '/games/era-clash/3d/assets/characters/fisherman.glb'), S.broker, 0, 1.6);
    void this.npc(roleUrl('townswoman', '/games/era-clash/3d/assets/characters/peasant.glb'), H.mother, Math.PI * 0.85, 1.52);
    // the children (stand-ins: the peasant figure at a child's height, crouched in their hiding places)
    H.hides.forEach((p, i) => { void this.npc(roleUrl('child', '/games/era-clash/3d/assets/characters/peasant.glb'), p, i * 2.1, 1.08).then((n) => { this.kids[i] = n; }); });
    this.strongboxProp(S.strongbox);
    this.list[0].state = 'active';
    this.list[0].def.steps[0].enter?.(this.list[0]);
  }

  private add(def: QuestDef) { this.list.push({ def, i: 0, state: 'hidden', vars: {} }); }
  private nearestOf(ps: THREE.Vector3[]) { const h = this.c.hero(); let b: THREE.Vector3 | null = null; for (const p of ps) if (!b || p.distanceTo(h) < b.distanceTo(h)) b = p; return b; }
  private nextDeed() {
    for (const id of ['boats', 'fishers', 'strongbox', 'children', 'signal', 'captives']) { const q = this.get(id); if (q && q.state === 'active') { const st = q.def.steps[q.i]; const p = st.at?.(q) ?? st.use?.at(q); if (p) return p; } }
    return null;
  }
  private kids: (THREE.Object3D | null)[] = [];
  /** Story flags shared by quests (e.g. the merchant's wife told of the glade). */
  vars: Record<string, number> = {};
  private family: THREE.Vector3 | null = null;
  /** Seconds since any quest last moved on (the narrator's guidance waits on it). */
  stall = 0;
  /** The narrator's hint for where the player is stuck. */
  hint(): string {
    const cur = this.current();
    const g = this.get('glade');
    if (g?.state === 'active' && this.c.section() === 0) return 'n-hint-shrine';
    return cur?.st.hint ?? 'n-hint-lost';
  }
  /** The tracked step's place (for the Guiding Petals and the map). */
  target(): THREE.Vector3 | null { const cur = this.current(); if (!cur) return null; return cur.st.at?.(cur.q) ?? cur.st.use?.at(cur.q) ?? null; }
  private sota: THREE.Object3D | null = null;
  private async npc(url: string, at: THREE.Vector3, yaw: number, height: number): Promise<THREE.Object3D | null> {
    try {
      const f = await loadGLB(castUrl(url)); const node = cloneSkinned(f.scene);
      const box = new THREE.Box3().setFromObject(f.scene); node.scale.setScalar(height / Math.max(0.3, box.max.y - box.min.y));
      node.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
      node.position.copy(at); node.rotation.y = yaw; this.c.scene.add(node);
      const mixer = new THREE.AnimationMixer(node); const lender = Object.values(ROLE).find((r) => url.endsWith(`/${r.rig}.glb`))?.from;
      const idle = f.animations.find((a) => a.name === 'idle') ?? (castUrl(url) !== url ? await borrowIdle(node, url) : lender ? await borrowIdle(node, `/games/era-clash/3d/assets/characters/${lender}.glb`) : undefined); if (idle) mixer.clipAction(idle).play();
      this.npcMixers.push(mixer);
      return node;
    } catch (e) { console.warn('[eraclash3d] quest npc', e); return null; }
  }
  private npcMixers: THREE.AnimationMixer[] = [];
  private box: THREE.Object3D | null = null;
  private strongboxProp(at: THREE.Vector3) {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0x3a2416, roughness: 0.6 }), iron = new THREE.MeshStandardNodeMaterial({ color: 0x2a2624, metalness: 0.7, roughness: 0.4 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.42, 0.45), wood); b.position.y = 0.21; g.add(b);
    for (const x of [-0.25, 0.25]) { const band = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.44, 0.47), iron); band.position.set(x, 0.21, 0); g.add(band); }
    g.traverse((o) => { (o as THREE.Mesh).castShadow = true; });
    g.position.copy(at); this.c.scene.add(g); this.box = g;
  }

  /** The tracked quest's current place and step (for the HUD and the marker). */
  private current() {
    const act = this.list.filter((q) => q.state === 'active');
    if (!act.length) return null;
    this.tracked = Math.min(this.tracked, act.length - 1);
    const q = act[this.tracked]; return { q, st: q.def.steps[q.i] };
  }
  /** For the map: the tracked step's place first, then every live action point. */
  mapPoints() {
    const cur = this.current(), out: { x: number; z: number; title: string; tracked: boolean }[] = [];
    if (cur) { const p = cur.st.at?.(cur.q) ?? cur.st.use?.at(cur.q); if (p) out.push({ x: p.x, z: p.z, title: cur.q.def.title, tracked: true }); }
    for (const q of this.list) {
      if (q.state !== 'active') continue;
      // the guardian's sight (the glade's blessing): every task's next place shows on the map, not only where to act
      const st = q.def.steps[q.i], p = st.use?.at(q) ?? (this.vars.blessed ? st.at?.(q) : null); if (p) out.push({ x: p.x, z: p.z, title: q.def.title, tracked: false });
    }
    return out;
  }
  /** For the map doc: each quest's title and the places its steps point to, in order. */
  route() {
    return this.list.map((q) => ({ title: q.def.title, main: !!q.def.main, at: q.def.steps.map((st) => { try { return st.at?.(q) ?? st.use?.at(q) ?? null; } catch { return null; } }).filter((p): p is THREE.Vector3 => !!p) }));
  }
  cycle() { const n = this.list.filter((q) => q.state === 'active').length; if (n) this.tracked = (this.tracked + 1) % n; }

  /** Quest actions in reach (interact.ts shows the best one's hint; pressing Action does it). */
  offers(): { label: string; at: THREE.Vector3; reach: number; act: () => void }[] {
    const out: { label: string; at: THREE.Vector3; reach: number; act: () => void }[] = [];
    for (const q of this.list) {
      if (q.state !== 'active') continue;
      const st = q.def.steps[q.i], u = st.use, p = u?.at(q); if (!u || !p) continue;
      out.push({ label: u.label, at: p, reach: u.r ?? 2.4, act: () => u.act(q) });
    }
    return out;
  }
  /** Set by interact.ts: the hint to show (it replaces the quest-step hint, which is one of its offers). */
  actionHint: string | null = null;
  /** G pressed: if a quest action is in reach, do it (and the grab doesn't happen). */
  interact(): boolean {
    const h = this.c.hero();
    for (const q of this.list) {
      if (q.state !== 'active') continue;
      const st = q.def.steps[q.i];
      const p = st.use?.at(q); if (!p) continue;
      if (h.distanceTo(p) < (st.use!.r ?? 2.4)) { st.use!.act(q); return true; }
    }
    return false;
  }

  update(dt: number) {
    this.t += dt; this.stall += dt;
    for (const m of this.npcMixers) m.update(dt);
    // open, advance and finish
    for (const q of this.list) {
      if (q.state === 'hidden' && q.def.opens?.(this)) { q.state = 'active'; this.stall = 0; q.def.steps[0].enter?.(q); q.def.steps[0].voice?.forEach((v) => this.c.voice(v)); this.c.card(q.def.secret ? 'A secret of the forest' : 'New task', q.def.title); this.c.sfx('taikoWave'); }
      if (q.state !== 'active') continue;
      let guard = 0;
      while (q.state === 'active' && q.def.steps[q.i].done(q) && guard++ < 8) {
        q.i++; q.count = undefined; this.stall = 0;
        if (q.i >= q.def.steps.length) { q.state = 'done'; q.def.reward?.(q); this.c.sfx('taikoWin'); }
        else { q.def.steps[q.i].enter?.(q); q.def.steps[q.i].voice?.forEach((v) => this.c.voice(v)); }
      }
    }
    if (this.box && this.get('strongbox')?.vars.box === 1) { this.box.removeFromParent(); this.box = null; }
    this.draw();
  }

  // ── HUD: objective line, world marker, compass, interaction hint; markers at the places ──────────
  private _v = new THREE.Vector3();
  private pool: { ring: THREE.Mesh; beam: THREE.Mesh }[] = [];
  private ringGeo = new THREE.RingGeometry(0.75, 0.9, 32).rotateX(-Math.PI / 2);
  private beamGeo = new THREE.CylinderGeometry(0.06, 0.24, 6, 8, 1, true);
  private marker(i: number) {
    while (this.pool.length <= i) {
      const ring = new THREE.Mesh(this.ringGeo, this.ringMat), beam = new THREE.Mesh(this.beamGeo, this.beamMat);
      this.markers.add(ring, beam); this.pool.push({ ring, beam });
    }
    return this.pool[i];
  }
  private draw() {
    const cur = this.current();
    const h = this.c.hero(), cam = this.c.camera;
    // markers: a soft beam and a ring at every live action point
    let hint = '', n = 0;
    for (const q of this.list) {
      if (q.state !== 'active') continue;
      const st = q.def.steps[q.i], p = st.use?.at(q); if (!p) continue;
      const mk = this.marker(n++);
      mk.ring.position.set(p.x, p.y + 0.06, p.z); mk.beam.position.set(p.x, p.y + 3, p.z);
      mk.ring.scale.setScalar(1 + 0.08 * Math.sin(this.t * 4));
      if (this.actionHint === null && h.distanceTo(p) < (st.use!.r ?? 2.4)) hint = `[G] ${st.use!.label}`;
    }
    this.pool.forEach((m, i) => { m.ring.visible = m.beam.visible = i < n; });
    // the Action button's hint (interact.ts: our own markup, a key chip and a verb) wins over the plain notes
    if (!hint && this.actionHint) this.el.hint.innerHTML = this.actionHint;
    else { if (!hint && this.note) hint = this.note.text; this.el.hint.textContent = hint; }
    this.el.hint.style.opacity = hint || this.actionHint ? '1' : '0';
    if (!cur) { this.el.obj.innerHTML = ''; this.el.way.style.opacity = '0'; return; }
    const { q, st } = cur;
    const others = this.list.filter((o) => o.state === 'active' && o !== q).length;
    this.el.obj.innerHTML = `<div class="qt">${q.def.main ? '◆' : '◇'} ${q.def.title}</div><div class="qs">${st.text(q)}</div>${others ? `<div class="qn">T · next task (${others} more)</div>` : ''}`;
    const p = st.at?.(q) ?? st.use?.at(q) ?? null;
    if (!p) { this.el.way.style.opacity = '0'; this.compass(null); return; }
    // world marker: projected, pinned to the screen edge when off-screen or behind
    const v = this._v.set(p.x, p.y + 2.2, p.z).project(cam);
    const behind = v.z > 1;
    let x = v.x, y = v.y;
    if (behind) { x = -x; y = -y; }
    const m = Math.max(Math.abs(x), Math.abs(y));
    if (behind || m > 0.92) { x = (x / m) * 0.92; y = (y / m) * 0.92; }
    const d = h.distanceTo(p);
    this.el.way.style.opacity = d < 3 ? '0.35' : '1';
    this.el.way.style.left = `${(x * 0.5 + 0.5) * 100}%`; this.el.way.style.top = `${(-y * 0.5 + 0.5) * 100}%`;
    this.el.way.querySelector('span')!.textContent = `${Math.round(d)} m`;
    this.compass(p);
  }
  private compass(p: THREE.Vector3 | null) {
    const cam = this.c.camera, fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const yaw = Math.atan2(fwd.x, fwd.z);   // 0 = facing +Z (north, up the valley)
    const W = 360, FOV = Math.PI * 0.9;
    const place = (ang: number) => { const d = Math.atan2(Math.sin(ang - yaw), Math.cos(ang - yaw)); return Math.abs(d) < FOV / 2 ? (d / FOV) * W + W / 2 : null; };
    const marks: string[] = [];
    for (const [a, l] of [[0, 'N'], [Math.PI / 2, 'E'], [Math.PI, 'S'], [-Math.PI / 2, 'W']] as const) { const x = place(a); if (x !== null) marks.push(`<b style="left:${W - x}px">${l}</b>`); }
    if (p) { const h = this.c.hero(); const x = place(Math.atan2(p.x - h.x, p.z - h.z)); if (x !== null) marks.push(`<i style="left:${W - x}px">◆</i>`); }
    this.el.compass.innerHTML = marks.join('');
  }
  /** The pause menu's quest log. */
  log() {
    this.el.log.innerHTML = this.list.filter((q) => q.state !== 'hidden').map((q) => {
      const steps = q.def.steps.slice(0, q.state === 'done' ? q.def.steps.length : q.i + 1).map((s, k) => `<li class="${k < q.i || q.state === 'done' ? 'dn' : ''}">${s.text(q)}</li>`).join('');
      return `<div class="ql ${q.state}"><div class="qlt">${q.def.main ? '◆' : '◇'} ${q.def.title}${q.state === 'done' ? ' — done' : ''}</div><ul>${steps}</ul></div>`;
    }).join('') + `<div class="qn">Deeds for the city: ${this.deeds}/${DEEDS.length} (the magistrate asks two)</div>`;
  }
}

// services/gamestudio/behaviorSandbox.ts
//
// Wave 2 Safe Sandboxed Multiplayer Behavior Runtime.
// Runs `ScriptBehavior` game modes (King of the Hill, Floor Is Lava, Arena Tag,
// Jump Pad Chaos, Coin Rush, and declarative Custom Pipelines) with:
//   - ZERO `eval` / `new Function` / DOM / network access (100% strict-CSP safe)
//   - Static source auditor blocking unsafe JS patterns & infinite loops
//   - Hard per-tick CPU budget (<= 2.0 ms default) with automatic pause & diagnostic banner
//   - Entity spawn pool ring-buffer cap (128 max spawned entities per behavior)
//   - Deterministic seeded PRNG (`mulberry32`) so multiplayer peers stay in lockstep
//   - 10-tick dry-run validator used by AriaVibeDirector before emitting `putBehavior` Ops

import type {
  BehaviorModeKind,
  BehaviorStep,
  LevelPhysics,
  Look,
  ScriptBehavior,
  Vec3,
} from './schema';
import type { BehaviorHudEntry, BehaviorHudSnapshot } from './runtime';

export const MAX_BEHAVIOR_TICK_MS = 2.0;
export const MAX_ENTITIES_PER_BEHAVIOR = 128;

export interface SandboxPlayer {
  seat: number;
  name: string;
  pos: Vec3;
  yaw: number;
  isLocal?: boolean;
}

export interface BehaviorVisualState {
  hillZone?: { center: Vec3; radius: number; contested: boolean; holderSeat: number | null };
  lavaY?: number | null;
  itSeat?: number | null;
  pads: Array<{ id: string; pos: Vec3; radius: number }>;
  orbs: Array<{ id: string; pos: Vec3; collected: boolean }>;
}

export interface BehaviorWorldHost {
  applyImpulse(seat: number, impulse: Vec3): void;
  setPhysics(patch: LevelPhysics): void;
  setLook(patch: Look): void;
  spawnEntity(id: string, prefab: string, pos: Vec3): void;
  despawnEntity(id: string): void;
  toast(message: string, color?: string): void;
  playSfx?(id: string): void;
}

export interface BehaviorAuditResult {
  ok: boolean;
  blocked: string[];
}

export interface BehaviorDryRunResult {
  ok: boolean;
  maxTickMs: number;
  hud: BehaviorHudSnapshot | null;
  errors: string[];
}

const FORBIDDEN_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'eval', re: /\beval\s*\(/ },
  { label: 'Function constructor', re: /\bnew\s+Function\b|\bFunction\s*\(/ },
  { label: 'window access', re: /\bwindow\b/ },
  { label: 'document access', re: /\bdocument\b/ },
  { label: 'globalThis access', re: /\bglobalThis\b/ },
  { label: 'fetch / network', re: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b/ },
  { label: 'storage / cookie', re: /\b(?:localStorage|sessionStorage|indexedDB|cookie)\b/ },
  { label: 'dynamic import / require', re: /\b(?:import\s*\(|require\s*\()/ },
  { label: 'process / Node global', re: /\bprocess\b/ },
  { label: 'prototype pollution', re: /\b(?:__proto__|constructor|prototype)\b/ },
  { label: 'postMessage escape', re: /\bpostMessage\b/ },
  { label: 'infinite while loop', re: /\bwhile\s*\(\s*(?:true|1)\s*\)/ },
  { label: 'infinite for loop', re: /\bfor\s*\(\s*;\s*;\s*\)/ },
];

/** Static security check on behavior source / annotations before registration or execution. */
export function auditBehaviorCode(code: string): BehaviorAuditResult {
  const blocked: string[] = [];
  if (typeof code !== 'string') return { ok: false, blocked: ['invalid code string'] };
  if (code.length > 16_000) blocked.push('code exceeds 16000 characters');
  for (const rule of FORBIDDEN_PATTERNS) {
    if (rule.re.test(code)) blocked.push(rule.label);
  }
  return { ok: blocked.length === 0, blocked };
}

/** Deterministic fast PRNG (Mulberry32) for lockstep multiplayer spawns & selections. */
export function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function distXZ(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0];
  const dz = a[2] - b[2];
  return Math.hypot(dx, dz);
}

function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function vecParam(v: unknown, fallback: Vec3): Vec3 {
  if (Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n))) {
    return [v[0], v[1], v[2]];
  }
  return [...fallback] as Vec3;
}

function numParam(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
}

interface BehaviorRuntimeState {
  behavior: ScriptBehavior;
  elapsed: number;
  tickCount: number;
  rng: () => number;
  scores: Map<number, number>;
  names: Map<number, string>;
  winnerName: string | null;
  statusText: string;
  pausedError: string | null;
  spawnedIds: string[];
  /** Per-mode internal bookkeeping. */
  itSeat: number | null;
  tagCooldown: number;
  lavaY: number | null;
  lavaBurnCooldown: Map<number, number>;
  padCooldown: Map<number, number>;
  pads: Array<{ id: string; pos: Vec3; radius: number }>;
  orbs: Array<{ id: string; pos: Vec3; collected: boolean }>;
  stepTimers: Map<string, number>;
  stepFiredStart: boolean;
  /** Optional synthetic work hook for testing CPU budget overrun guardrails. */
  _testExtraMs?: number;
}

export interface BehaviorSandboxOptions {
  seed?: number;
  maxTickMs?: number;
  maxEntitiesPerBehavior?: number;
  nowMs?: () => number;
}

/**
 * Deterministic multi-behavior sandbox managing live multiplayer game modes in Playkit games.
 * Safe to run on both browser and Node.js with identical outputs for identical inputs.
 */
export class BehaviorSandbox {
  private readonly host: BehaviorWorldHost;
  private readonly baseSeed: number;
  private readonly maxTickMs: number;
  private readonly maxEntities: number;
  private readonly nowMs: () => number;
  private states = new Map<string, BehaviorRuntimeState>();
  private visuals: BehaviorVisualState = { pads: [], orbs: [] };
  private spawnSeq = 0;

  constructor(host: BehaviorWorldHost, opts: BehaviorSandboxOptions = {}) {
    this.host = host;
    this.baseSeed = opts.seed ?? 0x504c414a; // "PLAJ"
    this.maxTickMs = opts.maxTickMs ?? MAX_BEHAVIOR_TICK_MS;
    this.maxEntities = opts.maxEntitiesPerBehavior ?? MAX_ENTITIES_PER_BEHAVIOR;
    this.nowMs = opts.nowMs ?? (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
  }

  /** Replace all behaviors (e.g. on level load). */
  setBehaviors(list: readonly ScriptBehavior[]): void {
    const keep = new Set(list.map(b => b.id));
    for (const id of Array.from(this.states.keys())) {
      if (!keep.has(id)) this.removeBehavior(id);
    }
    for (const b of list) {
      this.putBehavior(b);
    }
  }

  /** Register or update a single behavior with static security audit. */
  putBehavior(behavior: ScriptBehavior): { ok: boolean; error?: string } {
    const audit = auditBehaviorCode(behavior.code);
    if (!audit.ok) {
      const msg = `Blocked unsafe behavior "${behavior.name}": ${audit.blocked.join(', ')}`;
      this.host.toast(msg, '#ef4444');
      return { ok: false, error: msg };
    }
    if (this.states.has(behavior.id)) {
      this.despawnAllFor(behavior.id);
    }
    const seed = (this.baseSeed ^ hashString(behavior.id)) >>> 0;
    const st: BehaviorRuntimeState = {
      behavior,
      elapsed: 0,
      tickCount: 0,
      rng: createSeededRng(seed),
      scores: new Map(),
      names: new Map(),
      winnerName: null,
      statusText: `${behavior.name} ready`,
      pausedError: null,
      spawnedIds: [],
      itSeat: null,
      tagCooldown: 0,
      lavaY: null,
      lavaBurnCooldown: new Map(),
      padCooldown: new Map(),
      pads: [],
      orbs: [],
      stepTimers: new Map(),
      stepFiredStart: false,
    };
    this.initModeState(st);
    this.states.set(behavior.id, st);
    this.rebuildVisuals();
    return { ok: true };
  }

  removeBehavior(behaviorId: string): void {
    this.despawnAllFor(behaviorId);
    this.states.delete(behaviorId);
    this.rebuildVisuals();
  }

  /** Reset scores, timers, and positions for a fresh multiplayer round. */
  resetRound(): void {
    for (const [id, prev] of Array.from(this.states.entries())) {
      this.despawnAllFor(id);
      this.putBehavior(prev.behavior);
    }
    this.host.toast('NEW ROUND STARTED!', '#38bdf8');
  }

  listBehaviors(): ScriptBehavior[] {
    return Array.from(this.states.values()).map(s => s.behavior);
  }

  getVisuals(): BehaviorVisualState {
    return this.visuals;
  }

  /** Test hook: simulate a heavy tick duration (in ms) on a behavior to verify CPU guardrails. */
  _setSimulatedCostMsForTest(behaviorId: string, ms: number): void {
    const st = this.states.get(behaviorId);
    if (st) st._testExtraMs = ms;
  }

  /** Managed entity spawn with strict FIFO ring-buffer pool cap (<= 128 per behavior). */
  spawnManagedEntity(behaviorId: string, prefab: string, pos: Vec3): string | null {
    const st = this.states.get(behaviorId);
    if (!st) return null;
    while (st.spawnedIds.length >= this.maxEntities) {
      const oldest = st.spawnedIds.shift();
      if (oldest) this.host.despawnEntity(oldest);
    }
    const id = `bh_${behaviorId}_${++this.spawnSeq}`;
    st.spawnedIds.push(id);
    this.host.spawnEntity(id, prefab, pos);
    return id;
  }

  getSpawnedCount(behaviorId: string): number {
    return this.states.get(behaviorId)?.spawnedIds.length ?? 0;
  }

  private despawnAllFor(behaviorId: string): void {
    const st = this.states.get(behaviorId);
    if (!st) return;
    for (const eid of st.spawnedIds) this.host.despawnEntity(eid);
    st.spawnedIds.length = 0;
  }

  private initModeState(st: BehaviorRuntimeState): void {
    const p = st.behavior.params ?? {};
    const anchor = vecParam(p.center ?? p.anchor, [0, 0, 0]);
    if (st.behavior.mode === 'jump-pad-chaos') {
      const count = Math.round(numParam(p.padCount, 6, 1, 24));
      const radius = numParam(p.radius, 14, 4, 80);
      const padRadius = numParam(p.padRadius, 2.4, 1, 6);
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + st.rng() * 0.25;
        const dist = radius * (0.65 + st.rng() * 0.35);
        st.pads.push({
          id: `${st.behavior.id}_pad_${i}`,
          pos: [
            Math.round((anchor[0] + Math.cos(ang) * dist) * 10) / 10,
            anchor[1],
            Math.round((anchor[2] + Math.sin(ang) * dist) * 10) / 10,
          ],
          radius: padRadius,
        });
      }
      st.statusText = `${count} Jump Pads active`;
    } else if (st.behavior.mode === 'coin-rush') {
      const count = Math.round(numParam(p.orbCount, 10, 1, 32));
      const radius = numParam(p.radius, 18, 5, 90);
      for (let i = 0; i < count; i++) {
        st.orbs.push({
          id: `${st.behavior.id}_orb_${i}`,
          pos: this.randomRingPos(st, anchor, radius, 1.3, st.orbs.map(o => o.pos)),
          collected: false,
        });
      }
      st.statusText = `Collect ${Math.round(numParam(p.targetScore, 10, 1, 500))} Orbs to win!`;
    } else if (st.behavior.mode === 'floor-is-lava') {
      st.lavaY = numParam(p.startY, -2.0, -20, 50);
      st.statusText = 'Get to high ground — Lava rising!';
    } else if (st.behavior.mode === 'king-of-the-hill') {
      st.statusText = `Hold the glowing Hill to ${Math.round(numParam(p.targetScore, 50, 5, 500))} pts!`;
    } else if (st.behavior.mode === 'tag') {
      st.statusText = 'Arena Tag — evade the glowing IT player!';
    }
  }

  private randomRingPos(
    st: BehaviorRuntimeState,
    anchor: Vec3,
    radius: number,
    yOffset: number,
    avoid: readonly Vec3[] = [],
    minSpacing = 3.2,
  ): Vec3 {
    let best: Vec3 = [anchor[0] + radius * 0.5, anchor[1] + yOffset, anchor[2]];
    for (let attempt = 0; attempt < 12; attempt++) {
      const ang = st.rng() * Math.PI * 2;
      const dist = radius * (0.25 + st.rng() * 0.75);
      const cand: Vec3 = [
        Math.round((anchor[0] + Math.cos(ang) * dist) * 10) / 10,
        Math.round((anchor[1] + yOffset) * 10) / 10,
        Math.round((anchor[2] + Math.sin(ang) * dist) * 10) / 10,
      ];
      best = cand;
      if (avoid.every(other => distXZ(cand, other) >= minSpacing)) return cand;
    }
    return best;
  }

  /** Step all enabled behaviors deterministically for one frame (`dt` seconds). */
  tick(dtRaw: number, players: readonly SandboxPlayer[]): BehaviorHudSnapshot | null {
    const dt = Math.max(0, Math.min(0.25, Number.isFinite(dtRaw) ? dtRaw : 0));
    const visuals: BehaviorVisualState = { pads: [], orbs: [] };

    for (const st of this.states.values()) {
      if (!st.behavior.enabled || st.pausedError) continue;

      for (const pl of players) {
        st.names.set(pl.seat, pl.name);
        if (!st.scores.has(pl.seat)) st.scores.set(pl.seat, 0);
      }

      const startMs = this.nowMs();
      st.elapsed += dt;
      st.tickCount += 1;

      try {
        switch (st.behavior.mode) {
          case 'king-of-the-hill':
            this.tickKoth(st, dt, players, visuals);
            break;
          case 'floor-is-lava':
            this.tickLava(st, dt, players, visuals);
            break;
          case 'tag':
            this.tickTag(st, dt, players, visuals);
            break;
          case 'jump-pad-chaos':
            this.tickJumpPads(st, dt, players, visuals);
            break;
          case 'coin-rush':
            this.tickCoinRush(st, dt, players, visuals);
            break;
          case 'custom-pipeline':
            this.tickCustomPipeline(st, dt, players);
            break;
        }
        if (st.behavior.mode !== 'custom-pipeline' && st.behavior.steps?.length) {
          this.tickCustomPipeline(st, dt, players);
        }
      } catch (err: any) {
        st.pausedError = `Paused "${st.behavior.name}": ${String(err?.message || err)}`;
        this.host.toast(st.pausedError, '#ef4444');
        continue;
      }

      const elapsedMs = (this.nowMs() - startMs) + (st._testExtraMs ?? 0);
      if (elapsedMs > this.maxTickMs) {
        st.pausedError = `Paused "${st.behavior.name}" — exceeded ${this.maxTickMs.toFixed(1)} ms/tick budget (${elapsedMs.toFixed(2)} ms)`;
        this.host.toast(st.pausedError, '#f59e0b');
      }
    }

    this.visuals = visuals;
    return this.getPrimaryHud();
  }

  private addScore(st: BehaviorRuntimeState, seat: number, delta: number, targetScore?: number): void {
    if (st.winnerName) return;
    const next = (st.scores.get(seat) ?? 0) + delta;
    st.scores.set(seat, next);
    if (targetScore && targetScore > 0 && next >= targetScore) {
      const winner = st.names.get(seat) ?? `Player ${seat + 1}`;
      st.winnerName = winner;
      st.statusText = `${winner} wins ${st.behavior.name}!`;
      this.host.toast(`🏆 ${winner.toUpperCase()} WINS ${st.behavior.name.toUpperCase()}!`, '#fbbf24');
      this.host.playSfx?.('win');
    }
  }

  private tickKoth(
    st: BehaviorRuntimeState,
    dt: number,
    players: readonly SandboxPlayer[],
    visuals: BehaviorVisualState,
  ): void {
    const p = st.behavior.params ?? {};
    const center = vecParam(p.center, [0, 0, 0]);
    const radius = numParam(p.radius, 6, 2, 40);
    const pointsPerSec = numParam(p.pointsPerSec, 5, 0.5, 50);
    const targetScore = numParam(p.targetScore, 50, 5, 1000);

    const inside = players.filter(pl => distXZ(pl.pos, center) <= radius);
    const contested = inside.length > 1;
    const holder = inside.length === 1 ? inside[0] : null;

    if (!st.winnerName) {
      if (contested) {
        st.statusText = `Hill CONTESTED (${inside.length} players)!`;
      } else if (holder) {
        this.addScore(st, holder.seat, pointsPerSec * dt, targetScore);
        if (!st.winnerName) {
          st.statusText = `${holder.name} holds the Hill (${Math.floor(st.scores.get(holder.seat) ?? 0)}/${targetScore})`;
        }
      } else {
        st.statusText = `Capture the glowing Hill (first to ${targetScore})`;
      }
    }

    visuals.hillZone = {
      center,
      radius,
      contested,
      holderSeat: holder ? holder.seat : null,
    };
  }

  private tickLava(
    st: BehaviorRuntimeState,
    dt: number,
    players: readonly SandboxPlayer[],
    visuals: BehaviorVisualState,
  ): void {
    const p = st.behavior.params ?? {};
    const startY = numParam(p.startY, -2.0, -20, 40);
    const maxY = numParam(p.maxY, 4.5, startY + 0.5, 60);
    const cycleSec = numParam(p.cycleSec, 24, 4, 180);
    const targetScore = numParam(p.targetScore, 60, 10, 1000);

    // Smooth wave cycle: 0..0.6 rise, 0.6..0.75 peak hold, 0.75..1.0 recede
    const phase = (st.elapsed % cycleSec) / cycleSec;
    let frac = 0;
    if (phase < 0.6) frac = phase / 0.6;
    else if (phase < 0.75) frac = 1;
    else frac = Math.max(0, 1 - (phase - 0.75) / 0.25);

    const lavaY = startY + (maxY - startY) * frac;
    st.lavaY = lavaY;
    visuals.lavaY = lavaY;

    for (const pl of players) {
      const cd = Math.max(0, (st.lavaBurnCooldown.get(pl.seat) ?? 0) - dt);
      st.lavaBurnCooldown.set(pl.seat, cd);

      if (pl.pos[1] < lavaY + 0.25) {
        if (cd <= 0 && !st.winnerName) {
          st.lavaBurnCooldown.set(pl.seat, 1.5);
          this.host.applyImpulse(pl.seat, [0, 15, 0]);
          const cur = st.scores.get(pl.seat) ?? 0;
          st.scores.set(pl.seat, Math.max(0, cur - 5));
          this.host.toast(`🔥 ${pl.name.toUpperCase()} HIT LAVA! (-5 PTS)`, '#f97316');
          this.host.playSfx?.('lava');
        }
      } else if (!st.winnerName && lavaY > startY + 0.4) {
        this.addScore(st, pl.seat, 4 * dt, targetScore);
      }
    }

    if (!st.winnerName) {
      st.statusText = `Lava height ${lavaY.toFixed(1)}m · Climb to survive!`;
    }
  }

  private tickTag(
    st: BehaviorRuntimeState,
    dt: number,
    players: readonly SandboxPlayer[],
    visuals: BehaviorVisualState,
  ): void {
    const p = st.behavior.params ?? {};
    const tagRadius = numParam(p.tagRadius, 2.6, 1, 10);
    const cooldownSec = numParam(p.cooldownSec, 2.5, 0.3, 15);
    const targetScore = numParam(p.targetScore, 50, 10, 1000);

    if (players.length === 0) return;

    // Ensure valid IT player
    if (st.itSeat === null || !players.some(pl => pl.seat === st.itSeat)) {
      const idx = Math.floor(st.rng() * players.length) % players.length;
      st.itSeat = players[idx].seat;
      st.tagCooldown = 1.0;
      const itName = players[idx].name;
      this.host.toast(`⚡ ${itName.toUpperCase()} IS IT!`, '#ef4444');
    }

    st.tagCooldown = Math.max(0, st.tagCooldown - dt);
    const itPlayer = players.find(pl => pl.seat === st.itSeat);

    if (itPlayer && !st.winnerName) {
      // Runners earn survival points while evading IT
      for (const pl of players) {
        if (pl.seat === itPlayer.seat) continue;
        this.addScore(st, pl.seat, 3 * dt, targetScore);
      }

      // Check tag transfer
      if (st.tagCooldown <= 0) {
        for (const pl of players) {
          if (pl.seat === itPlayer.seat) continue;
          if (dist3(itPlayer.pos, pl.pos) <= tagRadius) {
            this.addScore(st, itPlayer.seat, 10, targetScore);
            st.itSeat = pl.seat;
            st.tagCooldown = cooldownSec;
            this.host.applyImpulse(pl.seat, [0, 8, 0]);
            this.host.toast(`⚡ ${itPlayer.name.toUpperCase()} TAGGED ${pl.name.toUpperCase()}!`, '#ef4444');
            this.host.playSfx?.('tag');
            break;
          }
        }
      }
      if (!st.winnerName) {
        const curIt = players.find(pl => pl.seat === st.itSeat);
        st.statusText = curIt ? `${curIt.name} is IT! Evade to score (${targetScore} pts)` : 'Arena Tag active';
      }
    }

    visuals.itSeat = st.itSeat;
  }

  private tickJumpPads(
    st: BehaviorRuntimeState,
    dt: number,
    players: readonly SandboxPlayer[],
    visuals: BehaviorVisualState,
  ): void {
    const p = st.behavior.params ?? {};
    const launchY = numParam(p.launchY, 18, 5, 45);

    for (const pl of players) {
      const cd = Math.max(0, (st.padCooldown.get(pl.seat) ?? 0) - dt);
      st.padCooldown.set(pl.seat, cd);
      if (cd > 0) continue;

      for (const pad of st.pads) {
        if (distXZ(pl.pos, pad.pos) <= pad.radius && Math.abs(pl.pos[1] - pad.pos[1]) <= 2.4) {
          st.padCooldown.set(pl.seat, 0.8);
          this.host.applyImpulse(pl.seat, [0, launchY, 0]);
          this.addScore(st, pl.seat, 5);
          this.host.toast(`🚀 ${pl.name.toUpperCase()} BOOST LAUNCH!`, '#38bdf8');
          this.host.playSfx?.('jumpPad');
          break;
        }
      }
    }

    visuals.pads.push(...st.pads);
  }

  private tickCoinRush(
    st: BehaviorRuntimeState,
    _dt: number,
    players: readonly SandboxPlayer[],
    visuals: BehaviorVisualState,
  ): void {
    const p = st.behavior.params ?? {};
    const anchor = vecParam(p.center ?? p.anchor, [0, 0, 0]);
    const radius = numParam(p.radius, 18, 5, 90);
    const collectRadius = numParam(p.collectRadius, 2.2, 0.8, 8);
    const targetScore = Math.round(numParam(p.targetScore, 10, 1, 500));

    if (!st.winnerName) {
      for (const orb of st.orbs) {
        for (const pl of players) {
          if (dist3(pl.pos, orb.pos) <= collectRadius) {
            this.addScore(st, pl.seat, 1, targetScore);
            orb.pos = this.randomRingPos(
              st,
              anchor,
              radius,
              1.3,
              [...st.orbs.filter(o => o.id !== orb.id).map(o => o.pos), pl.pos],
            );
            this.host.toast(`✨ ${pl.name.toUpperCase()} COLLECTED ORB (${Math.floor(st.scores.get(pl.seat) ?? 0)}/${targetScore})`, '#fbbf24');
            this.host.playSfx?.('orb');
            break;
          }
        }
      }
    }

    visuals.orbs.push(...st.orbs);
  }

  private tickCustomPipeline(
    st: BehaviorRuntimeState,
    dt: number,
    players: readonly SandboxPlayer[],
  ): void {
    const steps = st.behavior.steps ?? [];
    for (const step of steps) {
      if (step.trigger === 'onStart') {
        if (!st.stepFiredStart) this.execStepAction(st, step, players[0]?.seat ?? 0);
      } else if (step.trigger === 'everySeconds') {
        const interval = Math.max(0.2, step.intervalSec ?? 5);
        const acc = (st.stepTimers.get(step.id) ?? 0) + dt;
        if (acc >= interval) {
          st.stepTimers.set(step.id, acc - interval);
          this.execStepAction(st, step, players[0]?.seat ?? 0);
        } else {
          st.stepTimers.set(step.id, acc);
        }
      } else if (step.trigger === 'onPlayerNear' && step.center) {
        const r = Math.max(0.5, step.radius ?? 3);
        const cdKey = `near_${step.id}`;
        const cd = Math.max(0, (st.stepTimers.get(cdKey) ?? 0) - dt);
        st.stepTimers.set(cdKey, cd);
        if (cd <= 0) {
          for (const pl of players) {
            if (dist3(pl.pos, step.center) <= r) {
              st.stepTimers.set(cdKey, step.intervalSec ?? 1.0);
              this.execStepAction(st, step, pl.seat);
              break;
            }
          }
        }
      } else if (step.trigger === 'onPlayerBelowY' && step.y !== undefined) {
        const cdKey = `below_${step.id}`;
        const cd = Math.max(0, (st.stepTimers.get(cdKey) ?? 0) - dt);
        st.stepTimers.set(cdKey, cd);
        if (cd <= 0) {
          for (const pl of players) {
            if (pl.pos[1] < step.y) {
              st.stepTimers.set(cdKey, step.intervalSec ?? 1.0);
              this.execStepAction(st, step, pl.seat);
              break;
            }
          }
        }
      } else if (step.trigger === 'onScoreReached' && step.score !== undefined && !st.winnerName) {
        for (const [seat, sc] of st.scores.entries()) {
          if (sc >= step.score) {
            this.execStepAction(st, step, seat);
            break;
          }
        }
      }
    }
    st.stepFiredStart = true;
  }

  private execStepAction(st: BehaviorRuntimeState, step: BehaviorStep, seat: number): void {
    switch (step.action) {
      case 'awardScore':
        this.addScore(st, seat, step.points ?? 1);
        break;
      case 'setPhysics':
        if (step.physics) this.host.setPhysics(step.physics);
        break;
      case 'setLook':
        if (step.look) this.host.setLook(step.look);
        break;
      case 'spawnPrefab':
        this.spawnManagedEntity(st.behavior.id, step.prefab ?? 'crate', step.pos ?? [0, 0, 0]);
        break;
      case 'applyImpulse':
        this.host.applyImpulse(seat, step.impulse ?? [0, 12, 0]);
        break;
      case 'toast':
        if (step.message) this.host.toast(step.message, '#38bdf8');
        break;
      case 'declareWinner': {
        const name = st.names.get(seat) ?? `Player ${seat + 1}`;
        st.winnerName = name;
        st.statusText = step.message || `${name} wins!`;
        this.host.toast(`🏆 ${st.statusText.toUpperCase()}`, '#fbbf24');
        break;
      }
    }
  }

  private rebuildVisuals(): void {
    const visuals: BehaviorVisualState = { pads: [], orbs: [] };
    for (const st of this.states.values()) {
      if (!st.behavior.enabled || st.pausedError) continue;
      if (st.behavior.mode === 'jump-pad-chaos') visuals.pads.push(...st.pads);
      if (st.behavior.mode === 'coin-rush') visuals.orbs.push(...st.orbs);
      if (st.behavior.mode === 'floor-is-lava') visuals.lavaY = st.lavaY;
      if (st.behavior.mode === 'king-of-the-hill') {
        const p = st.behavior.params ?? {};
        visuals.hillZone = {
          center: vecParam(p.center, [0, 0, 0]),
          radius: numParam(p.radius, 6, 2, 40),
          contested: false,
          holderSeat: null,
        };
      }
      if (st.behavior.mode === 'tag') visuals.itSeat = st.itSeat;
    }
    this.visuals = visuals;
  }

  /** Primary HUD snapshot for Studio overlay (prioritizes active scoring mode, then paused errors). */
  getPrimaryHud(): BehaviorHudSnapshot | null {
    const all = Array.from(this.states.values()).filter(s => s.behavior.enabled);
    if (all.length === 0) return null;
    const primary = all.find(s => !s.pausedError) ?? all[0];
    const entries: BehaviorHudEntry[] = Array.from(primary.scores.entries())
      .map(([seat, score]) => ({
        seat,
        name: primary.names.get(seat) ?? `Player ${seat + 1}`,
        score: Math.floor(score),
        tag: primary.itSeat === seat ? 'IT' : undefined,
      }))
      .sort((a, b) => b.score - a.score);

    const targetParam = primary.behavior.params?.targetScore;
    return {
      behaviorId: primary.behavior.id,
      modeName: primary.behavior.name,
      mode: primary.behavior.mode,
      statusText: primary.pausedError ?? primary.statusText,
      scores: entries,
      winnerName: primary.winnerName,
      targetScore: typeof targetParam === 'number' ? targetParam : null,
      lavaY: primary.lavaY,
      itSeat: primary.itSeat,
      pausedError: primary.pausedError,
    };
  }
}

/**
 * Dry-run a candidate ScriptBehavior for 10 ticks in an isolated headless sandbox before accepting it.
 * Used by AriaVibeDirector to guarantee every generated mode is safe, fast, and crash-free.
 */
export function dryRunBehavior(behavior: ScriptBehavior, ticks = 10): BehaviorDryRunResult {
  const audit = auditBehaviorCode(behavior.code);
  if (!audit.ok) {
    return { ok: false, maxTickMs: 0, hud: null, errors: audit.blocked };
  }
  const noopHost: BehaviorWorldHost = {
    applyImpulse: () => {},
    setPhysics: () => {},
    setLook: () => {},
    spawnEntity: () => {},
    despawnEntity: () => {},
    toast: () => {},
  };
  const sb = new BehaviorSandbox(noopHost);
  const put = sb.putBehavior(behavior);
  if (!put.ok) {
    return { ok: false, maxTickMs: 0, hud: null, errors: [put.error ?? 'failed to mount behavior'] };
  }
  const mockPlayers: SandboxPlayer[] = [
    { seat: 0, name: 'Host', pos: [0, 1, 0], yaw: 0, isLocal: true },
    { seat: 1, name: 'Guest', pos: [8, 1, 4], yaw: 1.5 },
  ];
  let maxTickMs = 0;
  let hud: BehaviorHudSnapshot | null = null;
  for (let i = 0; i < ticks; i++) {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    hud = sb.tick(0.05, mockPlayers);
    const dtMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    if (dtMs > maxTickMs) maxTickMs = dtMs;
    if (hud?.pausedError) {
      return { ok: false, maxTickMs, hud, errors: [hud.pausedError] };
    }
  }
  return { ok: true, maxTickMs, hud, errors: [] };
}

// ── Clean Factory Presets for AriaVibeDirector & Creator Arena Starters ──

export function createModeBehavior(
  mode: Exclude<BehaviorModeKind, 'custom-pipeline'>,
  opts: { id?: string; center?: Vec3; targetScore?: number; radius?: number } = {},
): ScriptBehavior {
  const center: Vec3 = opts.center ?? [0, 0, 0];
  switch (mode) {
    case 'king-of-the-hill': {
      const target = opts.targetScore ?? 50;
      const radius = opts.radius ?? 6;
      return {
        id: opts.id ?? 'mode_koth',
        name: 'King of the Hill',
        enabled: true,
        summary: `Hold the glowing ${radius}m capture hill to reach ${target} points first.`,
        mode: 'king-of-the-hill',
        hooks: ['onTick'],
        params: { center, radius, pointsPerSec: 5, targetScore: target },
        code: `// Sandboxed King of the Hill\n// Hold center (${center.join(',')}) radius ${radius}m to ${target} pts`,
      };
    }
    case 'floor-is-lava': {
      const target = opts.targetScore ?? 60;
      return {
        id: opts.id ?? 'mode_lava',
        name: 'Floor Is Lava',
        enabled: true,
        summary: `Rising lava sweeps the arena floor; stay elevated to reach ${target} survival points.`,
        mode: 'floor-is-lava',
        hooks: ['onTick'],
        params: { startY: -1.5, maxY: 4.5, cycleSec: 22, targetScore: target },
        code: `// Sandboxed Floor Is Lava\n// Lava cycles -1.5m -> 4.5m every 22s; survive to ${target} pts`,
      };
    }
    case 'tag': {
      const target = opts.targetScore ?? 50;
      return {
        id: opts.id ?? 'mode_tag',
        name: 'Arena Tag',
        enabled: true,
        summary: `One glowing player is IT (+10 pts per tag); runners score survival points to ${target}.`,
        mode: 'tag',
        hooks: ['onTick'],
        params: { tagRadius: 2.6, cooldownSec: 2.5, targetScore: target },
        code: `// Sandboxed Arena Tag\n// Proximity tag transfer within 2.6m; first to ${target} pts wins`,
      };
    }
    case 'jump-pad-chaos': {
      const radius = opts.radius ?? 14;
      return {
        id: opts.id ?? 'mode_jumppads',
        name: 'Jump Pad Chaos',
        enabled: true,
        summary: 'Glowing kinetic boost pads launch players skyward around the arena.',
        mode: 'jump-pad-chaos',
        hooks: ['onTick'],
        params: { center, padCount: 6, radius, padRadius: 2.4, launchY: 18 },
        code: `// Sandboxed Jump Pad Chaos\n// 6 kinetic boost pads on ${radius}m ring (launchY=18)`,
      };
    }
    case 'coin-rush': {
      const target = opts.targetScore ?? 10;
      const radius = opts.radius ?? 18;
      return {
        id: opts.id ?? 'mode_coinrush',
        name: 'Orb Rush',
        enabled: true,
        summary: `Race friends to collect ${target} glowing energy orbs across the arena.`,
        mode: 'coin-rush',
        hooks: ['onTick'],
        params: { center, orbCount: 10, radius, collectRadius: 2.2, targetScore: target },
        code: `// Sandboxed Orb Rush\n// Collect ${target} energy orbs spawning in a ${radius}m ring`,
      };
    }
  }
}

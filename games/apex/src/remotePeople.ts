// Other players when they are out of their cars: walking, fishing, skating, in a club, riding the train or flying.
// Each wears the look they sent (their roster character, or their own Plajah avatar). A plain figure stands in while a
// look loads, and for anyone far away, so a crowd never costs a frame.
import * as THREE from 'three';
import type { OnlineSessionManager, RemoteDriver } from './onlineMultiplayer';
import type { RosterAvatar } from './avatar/roster';
import type { AircraftRig } from './air/models';
import { AVATAR_STORAGE_KEY, DEFAULT_AVATAR, normaliseAvatar } from '../../../playkit/avatar/bodyKit';

const LOAD_WITHIN = 60, DRAW_WITHIN = 350, MAX_DRESSED = 8;
const LABEL: Record<string, string> = { fish: 'fishing', hunt: 'hunting', hoops: 'playing basketball', skate: 'skating', mountain: 'on the mountain', booth: 'at a table', train: 'on the train', dive: 'skydiving' };

/** This player's look, for RealtimeClient.setCard. A captured face (scan shape or photo) stays on this device: it is never sent. */
export async function myLookCard(): Promise<string> {
  const { pickedAvatar, unlocksReady } = await import('./avatar/roster');
  await unlocksReady.catch(() => undefined);
  const pick = pickedAvatar();
  if (pick !== 'plajah') return JSON.stringify({ pick });
  let av = DEFAULT_AVATAR;
  try { const raw = localStorage.getItem(AVATAR_STORAGE_KEY); if (raw) av = normaliseAvatar(JSON.parse(raw)); } catch { /* the default look */ }
  const { faceShape: _shape, head: _head, name: _name, ...look } = av;
  const card = JSON.stringify({ pick, av: look });
  return card.length <= 6000 ? card : JSON.stringify({ pick });
}

interface Body {
  group: THREE.Group; stand: THREE.Group; tag: THREE.Sprite | null; tagText: string;
  av: RosterAvatar | null; card: string | undefined; craft: AircraftRig | null; craftKind: string; craftLoading: boolean; diver: { group: THREE.Group; update(open: number): void } | null; lastYaw: number; skip: number;
}

export class RemotePeople {
  readonly group = new THREE.Group();
  private bodies = new Map<string, Body>();
  private busy = false;
  private frame = 0;
  private geo = new THREE.CapsuleGeometry(0.2, 0.95, 4, 10);
  private headGeo = new THREE.SphereGeometry(0.13, 12, 10);

  constructor(private o: { nameTag: (text: string) => THREE.Sprite; dq: boolean }) { this.group.name = 'remote-people'; }

  private standIn(hex: number): THREE.Group {
    const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8 });
    const b = new THREE.Mesh(this.geo, mat), h = new THREE.Mesh(this.headGeo, mat);
    b.position.y = 0.8; h.position.y = 1.62; b.castShadow = h.castShadow = true; g.add(b, h);
    return g;
  }

  private make(id: string, r: RemoteDriver): Body {
    const b: Body = { group: new THREE.Group(), stand: this.standIn(r.paintHex), tag: null, tagText: '', av: null, card: undefined, craft: null, craftKind: '', craftLoading: false, diver: null, lastYaw: 0, skip: 0 };
    b.group.visible = false; b.group.add(b.stand); this.group.add(b.group); this.bodies.set(id, b);
    return b;
  }

  update(dt: number, session: OnlineSessionManager, eye: THREE.Vector3, room: string): void {
    this.frame++;
    for (const [id, b] of this.bodies) if (!session.remotes.has(id)) this.drop(id, b);
    const near: Array<{ r: RemoteDriver; b: Body; d: number }> = [];
    for (const [id, r] of session.remotes) {
      const p = r.out;
      let b = this.bodies.get(id);
      if (!p) {
        // In their car: the figure waits, hidden and already dressed, so getting out shows them at once.
        if (b) b.group.visible = false;
        const d = r.pos.distanceTo(eye);
        if (d < LOAD_WITHIN && room === '') near.push({ r, b: b ?? this.make(id, r), d: d + 20 });   // those on foot are dressed first
        continue;
      }
      b ??= this.make(id, r);
      const d = p.pos.distanceTo(eye);
      // Rooms sit in the same place for everyone: only people in the same one see each other.
      b.group.visible = p.room === room && d < (p.by === 'air' ? 2500 : DRAW_WITHIN);
      if (!b.group.visible) continue;
      b.group.position.copy(p.pos);
      const text = LABEL[p.act] ? `${r.driverName} · ${LABEL[p.act]}` : r.driverName;
      if (text !== b.tagText) { if (b.tag) this.dropTag(b); b.tag = this.o.nameTag(text); b.tagText = text; b.group.add(b.tag); }
      b.tag!.position.y = p.by === 'air' ? 4 : p.act === 'booth' || p.act === 'train' ? 1.5 : 2.2;
      b.tag!.visible = d < 120 || p.by === 'air';
      const flying = p.by === 'air', diving = p.act === 'dive', seated = p.act === 'booth' || p.act === 'train';   // seated: their seat hides them, the name shows where they are
      b.stand.visible = !flying && !seated && !b.av;
      if (b.av) b.av.root.visible = !flying && !seated;
      if (flying) this.fly(b, p.act, p.pitch, p.roll, p.yaw, dt, diving);
      else {
        if (b.craft) b.craft.group.visible = false;
        if (b.diver) b.diver.group.visible = false;
        b.group.rotation.set(0, p.yaw, 0);
        const turn = dt > 1e-4 ? Math.atan2(Math.sin(p.yaw - b.lastYaw), Math.cos(p.yaw - b.lastYaw)) / dt : 0;
        if (b.av && !seated) {
          // Far figures move their limbs less often; where they stand is still exact every frame.
          b.skip += dt;
          if (d < 20 || (this.frame + near.length) % (d < 50 ? 2 : 4) === 0) { b.av.update(Math.min(0.1, b.skip), p.speed, false, turn); b.skip = 0; }
        }
        near.push({ r, b, d });
      }
      b.lastYaw = p.yaw;
    }
    if (this.busy) return;
    near.sort((a, c) => a.d - c.d);
    // One look at a time, nearest first; past the limit, the farthest dressed figure gives its place up.
    const want = near.slice(0, MAX_DRESSED).find(n => n.d < LOAD_WITHIN + 20 && (!n.b.av || n.b.card !== n.r.card));
    if (!want) return;
    const dressed = [...this.bodies.values()].filter(b => b.av && b !== want.b);
    if (dressed.length >= MAX_DRESSED) this.undress(dressed.sort((a, c) => c.group.position.distanceToSquared(eye) - a.group.position.distanceToSquared(eye))[0]);
    void this.dress(want.r, want.b);
  }

  private async dress(r: RemoteDriver, b: Body): Promise<void> {
    this.busy = true; const card = r.card; b.card = card;
    try {
      const m = await import('./avatar/roster');
      let c: { pick?: unknown; av?: unknown } = {};
      try { c = card ? JSON.parse(card) : {}; } catch { /* their default look */ }
      const entry = m.ROSTER.find(e => e.id === c.pick && e.url);
      const { faceShape: _shape, head: _head, ...config } = normaliseAvatar(c.av);      // never load pictures another player points at
      const av = await m.loadRosterAvatar(entry?.id ?? 'plajah', { dq: this.o.dq, config });
      if (!av) return;
      if (this.bodies.get(r.peerId) !== b) { av.dispose?.(); free(av.root); return; }
      if (b.av) this.undress(b);
      b.card = card; b.av = av; b.group.add(av.root);
    } catch (e) { console.warn('[people] look did not load', e); } finally { setTimeout(() => { this.busy = false; }, 250); }
  }

  private fly(b: Body, kind: string, pitch: number, roll: number, yaw: number, dt: number, diving: boolean): void {
    if (!b.craftLoading && b.craftKind !== kind) {
      b.craftLoading = true;
      void import('./air/models').then(m => {
        if (b.craft) { b.group.remove(b.craft.group); free(b.craft.group); b.craft = null; }
        if (kind === 'dive') { b.diver ??= m.makeSkydiverRig(); b.group.add(b.diver.group); }
        else { b.craft = kind === 'heron' ? m.makeHeliRig() : m.makePlaneRig(kind === 'swift' || kind === 'pelican' ? kind : 'skylark'); b.group.add(b.craft.group); }
        b.craftKind = kind;
      }).finally(() => { b.craftLoading = false; });
    }
    if (b.diver) { b.diver.group.visible = diving; b.diver.update(1); }
    if (b.craft) { b.craft.group.visible = !diving; b.craft.update(dt, 0.8); }
    b.group.rotation.set(pitch, yaw, roll, 'YXZ');
  }

  private dropTag(b: Body): void { if (!b.tag) return; b.group.remove(b.tag); b.tag.material.map?.dispose(); b.tag.material.dispose(); b.tag = null; }
  private undress(b: Body): void { if (!b.av) return; b.group.remove(b.av.root); b.av.dispose?.(); free(b.av.root); b.av = null; b.card = undefined; }
  private drop(id: string, b: Body): void {
    this.dropTag(b); this.undress(b); this.group.remove(b.group); this.bodies.delete(id);
    for (const c of b.stand.children) ((c as THREE.Mesh).material as THREE.Material).dispose();
    if (b.craft) free(b.craft.group);
  }
}
/** Skinned copies share the body's geometry and textures with the player's own avatar, so only the bone textures are theirs to free. */
function free(root: THREE.Object3D): void { root.traverse(o => { (o as THREE.SkinnedMesh).skeleton?.dispose?.(); }); }

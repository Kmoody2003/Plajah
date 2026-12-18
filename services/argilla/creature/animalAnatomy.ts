/**
 * animalAnatomy.ts — Species-Specific SDF Anatomy Sculptor on top of Argilla's 33-Bone Rig.
 *
 * Extends `buildAnatomy(spec.entry.tune)` with real zoological features baked cleanly into the same
 * connected SDF field so Dogs, Cats, Horses, Cows, Pigs, Sheep & Goats each have unmistakable
 * silhouettes, solid limbs, real hooves/horns/manes/fleece/udders/snouts, and zero floating parts!
 */

import type { ClayPart } from '../bake';
import type { Vec3 } from '../engine';
import { buildAnatomy, type Anatomy, type JointName, type Side } from './anatomy';
import type { AnimalBaseSpec } from '../../../playkit/character/animalLibrary';

const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/**
 * Build an Argilla `Anatomy` enriched with real species-specific SDF anatomy parts
 * (hooves, bull/goat horns, horse mane & tail plume, cow udder/dewlap, pig snout disc & curly tail,
 * floppy dog/pig/sheep ears, sheep wool fleece, goat goatee, sighthound tuck, and barrel rumen torso).
 */
export function buildAnimalAnatomy(spec: AnimalBaseSpec): Anatomy {
  const anatomy = buildAnatomy(spec.entry.tune);
  const f = spec.features;
  const S = anatomy.scale;
  const R = (r: number) => r * S;
  const m = (j: JointName) => anatomy.byName[j].at;
  const parts: ClayPart[] = anatomy.parts;

  const cone = (a: Vec3, ra: number, b: Vec3, rb: number, blend = 0.016) =>
    parts.push({ op: 'add', a, ra: R(ra), b, rb: R(rb), blend: R(blend) });
  const ball = (a: Vec3, ra: number, blend = 0.018) =>
    parts.push({ op: 'add', a, ra: R(ra), blend: R(blend) });
  const carve = (a: Vec3, ra: number, b?: Vec3, rb?: number, blend = 0.014) =>
    parts.push({ op: 'carve', a, ra: R(ra), b, rb: rb === undefined ? undefined : R(rb), blend: R(blend) });

  const headAt = m('head');
  const headR = 0.062 * spec.entry.tune.head;

  // 1. Solid Hooves (Horse, Cow, Pig, Sheep, Goat) — rounds off lower digits into sturdy grounded hooves
  if (f.hooves) {
    for (const s of ['L', 'R'] as Side[]) {
      const fHand = m(`hand${s}` as JointName);
      const fFing = m(`fingers${s}` as JointName);
      const hFoot = m(`foot${s}` as JointName);
      const hToes = m(`toes${s}` as JointName);
      // Forehoof & hindhoof cylinders resting directly down toward floor
      const foreTop = lerp(fHand, fFing, 0.55);
      const foreBot: Vec3 = [fFing[0], Math.min(fFing[1], anatomy.floor + R(0.022)), fFing[2] + R(0.012)];
      cone(foreTop, 0.022, foreBot, 0.026, 0.006);

      const hindTop = lerp(hFoot, hToes, 0.45);
      const hindBot: Vec3 = [hToes[0], Math.min(hToes[1], anatomy.floor + R(0.022)), hToes[2] + R(0.008)];
      cone(hindTop, 0.023, hindBot, 0.027, 0.006);
    }
  }

  // 2. Curved Bull / Cow Horns or Swept-Back Alpine Goat Horns
  if (f.horns === 'bull') {
    for (const sgn of [1, -1]) {
      const base = add(headAt, [sgn * R(headR * 0.62), R(headR * 0.56), -R(headR * 0.04)]);
      const mid = add(base, [sgn * R(headR * 0.92), R(headR * 0.25), R(headR * 0.22)]);
      const tip = add(mid, [sgn * R(headR * 0.26), R(headR * 0.85), R(headR * 0.34)]);
      cone(base, headR * 0.24, mid, headR * 0.15, 0.012);
      cone(mid, headR * 0.15, tip, headR * 0.045, 0.006);
    }
  } else if (f.horns === 'goat') {
    for (const sgn of [1, -1]) {
      const base = add(headAt, [sgn * R(headR * 0.32), R(headR * 0.72), -R(headR * 0.06)]);
      const mid = add(base, [sgn * R(headR * 0.36), R(headR * 0.95), -R(headR * 0.52)]);
      const tip = add(mid, [sgn * R(headR * 0.24), R(headR * 0.36), -R(headR * 0.68)]);
      cone(base, headR * 0.18, mid, headR * 0.11, 0.010);
      cone(mid, headR * 0.11, tip, headR * 0.038, 0.005);
    }
  }

  // 3. Horse Muscular Arched Neck Crest, Flowing Mane & Thick Tail Plume
  if (f.horseMane) {
    const chest = m('chest');
    const neck = m('neck');
    const crest1 = add(chest, [0, R(0.095), R(0.02)]);
    const crest2 = add(neck, [0, R(0.088), -R(0.015)]);
    const crest3 = add(headAt, [0, R(headR * 0.85), -R(headR * 0.38)]);
    // Muscular dorsal equine neck crest
    cone(crest1, 0.042, crest2, 0.038, 0.024);
    cone(crest2, 0.038, crest3, 0.028, 0.020);
    // Sculpted mane drape along right/dorsal edge of neck
    const mane1 = add(crest1, [-R(0.014), R(0.020), 0]);
    const mane2 = add(crest2, [-R(0.022), R(0.022), 0]);
    const mane3 = add(crest3, [-R(0.012), R(0.018), 0]);
    cone(mane1, 0.024, mane2, 0.026, 0.014);
    cone(mane2, 0.026, mane3, 0.018, 0.012);
    // Full flowing equine tail plume hanging down from tail dock
    const t1 = m('tail1'), t2 = m('tail2'), t3 = m('tail3'), tt = m('tailTip');
    cone(t1, 0.030, t2, 0.042, 0.018);
    cone(t2, 0.042, t3, 0.040, 0.014);
    cone(t3, 0.040, add(tt, [0, -R(0.08), -R(0.02)]), 0.022, 0.012);
  }

  // 4. Barrel Body / Ruminant Belly (Cow, Pig, Sheep, Bulldog)
  if (f.barrelBody) {
    const hips = m('hips');
    const spine = m('spine');
    const chest = m('chest');
    const midBelly = add(lerp(hips, spine, 0.55), [0, -R(0.032), 0]);
    const frontBelly = add(lerp(spine, chest, 0.45), [0, -R(0.036), 0]);
    cone(midBelly, 0.118, frontBelly, 0.115, 0.040);
    // Broad flanks
    for (const sgn of [1, -1]) {
      ball(add(spine, [sgn * R(0.046), -R(0.018), 0]), 0.095, 0.036);
    }
  }

  // 5. Cow Ventral Udder & Throat Dewlap
  if (f.cowUdder) {
    const hips = m('hips');
    const spine = m('spine');
    const udderAt = add(lerp(hips, spine, 0.28), [0, -R(0.112), R(0.01)]);
    ball(udderAt, 0.062, 0.020);
    // Subtle teats
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const tTop = add(udderAt, [sx * R(0.024), -R(0.045), sz * R(0.022)]);
        cone(tTop, 0.010, add(tTop, [0, -R(0.024), 0]), 0.007, 0.004);
      }
    }
  }
  if (f.dewlap) {
    const jaw = m('jaw');
    const chest = m('chest');
    const throatA = add(jaw, [0, -R(0.045), R(0.01)]);
    const throatB = add(chest, [0, -R(0.085), R(0.06)]);
    cone(throatA, 0.032, throatB, 0.046, 0.022);
  }

  // 6. Pig Flat Circular Snout Disc & Curly Corkscrew Tail
  if (f.pigSnoutDisc) {
    const muzzleTip = anatomy.byName.muzzle.tip;
    const snoutCenter = add(muzzleTip, [0, -R(0.005), R(0.012)]);
    const snoutFront = add(snoutCenter, [0, 0, R(0.018)]);
    cone(snoutCenter, headR * 0.44, snoutFront, headR * 0.40, 0.006);
    // Paired nostril indentations on the snout disc
    for (const sgn of [1, -1]) {
      carve(add(snoutFront, [sgn * R(headR * 0.14), R(headR * 0.04), R(0.012)]), headR * 0.09, undefined, undefined, 0.004);
    }
  }
  if (f.curlyTail) {
    const t1 = m('tail1');
    const curlUp = add(t1, [0, R(0.038), -R(0.032)]);
    const curlLoop = add(t1, [R(0.024), R(0.056), -R(0.014)]);
    cone(t1, 0.014, curlUp, 0.011, 0.008);
    cone(curlUp, 0.011, curlLoop, 0.009, 0.006);
  }

  // 7. Soft Floppy Drooping Ears (Golden Retriever, Greyhound, Bulldog, Pig, Sheep)
  if (f.floppyEars) {
    for (const sgn of [1, -1]) {
      const earRoot = sgn > 0 ? m('earL') : m('earR');
      const droopMid = add(earRoot, [sgn * R(headR * 0.28), -R(headR * 0.42), R(headR * 0.24)]);
      const droopTip = add(droopMid, [sgn * R(headR * 0.08), -R(headR * 0.44), R(headR * 0.14)]);
      cone(earRoot, headR * 0.24, droopMid, headR * 0.22, 0.014);
      cone(droopMid, headR * 0.22, droopTip, headR * 0.14, 0.010);
    }
  }

  // 8. Dense Cloud-Like Sheep Wool Fleece (thick rounded body wool leaving slender face & lower legs clean)
  if (f.woolFleece) {
    const hips = m('hips');
    const spine = m('spine');
    const chest = m('chest');
    const neck = m('neck');
    const woolNodes: Array<[Vec3, number]> = [
      [add(hips, [0, R(0.015), -R(0.01)]), 0.125],
      [add(spine, [0, R(0.020), 0]), 0.135],
      [add(chest, [0, R(0.018), R(0.01)]), 0.132],
      [add(neck, [0, R(0.012), -R(0.01)]), 0.095],
      [add(lerp(hips, spine, 0.5), [R(0.055), 0, 0]), 0.105],
      [add(lerp(hips, spine, 0.5), [-R(0.055), 0, 0]), 0.105],
      [add(lerp(spine, chest, 0.5), [R(0.058), 0, 0]), 0.108],
      [add(lerp(spine, chest, 0.5), [-R(0.058), 0, 0]), 0.108],
      [add(headAt, [0, R(headR * 0.65), -R(headR * 0.12)]), headR * 0.62], // wool crown poll tuft
    ];
    for (const [pt, rad] of woolNodes) ball(pt, rad, 0.036);
  }

  // 9. Alpine Goat Chin Goatee Beard
  if (f.goatee) {
    const chin = add(m('jaw'), [0, -R(headR * 0.22), R(headR * 0.52)]);
    const tip = add(chin, [0, -R(headR * 0.78), R(headR * 0.12)]);
    cone(chin, headR * 0.18, tip, headR * 0.05, 0.010);
  }

  // 10. Racing Greyhound Deep Thoracic Keel + Dramatic Abdominal Sighthound Tuck
  if (f.sighthoundTuck) {
    const chest = m('chest');
    const spine = m('spine');
    const hips = m('hips');
    // Deep narrow aerodynamic brisket keel
    ball(add(chest, [0, -R(0.055), R(0.02)]), 0.068, 0.026);
    // Clean ventral tuck behind ribs so the waist sweeps upward dramatically!
    const tuckA = add(lerp(spine, hips, 0.35), [0, -R(0.088), 0]);
    const tuckB = add(lerp(spine, hips, 0.85), [0, -R(0.074), 0]);
    carve(tuckA, 0.052, tuckB, 0.048, 0.024);
  }

  return anatomy;
}

/**
 * internalAnatomy.ts — Real 3D Internal Organs & Thoracic/Pelvic Skeletal Core inside Plajah Avatars.
 *
 * Mounts anatomically positioned, skeleton-parented visceral organs directly inside any `bodyContract`
 * human (or quadruped animal!) model so characters carry real living physiology from the inside out:
 *   • Beating Heart (left mediastinum, contracts & expands in real time with live cardiac BPM!)
 *   • Left & Right Lungs + Bronchial Trachea (inflate/deflate with respiratory breath phase!)
 *   • Muscular Diaphragm Dome (descends on inhale, rises on exhale!)
 *   • Liver (right upper quadrant), Stomach (left upper quadrant), Kidneys & Visceral GI Core
 *   • Structural Ribcage, Sternum, Clavicles, Spine Column & Pelvis reference scaffold
 *
 * Hidden by default (`xrayOpacity = 0`, 0 draw cost); dragging the X-Ray Anatomy Cutaway slider turns
 * outer skin/cloth into translucent glass so creators can watch the beating heart, breathing lungs,
 * and internal physiology operating live during Idle, Walk, Run, Jump & Emotional performances!
 */

import * as THREE from 'three';
import type { BodyMap } from './wardrobe/bodyMap';

export interface OrganAnimationInput {
  /** 0..1 instantaneous systolic heart contraction spike (from `HumanPhysiologyLiveState.heartBeatSpike`). */
  heartBeatSpike: number;
  /** 0..1 lung inhalation inflation (from `HumanPhysiologyLiveState.lungInflation`). */
  lungInflation: number;
  /** 0..1 full-body arterial perfusion (brightens vascular organ glow slightly under exertion). */
  bloodPerfusion: number;
}

export class InternalAnatomyRig {
  readonly group = new THREE.Group();
  private readonly attachedToBone: Array<{ node: THREE.Object3D; bone: THREE.Bone }> = [];
  private heartMesh: THREE.Object3D | null = null;
  private lungL: THREE.Object3D | null = null;
  private lungR: THREE.Object3D | null = null;
  private diaphragm: THREE.Object3D | null = null;
  private ribcage: THREE.Object3D | null = null;
  private heartMat: THREE.MeshPhysicalMaterial | null = null;
  private lungMat: THREE.MeshPhysicalMaterial | null = null;
  private baseHeartScale = new THREE.Vector3(1, 1, 1);
  private baseLungScaleL = new THREE.Vector3(1, 1, 1);
  private baseLungScaleR = new THREE.Vector3(1, 1, 1);
  private baseDiaphY = 0;
  private _visible = false;

  /** Build human internal organs parented directly onto the live `bodyContract` skeleton bones. */
  buildForHuman(map: BodyMap): void {
    this.dispose();
    const bones = new Map(map.body.skeleton.bones.map((b) => [b.name, b] as const));
    const upperChest = bones.get('upperChest') ?? bones.get('chest') ?? bones.get('spine');
    const spine = bones.get('spine') ?? bones.get('hips');
    const hips = bones.get('hips');
    if (!upperChest || !spine || !hips) return;

    const J = map.joints;
    const torsoH = Math.max(0.32, (J.neck?.y ?? 1.44) - (J.hips?.y ?? 0.94));
    const shoulderSpan = Math.max(0.24, Math.abs((J.leftUpperArm?.x ?? 0.17) - (J.rightUpperArm?.x ?? -0.17)));
    const ribW = shoulderSpan * 0.40;
    const ribD = ribW * 0.68;

    const attach = (bone: THREE.Bone, worldPos: THREE.Vector3, child: THREE.Object3D) => {
      bone.updateMatrixWorld(true);
      const local = bone.worldToLocal(map.body.localToWorld(worldPos.clone()));
      child.position.copy(local);
      child.visible = this._visible;
      bone.add(child);
      this.attachedToBone.push({ node: child, bone });
    };

    const chestY = J.upperChest?.y ?? ((J.hips?.y ?? 0.94) + torsoH * 0.66);
    const chestZ = J.upperChest?.z ?? 0;
    const spineY = J.spine?.y ?? ((J.hips?.y ?? 0.94) + torsoH * 0.34);
    const hipY = J.hips?.y ?? 0.94;

    // 1. Beating Heart (left-offset mediastinum, anatomical ventricular apex pointing left-inferior-anterior)
    this.heartMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#a61b29'),
      emissive: new THREE.Color('#420810'),
      emissiveIntensity: 0.45,
      roughness: 0.32,
      clearcoat: 0.65,
      clearcoatRoughness: 0.2,
    });
    const heartGroup = new THREE.Group();
    heartGroup.name = 'organ:heart';
    const ventricle = new THREE.Mesh(new THREE.SphereGeometry(ribW * 0.25, 16, 14), this.heartMat);
    ventricle.scale.set(0.88, 1.18, 0.85);
    ventricle.rotation.z = -0.35;
    heartGroup.add(ventricle);
    // Aortic arch rising from superior heart
    const aorta = new THREE.Mesh(new THREE.TorusGeometry(ribW * 0.16, ribW * 0.048, 8, 14, Math.PI * 1.15), this.heartMat);
    aorta.position.set(-ribW * 0.04, ribW * 0.22, -ribW * 0.02);
    aorta.rotation.y = Math.PI * 0.35;
    heartGroup.add(aorta);
    this.heartMesh = heartGroup;
    this.baseHeartScale.set(1, 1, 1);
    attach(upperChest, new THREE.Vector3(ribW * 0.14, chestY - torsoH * 0.06, chestZ + ribD * 0.24), heartGroup);

    // 2. Left & Right Lungs + Bronchial Trachea
    this.lungMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#d47c86'),
      emissive: new THREE.Color('#3b161e'),
      emissiveIntensity: 0.22,
      roughness: 0.48,
      clearcoat: 0.35,
    });
    const lungGeo = new THREE.SphereGeometry(ribW * 0.36, 16, 14);
    const lLung = new THREE.Mesh(lungGeo, this.lungMat);
    lLung.name = 'organ:lungL';
    lLung.scale.set(0.76, 1.42, 0.84);
    this.lungL = lLung;
    this.baseLungScaleL.copy(lLung.scale);
    attach(upperChest, new THREE.Vector3(ribW * 0.44, chestY - torsoH * 0.02, chestZ + ribD * 0.04), lLung);

    const rLung = new THREE.Mesh(lungGeo, this.lungMat);
    rLung.name = 'organ:lungR';
    rLung.scale.set(0.84, 1.46, 0.88); // right lung naturally slightly broader (3 lobes vs 2)
    this.lungR = rLung;
    this.baseLungScaleR.copy(rLung.scale);
    attach(upperChest, new THREE.Vector3(-ribW * 0.44, chestY - torsoH * 0.02, chestZ + ribD * 0.04), rLung);

    // Trachea windpipe
    const tracheaMat = new THREE.MeshStandardMaterial({ color: '#d8c5be', roughness: 0.55 });
    const trachea = new THREE.Mesh(new THREE.CylinderGeometry(ribW * 0.075, ribW * 0.085, torsoH * 0.28, 10), tracheaMat);
    trachea.name = 'organ:trachea';
    attach(upperChest, new THREE.Vector3(0, chestY + torsoH * 0.17, chestZ + ribD * 0.10), trachea);

    // 3. Muscular Diaphragm Dome (separating thorax & abdomen, pistons vertically with breath)
    const diaphMat = new THREE.MeshStandardMaterial({ color: '#9c3a44', roughness: 0.55, side: THREE.DoubleSide });
    const diaph = new THREE.Mesh(new THREE.SphereGeometry(ribW * 0.78, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42), diaphMat);
    diaph.name = 'organ:diaphragm';
    diaph.scale.set(1.0, 0.34, 0.72);
    this.diaphragm = diaph;
    attach(upperChest, new THREE.Vector3(0, chestY - torsoH * 0.24, chestZ + ribD * 0.05), diaph);
    this.baseDiaphY = diaph.position.y;

    // 4. Abdominal Visceral Organs: Liver (right), Stomach (left), Kidneys (posterior), GI Core (lower)
    const liverMat = new THREE.MeshPhysicalMaterial({ color: '#6b2024', roughness: 0.36, clearcoat: 0.5 });
    const liver = new THREE.Mesh(new THREE.SphereGeometry(ribW * 0.38, 14, 12), liverMat);
    liver.name = 'organ:liver';
    liver.scale.set(1.18, 0.62, 0.80);
    liver.rotation.z = 0.22;
    attach(spine, new THREE.Vector3(-ribW * 0.28, spineY + torsoH * 0.10, chestZ + ribD * 0.14), liver);

    const stomachMat = new THREE.MeshPhysicalMaterial({ color: '#c46c6a', roughness: 0.45, clearcoat: 0.3 });
    const stomach = new THREE.Mesh(new THREE.SphereGeometry(ribW * 0.28, 14, 12), stomachMat);
    stomach.name = 'organ:stomach';
    stomach.scale.set(0.88, 1.12, 0.78);
    stomach.rotation.z = -0.4;
    attach(spine, new THREE.Vector3(ribW * 0.30, spineY + torsoH * 0.06, chestZ + ribD * 0.12), stomach);

    const kidneyMat = new THREE.MeshStandardMaterial({ color: '#5c1f29', roughness: 0.42 });
    const kidneyGeo = new THREE.SphereGeometry(ribW * 0.14, 10, 10);
    for (const sgn of [-1, 1]) {
      const k = new THREE.Mesh(kidneyGeo, kidneyMat);
      k.name = sgn > 0 ? 'organ:kidneyL' : 'organ:kidneyR';
      k.scale.set(0.75, 1.25, 0.65);
      attach(spine, new THREE.Vector3(sgn * ribW * 0.32, spineY - torsoH * 0.04, chestZ - ribD * 0.26), k);
    }

    const giMat = new THREE.MeshPhysicalMaterial({ color: '#c98a7c', roughness: 0.52, clearcoat: 0.2 });
    const giCore = new THREE.Mesh(new THREE.TorusKnotGeometry(ribW * 0.30, ribW * 0.095, 36, 8, 2, 3), giMat);
    giCore.name = 'organ:intestines';
    giCore.scale.set(1.05, 0.78, 0.65);
    attach(hips, new THREE.Vector3(0, hipY + torsoH * 0.10, chestZ + ribD * 0.12), giCore);

    // 5. Structural Translucent Ribcage, Sternum, Spine Column & Pelvis Bowl
    const boneMat = new THREE.MeshStandardMaterial({
      color: '#e8e2d5',
      roughness: 0.48,
      metalness: 0.04,
      transparent: true,
      opacity: 0.62,
    });
    const ribGroup = new THREE.Group();
    ribGroup.name = 'organ:ribcage';
    for (let r = 0; r < 7; r++) {
      const frac = r / 6;
      const rx = ribW * (0.72 + Math.sin(frac * Math.PI) * 0.24);
      const rz = ribD * (0.70 + Math.sin(frac * Math.PI) * 0.26);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1, 0.055, 6, 20), boneMat);
      ring.rotation.x = Math.PI / 2 + 0.12;
      ring.scale.set(rx, rz, rx);
      ring.position.set(0, (0.5 - frac) * torsoH * 0.38, 0);
      ribGroup.add(ring);
    }
    const sternum = new THREE.Mesh(new THREE.BoxGeometry(ribW * 0.16, torsoH * 0.30, ribW * 0.06), boneMat);
    sternum.position.set(0, torsoH * 0.03, ribD * 0.86);
    ribGroup.add(sternum);
    this.ribcage = ribGroup;
    attach(upperChest, new THREE.Vector3(0, chestY - torsoH * 0.02, chestZ), ribGroup);

    const spineCol = new THREE.Mesh(new THREE.CylinderGeometry(ribW * 0.11, ribW * 0.14, torsoH * 0.92, 10), boneMat);
    spineCol.name = 'organ:spine';
    attach(spine, new THREE.Vector3(0, hipY + torsoH * 0.46, chestZ - ribD * 0.56), spineCol);

    const pelvis = new THREE.Mesh(new THREE.TorusGeometry(ribW * 0.74, ribW * 0.14, 8, 18), boneMat);
    pelvis.name = 'organ:pelvis';
    pelvis.rotation.x = Math.PI / 2 + 0.28;
    pelvis.scale.set(1.08, 0.72, 1.0);
    attach(hips, new THREE.Vector3(0, hipY - torsoH * 0.04, chestZ - ribD * 0.08), pelvis);
  }

  /** Build species-scaled internal organs (Heart, Lungs, Rumen/Stomach, Liver, Ribcage) inside an Argilla animal! */
  buildForAnimal(
    bonesByName: Map<string, THREE.Bone>,
    scaleUnit: number,
    isRuminant = false,
  ): void {
    this.dispose();
    const chest = bonesByName.get('chest') ?? bonesByName.get('spine');
    const spine = bonesByName.get('spine') ?? bonesByName.get('hips');
    if (!chest || !spine) return;

    const u = Math.max(0.05, scaleUnit);
    const attach = (bone: THREE.Bone, offset: THREE.Vector3, child: THREE.Object3D) => {
      child.position.copy(offset);
      child.visible = this._visible;
      bone.add(child);
      this.attachedToBone.push({ node: child, bone });
    };

    this.heartMat = new THREE.MeshPhysicalMaterial({
      color: '#a81c2c', emissive: '#450810', emissiveIntensity: 0.5, roughness: 0.3, clearcoat: 0.65,
    });
    const heart = new THREE.Mesh(new THREE.SphereGeometry(u * 0.34, 14, 12), this.heartMat);
    heart.name = 'animalOrgan:heart';
    heart.scale.set(0.88, 1.15, 0.95);
    this.heartMesh = heart;
    this.baseHeartScale.copy(heart.scale);
    attach(chest, new THREE.Vector3(u * 0.12, -u * 0.16, u * 0.14), heart);

    this.lungMat = new THREE.MeshPhysicalMaterial({
      color: '#d87b86', emissive: '#3d151e', emissiveIntensity: 0.25, roughness: 0.45, clearcoat: 0.3,
    });
    const lungGeo = new THREE.SphereGeometry(u * 0.42, 14, 12);
    const lL = new THREE.Mesh(lungGeo, this.lungMat);
    lL.scale.set(0.75, 0.85, 1.38);
    this.lungL = lL; this.baseLungScaleL.copy(lL.scale);
    attach(chest, new THREE.Vector3(u * 0.42, u * 0.04, -u * 0.06), lL);

    const lR = new THREE.Mesh(lungGeo, this.lungMat);
    lR.scale.set(0.78, 0.88, 1.42);
    this.lungR = lR; this.baseLungScaleR.copy(lR.scale);
    attach(chest, new THREE.Vector3(-u * 0.42, u * 0.04, -u * 0.06), lR);

    // Liver + Stomach (or large multi-chamber Rumen for cows, sheep & goats!)
    const liver = new THREE.Mesh(new THREE.SphereGeometry(u * 0.38, 12, 10), new THREE.MeshPhysicalMaterial({ color: '#6b2024', roughness: 0.38 }));
    liver.scale.set(1.1, 0.68, 0.78);
    attach(spine, new THREE.Vector3(-u * 0.22, -u * 0.06, u * 0.30), liver);

    const stomach = new THREE.Mesh(
      new THREE.SphereGeometry(u * (isRuminant ? 0.62 : 0.36), 14, 12),
      new THREE.MeshPhysicalMaterial({ color: isRuminant ? '#b88578' : '#c46c6a', roughness: 0.48 }),
    );
    stomach.name = isRuminant ? 'animalOrgan:rumen' : 'animalOrgan:stomach';
    stomach.scale.set(isRuminant ? 1.05 : 0.88, 0.86, isRuminant ? 1.45 : 1.05);
    attach(spine, new THREE.Vector3(u * 0.16, -u * 0.14, -u * 0.10), stomach);

    const boneMat = new THREE.MeshStandardMaterial({ color: '#e8e2d5', roughness: 0.48, transparent: true, opacity: 0.58 });
    const ribs = new THREE.Group();
    for (let r = 0; r < 6; r++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(u * 0.78, u * 0.045, 6, 16), boneMat);
      ring.position.set(0, -u * 0.04, (0.45 - r / 5) * u * 1.1);
      ring.scale.set(0.88, 1.05, 1.0);
      ribs.add(ring);
    }
    this.ribcage = ribs;
    attach(chest, new THREE.Vector3(0, 0, 0), ribs);
  }

  setVisible(on: boolean): void {
    this._visible = on;
    for (const { node } of this.attachedToBone) node.visible = on;
  }

  get visible(): boolean { return this._visible; }

  /** Animate live heartbeat contraction, lung expansion, diaphragmatic excursion & vascular perfusion! */
  update(inp: OrganAnimationInput): void {
    if (!this._visible) return;
    const beat = Math.max(0, Math.min(1, inp.heartBeatSpike));
    const inf = Math.max(0, Math.min(1, inp.lungInflation));
    const perf = Math.max(0, Math.min(1, inp.bloodPerfusion));

    if (this.heartMesh) {
      // Real systolic ventricular squeeze: sharp contraction + rebound expansion!
      const s = 1 + beat * 0.16;
      this.heartMesh.scale.set(this.baseHeartScale.x * s, this.baseHeartScale.y * (1 - beat * 0.06), this.baseHeartScale.z * s);
    }
    if (this.heartMat) {
      this.heartMat.emissiveIntensity = 0.35 + beat * 0.55 + perf * 0.30;
    }
    if (this.lungL && this.lungR) {
      const lx = 1 + inf * 0.12, ly = 1 + inf * 0.08, lz = 1 + inf * 0.11;
      this.lungL.scale.set(this.baseLungScaleL.x * lx, this.baseLungScaleL.y * ly, this.baseLungScaleL.z * lz);
      this.lungR.scale.set(this.baseLungScaleR.x * lx, this.baseLungScaleR.y * ly, this.baseLungScaleR.z * lz);
    }
    if (this.lungMat) {
      this.lungMat.emissiveIntensity = 0.16 + inf * 0.16 + perf * 0.14;
    }
    if (this.diaphragm) {
      // Diaphragm flattens downward on inhalation and domes upward on exhalation
      this.diaphragm.position.y = this.baseDiaphY - inf * 0.022;
      this.diaphragm.scale.y = 0.34 - inf * 0.08;
    }
    if (this.ribcage) {
      const rx = 1 + inf * 0.045;
      this.ribcage.scale.set(rx, 1 + inf * 0.02, rx);
    }
  }

  get organCount(): number { return this.attachedToBone.length; }

  dispose(): void {
    for (const { node } of this.attachedToBone) {
      node.removeFromParent();
      node.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) {
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else (m.material as THREE.Material | undefined)?.dispose();
        }
      });
    }
    this.attachedToBone.length = 0;
    this.heartMesh = null;
    this.lungL = null;
    this.lungR = null;
    this.diaphragm = null;
    this.ribcage = null;
    this.heartMat = null;
    this.lungMat = null;
  }
}

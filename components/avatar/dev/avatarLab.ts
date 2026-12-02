// Avatar lab (avatar-lab.vite.config.mjs, :4397). In the page console, or via window.avatarLab:
//   await avatarLab.build('m-adult')   // base body.glb → rig builder → body.vrm (+ build.json) in the bases folder
//   await avatarLab.sheet('m-adult')   // expression sheet + MediaPipe read-back → sheet.jpg, sheet.json
//   await avatarLab.all()              // every base that has a body.glb
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildVtuberRig } from '../../../services/vtuber/rigBuilder/buildVtuberRig';
import { exportVrm } from '../../../services/vtuber/rigBuilder/vrmExport';
import { sheet as expressionSheet } from '../../taleo/dev/vtuberRigLab';

const BASES = ['f-adult', 'm-adult', 'f-athletic', 'm-athletic', 'f-full', 'm-full', 'f-elder', 'm-elder'];
const url = (id: string, name: string) => `/__bases/${id}/${name}`;
const save = (id: string, name: string, body: BodyInit) => fetch(url(id, name), { method: 'POST', body });
const log = (msg: string) => { const el = document.getElementById('log'); if (el) el.textContent = `${msg}\n${el.textContent}`.slice(0, 4000); console.log(msg); };

export async function build(id: string) {
  const t0 = performance.now();
  let report: unknown;
  try {
    const meta = { name: `Plajah base ${id}`, authors: ['Plajah'] };
    // MakeHuman bodies arrive with their face shapes baked from MakeHuman's expression units: straight to VRM.
    // Bodies without a face (art / image-to-3D characters) go through the rig builder's face fit.
    const gltf = await new GLTFLoader().loadAsync(url(id, 'body.glb'));
    let faceShapes = 0;
    gltf.scene.traverse((o: any) => { if (o.morphTargetDictionary) faceShapes = Math.max(faceShapes, Object.keys(o.morphTargetDictionary).length); });
    if (faceShapes >= 30) {
      const vrm = await exportVrm(gltf.scene, meta);
      await save(id, 'body.vrm', vrm);
      report = { ok: true, path: 'baked-face', faceShapes, bytes: vrm.byteLength, ms: Math.round(performance.now() - t0) };
    } else {
      const r = await buildVtuberRig(url(id, 'body.glb'), meta, { existingEyeOpenings: true });
      await save(id, 'body.vrm', r.vrm);
      report = { ok: true, path: 'rig-builder', ...r.report, ms: Math.round(performance.now() - t0) };
    }
  } catch (e: any) {
    report = { ok: false, error: String(e?.stack || e).slice(0, 1500), ms: Math.round(performance.now() - t0) };
  }
  await save(id, 'build.json', JSON.stringify(report, null, 1));
  log(`${id} build: ${JSON.stringify(report).slice(0, 300)}`);
  return report;
}

export async function sheet(id: string) {
  const scores = await expressionSheet(id, { url: url(id, 'body.vrm'), save: (jpg) => save(id, 'sheet.jpg', jpg) });
  await save(id, 'sheet.json', JSON.stringify(scores, null, 1));
  log(`${id} sheet: ${JSON.stringify(scores).slice(0, 300)}`);
  return scores;
}

export async function all(ids = BASES) {
  const out: Record<string, unknown> = {};
  for (const id of ids) out[id] = { build: await build(id), sheet: await sheet(id).catch((e) => String(e)) };
  return out;
}

/** Does gaze turn the real eye bones? Returns the raw and normalized leftEye rotation change (degrees) for yaw 25°. */
export async function gazeProbe(id: string) {
  const { loadVrmRig } = await import('../../../services/halloween/ravencrestCastStage');
  const rig: any = await loadVrmRig(url(id, 'body.vrm'));
  const vrm = rig.vrm;
  const raw = vrm.humanoid.getRawBoneNode('leftEye'), norm = vrm.humanoid.getNormalizedBoneNode('leftEye');
  const q0 = raw.quaternion.clone(), n0 = norm.quaternion.clone();
  vrm.lookAt.yaw = 25; vrm.lookAt.pitch = 0; vrm.lookAt.update(1 / 30);
  const deg = (a: any, b: any) => +(a.angleTo(b) * 180 / Math.PI).toFixed(2);
  // Close-up of the eyes, straight ahead and turned, side by side → gaze.jpg
  const THREE = await import('three');
  const shots: HTMLCanvasElement[] = [];
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0x6a6a70);
  scene.add(new THREE.AmbientLight(0xffffff, 1.5)); const key = new THREE.DirectionalLight(0xffffff, 2.5); key.position.set(0.3, 1.8, 3); scene.add(key);
  scene.add(rig.root); rig.root.updateMatrixWorld(true);
  const { frontCamera } = await import('../../../services/vtuber/rigBuilder/anchorFit');
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(400, 200);
  let body: any = null;
  rig.root.traverse((o: any) => { if (o.isSkinnedMesh && (o.name === 'Body' || !body)) body = o; });
  const { poseStageRig } = await import('../../../services/halloween/ravencrestCastStage');
  const { NEUTRAL_FACE } = await import('../../../services/halloween/castFaceRig');
  for (const blend of [{}, { eyeLookOutLeft: 1, eyeLookInRight: 1 }, { eyeLookInLeft: 1, eyeLookOutRight: 1 }]) {
    rig.blend = blend; rig.expression = { ...NEUTRAL_FACE };
    for (let k = 0; k < 3; k++) poseStageRig(rig, 1 / 30, { yaw: 0, pitch: 0, roll: 0 }, 0);
    rig.root.updateMatrixWorld(true);
    const cam = frontCamera(rig.head, body);
    const eye = new THREE.Vector3(); raw.getWorldPosition(eye);
    cam.fov /= 3.2; cam.aspect = 2; cam.lookAt(eye.x - 0.03 * Math.sign(eye.x), eye.y, eye.z); cam.updateProjectionMatrix();
    r.render(scene, cam); const c = document.createElement('canvas'); c.width = 400; c.height = 200; c.getContext('2d')!.drawImage(r.domElement, 0, 0); shots.push(c);
  }
  const strip = document.createElement('canvas'); strip.width = 1200; strip.height = 200;
  shots.forEach((c, i) => strip.getContext('2d')!.drawImage(c, i * 400, 0));
  await save(id, 'gaze.jpg', await new Promise<Blob>((res) => strip.toBlob((b) => res(b!), 'image/jpeg', 0.9)));
  r.dispose();
  return { raw: deg(q0, raw.quaternion), normalized: deg(n0, norm.quaternion), applier: vrm.lookAt.applier?.constructor?.name };
}

(window as any).avatarLab = { build, sheet, all, gazeProbe };

// Shared reading of the CMU FBX mirror (D:\Plajah Models\mocap\cmu-fbx\animations): world joint positions per frame.
import fs from 'node:fs';
import * as T from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';

export const SOURCE = process.env.CMU_DIR || 'D:/Plajah Models/mocap/cmu-fbx/animations';
export const JOINTS = ['hip', 'chest', 'neck', 'head', 'lShldr', 'lForeArm', 'lHand', 'rShldr', 'rForeArm', 'rHand', 'lThigh', 'lShin', 'lFoot', 'rThigh', 'rShin', 'rFoot'];

export function readTake(take, fps = 30) {
  const b = fs.readFileSync(`${SOURCE}/${take}.fbx`);
  const root = new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), '');
  const clip = root.animations[0];
  const mixer = new T.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const nodes = Object.fromEntries(JOINTS.map((n) => [n, root.getObjectByName(n)]));
  const missing = JOINTS.filter((n) => !nodes[n]);
  const names = [];
  root.traverse((o) => names.push(o.name));
  if (missing.length) throw new Error(`${take}: no ${missing.join(', ')} in ${names.join(' ')}`);
  const frames = [];
  for (let i = 0; i < Math.floor(clip.duration * fps); i++) {
    mixer.setTime(i / fps);
    root.updateMatrixWorld(true);
    frames.push(Object.fromEntries(JOINTS.map((n) => [n, nodes[n].getWorldPosition(new T.Vector3())])));
  }
  return { take, fps, duration: clip.duration, frames };
}

/** leg length of the captured person, used to make every distance body-independent */
export const legLength = (f) => f.lThigh.distanceTo(f.lShin) + f.lShin.distanceTo(f.lFoot);

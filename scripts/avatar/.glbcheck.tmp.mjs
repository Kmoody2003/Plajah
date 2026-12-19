import fs from 'node:fs';
import * as THREE from 'three';
const b = fs.readFileSync(process.argv[2]); const len = b.readUInt32LE(12); const j = JSON.parse(b.slice(20, 20 + len).toString());
const objs = j.nodes.map((n) => { const o = new THREE.Object3D(); o.name = n.name; if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); if (n.matrix) { new THREE.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale); } return o; });
j.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => objs[i].add(objs[c])));
const root = new THREE.Group(); j.scenes[0].nodes.forEach((r) => root.add(objs[r])); root.updateMatrixWorld(true);
for (const nm of ['root', 'Hips', 'Head', 'LeftHand', 'LeftFoot', 'Scene']) { const o = objs.find((x) => x.name === nm); if (o) { const p = new THREE.Vector3(); o.getWorldPosition(p); console.log(nm, p.toArray().map((v) => v.toFixed(3)).join(' '), o.parent?.name); } }
const chain = []; let o = objs.find((x) => x.name === 'Hips'); while (o) { chain.push(`${o.name}[r ${o.quaternion.toArray().map((v)=>v.toFixed(2))} s ${o.scale.toArray().map((v)=>v.toFixed(2))}]`); o = o.parent; } console.log(chain.join(' <- '));

import * as T from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Coordinates measured in the body primitive's bind space. Keep the socket behind
// the breastplate so that the recessed edge stays buried during torso flexion.
export function fitReactor(root: T.Object3D, file: string) {
  const angel = file === 'seraph_9.glb';
  if (!angel && !/^robot_paladin(_armed)?\.glb$/.test(file)) return;
  const chest = root.getObjectByName('Spine2');
  const body = root.getObjectByName(angel ? 'seraph_9_body' : 'robot_paladin_body');
  if (!chest || !body || chest.getObjectByName('SoulCore')) return;
  const socket = new T.Group();
  socket.name = 'SoulCore';
  const radius = angel ? 0.078 : 0.108;
  socket.scale.setScalar(radius);
  socket.position.set(0, angel ? 1.44 : 1.46, angel ? 0.16 : 0.291);
  socket.rotation.x = angel ? 0.38 : 0.09;
  body.add(socket);
  root.updateMatrixWorld(true);
  chest.attach(socket);

  const profile = (pairs: number[][], sides: number) =>
    new T.LatheGeometry(pairs.map(([r,z]) => new T.Vector2(r,z)), sides).rotateX(Math.PI/2);
  const housing = profile([[1,-0.54],[1,0],[0.91,0.09],[0.8,0.09],[0.77,0.04],
    [0.69,0.04],[0.65,0.15],[0.57,0.15],[0.55,0.07]], angel ? 12 : 32);
  const metal = [housing];
  const light = [profile([[0.56,0.03],[0.53,0.14],[0.38,0.21],[0,0.26]], angel ? 8 : 32)];
  const count = angel ? 6 : 8;
  const step = 2*Math.PI/count;
  for (let i=0; i<count; i++) {
    metal.push(new T.BoxGeometry(0.19,0.085,0.09).translate(0.82,0,0.105).rotateZ(step*i));
    light.push(new T.TorusGeometry(0.734,0.021,5,8,step-0.2).translate(0,0,0.072).rotateZ(step*i+0.1));
  }
  const ring = new T.Mesh(mergeGeometries(metal), new T.MeshStandardMaterial({
    color: angel ? 0x98becd : 0xd6aa63, metalness: 0.86, roughness: 0.28,
  }));
  const lens = new T.Mesh(mergeGeometries(light), new T.MeshStandardMaterial({
    color: 0xb8fbff, emissive: 0x22e6ff, emissiveIntensity: 1.75, roughness: 0.16,
  }));
  ring.name = 'ReactorBezel';
  lens.name = 'ReactorGlass';
  socket.add(ring, lens);
}

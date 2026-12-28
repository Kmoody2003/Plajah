import * as THREE from 'three';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { bothEyes, edges, eyeFromMiddle, middleView, type EyeView } from '../../../../playkit/xr/eyes';

const deg = (a: number): number => Math.tan(a * Math.PI / 180);
/** a Quest 3S like eye: further out than in */
const eye = (right: boolean): EyeView => { const l = -deg(right ? 40 : 54), r = deg(right ? 54 : 40); return { projection: new THREE.Matrix4().makePerspective(l * 0.1, r * 0.1, deg(48) * 0.1, -deg(51) * 0.1, 0.1, 1000).elements, fromMiddle: new THREE.Matrix4().makeTranslation(right ? 0.0315 : -0.0315, 0, 0) }; };
const eyes = [eye(false), eye(true)];

describe('both eyes in one pass', () => {
  it('puts every point where that eye alone would see it', () => {
    for (const [near, far, scale] of [[0.25, 18000, 1], [180, 80000, 1500]]) {
      const middle = middleView(eyes, near, far);
      for (const e of eyes) for (const p of [[0.4, -0.3, -1.5], [-30, 8, -60], [900, 100, -4000]]) {
        const at = new THREE.Vector4(p[0] * scale, p[1] * scale, p[2] * scale, 1);
        const [l, r, b, t] = edges(e.projection), own = new THREE.Matrix4().makePerspective(l * near, r * near, t * near, b * near, near, far);
        const want = at.clone(); want.x -= e.fromMiddle.elements[12] * scale; want.applyMatrix4(own);
        const got = at.clone().applyMatrix4(middle).applyMatrix4(eyeFromMiddle(e, middle, near, far, scale));
        assert.ok(Math.abs((got.x / got.w) - (want.x / want.w)) < 1e-4); assert.ok(Math.abs((got.y / got.w) - (want.y / want.w)) < 1e-4); assert.ok(Math.abs((got.z / got.w) - (want.z / want.w)) < 1e-4);
      }
    }
  });
  it('has a middle view that holds all both eyes see', () => {
    const [l, r, b, t] = edges(middleView(eyes, 0.25, 1000).elements);
    for (const e of eyes) { const k = edges(e.projection); assert.ok(l < k[0]); assert.ok(r > k[1]); assert.ok(b < k[2]); assert.ok(t > k[3]); }
  });
  it('changes a vertex shader only at its end, with the layout after every extension', () => {
    const out = bothEyes('#version 300 es\n#extension GL_ANGLE_multi_draw : require\nprecision highp float;\nin vec3 position;\nvoid main() {\n gl_Position = vec4(position, 1.0);\n}\n')!;
    const l = out.split('\n'); assert.equal(l[0], '#version 300 es');
    assert.ok(l.findIndex((x) => x.startsWith('layout(num_views')) > l.map((x) => x.startsWith('#extension')).lastIndexOf(true));
    assert.ok(out.includes('void pkOneEye()')); assert.equal(out.match(/void\s+main\s*\(/g)!.length, 1); assert.ok(out.includes('gl_ViewID_OVR'));
  });
  it('leaves picture shaders alone', () => { assert.equal(bothEyes('#version 300 es\nout vec4 c;\nvoid main() { c = vec4(1.0); }'), null); });
});

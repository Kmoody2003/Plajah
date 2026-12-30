// A material's own list of what it puts in a picture's extra layers (normal, roughness, motion): see-through sprites and sheets leave what is behind them alone.
//
// It used to be handed over only "while a picture with layers is being drawn", which was asked of the renderer at the moment the shader was built. Shaders are built between frames now
// (backgroundCompile.ts), where the answer is no: every puff of spray, smoke and dust was built without its list and stamped its whole square into the layers, a dark rectangle round each
// one on the road (2026-12-30). Here the list belongs to the material and looks at the picture the shader is being built FOR (`builder.renderer`): with layers three merges it into the
// picture's own list, and never asks this node to build itself. Without them (a reflection probe, a direct draw) three takes this node as the whole output: then it is the colour alone.
import * as THREE from 'three/webgpu';
import { vec4 } from 'three/tsl';

const STRUCT = Object.getPrototypeOf(THREE.MRTNode.prototype) as { setup(b: unknown): unknown };

export class OwnLayersNode extends THREE.MRTNode {
  static get type(): string { return 'OwnLayersNode'; }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  constructor(outputs: Record<string, any>) { super(outputs as any); }
  setup(builder: any): any {
    const me = this as any;
    me.members = [vec4(me.outputNodes.output)];
    return STRUCT.setup.call(this, builder);
  }
}
export const ownLayers = (outputs: Record<string, any>): OwnLayersNode => new OwnLayersNode(outputs);

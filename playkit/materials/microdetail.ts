import { float, fwidth, length, smoothstep } from 'three/tsl';

// Use continuous coordinates before hashing or quantization. Derivatives already
// include camera zoom, projection, device resolution and surface foreshortening.
export function microdetailVisibility(coordinates: import('three/webgpu').Node<'vec3'>, cellsPerUnit: number) {
  const footprint = length(fwidth(coordinates)).mul(cellsPerUnit);
  return float(1).sub(smoothstep(float(0.35), float(1), footprint));
}


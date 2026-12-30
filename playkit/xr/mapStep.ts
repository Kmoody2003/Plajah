/** a stick's push over the map: up is away from the player, whichever way they look */
export function mapStep(x: number, y: number, facing: number, metres: number): { x: number; z: number } {
  const n = Math.hypot(x, y); if (n < 0.15) return { x: 0, z: 0 };
  const k = metres * Math.min(1, (n - 0.15) / 0.8) / n, c = Math.cos(facing), s = Math.sin(facing); return { x: (x * c + y * s) * k, z: (y * c - x * s) * k };
}

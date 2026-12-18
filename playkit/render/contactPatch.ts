// Draw a soft, centered contact patch into a baked transparency map. No per-frame work.
// Coordinates are fractions of the plane, with +Z running down the canvas for a floor rotated -90° on X.
export function contactPatch(ctx: CanvasRenderingContext2D, x: number, y: number,
  radiusX: number, radiusY: number, opacity: number, core = 0.22): void {
  ctx.save();
  ctx.translate(x * ctx.canvas.width, y * ctx.canvas.height);
  ctx.scale(radiusX * ctx.canvas.width, radiusY * ctx.canvas.height);
  const fade = ctx.createRadialGradient(0, 0, core, 0, 0, 1);
  fade.addColorStop(0, 'rgba(0,0,0,' + opacity + ')');
  fade.addColorStop(0.55, 'rgba(0,0,0,' + opacity * 0.48 + ')');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

export function floorUV(x: number, z: number, width: number, depth: number): [number, number] {
  return [0.5 + x / width, 0.5 + z / depth];
}

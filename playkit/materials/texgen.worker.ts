// Worker side of playkit/materials/library.ts: generate one material's maps and hand the buffers back (transferred).
import { generateMaterial, type MaterialId } from './texgen';

self.onmessage = (e: MessageEvent<{ id: MaterialId; res: number }>) => {
  try {
    const m = generateMaterial(e.data.id, e.data.res);
    (self as unknown as Worker).postMessage(m, [m.albedo.buffer, m.normal.buffer, m.orm.buffer]);
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: String((err as Error)?.message ?? err) });
  }
};

// Builds the city register off the main thread (about a second and a half of work) and posts it back; the game wraps it in a LifeSim.
import { lifeFromFiles, type LifeFiles } from './index';

self.onmessage = (e: MessageEvent<{ files: LifeFiles; seed?: string }>) => {
  try { const life = lifeFromFiles(e.data.files, e.data.seed); (self as unknown as Worker).postMessage({ ok: true, reg: life.reg }); }
  catch (err) { (self as unknown as Worker).postMessage({ ok: false, error: String(err) }); }
};

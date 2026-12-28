// carParts.worker.ts: a car's body made on another core (carPartsBuild.ts)
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { buildCarParts, packParts, type CarPartsJob } from './carPartsBuild';
const loader = new GLTFLoader(), port = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: unknown, t?: Transferable[]): void };
port.onmessage = (e): void => {
  const { id, job } = e.data as { id: number; job: CarPartsJob };
  void (async () => {
    try {
      const steps = buildCarParts((await loader.loadAsync(job.url)).scene, job); let r = steps.next(); while (!r.done) r = steps.next();
      const { geos, transfer } = packParts(r.value); port.postMessage({ id, geos }, transfer);
    } catch (err) { port.postMessage({ id, error: String((err as Error)?.message ?? err) }); }
  })();
};

// Writes the STEP file off the main thread.
import { assemblyStep } from './toStep';
const post = (m: unknown, move: Transferable[] = []) => (self as unknown as Worker).postMessage(m, move);
self.onmessage = (e: MessageEvent) => { try { const r = assemblyStep(e.data.asm, f => post({ progress: f })); post({ done: r }, [r.bytes.buffer]); } catch (x) { post({ failed: x instanceof Error ? x.message : 'The STEP file could not be made.' }); } };

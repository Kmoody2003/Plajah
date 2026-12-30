// The clash check off the main thread.
import { findClashes } from './clash';
self.onmessage = (e: MessageEvent) => { try { const { shapes, parts, n } = e.data; let last = 0; (self as unknown as Worker).postMessage({ n, clashes: findClashes(new Map(shapes), parts, f => { if (f - last > 0.05) { last = f; (self as unknown as Worker).postMessage({ n, progress: f }); } }) }); } catch (x) { (self as unknown as Worker).postMessage({ n: e.data?.n, failed: x instanceof Error ? x.message : 'The check could not finish.' }); } };

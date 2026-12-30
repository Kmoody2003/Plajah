// The strength check off the main thread: quick answers first, then part by part.
import { checkStrength } from './strength';
const post = (m: unknown) => (self as unknown as Worker).postMessage(m);
self.onmessage = (e: MessageEvent) => { try { const a = checkStrength(e.data.asm, (x, share) => post({ answer: x, share })); post({ answer: a, share: 1, done: true }); } catch (x) { post({ failed: x instanceof Error ? x.message : 'This could not be worked out.' }); } };

// Runs the table checks off the main thread. The data stays in this browser.
import { checkTable, type Column } from './dataCheck';
self.onmessage = (e: MessageEvent<{ cols: Column[] }>) => {
  try {
    const report = checkTable(e.data.cols, { onProgress: p => (self as any).postMessage({ progress: p }) });
    (self as any).postMessage({ report });
  } catch (err: any) { (self as any).postMessage({ error: String(err?.message || err) }); }
};

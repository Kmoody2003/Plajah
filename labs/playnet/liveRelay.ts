// Stands in for the live relay (services/liveMuxRelayServer.ts): speaks its protocol, keeps the WebM it is sent and times each piece. Nothing leaves this computer.
//   npx tsx labs/playnet/liveRelay.ts <file.webm> [port]
import { WebSocketServer } from 'ws';
import { createWriteStream } from 'node:fs';
const [file = 'live.webm', port = '4351'] = process.argv.slice(2), wss = new WebSocketServer({ port: +port, host: '127.0.0.1' });
wss.on('connection', ws => {
  const out = createWriteStream(file); let n = 0, at = 0, bytes = 0, last = 0, t0 = 0; const gaps: number[] = [];
  ws.on('message', (d, bin) => {
    if (!bin) { const m = JSON.parse(String(d)); if (m.type === 'hello') { console.log('hello', m.mime, m.fps); at = performance.now(); ws.send(JSON.stringify({ type: 'ready' })); } else console.log(m.type); return; }
    const b = d as Buffer, now = performance.now(); if (n++) gaps.push(now - last); else { t0 = now; console.log('first piece after', (now - at).toFixed(0), 'ms'); } last = now; bytes += b.length; out.write(b);
  });
  ws.on('close', () => { out.end(); gaps.sort((a, b) => a - b); console.log(`pieces ${n}, ${(bytes / 1e6).toFixed(2)} MB, ${((last - t0) / 1000).toFixed(1)} s, ${(bytes * 8 / Math.max(1, last - t0) / 1000).toFixed(2)} Mbps, gap median ${gaps[gaps.length >> 1]?.toFixed(0)} worst ${gaps[gaps.length - 1]?.toFixed(0)} ms`); });
});
console.log('relay on', port); setTimeout(() => process.exit(0), 20 * 60_000);

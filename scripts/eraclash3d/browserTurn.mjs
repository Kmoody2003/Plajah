// Headless Chrome runs on this machine take turns (D:/plajah-tmp/browserlock): waits for the turn, gives it back on exit.
// Without the lock tool, or with ERA_NOLOCK=1 inside a run that already holds the turn, it does nothing.
import { existsSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
const LOCK = 'D:/plajah-tmp/browserlock/lock.mjs';
export async function browserTurn(name = `era-arch-${process.pid}`) {
  if (process.env.ERA_NOLOCK || !existsSync(LOCK)) return;
  let wait; const give = () => { wait?.kill(); spawnSync(process.execPath, [LOCK, 'release', name]); };
  process.on('exit', give); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
  await new Promise((ok, no) => (wait = spawn(process.execPath, [LOCK, 'acquire', name], { stdio: 'ignore' })).on('exit', (c) => c ? no(new Error('no browser turn')) : ok()));
}

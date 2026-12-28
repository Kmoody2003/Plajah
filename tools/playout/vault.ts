// Writes a channel's media.json from the film vault: our own masters, one folder per film with video.mp4 in it.
//   npx tsx tools/playout/vault.ts <vault folder> <channel folder> [filler.mp4] [video id=D:/file.mp4 ...] [--disk D:/air]
// With --disk the vault is where films come from: each gets a place in that folder, and the server's mover copies it there in time.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { filmClearanceFor } from '../../data/filmRights';
import { HORROR_CLASSICS_WITHDRAWN } from '../../data/horrorClassicsChannel';
const args = process.argv.slice(2); const d = args.indexOf('--disk'); const disk = d >= 0 ? args.splice(d, 2)[1]?.replaceAll('\\', '/').replace(/\/$/, '') : '';
const [vault, dir, filler, ...extra] = args;
if (!vault || !dir) { console.error('vault <vault folder> <channel folder> [filler.mp4]'); process.exit(2); }
// Proper titles, and years for the rights check, from the film catalog's own entries.
const titles: Record<string, string> = {}, years: Record<string, string> = {};
for (const f of ['services/archiveContentService.ts', 'services/filmIngestSources.ts', 'data/halloweenStoryIntel.ts']) {
  if (!existsSync(f)) continue;
  let id = '';
  for (const line of readFileSync(f, 'utf8').split('\n')) {
    const i = /(?:identifier|id): *['"]([^'"]+)['"]/.exec(line); if (i) id = i[1];
    const t = /\btitle: *(['"])(.*?[^\\])\1/.exec(line); if (t && id && !titles[id]) titles[id] = t[2].replaceAll('\\', '');
    const y = /\byear: *['"]?(\d{4})/.exec(line); if (y && id) years[id] ??= y[1];
  }
}
const probe = resolve('windows-native/third_party/ffmpeg/win-x64/ffprobe.exe');
const file = join(dir, 'media.json');
const media: Record<string, { path: string; from?: string; seconds?: number; title?: string }> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
let n = 0, held = 0;
const mine = new Set(extra.map(e => e.slice(0, e.indexOf('='))));
const files = [...readdirSync(vault).map(id => [id, join(vault, id, 'video.mp4')]), ...extra.map(e => [e.slice(0, e.indexOf('=')), e.slice(e.indexOf('=') + 1)])];
for (const [id, file] of files) {
  const from = file.replaceAll('\\', '/'); const path = disk ? `${disk}/${id.replace(/[^\w.-]/g, '_')}${/\.\w+$/.exec(from)?.[0] ?? '.mp4'}` : from;
  if (!existsSync(from)) continue; const place = disk ? { path, from } : { path };
  // Not cleared, or taken off: it must not be one click away from air either.
  if (!mine.has(id) && (['WAIT', 'CHECK'].includes(filmClearanceFor({ identifier: id, year: years[id] }).level) || HORROR_CLASSICS_WITHDRAWN.has(id))) { delete media[id]; held++; continue; }
  if (media[id]?.seconds && (media[id].from ?? media[id].path) === from) { media[id] = { ...place, seconds: media[id].seconds, title: titles[id] ?? media[id].title }; n++; continue; }
  try {
    const seconds = Number(execFileSync(probe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', from], { encoding: 'utf8' }));
    if (!(seconds > 0)) throw new Error('no length');
    media[id] = { ...place, seconds, title: titles[id] ?? media[id]?.title }; n++;
  } catch { console.error(`left out, cannot be read: ${id}`); }
}
if (filler) media.filler = { path: filler };
writeFileSync(file, JSON.stringify(media, null, 1));
console.log(`${n} films; ${held} left out because their rights are not clear`);

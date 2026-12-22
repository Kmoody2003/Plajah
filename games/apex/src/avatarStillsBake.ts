// Build-time bake of the menu avatar stills (avatar-stills.html, driven by tools/bakeAvatarStills.mjs): the same stage, lights,
// pose and renderer as the menu (menuAvatar.ts), one picture per roster avatar, named by the look's hash so the game finds it.
import { createMenuAvatar, stillName } from './menuAvatar';
import { ROSTER, type AvatarId } from './avatar/roster';

const q = new URLSearchParams(location.search);
const only = q.get('only');
const ids = ROSTER.filter((r) => r.url && (!only || r.id === only)).map((r) => r.id as AvatarId);
const out: { id: AvatarId; name: string; dataUrl: string }[] = [];
const w = window as unknown as { __stills?: typeof out; __stillsDone?: boolean };
w.__stills = out;
const ma = createMenuAvatar({
  weakGpu: () => false,
  visible: () => true,
  idle: () => true,
  openDesigner: () => undefined,
  bake: {
    ids,
    done: (id, dataUrl) => { const name = stillName(id); if (name) out.push({ id, name, dataUrl }); console.log('[bake] still', id, name); },
    settleMs: +(q.get('settle') ?? 2500),
    finish: () => { w.__stillsDone = true; console.log('[bake] done', out.length); },
  },
});
document.body.appendChild(ma.el);

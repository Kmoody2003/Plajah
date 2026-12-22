// The player's avatar on the map screen: standing in an idle pose over the bottom-right of the map, with the
// player's stats underneath. A live 3D render on its own small transparent canvas (breathing, blinking, hair),
// or, when the GPU is too weak for a second live view, a still image of the same posed avatar, rendered once.

import * as THREE from 'three';
import { ROSTER, hasPickedAvatar, isUnlocked, loadRosterAvatar, onPickedAvatar, pickedAvatar, setPickedAvatar, unlocksReady, type AvatarId, type RosterAvatar } from './avatar/roster';
import { onUnlocks } from './avatar/unlocks';
import { AVATAR_STORAGE_KEY } from '../../../playkit/avatar/bodyKit';
import { resolveGamerToken } from './onlineMultiplayer';

// Plajah games show the player's account profile photo as their avatar picture until they pick an avatar or design their own.
// Signed out, no photo (children's cards carry none), or the photo won't load: the default avatar's picture instead.
function hasCustomLook(): boolean { try { return localStorage.getItem(AVATAR_STORAGE_KEY) !== null; } catch { return false; } }
async function accountPhoto(): Promise<string | null> {
  try {
    const tok = await resolveGamerToken(2500);
    if (!tok) return null;
    const r = await fetch('/api/gamer/me', { headers: { Authorization: `Bearer ${tok}` } });
    if (!r.ok) return null;
    const url = ((await r.json()) as { profile?: { photo?: string } }).profile?.photo ?? '';
    return /^(https?:\/\/|\/)/.test(url) ? url : null;
  } catch { return null; }
}

// The still picture is cached per avatar look: building the player's avatar (garments, hair atlas, skin) is ~10 s of main-thread
// work, so a return visit shows the cached PNG at once and never builds it. The key changes with the model URL, the saved look
// (the Character Designer's config) and STILL_VERSION (bump it when the menu framing or lighting changes). ?avatarStill=fresh skips it.
const STILL_VERSION = 1;
const STILL_CACHE = 'apex-avatar-stills';
const stillBypass = typeof location !== 'undefined' && /[?&]avatarStill=fresh(?:&|$)/.test(location.search);
/** the look's hash: the cache key and the baked file's name (tools/bakeAvatarStills.mjs) both carry it, so a stale bake is never shown */
export function stillName(id: AvatarId): string | null {
  const entry = ROSTER.find((r) => r.id === id);
  if (!entry?.url) return null;
  let src = `${STILL_VERSION}|${id}|${entry.url}`;
  if (id === 'plajah') { try { src += '|' + (localStorage.getItem(AVATAR_STORAGE_KEY) ?? 'default'); } catch { src += '|default'; } }
  let h = 0x811c9dc5;
  for (let i = 0; i < src.length; i++) { h ^= src.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `${id}-${(h >>> 0).toString(36)}`;
}
function stillKey(id: AvatarId): string | null { const n = stillName(id); return n ? `/__apex/avatar-still/${n}.png` : null; }
/** the default characters' pictures, made when the game is built (public/games/apex/avatar-stills, tools/bakeAvatarStills.mjs) */
const BAKED_STILLS = '/games/apex/avatar-stills/';
async function readStill(id: AvatarId): Promise<string | null> {
  const key = stillKey(id);
  if (!key || stillBypass) return null;
  if (typeof caches !== 'undefined') {
    try { const r = await (await caches.open(STILL_CACHE)).match(key); if (r) return URL.createObjectURL(await r.blob()); } catch { /* fall through */ }
  }
  // a new player: the baked picture of this look, if there is one (an avatar of their own design has none and is built once)
  try { const r = await fetch(`${BAKED_STILLS}${stillName(id)}.webp`); if (r.ok && (r.headers.get('content-type') ?? '').startsWith('image/')) return URL.createObjectURL(await r.blob()); } catch { /* none */ }
  return null;
}
function writeStill(id: AvatarId, dataUrl: string): void {
  const key = stillKey(id);
  if (!key || typeof caches === 'undefined') return;
  void (async () => {
    try {
      const blob = await (await fetch(dataUrl)).blob();
      const c = await caches.open(STILL_CACHE);
      for (const k of await c.keys()) if (new URL(k.url).pathname.startsWith(`/__apex/avatar-still/${id}-`)) await c.delete(k);   // one picture per avatar
      await c.put(key, new Response(blob, { headers: { 'content-type': 'image/png' } }));
    } catch { /* private mode / quota: it just rebuilds next time */ }
  })();
}

export interface MenuAvatar {
  /** the overlay; append it inside the menu so it shows and hides with it */
  el: HTMLElement;
  /** the glass panel under the avatar, for the stats */
  panel: HTMLElement;
  /** 'live' (3D), 'still' (image), or '' while it loads / if the avatar could not be made */
  mode(): 'live' | 'still' | '';
  /** open or close the avatar picker beside the avatar */
  togglePicker(): void;
}

const W = 300, H = 400;
const Z = new THREE.Vector3(0, 0, 1);                                   // CSS px of the stage

export function createMenuAvatar(opts: {
  /** true when the GPU should not run a second live 3D view (low tier) */
  weakGpu: () => boolean;
  /** true while the map menu is on screen */
  visible: () => boolean;
  /** keep the live view even when the page runs slow (?avatar=live, for testing) */
  keepLive?: boolean;
  /** open the Character Designer (the picker's "Design your own") */
  openDesigner: () => void;
  /** true once the game's own background work (the post-splash world queue) is done: a first-time avatar build waits for it so the menu stays smooth */
  idle?: () => boolean;
  /** build time only (avatar-stills.html): render each of `ids` to a still, hand it to `done`, then call `finish` */
  bake?: { ids: AvatarId[]; done: (id: AvatarId, dataUrl: string) => void; finish: () => void; settleMs?: number };
}): MenuAvatar {
  const el = document.createElement('div');
  el.id = 'menuAvatar';
  el.style.cssText = 'position:absolute;right:44px;bottom:64px;width:320px;display:flex;flex-direction:column;align-items:center;pointer-events:none';
  const stage = document.createElement('div');
  stage.className = 'ma-stage';
  stage.style.cssText = `position:relative;width:${W}px;height:${H}px;margin-bottom:-26px`;
  // a soft pool of light at the feet, in the brand purple and magenta, so the figure stands on the map
  const glow = document.createElement('div');
  glow.style.cssText = 'position:absolute;left:50%;bottom:5%;width:72%;height:12%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(212,0,85,.45),rgba(120,40,200,.22) 55%,transparent);filter:blur(6px)';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;opacity:0;transition:opacity .8s';
  const img = document.createElement('img');
  img.alt = 'Your driver';
  img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:none;opacity:0;transition:opacity .8s';
  // the account photo, a round portrait where the avatar would stand
  const photo = document.createElement('img');
  photo.alt = 'Your profile photo';
  photo.referrerPolicy = 'no-referrer';
  photo.style.cssText = 'position:absolute;left:50%;top:22%;width:200px;height:200px;transform:translateX(-50%);border-radius:50%;object-fit:cover;border:3px solid rgba(177,140,255,.85);box-shadow:0 0 0 6px rgba(212,0,85,.22),0 14px 34px rgba(0,0,0,.55);display:none;opacity:0;transition:opacity .6s';
  stage.append(glow, canvas, img, photo);
  /** show the account photo; false when there is none or it won't load */
  async function showAccountPhoto(): Promise<boolean> {
    const url = await accountPhoto();
    if (!url) return false;
    const ok = await new Promise<boolean>((res) => { photo.onload = () => res(true); photo.onerror = () => res(false); setTimeout(() => res(photo.complete && photo.naturalWidth > 0), 8000); photo.src = url; });
    if (!ok || hasPickedAvatar()) return false;
    img.style.display = 'none'; canvas.style.display = 'none';
    photo.style.display = 'block'; requestAnimationFrame(() => { photo.style.opacity = '1'; });
    return true;
  }
  const panel = document.createElement('div');
  panel.className = 'ma-panel';
  panel.style.cssText = 'position:relative;width:100%;box-sizing:border-box;padding:14px 18px;border-radius:24px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(155deg,rgba(32,6,48,.90),rgba(14,4,24,.92));box-shadow:0 10px 30px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,255,255,.07);pointer-events:auto';
  el.append(stage, panel);

  let mode: 'live' | 'still' | '' = '';
  let started = false;
  let starting = false;
  let renderer: THREE.WebGLRenderer | null = null;
  let av: RosterAvatar | null = null;
  let loading = 0;                                                              // a newer pick cancels an older load
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, W / H, 0.1, 50);
  // three-point studio lighting, fixed to the camera while the avatar turns under it:
  // key (warm, high, front-left) shapes the face; fill (cool, low, front-right, half strength) opens the shadows;
  // back light (brand magenta, high behind) cuts the silhouette off the map. A faint purple bounce keeps the blacks lifted.
  scene.add(new THREE.HemisphereLight(0xd8c8ff, 0x14001c, 0.18));
  const keyL = new THREE.SpotLight(0xfff0dc, 60, 12, 0.55, 0.6, 1.6); keyL.position.set(-1.9, 2.9, 2.6); keyL.target.position.set(0, 1.1, 0);
  const fillL = new THREE.SpotLight(0xbfd4ff, 10, 12, 0.7, 0.9, 1.6); fillL.position.set(2.2, 1.3, 2.4); fillL.target.position.set(0, 1.0, 0);
  const backL = new THREE.SpotLight(0xff2d9a, 30, 12, 0.45, 0.5, 1.6); backL.position.set(0.6, 3.3, -2.6); backL.target.position.set(0, 1.2, 0);
  for (const l of [keyL, fillL, backL]) scene.add(l, l.target);
  /** frame a standing figure of height h: full body, a little headroom */
  function frame(h: number): void {
    camera.position.set(0, h * 0.58, h * 2.72);
    camera.lookAt(0, h * 0.51, 0);
  }
  frame(1.75);

  const Y = new THREE.Vector3(0, 1, 0);
  function pose(t: number, dt: number): void {
    if (!av) return;
    av.update(dt, 0);                                                            // standing: its idle
    av.root.rotation.y = -0.3 + Math.sin(t * (Math.PI * 2 / 14)) * 0.42;          // a slow turntable sway, ±24° about three-quarter, 14 s a cycle
    if (av.poser) {                                                              // the Plajah avatar: the head lags the turn (arms in only on the procedural idle; the captured wait has its own)
      if (!av.feet) { av.poser.turn('leftUpperArm', Z, -0.16); av.poser.turn('rightUpperArm', Z, 0.16); }
      av.poser.turn('head', Y, -Math.sin(t * (Math.PI * 2 / 14)) * 0.18 + Math.sin(t * 0.27) * 0.05);
    }
  }

  function makeRenderer(target: HTMLCanvasElement = canvas): THREE.WebGLRenderer | null {
    try {
      const r = new THREE.WebGLRenderer({ canvas: target, alpha: true, antialias: true, powerPreference: 'low-power', preserveDrawingBuffer: false });
      r.debug.checkShaderErrors = import.meta.env.DEV;
      r.setPixelRatio(Math.min(devicePixelRatio, opts.weakGpu() ? 1.5 : 2));
      r.setSize(W, H, false);
      r.setClearColor(0x000000, 0);
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0;
      return r;
    } catch (e) { console.warn('[menu avatar] no WebGL for the avatar stage:', e); return null; }
  }

  /** render one posed frame into the image and let the GPU go */
  let stilling = false;
  let stillFor: AvatarId = pickedAvatar();
  /** show a cached picture of `id`; false when there is none */
  async function cachedStill(id: AvatarId): Promise<boolean> {
    const url = await readStill(id);
    if (!url) return false;
    img.onload = () => URL.revokeObjectURL(url);
    img.src = url;
    img.style.display = 'block'; requestAnimationFrame(() => { img.style.opacity = '1'; });
    canvas.style.display = 'none';
    mode = 'still';
    return true;
  }
  /** a first-time build waits (up to 150 s) for the world queue to finish, so it never lands on top of it */
  async function waitIdle(): Promise<void> {
    const t0 = performance.now();
    while (opts.idle && !opts.idle() && performance.now() - t0 < 150000) await new Promise<void>((r) => setTimeout(r, 400));
    await new Promise<void>((r) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => r(), { timeout: 1500 }) : setTimeout(r, 200)));
  }
  async function toStill(): Promise<string | null> {
    if (stilling) return null;
    const r = renderer ?? makeRenderer(document.createElement('canvas'));        // a fresh canvas: a context we let go can't be taken back
    if (!r || !av) return null;
    pose(1.2, 0.5);
    // compile the skin/hair/cloth shaders off the main thread first (KHR_parallel_shader_compile): render + toDataURL
    // in one task otherwise blocks the menu until the driver finishes them, seconds of frozen menu on first open
    stilling = true;
    try { await r.compileAsync(scene, camera); } catch { /* compiles in render instead */ }
    stilling = false;
    if (!av) return null;
    r.render(scene, camera);
    const still = r.domElement.toDataURL('image/png');                           // read in the same task as the render
    img.src = still;
    writeStill(stillFor, still);
    img.style.display = 'block'; requestAnimationFrame(() => { img.style.opacity = '1'; });
    canvas.style.display = 'none';
    r.dispose(); r.forceContextLoss(); renderer = null;
    mode = 'still';
    return still;
  }

  /** load `id` and put it on the stage, replacing the one there */
  async function show(id: AvatarId): Promise<void> {
    const ticket = ++loading;
    photo.style.display = 'none';                                                  // a picked avatar replaces the account photo
    stillFor = id;
    if (mode !== 'live' && (!opts.keepLive || opts.weakGpu())) {
      if (await cachedStill(id)) { if (ticket === loading && av) { scene.remove(av.root); av = null; } return; }
      await waitIdle();
      if (ticket !== loading) return;
    }
    const next = await loadRosterAvatar(id);
    if (ticket !== loading || !next) return;
    if (av) scene.remove(av.root);
    av = next;
    scene.add(av.root);
    frame(av.height);
    if (mode === 'still' && !opts.bake) setTimeout(() => { if (ticket === loading) toStill(); }, 450);   // the textures settle first
  }

  /** On mobile portrait (vertical phones), hide the avatar completely and skip loading its WebGL stage; show it when rotated horizontal (landscape) or on desktop. */
  const isMobilePortrait = (): boolean =>
    window.innerWidth <= 900 && window.innerHeight > window.innerWidth;

  async function start(): Promise<void> {
    if (started || starting) return;
    if (!opts.keepLive && isMobilePortrait()) return;
    starting = true;
    try {
      await unlocksReady;                                                         // what this player may wear, before the first load
      if (!opts.keepLive && isMobilePortrait()) return;
      started = true;
      if (opts.bake) {
        for (const id of opts.bake.ids) {
          await show(id);
          if (!av) continue;
          await new Promise<void>((res) => setTimeout(res, opts.bake?.settleMs ?? 2500));   // its skin and hair textures land first
          const still = await toStill();
          if (still) opts.bake.done(id, still);
        }
        opts.bake.finish();
        return;
      }
      if (!hasPickedAvatar() && !hasCustomLook() && await showAccountPhoto()) { mode = 'still'; return; }
      await show(pickedAvatar());
      if (!av) return;
      // Browser-first performance: default to a single high-DPI posed render (zero ongoing second WebGL context
      // fighting the main WebGPU renderer on the menu). Pass ?avatar=live (opts.keepLive) to animate live.
      if (!opts.keepLive || opts.weakGpu()) { setTimeout(toStill, 250); return; }
      renderer = makeRenderer();
      if (!renderer) { toStill(); return; }
      mode = 'live';
      canvas.style.opacity = '1';
      let last = performance.now(), t = 0, acc = 0, slowFor = 0;
      const tick = (now: number): void => {
        if (mode !== 'live' || !renderer) return;
        requestAnimationFrame(tick);
        const dt = Math.min(0.1, (now - last) / 1000); last = now;
        if (!opts.visible() || !av || (!opts.keepLive && isMobilePortrait())) return;
        // the whole page is struggling (the map plus this stage): drop to the still image and stay there
        slowFor = dt > 0.05 ? slowFor + dt : Math.max(0, slowFor - dt * 2);
        if ((slowFor > 3 && !opts.keepLive) || opts.weakGpu()) { toStill(); return; }
        acc += dt;
        if (acc < 1 / 30) return;                                                 // 30 fps is plenty for an idle pose
        t += acc; pose(t, acc); acc = 0;
        renderer.render(scene, camera);
      };
      requestAnimationFrame(tick);
    } finally {
      starting = false;
    }
  }
  onPickedAvatar((id) => { if (started) void show(id); });

  const maybeStartOnOrientation = (): void => {
    if (!started && !starting && opts.visible() && (opts.keepLive || !isMobilePortrait())) {
      setTimeout(() => { if (!started && !starting && opts.visible()) void start(); }, 250);
    }
  };
  window.addEventListener('resize', maybeStartOnOrientation, { passive: true });
  window.addEventListener('orientationchange', maybeStartOnOrientation, { passive: true });

  // start shortly after the menu settles (never competes with the initial menu reveal frames)
  const poll = (): void => {
    if (started) return;
    if (opts.visible()) {
      if (opts.keepLive || !isMobilePortrait()) {
        setTimeout(() => { if (!started) void start(); }, 250);
      }
      return;
    }
    setTimeout(poll, 250);
  };
  poll();

  // ---- the picker: mounted on document.body so it works even when #menuAvatar is hidden in mobile portrait ----
  const picker = document.createElement('div');
  picker.className = 'ma-picker';
  picker.style.cssText = 'position:fixed;right:380px;bottom:64px;z-index:75;width:280px;max-height:min(640px,calc(100dvh - 120px));display:none;flex-direction:column;gap:8px;padding:14px;border-radius:24px;border:1px solid rgba(255,255,255,.12);background:rgba(24,5,36,.95);backdrop-filter:blur(16px);box-shadow:0 18px 44px rgba(0,0,0,.62);pointer-events:auto;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;scrollbar-width:none';
  document.body.appendChild(picker);
  function renderPicker(): void {
    const cur = pickedAvatar();
    picker.innerHTML = '<div style="display:flex;align-items:center;gap:8px;padding:2px 4px 6px"><span style="font:600 10px Outfit,sans-serif;letter-spacing:.28em;color:#D0BCFF">CHOOSE YOUR AVATAR</span><button data-x style="margin-left:auto;width:28px;height:28px;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:transparent;color:#fff;cursor:pointer;font:600 14px Outfit,sans-serif">&times;</button></div>';
    for (const r of ROSTER) {
      const c = document.createElement('div');
      const on = r.id === cur, ready = !!r.url, open = isUnlocked(r.id), locked = ready && !open;
      c.style.cssText = `display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:18px;border:1px solid ${on ? r.accent : 'rgba(255,255,255,.08)'};background:${on ? r.accent + '22' : 'rgba(255,255,255,.03)'};cursor:${open ? 'pointer' : 'default'};opacity:${open ? 1 : ready ? 0.62 : 0.5};transition:transform .15s,border-color .15s`;
      c.innerHTML = `<span style="width:9px;height:9px;border-radius:50%;flex:none;background:${r.accent};box-shadow:0 0 10px ${r.accent}"></span><span style="display:flex;flex-direction:column;gap:2px;min-width:0"><span style="font:600 15px Outfit,sans-serif;color:#fff">${r.name}</span><span style="font:600 9px Outfit,sans-serif;letter-spacing:.2em;color:${r.accent}">${r.from.toUpperCase()}${r.abilities.includes('glide') ? ' · GLIDES' : ''}${ready ? '' : ' · MODEL COMING'}</span>${locked ? `<span style="font:600 9px Outfit,sans-serif;letter-spacing:.16em;color:rgba(255,255,255,.7)">${r.unlock?.hint ?? 'LOCKED'}</span>` : ''}</span>${on ? '<span style="margin-left:auto;font:700 10px Outfit,sans-serif;letter-spacing:.2em;color:#fff">ON</span>' : locked ? '<svg style="margin-left:auto;flex:none" width="14" height="16" viewBox="0 0 14 16" aria-label="Locked"><rect x="1" y="7" width="12" height="8" rx="2" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="1.6"/><path d="M4 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="rgba(255,255,255,.75)" stroke-width="1.6"/></svg>' : ''}`;
      if (open) {
        if (typeof matchMedia !== 'function' || matchMedia('(hover: hover)').matches) {
          c.onmouseenter = () => { c.style.transform = 'translateX(-4px)'; c.style.borderColor = r.accent; };
          c.onmouseleave = () => { c.style.transform = ''; c.style.borderColor = on ? r.accent : 'rgba(255,255,255,.08)'; };
        }
        c.onclick = () => { setPickedAvatar(r.id); renderPicker(); };
      }
      picker.appendChild(c);
    }
    const design = document.createElement('button');
    design.textContent = 'DESIGN YOUR OWN';
    design.style.cssText = 'margin-top:4px;height:40px;border-radius:999px;border:1px solid rgba(177,140,255,.55);background:rgba(255,255,255,.06);color:#fff;font:700 11px Outfit,sans-serif;letter-spacing:.18em;cursor:pointer';
    design.onclick = opts.openDesigner;
    picker.appendChild(design);
    (picker.querySelector('[data-x]') as HTMLElement).onclick = () => { picker.style.display = 'none'; };
  }
  onUnlocks(() => { if (picker.style.display === 'flex') renderPicker(); });
  function togglePicker(): void {
    const open = picker.style.display !== 'flex';
    if (open) renderPicker();
    picker.style.display = open ? 'flex' : 'none';
  }
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && picker.style.display === 'flex') { picker.style.display = 'none'; e.stopImmediatePropagation(); } }, true);

  return { el, panel, mode: () => mode, togglePicker };
}

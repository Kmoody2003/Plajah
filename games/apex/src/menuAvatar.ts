// The player's avatar on the map screen: standing in an idle pose over the bottom-right of the map, with the
// player's stats underneath. A live 3D render on its own small transparent canvas (breathing, blinking, hair),
// or, when the GPU is too weak for a second live view, a still image of the same posed avatar, rendered once.

import * as THREE from 'three';
import { createPlayerAvatar, type PlayerAvatar } from './avatar/playerAvatar';

export interface MenuAvatar {
  /** the overlay; append it inside the menu so it shows and hides with it */
  el: HTMLElement;
  /** the glass panel under the avatar, for the stats */
  panel: HTMLElement;
  /** 'live' (3D), 'still' (image), or '' while it loads / if the avatar could not be made */
  mode(): 'live' | 'still' | '';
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
}): MenuAvatar {
  const el = document.createElement('div');
  el.id = 'menuAvatar';
  el.style.cssText = 'position:absolute;right:44px;bottom:64px;width:320px;display:flex;flex-direction:column;align-items:center;pointer-events:none';
  const stage = document.createElement('div');
  stage.style.cssText = `position:relative;width:${W}px;height:${H}px;margin-bottom:-26px`;
  // a soft pool of light at the feet, in the brand purple and magenta, so the figure stands on the map
  const glow = document.createElement('div');
  glow.style.cssText = 'position:absolute;left:50%;bottom:22px;width:220px;height:46px;transform:translateX(-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(212,0,85,.45),rgba(120,40,200,.22) 55%,transparent);filter:blur(6px)';
  const canvas = document.createElement('canvas');
  canvas.style.cssText = `position:absolute;inset:0;width:${W}px;height:${H}px;opacity:0;transition:opacity .8s`;
  const img = document.createElement('img');
  img.alt = 'Your driver';
  img.style.cssText = `position:absolute;inset:0;width:${W}px;height:${H}px;display:none;opacity:0;transition:opacity .8s`;
  stage.append(glow, canvas, img);
  const panel = document.createElement('div');
  panel.style.cssText = 'position:relative;width:100%;box-sizing:border-box;padding:14px 18px;border-radius:24px;border:1px solid rgba(255,255,255,.10);background:rgba(26,0,38,.62);backdrop-filter:blur(14px);box-shadow:0 10px 30px rgba(0,0,0,.35);pointer-events:auto';
  el.append(stage, panel);

  let mode: 'live' | 'still' | '' = '';
  let started = false;
  let renderer: THREE.WebGLRenderer | null = null;
  let av: PlayerAvatar | null = null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(24, W / H, 0.1, 50);
  camera.position.set(0, 1.02, 4.75);
  camera.lookAt(0, 0.9, 0);
  // three-point studio lighting, fixed to the camera while the avatar turns under it:
  // key (warm, high, front-left) shapes the face; fill (cool, low, front-right, half strength) opens the shadows;
  // back light (brand magenta, high behind) cuts the silhouette off the map. A faint purple bounce keeps the blacks lifted.
  scene.add(new THREE.HemisphereLight(0xd8c8ff, 0x14001c, 0.18));
  const keyL = new THREE.SpotLight(0xfff0dc, 60, 12, 0.55, 0.6, 1.6); keyL.position.set(-1.9, 2.9, 2.6); keyL.target.position.set(0, 1.1, 0);
  const fillL = new THREE.SpotLight(0xbfd4ff, 10, 12, 0.7, 0.9, 1.6); fillL.position.set(2.2, 1.3, 2.4); fillL.target.position.set(0, 1.0, 0);
  const backL = new THREE.SpotLight(0xff2d9a, 30, 12, 0.45, 0.5, 1.6); backL.position.set(0.6, 3.3, -2.6); backL.target.position.set(0, 1.2, 0);
  for (const l of [keyL, fillL, backL]) scene.add(l, l.target);

  function pose(t: number): void {
    if (!av) return;
    av.walk({ phase: 0, amp: 0, run: false, air: 0, speed: 0, t });              // standing: breathing, arms relaxed
    av.poser.turn('leftUpperArm', Z, -0.16); av.poser.turn('rightUpperArm', Z, 0.16);   // arms in closer to the body than the walk's swing room
    av.root.rotation.y = -0.3 + Math.sin(t * (Math.PI * 2 / 14)) * 0.42;          // a slow turntable sway, ±24° about three-quarter, 14 s a cycle
    av.poser.turn('head', new THREE.Vector3(0, 1, 0), -Math.sin(t * (Math.PI * 2 / 14)) * 0.18 + Math.sin(t * 0.27) * 0.05);   // the head lags the turn a little, so it reads alive
  }

  function toStill(): void {
    if (!renderer || !av) return;
    pose(1.2); av.tick(0);
    av.setFace({ eyeBlinkLeft: 0, eyeBlinkRight: 0 });
    renderer.render(scene, camera);
    img.src = renderer.domElement.toDataURL('image/png');                         // read in the same task as the render
    img.style.display = 'block'; requestAnimationFrame(() => { img.style.opacity = '1'; });
    canvas.style.display = 'none';
    renderer.dispose(); renderer.forceContextLoss(); renderer = null;
    mode = 'still';
  }

  async function start(): Promise<void> {
    started = true;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    } catch (e) { console.warn('[menu avatar] no WebGL for the avatar stage:', e); return; }
    renderer.setPixelRatio(Math.min(devicePixelRatio, opts.weakGpu() ? 1.5 : 2));
    renderer.setSize(W, H, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
    av = await createPlayerAvatar();
    if (!av) { renderer.dispose(); renderer = null; return; }
    scene.add(av.root);
    if (opts.weakGpu()) { setTimeout(toStill, 1800); return; }                     // the skin texture and outfit settle first
    mode = 'live';
    canvas.style.opacity = '1';
    let last = performance.now(), t = 0, acc = 0, slowFor = 0;
    const frame = (now: number): void => {
      if (mode !== 'live' || !renderer || !av) return;
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!opts.visible()) return;
      // the whole page is struggling (the map plus this stage): drop to the still image and stay there
      slowFor = dt > 0.05 ? slowFor + dt : Math.max(0, slowFor - dt * 2);
      if ((slowFor > 3 && !opts.keepLive) || opts.weakGpu()) { toStill(); return; }
      acc += dt;
      if (acc < 1 / 30) return;                                                   // 30 fps is plenty for an idle pose
      t += acc; pose(t); av.tick(acc); acc = 0;
      renderer.render(scene, camera);
    };
    requestAnimationFrame(frame);
  }

  // start once the menu first shows (not during the world's boot)
  const poll = (): void => { if (started) return; if (opts.visible()) void start(); else setTimeout(poll, 500); };
  poll();

  return { el, panel, mode: () => mode };
}

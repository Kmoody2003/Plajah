// The showroom stage: a turntable, lights and cameras for the car the garage screens have selected. The buying, upgrading and tuning screens are in garageUi.ts;
// the progress they work on is in garage/ and is shared with the game through localStorage.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { AoPass } from './ao';
import { GradePass } from './grade';
import { PhotoMode } from './photo';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { hasScanCar, loadScanCarById } from './scancar';
import type { CarRig } from './car';
import { GarageUi } from './garageUi';
import { DriveInput } from './inputs';
import { garage, cloud } from './garageGame';
import { buildCar, type OwnedCar } from './garage/build';
import { CAR_BY_ID, stockSpec, type CarDef } from './garage/catalog';
import { GameAudio } from './audio';
import { createCarState, type CarState } from './physics';
import {
  applyMobilePerfMode,
  bindFullscreenButton,
  classifySiliconProfile,
  computeBudgetedPixelRatio,
  detectMobileBrowserClient,
  getMobilePerfMode,
  installMobileViewportStandard,
  PlajahAndroidRuntimeBridge,
} from '../../../playkit/platform/mobileStandard';

const gltf = new GLTFLoader();


async function boot(): Promise<void> {
  // Unified Playkit WebGPU + TSL + SSR Studio Showroom (?webgpu=1) — lazy-loaded so WebGL2 path stays zero-overhead
  if (new URLSearchParams(location.search).get('webgpu') === '1') {
    const { bootShowroomWebGpu } = await import('./tsl/showroomWebGpu');
    await bootShowroomWebGpu();
    return;
  }
  const viewEl = document.getElementById('view')!;
  const sheetWrap = document.getElementById('sheetWrap')!;
  const sheetImg = document.getElementById('sheetImg') as HTMLImageElement;
  const sheetVideo = document.getElementById('sheetVideo') as HTMLVideoElement;
  const status = document.getElementById('glbStatus')!;

  installMobileViewportStandard({ gameId: 'apex-showroom', lockLandscapeInApp: true });
  bindFullscreenButton(document.getElementById('fsBtn'), { enterLabel: '⛶ FULL SCREEN', exitLabel: '✕ EXIT FS', lockLandscape: true });
  // Mobile pane switcher (Cars & Parts / Specs & Buy / 3D Stage) so panels never overlap on phone screens
  document.body.dataset.mpane = 'side';
  const paneBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('#mobilePaneBar [data-mpane]'));
  const setMobilePane = (pane: string): void => {
    document.body.dataset.mpane = pane;
    paneBtns.forEach((b) => b.classList.toggle('on', b.dataset.mpane === pane));
  };
  paneBtns.forEach((b) => b.addEventListener('click', () => { PlajahAndroidRuntimeBridge.hapticPulse('light'); setMobilePane(b.dataset.mpane ?? 'side'); }));

  const mobileClient = detectMobileBrowserClient();
  const showroomProfile = applyMobilePerfMode(
    classifySiliconProfile({ isMobile: mobileClient.isMobile, isAndroidApp: mobileClient.isAndroidApp, hasWebGpu: false }),
    getMobilePerfMode(),
  );
  const leanMobileStage = showroomProfile.isMobile && showroomProfile.perfTier !== 'high';

  // WebGL, like the game: the Sovereign is the same scanned model and shader the game drives, so it has to be drawn the same way
  const renderer = new THREE.WebGLRenderer({ antialias: !leanMobileStage, powerPreference: 'high-performance' });
  const pr = showroomProfile.isMobile
    ? computeBudgetedPixelRatio(window.innerWidth, window.innerHeight, window.devicePixelRatio, showroomProfile.gpu.maxRenderPixels, showroomProfile.gpu.maxPixelRatio)
    : Math.min(window.devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = !leanMobileStage;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  viewEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b0412);
  scene.fog = new THREE.Fog(0x0b0412, 14, 34);
  const pmrem = new THREE.PMREMGenerator(renderer);
  // a photographer's studio as the reflection source: big soft boxes overhead and at the sides, so the paint and glass carry long clean highlights like a real shoot
  const studio = new THREE.Scene();
  studio.background = new THREE.Color(0x07040c);
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, i: number, c = 0xffffff): void => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) })); m.position.set(x, y, z); studio.add(m); };
  box(14, 0.3, 5, 0, 9, 0, 3.2); box(0.3, 5, 12, -9, 4, 0, 1.8, 0xcfe0ff); box(0.3, 5, 12, 9, 4, 0, 1.8, 0xffe6c8); box(12, 4, 0.3, 0, 4, -10, 1.2); box(10, 0.2, 0.2, 0, 1.2, 8, 0.55, 0xd40055); box(10, 0.2, 0.2, 0, 1.2, -8, 0.55, 0x00daf3);
  const floorM = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0x0a0610 })); floorM.rotation.x = -Math.PI / 2; studio.add(floorM);
  scene.environment = pmrem.fromScene(studio, 0.02).texture;
  scene.environmentIntensity = 0.6;

  const camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(5.2, 1.7, 5.4);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.target.set(0, 0.6, 0);
  controls.minDistance = 0.5; controls.maxDistance = 11; controls.maxPolarAngle = Math.PI * 0.49;

  // the same post chain as the game (ambient occlusion, a touch of bloom, tone mapping, colour grade) — lean pass on phones for locked 60 FPS
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (!leanMobileStage) {
    composer.renderTarget2.depthTexture = new THREE.DepthTexture(innerWidth, innerHeight);
    composer.renderTarget2.depthTexture.type = THREE.UnsignedIntType;
    composer.addPass(new AoPass(camera, innerWidth, innerHeight));
  }
  composer.setSize(innerWidth, innerHeight);
  if (!leanMobileStage) {
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.05, 0.35, 1.15));
  }
  composer.addPass(new OutputPass());
  const gradePass = new GradePass(innerWidth, innerHeight);
  composer.addPass(gradePass);

  // studio: warm key, subtle magenta and cyan rims, a soft top light and satin turntable
  scene.add(new THREE.HemisphereLight(0xcdb8ff, 0x12051c, 0.55));
  const key = new THREE.SpotLight(0xfff0dc, 260, 30, 0.5, 0.6, 1.6);
  key.position.set(5, 8, 4); key.target.position.set(0, 0.4, 0); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.0002; key.shadow.radius = 7; key.shadow.normalBias = 0.02;
  scene.add(key, key.target);
  const rimM = new THREE.PointLight(0xb02868, 5, 16, 1.8); rimM.position.set(-5.5, 2.4, -4); scene.add(rimM);
  const rimC = new THREE.PointLight(0x00daf3, 6, 16, 1.8); rimC.position.set(5.5, 2.0, -5); scene.add(rimC);
  const top = new THREE.PointLight(0xffffff, 12, 12, 1.8); top.position.set(0, 5, 0); scene.add(top);

  // turntable, floor and a curved back wall
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.7, 0.16, 96), new THREE.MeshPhysicalMaterial({ color: 0x110c16, roughness: 0.48, metalness: 0.28, clearcoat: 0.08, clearcoatRoughness: 0.25 }));
  plinth.position.y = -0.08; plinth.receiveShadow = true; scene.add(plinth);
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 3.47, 96), new THREE.MeshBasicMaterial({ color: 0xff8c00, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.004; scene.add(ring);
  const ring2 = new THREE.Mesh(new THREE.RingGeometry(2.9, 2.93, 96), new THREE.MeshBasicMaterial({ color: 0xd40055, side: THREE.DoubleSide, transparent: true, opacity: 0.35 }));
  ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.004; scene.add(ring2);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 64), new THREE.MeshStandardMaterial({ color: 0x0a0310, roughness: 0.55, metalness: 0.3 }));
  floor.rotation.x = -Math.PI / 2; floor.position.y = -0.16; floor.receiveShadow = true; scene.add(floor);
  // a soft contact shadow under the car: grounds it, and shows on the turntable where the lights do not
  const csC = document.createElement('canvas'); csC.width = csC.height = 256;
  { const g = csC.getContext('2d')!; const gr = g.createRadialGradient(128, 128, 10, 128, 128, 128); gr.addColorStop(0, 'rgba(0,0,0,.85)'); gr.addColorStop(0.55, 'rgba(0,0,0,.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 256, 256); }
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.4), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(csC), transparent: true, depthWrite: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.006; scene.add(contact);
  const strips: THREE.Mesh[] = [];
  for (const [x, c] of [[-9, 0xd40055], [9, 0x00daf3]] as const) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 18), new THREE.MeshBasicMaterial({ color: c }));
    s.position.set(x, 0.02, -2); strips.push(s); scene.add(s);
  }

  let rig: CarRig | null = null, model: THREE.Object3D | null = null;
  let spin = true, brake = false, token = 0;

  function clearCar(): void {
    rig = null;
    if (model) { scene.remove(model); model = null; }
  }

  async function show(def: CarDef, owned: OwnedCar | null): Promise<void> {
    const my = ++token;
    clearCar();
    sheetWrap.style.display = 'none'; sheetVideo.pause();
    const paint = owned?.paint;
    if (hasScanCar(def.id)) {
      status.textContent = `Loading ${def.make} ${def.name}…`;
      try {
        const r = await loadScanCarById(def.id);             // the GT-R standard scan model and paint shader the game drives
        if (my !== token) return;
        if (paint) r.paint?.set({ color: new THREE.Color(paint).getHex() });
        // the fitted cabin's race stand-in driver (a plain helmet the player's avatar replaces in a race) has no place in the showroom
        r.group.traverse((o) => { if (o.name === 'interior-driver') o.visible = false; });
        rig = r; model = r.group; scene.add(r.group);
        status.textContent = `${def.make} ${def.name} (in-game 3D model)`;
      } catch (e) { status.textContent = `${def.name} failed to load: ` + String(e); }
      return;
    }
    const allowCad = def.body !== 'pending' || location.search.includes('cad=1');
    const url = def.glbUrl ?? `/cars/${def.id}.glb`;
    const head = allowCad ? await fetch(url, { method: 'HEAD' }).catch(() => null) : null;
    if (my !== token) return;
    if (head && head.ok) {
      try {
        const bust = import.meta.env.DEV ? `?v=${Date.now()}` : '';
        const g = await gltf.loadAsync(`${url}${bust}`);
        if (my !== token) return;
        const m = g.scene, box = new THREE.Box3().setFromObject(m), size = new THREE.Vector3(); box.getSize(size);
        m.scale.setScalar(4.55 / Math.max(size.x, size.z, 0.001));
        if (size.x > size.z) m.rotation.y = Math.PI / 2;
        const b2 = new THREE.Box3().setFromObject(m), c2 = new THREE.Vector3(); b2.getCenter(c2);
        m.position.set(-c2.x, -b2.min.y, -c2.z);
        model = m; scene.add(m); status.textContent = `${def.make} ${def.name}`;
        return;
      } catch { /* fall through to the design sheet */ }
    }
    // no 3D model yet: show its design sheet (or turntable) on the stage
    if (def.videoUrl) { sheetImg.style.display = 'none'; sheetVideo.style.display = 'block'; sheetVideo.src = def.videoUrl; void sheetVideo.play().catch(() => { /* autoplay blocked */ }); }
    else { sheetVideo.style.display = 'none'; sheetImg.style.display = 'block'; sheetImg.src = def.sheetUrl; }
    sheetImg.onerror = () => { sheetWrap.style.display = 'none'; };
    sheetWrap.style.display = 'block';
    status.textContent = `${def.make} ${def.name}: 3D model in production`;
  }

  // Showroom engine audition rig: clicking "Rev Engine" plays each car's real video-clip + acoustic DNA startup & rev!
  const showroomAudio = new GameAudio();
  showroomAudio.setMusic(false);
  showroomAudio.setLevel(0.65);
  let revAnim: { spec: ReturnType<typeof stockSpec>; state: CarState; t: number; dur: number } | null = null;
  const triggerShowroomRev = (def: CarDef, owned: OwnedCar | null): void => {
    const spec = owned ? buildCar(owned).spec : stockSpec(def);
    showroomAudio.ensureStarted();
    showroomAudio.setPaused(false);
    const st = createCarState(0, 0, 0, 0);
    st.rpm = spec.engine.idleRpm;
    st.gear = 1;
    revAnim = { spec, state: st, t: 0, dur: 3.4 };
  };

  const ui = new GarageUi(garage, {
    show: (d, o) => { revAnim = null; showroomAudio.setPaused(true); void show(d, o); },
    rev: (d, o) => { triggerShowroomRev(d, o); },
  });
  (window as unknown as { garageUi: GarageUi }).garageUi = ui;
  const cs = document.getElementById('cloudStatus');
  const label = { idle: '', syncing: 'Saving…', synced: 'Saved to Plajah', offline: 'Saved on this device', conflict: 'Merging…', error: 'Cloud save failed' } as const;
  const showCloud = (): void => { if (cs) cs.textContent = label[cloud.status]; };
  cloud.onStatus = showCloud; showCloud();
  const cur = ui.current();
  const qCar = new URLSearchParams(location.search).get('car');
  if (qCar && CAR_BY_ID[qCar]) {
    document.querySelector<HTMLButtonElement>('[data-tab="showroom"]')?.click();
    const pick = document.querySelector<HTMLElement>(`[data-act="pick-def"][data-id="${qCar}"]`);
    if (pick) pick.click();
    else void show(CAR_BY_ID[qCar], null);
  } else {
    void show(cur.def, cur.car);
  }
  (window as unknown as { showroomShow: typeof show; showroomSetSpin: (v: boolean) => void }).showroomShow = show;
  (window as unknown as { showroomSetSpin: (v: boolean) => void }).showroomSetSpin = (v: boolean) => { spin = v; btnSpinEl.classList.toggle('on', v); if (!v && model) model.rotation.y = 0; };

  // camera presets: position, target and the panel to open. Car space: +z is the nose, +x the left side.
  const CAMS: Record<string, { p: [number, number, number]; t: [number, number, number]; open?: string[] }> = {
    front: { p: [4.2, 1.2, 5.6], t: [0, 0.6, 0] }, side: { p: [7.2, 1.3, 0.2], t: [0, 0.6, 0] }, rear: { p: [-4.2, 1.3, -5.6], t: [0, 0.6, 0] },
    wheel: { p: [2.3, 0.55, 2.5], t: [0.9, 0.4, 1.45] }, top: { p: [0.1, 8.5, 0.1], t: [0, 0, 0] },
    interior: { p: [2.7, 1.35, 0.9], t: [0.35, 0.9, 0.2], open: ['doorL'] }, engine: { p: [0.0, 2.1, 3.3], t: [0, 0.9, 1.5], open: ['hood'] }, trunk: { p: [0, 1.7, -4.2], t: [0, 0.8, -1.8], open: ['trunk'] },
  };
  const panelOpen: Record<string, boolean> = {};
  const syncPanelButtons = (): void => document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) => b.classList.toggle('on', b.dataset.panel === '*' ? false : !!panelOpen[b.dataset.panel!]));
  let camTween2: { fromP: THREE.Vector3; toP: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t: number } | null = null;
  const btnSpinEl = document.getElementById('btnSpin')!;
  document.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((b) => b.addEventListener('click', () => {
    const c = CAMS[b.dataset.cam!]; if (!c) return;
    camTween2 = { fromP: camera.position.clone(), toP: new THREE.Vector3(...c.p), fromT: controls.target.clone(), toT: new THREE.Vector3(...c.t), t: 0 };
    spin = false; btnSpinEl.classList.remove('on'); if (model) model.rotation.y = 0;      // views are from the car's own side, so square it up
    if (rig?.panels) for (const n of rig.panels.names) { const want = !!c.open?.includes(n); rig.panels.set(n, want ? 1 : 0); panelOpen[n] = want; }
    syncPanelButtons();
  }));
  // doors, hood and trunk open and close like the real car
  document.querySelectorAll<HTMLButtonElement>('[data-panel]').forEach((b) => b.addEventListener('click', () => {
    if (!rig?.panels) return;
    const k = b.dataset.panel!;
    if (k === '*') { const open = rig.panels.names.some((n) => !panelOpen[n]); rig.panels.names.forEach((n) => { rig!.panels!.set(n, open ? 1 : 0); panelOpen[n] = open; }); }
    else { rig.panels.toggle(k); panelOpen[k] = !panelOpen[k]; }
    syncPanelButtons();
  }));
  const btnSpin = document.getElementById('btnSpin')!;
  btnSpin.addEventListener('click', () => { spin = !spin; btnSpin.classList.toggle('on', spin); });
  controls.addEventListener('start', () => { spin = false; btnSpin.classList.remove('on'); });
  window.addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); });
  const photo = new PhotoMode({
    rig: { renderer, camera, composer, render: () => composer.render() }, scene, controls,
    subject: () => model, panels: () => rig?.panels, grade: () => gradePass, title: () => ui.current().def.make + ' ' + ui.current().def.name,
    onEnter: () => { spin = false; btnSpinEl.classList.remove('on'); },
  });
  const btnPhotoEl = document.getElementById('btnPhoto')!;
  btnPhotoEl.addEventListener('click', () => photo.enter());
  if (btnPhotoEl.parentElement) {
    const gpuBtn = document.createElement('button');
    gpuBtn.type = 'button';
    gpuBtn.textContent = 'WebGPU + SSR';
    gpuBtn.title = 'Switch to Unified Playkit WebGPU + TSL + Real-Time SSR Showroom';
    gpuBtn.addEventListener('click', () => {
      const next = new URL(location.href);
      next.searchParams.set('webgpu', '1');
      location.href = next.toString();
    });
    btnPhotoEl.parentElement.appendChild(gpuBtn);
  }
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyK' && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLSelectElement)) photo.toggle(); });

  let last = performance.now();
  const frame = (now: number): void => {
    requestAnimationFrame(frame);
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    if (model && spin) model.rotation.y += dt * 0.35;
    if (revAnim) {
      revAnim.t += dt;
      const { spec, state, t, dur } = revAnim;
      const idle = spec.engine.idleRpm, red = spec.engine.redlineRpm;
      let thr = 0;
      if (t < 0.35) { thr = 0.15; state.rpm = idle + (red - idle) * 0.10 * (t / 0.35); }
      else if (t < 1.35) { thr = 0.96; const f = (t - 0.35) / 1.0; state.rpm = idle + (red - idle) * (0.10 + 0.85 * Math.pow(f, 0.78)); state.turboBoost = Math.min(1, f * 1.1); state.speedMps = f * spec.topSpeedMps * 0.65; }
      else if (t < 1.75) { thr = 0.04; const f = (t - 1.35) / 0.40; state.rpm = red - (red - idle) * 0.38 * f; state.turboBoost = Math.max(0, 1 - f * 1.8); state.backfireEvent = f < 0.14; }
      else if (t < 2.45) { thr = 1.0; const f = (t - 1.75) / 0.70; state.rpm = idle + (red - idle) * (0.56 + 0.42 * f); state.turboBoost = Math.min(1, 0.3 + f * 0.8); state.speedMps = (0.5 + 0.4 * f) * spec.topSpeedMps; }
      else { thr = 0.0; const f = Math.min(1, (t - 2.45) / (dur - 2.45)); state.rpm = red - (red - idle) * Math.pow(f, 0.65); state.turboBoost = Math.max(0, 1 - f * 2.5); state.backfireEvent = f < 0.12; state.speedMps = Math.max(0, (1 - f) * spec.topSpeedMps * 0.4); }
      showroomAudio.update(state, spec, thr);
      if (t >= dur) { revAnim = null; showroomAudio.setPaused(true); }
    }
    if (rig) rig.update(0, 0, dt, brake);                 // the scan car's own animation and lights
    if (camTween2) { camTween2.t = Math.min(1, camTween2.t + dt * 1.6); const k = camTween2.t, e = k * k * (3 - 2 * k); camera.position.lerpVectors(camTween2.fromP, camTween2.toP, e); controls.target.lerpVectors(camTween2.fromT, camTween2.toT, e); if (k >= 1) camTween2 = null; }
    (ring2.material as THREE.MeshBasicMaterial).opacity =0.45 + 0.2 * Math.sin(now / 700);
    gradePass.enabled = gradePass.active;
    if (photo.active) photo.update(); else controls.update();
    composer.render();
  };
  requestAnimationFrame(frame);
}

void boot();

// the controller in the garage: the D-pad / stick move a focus ring over every button and list, A selects, B goes back to the map, LB / RB switch the
// garage's tabs, sliders and lists work as in the game's Settings (inputs.ts polls the pad on a timer, so a quick tap is never missed)
{
  const pad = new DriveInput();
  pad.tabNav = (dir) => {
    const tabs = Array.from(document.querySelectorAll<HTMLElement>('#tabs [data-tab]'));
    if (!tabs.length) return false;
    const i = Math.max(0, tabs.findIndex((t) => t.classList.contains('on')));
    tabs[(i + dir + tabs.length) % tabs.length].click();
    return true;
  };
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || e.isTrusted) return;                           // B on the pad arrives as a synthetic Escape
    const back = document.querySelector<HTMLAnchorElement>('a.back');
    if (back) back.click(); else location.href = 'region.html';
  });
}

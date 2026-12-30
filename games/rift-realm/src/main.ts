import { setCastQuality } from './castSurface';
// Rift Realm entry point: WebGPU renderer, Soul Vessels, Touch/Gamepad, Rhythm & Plajah Bridge.
import { play, initPlaythrough } from './playthrough';
import * as THREE from 'three/webgpu';
import { CollisionWorld } from './collision';
import { RhythmEngine, type BeatQuality } from './rhythm';
import type { Tier } from './shrine';
import { setSecondaryTier } from './secondary';
import { moduleByParam } from './studio/levelModules';
import { Objectives } from './objectives';
import { addStudioPaths, applyStudioProject } from './studio/projectHook';
import { createLiveVibeRuntime } from './studio/liveVibeRuntime';
import { PlaykitDesktopUltraBridge } from '../../../playkit/platform/bridge';
import { createThreeSceneSyncAdapter } from '../../../playkit/render/threeSceneSyncAdapter';
import { findPackage, installResolver, makeResolver } from '../../../services/gamePackages/assetResolver';
import { addStudioTerrain } from './studio/sculptMesh';
import { GroundCutMask } from './studio/groundCut';
import { cutLookup } from '../../../services/gamestudio/grading';
import { TERRAIN_CELL } from '../../../services/gamestudio/sculpt';
import { setPathTier } from './studio/pathMeshes';
import { createRules } from './studio/rulesHost';
import { createPost } from './post';
import { DynamicResolution, EmptyInstanceSkip, HeavyMeshLod, capShadowMaps, cappedPixelRatio, intelShadows, isMobileClient, pickGfx } from './gfx';
import {
  bindFullscreenButton,
  cycleMobilePerfMode,
  getMobilePerfMode,
  installMobileViewportStandard,
  MOBILE_PERF_LABELS,
} from '../../../playkit/platform/mobileStandard';
import { syncLeafLight } from '../../../services/vegetation/trees/material';
import { createPlaykitPostPipeline } from '../../../playkit/render/unifiedPost';
import { wetten } from './wetness';
import { SoftGround, type SoftFloor } from './softGround';
import { JumpPads } from './jumpPads';
import { ModeRunner, isVesselSwitchAllowed, resolveMode } from './modes';
import { describeArena } from './modes/arena';
import { showModeResult } from './modes/result';
import { Portals, travelTo } from './portals';
import { CampaignRunner } from './campaign/runner';
import { resolveCampaign } from './campaign/data';
import { cloud as campaignCloud } from './campaign/progress';
import { getKTX2, initKTX2 } from './textures';
// front end + loading (menu/*): Start → Map → Character → loading screen; prefetch and the faster shader precompile
import { applyVolume, menuSkipped, prefetch, settings as menuSettings, startMenu } from './menu/menu';
import { LoadScreen } from './menu/loadProgress';
import { CHARS, MAPS } from './menu/content';
import { compileEverything, compileStats, installFastCompile, warmFrame } from './menu/fastCompile';
import { PlayerController } from './player';
import { trickleRemainingVessels } from './characters';
import { EnemyManager, enemyNav } from './enemies';
import { VESSEL_ORDER, VESSELS, type VesselId } from './vessels';
import { Tracers, recipe } from './weapons';
import { GrappleHook } from './grapple';
import { sampleWaterAt } from './waterPhysics';
import { WorldArmory } from './loadouts';
import { UnifiedControls, findActiveGamepad } from './controls';
import { Targeting } from './targeting';
import { createDanger } from './danger';
import { createEnts } from './ents';
import { Melee } from './combat/melee';
import { COMBAT, DEFAULT_TUNING, applyCombatTuning, initCombatTuning, resetCombatTuning, type Archetype } from './combat/tuning';
import { PlajahGamesBridge } from './plajahBridge';
import { VfxSystem, HIT_SPARKS, HIT_PERFECT, KILL_BURST, SHADOW_BURST, SLASH, SLASH_PERFECT, SLASH_SHADOW, BLADE_TRAIL, STREAK_TRAIL } from '../../../services/vfx';
import { wireRemap } from './input/actions';
import { openControls, closeControls, controlsOpen } from './menu/controlsPanel';

interface SurgeWave {
  mesh: THREE.Mesh;
  life: number;
}

async function boot() {
  installMobileViewportStandard({ gameId: 'rift-realm', lockLandscapeInApp: true });
  const view = document.getElementById('view')!;
  const overlay = document.getElementById('overlay')!;
  const startBtn = document.getElementById('startBtn')!;
  const beatRing = document.getElementById('beatRing')!;
  const beatPop = document.getElementById('beatPop')!;
  const hpText = document.getElementById('hpText')!;
  const hpBar = document.getElementById('hpBar')!;
  const hpBarWrap = document.getElementById('hpBarWrap');
  const lowHpVignette = document.getElementById('lowHpVignette');
  const lowHpBanner = document.getElementById('lowHpBanner');
  const forestHud = document.getElementById('forestHud');
  const fhState = document.getElementById('fhState');
  const fhPct = document.getElementById('fhPct');
  const fhBar = document.getElementById('fhBar');
  const fhWater = document.getElementById('fhWater');
  const fhSeeds = document.getElementById('fhSeeds');
  const fhAllies = document.getElementById('fhAllies');
  const fhNote = document.getElementById('fhNote');
  let lastForestHudKey = '';
  let lastLowHpText = '';
  const resText = document.getElementById('resText')!;
  const resBar = document.getElementById('resBar')!;
  const scoreText = document.getElementById('scoreText')!;
  const waveText = document.getElementById('waveText')!;
  const camText = document.getElementById('camText')!;
  const vesselTag = document.getElementById('vesselTag')!;
  const surgeTag = document.getElementById('surgeTag')!;
  // spirit charge + heat meters bottom-right (the vessel weapons are spirit-charged: no magazines); the label shows
  // OVERHEATED / VENTING / SPIRIT DRAINED
  const ammoEl = document.createElement('div');
  ammoEl.id = 'rrAmmo';
  ammoEl.style.cssText = 'position:fixed;right:var(--hud-edge-r, 24px);bottom:calc(var(--hud-bot, 12px) + 46px);z-index:12;pointer-events:none;width:230px;font:800 12px/1 system-ui,sans-serif;letter-spacing:.14em;color:#e2f3ff;text-shadow:0 2px 6px #000;text-align:right';
  ammoEl.innerHTML = '<div data-l style="margin-bottom:6px"></div>'
    + '<div style="height:9px;background:#0b1626cc;border:1px solid #38bdf866;margin-bottom:4px"><div data-c style="height:100%;width:100%;background:linear-gradient(90deg,#0ea5e9,#a5f3fc);box-shadow:0 0 8px #38bdf8"></div></div>'
    + '<div style="height:5px;background:#1a0d08cc;border:1px solid #fb923c55"><div data-h style="height:100%;width:0;background:linear-gradient(90deg,#fbbf24,#f97316,#ef4444);box-shadow:0 0 6px #f97316"></div></div>';
  document.body.appendChild(ammoEl);
  const hudLabel = ammoEl.querySelector<HTMLElement>('[data-l]')!, hudCharge = ammoEl.querySelector<HTMLElement>('[data-c]')!, hudHeat = ammoEl.querySelector<HTMLElement>('[data-h]')!;
  const touchHud = document.getElementById('touchHud')!;
  const achToast = document.getElementById('achToast')!;

  // ── front end: the menus run (DOM + video) while the renderer starts behind them; ?rrdebug / ?studio=1 / ?menu=0 skip ──
  // player-customisable controls (services/input/remap.ts): bindings are translated onto the inputs the game listens
  // for while playing; the Controls page (Settings, pause panel) edits them
  wireRemap({ target: () => renderer.domElement, active: () => { try { return !!player?.enabled; } catch { return false; } } });
  const menu = menuSkipped() ? null : startMenu();

  let renderer: THREE.WebGPURenderer;
  try {
    renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance' });
    await renderer.init();
  } catch (err) {
    console.warn('[rift-realm] WebGPU init failed, falling back to WebGL backend:', err);
    renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', forceWebGL: true });
    await renderer.init();
  }
  menu?.attachRenderer(renderer, view);
  const choice = menu ? await menu.choice : null;
  // a campaign chapter (menu Campaign screen, or ?campaign=<vessel>&chapter=<n>) decides the map and the vessel
  const camp = resolveCampaign(choice?.campaign ?? null);
  initPlaythrough(camp ? 'campaign' : (choice as any)?.mode?.id ?? 'explore'); // telemetry session + tutorial for the real game page only
  const pickMap = MAPS.find((m) => m.param === (camp?.chapter.level ?? choice?.level ?? new URLSearchParams(location.search).get('level') ?? 'elderwood')) ?? MAPS[0];
  const pickChar = CHARS.find((c) => c.id === (camp?.campaign.vessel ?? choice?.vessel ?? 'aegis')) ?? CHARS[0];
  const loading = new LoadScreen({ mapName: pickMap.name, mapVideo: pickMap.video, mapPoster: pickMap.poster, charName: pickChar.name, charVideo: pickChar.turn, charPoster: pickChar.turnPoster, accent: pickMap.accent });
  // batched, parallel shader precompile with progress (menu/fastCompile.ts); ?fastcompile=0 = three's own
  if (new URLSearchParams(location.search).get('fastcompile') !== '0') {
    installFastCompile(renderer, (p) => loading.progress((p.built + p.ready) / Math.max(1, p.objects + p.pipelines), `${p.ready} / ${p.pipelines} shaders`));
  }
  // graphics profile (gfx.ts), picked from the adapter: Intel iGPUs get the 'intel' profile (shadows + the light pass at a
  // dynamic internal resolution + FSR 1), discrete GPUs 'high'; Settings → Graphics quality / ?q= can force low / high
  const adapter = (renderer.backend as any)?.device?.adapterInfo ?? {};
  const forced = new URLSearchParams(location.search).get('q') ?? (menuSettings.quality !== 'auto' ? menuSettings.quality : null);
  const gfx = pickGfx(adapter, forced);
  setCastQuality(gfx.profile);
  const tier: Tier = gfx.tier;
  console.info('[rift-realm] tier', tier, adapter.vendor, adapter.architecture, `profile ${gfx.profile}`);
  setSecondaryTier(tier); // cloth / wing solver budget (secondary.ts)
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = gfx.shadows;
  renderer.shadowMap.type = gfx.profile === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  const pixelRatio = gfx.pixelRatio;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  view.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 260);
  scene.add(camera);

  const levelId = camp?.chapter.level ?? choice?.level ?? new URLSearchParams(location.search).get('level') ?? 'elderwood';
  // Phase 4B: zero-egress local HQ package resolution (Windows / Android / iOS)
  const riftPkg = await findPackage('rift-realm');
  if (riftPkg) installResolver(makeResolver(riftPkg), THREE.DefaultLoadingManager);
  if (!getKTX2()) initKTX2(renderer);
  // one table of levels (studio/levelModules.ts), shared with the Game Studio
  const levelModule = moduleByParam(levelId);
  await loading.stage('assets');
  // Stream ONLY the chosen map + active vessel during boot (other vessels & distant GLBs stream gently after spawn)
  await Promise.all([prefetch.level(levelModule), prefetch.vessel(pickChar.id)]);
  await loading.stage('world');
  const arena = levelModule.build(scene, tier);
  if (gfx.shadowMapMax && gfx.shadowMapMax < 4096) capShadowMaps(scene, gfx.shadowMapMax);
  // intel profile on the low content set: one shadow map from the key light, near trees + big static casters, every 2nd frame
  const shadowRig = gfx.profile === 'intel' && gfx.shadows && tier === 'low' ? intelShadows(scene, { mapSize: gfx.shadowMapMax, every: 2 }) : null;
  // empty instanced meshes skip three's per-object work (gfx.ts); ?emptyskip=0 turns it off (A/B)
  const emptySkip = new URLSearchParams(location.search).get('emptyskip') === '0' ? null : new EmptyInstanceSkip(scene);
  // heavy static meshes (place models ~60k tris) get simplified LODs by screen size (gfx.ts); ?lod=0 turns it off
  const heavyLod = new URLSearchParams(location.search).get('lod') === '0' ? null : new HeavyMeshLod(scene, camera);
  if (shadowRig) console.info(`[gfx] shadows: ${shadowRig.casters} casters added, key light ${shadowRig.light.shadow.mapSize.x}`);
  // wet forest: damp surfaces, glossy wet patches, puddle shine (?dry turns it off); run ONCE before prepare() so shaders compile on the loading screen without mid-play stutters
  if (!new URLSearchParams(location.search).has('dry')) {
    wetten(arena.group);
  }
  await loading.stage('prepare');
  await arena.prepare?.(renderer, camera);
  camera.far = Math.max(camera.far, levelModule.look.far); camera.updateProjectionMatrix(); renderer.toneMappingExposure = levelModule.look.exposure;
  // Game Studio Play view: the project's edits to this level (spawns, enemy spots, control points, props, look) apply before anyone spawns.
  const studioLook = await applyStudioProject(levelId, arena);
  if (studioLook) { camera.far = studioLook.far; camera.updateProjectionMatrix(); renderer.toneMappingExposure = studioLook.exposure; }
  await loading.stage('collision');
  // hills sculpted in the Studio and the ground its graded roads are built up on: solid, built before collision
  const studioGrade = studioLook ? addStudioTerrain(arena.group, studioLook.level) : null;
  const collision = new CollisionWorld(arena.group);
  collision.rebuild();
  // cuttings dug by graded roads: the level's floor over them is neither drawn nor solid
  if (studioGrade?.cuts.size) {
    const cell = studioLook?.level.terrain?.cell ?? TERRAIN_CELL;
    collision.setCut(cutLookup(studioGrade.cuts, cell));
    const mask = new GroundCutMask();
    mask.update(studioGrade.cuts, cell);
    mask.apply(arena.group);
  }
  // Studio paths (trails, roads, rivers, tracks) lie on the ground the collision knows; they don't collide themselves
  setPathTier(tier === 'low');
  if (studioLook?.level.paths?.length) addStudioPaths(arena.group, studioLook.level.paths, (x, z, y) => collision.groundAt(x, z, y, 40), studioGrade?.paths);
  // soft floors with footprints; before the shaders are built, so the loading screen covers its own
  const softGround = await SoftGround.create(renderer, scene, arena.group.userData.softFloor as SoftFloor | undefined, collision, gfx.silicon ?? '');
  const postFlags = new URLSearchParams(location.search).get('post') ?? '';
  const post = gfx.post
    // the unified playkit post pipeline is opt-in (?post=playkit) until it's finished: by default the game's own
    // post (post.ts, where the light pass lives) runs, so the new lighting isn't overridden on the high tier
    ? (!postFlags.includes('playkit') || gfx.post === 'scaled'
        ? createPost(renderer, scene, camera, { scaled: gfx.post === 'scaled' })
        : (createPlaykitPostPipeline(renderer, scene, camera, {
            ao: true,
            // Water SSR already runs in creek.ts; full-scene SSR stays 1 flag away (?post=ssr) to protect frame budget
            ssr: false,
            ssrScale: 0.5,
            fxaa: true,
            bloom: 'full',
            lut: true,
            lutPreset: 'elderwood-still',
            lutStrength: 0.36,
            debugFlags: postFlags,
          }) ?? createPost(renderer, scene, camera)))
    : null;
  // dynamic resolution (intel profile): the internal scale follows the GPU frame time (gfx.ts)
  const setScale = (post as { setScale?: (s: number) => void } | null)?.setScale;
  const dynres = gfx.dynres && setScale ? new DynamicResolution(gfx.dynres, renderer, setScale) : null;

  let currentBiomeName = arena.info.name;
  let lastWave = 1;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyB' && player.enabled) {
      const b = arena.setBiome(arena.biomeIndex + 1);
      currentBiomeName = b.name;
      rhythm.setTrack(b.track);
      showBeatFeedback(`REALM · ${b.name.toUpperCase()}`, '#fbbf24');
    }
  });

  const rhythm = menu?.rhythm ?? new RhythmEngine(); // the menus' score keeps playing into the level
  const controls = new UnifiedControls(renderer.domElement);
  const usedVessels = new Set<VesselId>(['aegis']);
  let toastTimer: number | undefined;
  const plajah = new PlajahGamesBridge((title) => {
    achToast.textContent = `ACHIEVEMENT UNLOCKED · ${title}`;
    achToast.classList.add('on');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => achToast.classList.remove('on'), 2800);
  });

  await loading.stage('characters');
  await prefetch.vessel(pickChar.id);
  const player = new PlayerController(camera, renderer.domElement);
  player.world = collision;
  player.spawnAt(arena.spawns.a.pos, arena.spawns.a.yaw);
  scene.add(player.object);
  if (choice) player.setVessel(choice.vessel, true); // the vessel picked on the character screen
  else { const v = new URLSearchParams(location.search).get('vessel'); if (v && v in VESSELS) player.setVessel(v as VesselId, true); } // carried through a hub portal
  if (camp?.campaign.vessel) player.setVessel(camp.campaign.vessel, true); // a campaign is played as its own vessel

  // Live Vibe / Community Multiplayer Forge hook (active only inside Game Studio iframe; null in regular play)
  const liveVibe = new URLSearchParams(location.search).get('studio') === '1'
    ? createLiveVibeRuntime({
        scene,
        camera,
        renderer,
        arenaGroup: arena.group,
        collision,
        player,
        initialLevel: studioLook?.level ?? null,
        onToast: (msg, col) => showBeatFeedback(msg, col ?? '#38bdf8'),
      })
    : null;

  // Desktop Ultra Phase A3: zero-overhead PKS2 binary scene sync when hosted inside Plajah Desktop WinUI
  const desktopUltraSync = PlaykitDesktopUltraBridge.isWinUiDesktop()
    ? createThreeSceneSyncAdapter(scene as any, camera as any, renderer as any)
    : null;

  // a Studio level with rules decides who arrives and how the level ends (studio/rulesHost.ts); else the endless trials run
  const ruled = !!studioLook?.level.rules.some(r => r.enabled);
  initCombatTuning(); // combat/tuning.ts: the Studio's / a saved override applies before anyone spawns
  // the game mode (modes/index.ts): the menu's Mode step, else ?mode=<id> (or the old ?trials=); Free Roam by default.
  // Any map hosts any mode; a hub (the Void Sanctum) starts empty and its runes start one.
  let picked = resolveMode(camp ? 'campaign' : choice?.mode);
  if (picked.mode.id === 'campaign' && !camp) picked = resolveMode('explore'); // ?mode=campaign with no chapter
  const mode = ruled ? null : picked.mode;
  const enemies = new EnemyManager(scene, collision, arena.enemySpots, !!mode?.autoWaves && !arena.hub);
  const targeting = new Targeting(camera, collision);
  let moveAmt = 0; // 0…1 how hard the player is moving (aim assist widens on the run)
  const objectives = new Objectives(scene, arena.controlPoints ?? [], (x, z, y) => collision.groundAt(x, z, y, 10));
  enemyNav.goal = (arena.controlPoints?.length && !ruled) ? (p) => objectives.targetFor(p) : null;

  // Domination match (levels with control points, no Studio rules): first side to MATCH_SCORE points (each owned point
  // scores every 2 s), or the leader when the clock runs out. Downed players respawn at their spawn.
  const MATCH_SCORE = 100, MATCH_SECONDS = 8 * 60;
  // The match waits for you (Kenne: "keeps telling me defeat with no activity fighting against me" — enemies took the
  // points while he explored): it starts when you step onto a point, land a hit or get hit; until then nobody captures.
  const match = { on: !!arena.controlPoints?.length && !!mode?.domination, started: false, over: false, time: 0, downs: 0, kills: 0 };
  const startMatch = () => { if (!match.on || match.started || match.over) return; match.started = true; showBeatFeedback('MATCH ON · HOLD A / B / C', '#38bdf8'); };
  if (match.on) enemies.onKilled = () => { match.kills++; };
  const endMatch = (won: boolean, draw = false) => {
    match.over = true;
    rhythm.setMood(won || draw ? 'victory' : 'defeat');
    player.enabled = false;
    if (document.pointerLockElement) document.exitPointerLock();
    const m = Math.floor(match.time / 60), sec = Math.floor(match.time % 60).toString().padStart(2, '0');
    const box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:60;display:grid;place-items:center;background:radial-gradient(#06101cdd,#02060cf2);font-family:Segoe UI,sans-serif;color:#e6f1ff';
    box.innerHTML = `<div style="text-align:center"><div style="letter-spacing:.4em;font-size:13px;color:#8fb3d9">${arena.info.name.toUpperCase()} · DOMINATION</div>
      <div style="font-size:64px;font-weight:800;letter-spacing:.08em;margin:10px 0;color:${won ? '#38bdf8' : draw ? '#e2e8f0' : '#fb923c'};text-shadow:0 0 24px ${won ? '#38bdf8' : draw ? '#94a3b8' : '#fb923c'}">${won ? 'VICTORY' : draw ? 'DRAW' : 'DEFEAT'}</div>
      <div style="font-size:18px;margin-bottom:6px">${objectives.score.blue} — ${objectives.score.orange}</div>
      <div style="font-size:13px;color:#9fb6cc;margin-bottom:22px">${m}:${sec} · ${match.kills} kills · downed ${match.downs}×</div>
      <button id="rrAgain" style="padding:12px 28px;font:700 14px Segoe UI,sans-serif;letter-spacing:.14em;color:#04111c;background:linear-gradient(90deg,#38bdf8,#fbbf24);border:0;cursor:pointer">PLAY AGAIN</button></div>`;
    document.body.appendChild(box);
    box.querySelector<HTMLButtonElement>('#rrAgain')!.onclick = () => location.reload();
  };
  objectives.onCapture = (def, owner) => showBeatFeedback(`${def.id} · ${def.name.toUpperCase()} ${owner === 'blue' ? 'CAPTURED' : 'LOST'}`, owner === 'blue' ? '#38bdf8' : '#fb923c');
  let hazardCooldown = 0;
  const jumpPads = arena.jumpPads?.length ? new JumpPads(arena.jumpPads) : null;
  const portals = arena.portals?.length ? new Portals(arena.portals, () => player.vessel.id, (p) => showBeatFeedback(`TO ${p.name.toUpperCase()}`, '#c4b5fd')) : null;
  // what modes need from this map (spawns, bounds, anchors, objective spots), derived from the level
  const arenaDesc = describeArena(arena, (x, z, y) => collision.groundAt(x, z, y, 60));
  const modes = !ruled ? new ModeRunner({
    scene, foes: enemies, arena: arenaDesc, playerPos: () => player.object.position,
    banner: (t, hex) => showBeatFeedback(t, hex),
    finished: (r, again) => {
      rhythm.setMood(r.won ? 'victory' : 'defeat');
      player.enabled = false;
      if (document.pointerLockElement) document.exitPointerLock();
      const resume = () => { player.enabled = true; player.hp = player.maxHp; rhythm.setMood('explore'); };
      showModeResult(r, () => { resume(); again(); }, resume, arena.hub ? undefined : () => travelTo('sanctum', player.vessel.id));
    },
  }, arena.trialPads ?? []) : null;
  // campaign chapter (campaign/runner.ts): intro beat → objectives → outro, progress saved (device + Plajah cloud)
  const campaign = camp && !ruled ? new CampaignRunner({
    scene, foes: enemies, arena: arenaDesc, playerPos: () => player.object.position,
    banner: (t, hex) => showBeatFeedback(t, hex),
    freeze: (on) => {
      if (on) { player.enabled = false; if (document.pointerLockElement) { releasingLock = true; document.exitPointerLock(); } }
      else enterRift(controls.isTouchDevice);
    },
    mood: (m) => rhythm.setMood(m),
    respawn: () => { player.hp = player.maxHp; player.spawnAt(arena.spawns.a.pos, arena.spawns.a.yaw); },
    goto: (n) => {
      const q = new URLSearchParams(location.search);
      if (n === null) { q.delete('campaign'); q.delete('chapter'); q.set('menustart', 'campaign'); } else { q.set('campaign', camp.campaign.id); q.set('chapter', String(n)); }
      location.search = q.toString();
    },
  }, camp.campaign, camp.chapter) : null;
  let campaignPending = !!campaign;
  void campaignCloud.sync();
  // a scripted mode starts on the first played frame (the HUD's banner isn't up yet during boot)
  let modePending = mode?.scripted ? mode.id : null;
  let modeNote = picked.fellBack ? `${picked.asked} isn't ready yet · Free Roam` : null;
  const rules = ruled && studioLook ? createRules({
    scene, enemies, player, level: studioLook.level, names: studioLook.names, fallbackSpots: arena.enemySpots,
    groundAt: (x, z, y) => collision.groundAt(x, z, y, 10),
    respawn: () => { player.hp = player.maxHp; player.spawnAt(arena.spawns.a.pos, arena.spawns.a.yaw); },
  }) : null;

  let resonance = 1.0;
  let lastBeatHit = 0; // when the last on-beat shot landed (resonance grace)
  let score = 0;
  let popTimeout: number | undefined;
  const shakeV = new THREE.Vector3(), assistV = new THREE.Vector3();
  // third person plays like Gears of War (captured mouse-look, over the shoulder); ?aim=cursor keeps the old cursor aim
  const AIM_STYLE = new URLSearchParams(location.search).get('aim') ?? 'look';
  let wasAimHeld = false;
  let releasingLock = false; // the game dropped the pointer lock itself (cursor aim), so the unlock isn't a pause
  const surges: SurgeWave[] = [];
  const raycaster = new THREE.Raycaster();
  // Particles (services/vfx): sparks on every hit, a burst of shards on a kill; bounce off the real ground.
  const vfx = new VfxSystem({ ground: (x, z, y) => collision.groundAt(x, z, y, 4) });
  scene.add(vfx.group);
  // Each weapon's tracer (weapons.ts: lance beam, scatter streaks, chord bolts), pooled.
  const tracers = new Tracers();
  scene.add(tracers.group);
  // Strikes: a blade trail off the right hand (third person) and a dash streak, fed each frame while active.
  const blade = vfx.trail(BLADE_TRAIL), dashTrail = vfx.trail(STREAK_TRAIL);
  const bladeA = new THREE.Vector3(), bladeB = new THREE.Vector3(), dashP = new THREE.Vector3();
  let bladeT = 0, dashT = 0, strikeFlip = false;
  let armoryRef: WorldArmory | null = null;
  let wasEnabledBeforeArmory = false;
  // A dangerous world (danger/*, Elderwood + the Wilds): predators that hunt you and the rift's creatures, environment
  // hazards with status effects, night danger. Predators join the shot raycast, melee, Soul Surge and the lock-on list.
  const danger = createDanger({
    scene, camera, collision, vfx, player, enemies, level: levelId, lo: tier === 'low',
    beat: () => rhythm.beatIndex, pulse: () => rhythm.pulse, phase: () => rhythm.phase,
    busy: () => melee.busy || melee.blocking || Boolean(armoryRef?.nearbyPickup || armoryRef?.isOpen), // no eating while picking up gear / armory open
    addResonance: (n) => { resonance = Math.min(4.0, resonance + n); showBeatFeedback(`RESONANCE +${n.toFixed(1)}`, '#b36aff'); },
    hurt: (dmg) => { if (player.downed) return; startMatch(); player.hp = Math.max(0, player.hp - dmg); controls.rumble(0.65, 0.4, 140); if (player.hp === 0) downPlayer(match.on, 'predator'); else player.takeHit(dmg); },
    say: (t, c) => showBeatFeedback(t, c),
    onKill: (xp, name) => { play.emit('wild_killed', { name: String(name).slice(0, 40) }); score += Math.round(xp * 4 * resonance); plajah.creditXp(Math.round(xp * resonance), enemies.wave); plajah.unlock('rift_realm_first_blood'); showBeatFeedback(`${name.toUpperCase()} DOWN · +${xp} XP`, '#ffb366'); },
  });
  const foes = () => (danger ? danger.foes(enemies.enemies) : enemies.enemies);
  // Tree ents (ents/*, the Wilds): a ~40 % chance per session of a 46 m walking guardian, rooted among the canopy or
  // crossing the forest; it helps, ignores or threatens you by your soul's alignment and fights the rift's creatures.
  const ents = createEnts({
    scene, camera, collision, vfx, player, enemies, danger, level: levelId, lo: tier === 'low',
    sound: (k, g, pan) => rhythm.playEnt(k, g, pan),
    hurt: (dmg) => { if (player.downed) return; startMatch(); player.hp = Math.max(0, player.hp - dmg); controls.rumble(0.8, 0.55, 190); if (player.hp === 0) downPlayer(match.on, 'ent'); else player.takeHit(dmg); },
    say: (t, c) => showBeatFeedback(t, c),
  });
  if (ents) await ents.prepare(renderer, camera);

  // ── Stream water physics, swimming, cliff climbing, double jump VFX, retracting grapple hook & World Armory ──
  const isWilds = levelId === 'elderwood' && !new URLSearchParams(location.search).has('classic');
  if (levelId === 'elderwood') {
    player.waterSampler = (x, z, gy) => sampleWaterAt(x, z, gy, isWilds);
  }
  vfx.recipes.double_jump = {
    id: 'double_jump',
    emitters: [
      { layer: 'add', shape: 'ring', count: 1, life: 0.34, speed: 0, size: [0.35, 2.3], color: ['tint+white', 'tint'], intensity: 1.8, alpha: [0.95, 0] },
      { layer: 'add', shape: 'soft', count: [12, 16], life: [0.25, 0.48], speed: [2.2, 5.2], spread: Math.PI * 0.45, radius: 0.4, size: [0.12, 0.03], color: ['tint+white', 'tint'], intensity: 2.2, drag: 1.8 },
    ],
  };
  vfx.recipes.water_splash = {
    id: 'water_splash',
    emitters: [
      { layer: 'alpha', shape: 'ring', count: 1, life: 0.75, speed: 0, size: [0.4, 2.8], color: [0xb8f3ff, 0x38bdf8], alpha: [0.55, 0] },
      { layer: 'alpha', shape: 'soft', count: [10, 16], life: [0.35, 0.75], speed: [2.0, 5.4], spread: 0.75, radius: 0.4, size: [0.1, 0.28], color: [0xdcf7ff, 0x7dd3fc], alpha: [0.65, 0], gravity: 9.5, drag: 0.6 },
    ],
  };
  vfx.recipes.grapple_latch = {
    id: 'grapple_latch',
    emitters: [
      { layer: 'add', shape: 'ring', count: 1, life: 0.3, speed: 0, size: [0.2, 1.8], color: ['tint+white', 'tint'], intensity: 2.0, alpha: [0.95, 0] },
      { layer: 'add', shape: 'spark', count: [12, 18], life: [0.25, 0.45], speed: [4, 9], spread: Math.PI * 0.5, size: [0.1, 0.02], color: ['tint+white', 'tint'], intensity: 2.4, gravity: 8 },
    ],
  };

  const grapple = new GrappleHook(scene);
  let lastGrappleHint = 0;
  let lastPadUi = false;
  player.onGrapple = () => {
    if (!player.enabled || player.downed) return;
    const { origin, dir } = player.getAimRay();
    const res = grapple.trigger(player.vessel, origin, dir, collision, player.loadoutStats.grappleRangeMul);
    if (res === 'fired') {
      play.emit('grapple');
      vfx.spawn(vfx.recipes.grapple_latch, grapple.anchor, { dir: [grapple.normal.x, grapple.normal.y, grapple.normal.z], tint: player.vessel.grapple!.color });
      rhythm.playDash(true);
      controls.rumble(0.55, 0.45, 115);
      showBeatFeedback(`${player.vessel.grapple!.label} LATCHED`, `#${player.vessel.grapple!.color.toString(16).padStart(6, '0')}`);
    } else if (res === 'detached') {
      player.setGrapplePull(false);
    } else if (res === 'unsupported') {
      const now = performance.now();
      if (now - lastGrappleHint > 2400) {
        lastGrappleHint = now;
        const hint = lastPadUi ? 'RB TO STALKER OR SYLVA' : 'USE [2] STALKER OR [6] SYLVA';
        showBeatFeedback(`NO GRAPPLE ON ${player.vessel.name.toUpperCase()} · ${hint}`, '#94a3b8');
      }
    } else if (res === 'no_target') {
      const now = performance.now();
      if (now - lastGrappleHint > 1200) {
        lastGrappleHint = now;
        showBeatFeedback('AIM AT A CLIFF, TREE OR LEDGE TO GRAPPLE', '#94a3b8');
      }
    }
  };
  player.onGrappleSlingshot = () => { grapple.cancel(true); rhythm.playDash(true); controls.rumble(0.42, 0.35, 95); };
  player.onDoubleJump = (pos) => {
    play.emit('double_jump');
    vfx.spawn(vfx.recipes.double_jump, pos, { dir: [0, 1, 0], tint: player.loadoutStats.accentColor ?? player.vessel.primaryColor });
    rhythm.playDash(true);
    controls.rumble(0.24, 0.2, 65);
  };
  player.onWaterSplash = (pos, strength) => {
    vfx.spawn(vfx.recipes.water_splash, pos, { dir: [0, 1, 0], scale: Math.max(0.6, Math.min(2.0, strength)) });
    controls.rumble(Math.min(0.6, 0.16 + strength * 0.18), 0.22, 80);
  };
  player.onDrownTick = (dmg) => {
    if (player.downed) return;
    player.hp = Math.max(0, player.hp - dmg);
    controls.rumble(0.5, 0.3, 120);
    showBeatFeedback(`OUT OF AIR -${dmg}`, '#38bdf8');
    if (player.hp === 0) downPlayer(match.on);
  };
  player.onClimbMantle = () => { rhythm.playDash(false); controls.rumble(0.25, 0.18, 70); };

  const allowVesselSwitch = () => isVesselSwitchAllowed({
    modeId: mode?.id ?? null,
    modeRunning: Boolean(modes?.running),
    inCampaign: Boolean(camp),
    ruled,
  });
  const activeModeLabel = () => (camp ? 'Campaign' : ruled ? 'Custom Rules' : modes?.running && modes.mode ? modes.mode.name : mode?.name ?? 'Free Roam');
  let lastVesselLockWarn = 0;
  player.canSwitchVessel = allowVesselSwitch;
  player.onVesselSwitchBlocked = () => {
    const now = performance.now();
    if (now - lastVesselLockWarn < 1800) return;
    lastVesselLockWarn = now;
    showBeatFeedback(`CHARACTER LOCKED IN ${activeModeLabel().toUpperCase()} · SWITCH IN FREE ROAM`, '#d9b26a');
  };

  let galeHasteT = 0;
  const armory = new WorldArmory({
    scene,
    wilds: isWilds,
    ground: (x, z) => collision.terrain ? collision.terrain.heightAt(x, z, 1e4) : (collision.groundAt(x, z, 80, 200) ?? 0),
    canSwitchVessel: allowVesselSwitch,
    currentVessel: () => player.vessel.id,
    modeName: activeModeLabel,
    onApply: (preset, stats) => {
      player.applyLoadout(preset, stats);
      updateVesselUI(player.vessel.id);
    },
    onItemEffect: (effect) => {
      if (effect === 'heal') { player.hp = Math.min(player.maxHp, player.hp + 65); }
      else if (effect === 'charge') { player.weapons.addCharge(60, 'spirit_cell'); resonance = Math.min(4.0, resonance + 1.0); }
      else if (effect === 'haste') { galeHasteT = 20; }
      rhythm.playSurge();
      controls.rumble(0.4, 0.35, 110);
    },
    say: (t, c) => showBeatFeedback(t, c),
    onToggle: (open) => {
      if (open) {
        wasEnabledBeforeArmory = player.enabled;
        player.enabled = false;
      } else if (wasEnabledBeforeArmory && overlay.classList.contains('hidden')) {
        player.enabled = true;
      }
    },
  });
  armoryRef = armory;
  // Pick up nearby glowing world weapons / armor / items on H before danger/eat handles foraging
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' && !e.repeat && player.enabled && !player.downed && armory.nearbyPickup) {
      if (armory.tryPickup()) { e.stopImmediatePropagation(); rhythm.playDash(true); }
    }
  }, true);
  window.addEventListener('gamepadconnected', () => {
    showBeatFeedback('CONTROLLER READY · LB GRAPPLE · LT+D-◀▶ LOADOUT · HOLD VIEW ARMORY', '#d9b26a');
  });

  // Underwater tint vignette & compact Traversal HUD (Grapple lock, Swimming current / Breath, Climbing grip)
  const uwOverlay = document.createElement('div');
  uwOverlay.style.cssText = 'position:fixed;inset:0;z-index:8;pointer-events:none;background:radial-gradient(circle at 50% 45%, rgba(12,90,118,0.22), rgba(4,36,56,0.62));opacity:0;transition:opacity .25s';
  const travHud = document.createElement('div');
  travHud.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:12;pointer-events:none;display:flex;gap:10px;align-items:center;font:800 11px/1.2 system-ui,sans-serif;letter-spacing:.1em;color:#e2f3ff;text-shadow:0 1px 6px #000';
  document.body.append(uwOverlay, travHud);
  let lastTravHtml = '';

  const btnGrappleEl = document.getElementById('btnGrapple');
  const btnPickupEl = document.getElementById('btnPickup');
  let lastTouchGrappleState = '';
  let lastTouchPickupState = '';
  if (controls.isTouchDevice) {
    touchHud.classList.add('on');
    document.body.classList.add('rr-touch');
  }

  function showBeatFeedback(label: string, color: string) {
    beatPop.textContent = label;
    beatPop.style.color = color;
    beatPop.style.opacity = '1';
    window.clearTimeout(popTimeout);
    popTimeout = window.setTimeout(() => { beatPop.style.opacity = '0'; }, label.length > 22 ? 1900 : 480);
  }

  // The beat is a bonus, never a requirement (Kenne): an on-beat action earns a callout and extra power; an off-beat one
  // is just a normal action, with no 'OFF BEAT' scolding
  function showQuality(quality: BeatQuality) {
    if (quality === 'OFF') return;
    showBeatFeedback(quality === 'PERFECT' ? 'PERFECT RESONANCE' : 'ON BEAT', quality === 'PERFECT' ? '#fbbf24' : '#38bdf8');
  }

  // Hit feedback (Fortnite-style): an X hit marker on the crosshair (white, red on a kill) and the damage number
  // popping up at the hit point, rising and fading.
  const hitMarker = document.createElement('div');
  hitMarker.style.cssText = 'position:fixed;left:50%;top:50%;width:26px;height:26px;transform:translate(-50%,-50%);pointer-events:none;z-index:13;opacity:0';
  hitMarker.innerHTML = '<svg viewBox="0 0 26 26" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M3 3l6 6M23 3l-6 6M3 23l6-6M23 23l-6-6"/></svg>';
  document.body.appendChild(hitMarker);
  const projV = new THREE.Vector3();
  function showHit(point: THREE.Vector3, dmg: number, killed: boolean) {
    hitMarker.style.color = killed ? '#ff3b4e' : '#ffffff';
    hitMarker.style.filter = `drop-shadow(0 0 3px ${killed ? '#ff3b4e' : '#000'})`;
    hitMarker.animate([
      { opacity: 1, transform: `translate(-50%,-50%) scale(${killed ? 1.5 : 1.25})` },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', offset: 0.35 },
      { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' },
    ], { duration: killed ? 420 : 280, easing: 'ease-out' });
    projV.copy(point).project(camera);
    if (projV.z > 1) return;
    const n = document.createElement('div');
    const x = (projV.x * 0.5 + 0.5) * window.innerWidth + (Math.random() - 0.5) * 24;
    const y = (-projV.y * 0.5 + 0.5) * window.innerHeight;
    n.textContent = String(dmg);
    n.style.cssText = `position:fixed;left:${x}px;top:${y}px;transform:translate(-50%,-50%);pointer-events:none;z-index:13;font:800 ${killed ? 24 : 18}px/1 system-ui,sans-serif;color:${killed ? '#ff3b4e' : '#ffffff'};-webkit-text-stroke:1px #000;text-shadow:0 2px 4px #000`;
    document.body.appendChild(n);
    n.animate([
      { transform: 'translate(-50%,-50%) scale(1.35)', opacity: 1 },
      { transform: 'translate(-50%,-90%) scale(1)', opacity: 1, offset: 0.3 },
      { transform: 'translate(-50%,-220%) scale(0.9)', opacity: 0 },
    ], { duration: 750, easing: 'ease-out' }).onfinish = () => n.remove();
  }

  /** One ray of a shot (a pellet of the scatter); the weapon's tracer, impact FX and sounds. Returns whether it hit. */
  function fireSingleRay(quality: BeatQuality, spreadRad: number, baseDmg: number, primaryHex: number, muzzle: THREE.Vector3, quiet = false) {
    const w = player.weapon;
    const { origin, dir } = player.getAimRay();
    targeting.assist(origin, dir, moveAmt); // locked: straight at the target; soft: pulled toward it
    if (spreadRad > 0) {
      dir.x += (Math.random() - 0.5) * spreadRad * 2;
      dir.y += (Math.random() - 0.5) * spreadRad * 2;
      dir.z += (Math.random() - 0.5) * spreadRad * 2;
      dir.normalize();
    }

    const worldDist = collision.rayDistance(origin, dir, 120);
    raycaster.set(origin, dir);
    raycaster.far = worldDist;
    const hits = raycaster.intersectObjects(danger ? [...enemies.getHitMeshes(), ...danger.hitMeshes()] : enemies.getHitMeshes(), false);

    let endPt = origin.clone().addScaledVector(dir, worldDist);

    const pHit = hits.length && danger ? danger.damage(hits[0].object, Math.round(baseDmg * (1 + (resonance - 1) * 0.25) * (danger?.dmgMul ?? 1)), origin) : null;
    if (pHit) { // a predator
      endPt = hits[0].point;
      if (!quiet || pHit.killed) rhythm.playHit(pHit.killed);
      showHit(hits[0].point, Math.round(baseDmg * (1 + (resonance - 1) * 0.25) * (danger?.dmgMul ?? 1)), pHit.killed);
      vfx.spawn(recipe(quality === 'PERFECT' ? w.fx.impactPerfect : w.fx.impact), hits[0].point, { dir: [-dir.x, -dir.y, -dir.z], tint: primaryHex });
    } else if (hits.length > 0) {
      endPt = hits[0].point;
      const enemyId = hits[0].object.userData.enemyId as number;
      const dmg = Math.round(baseDmg * (1 + (resonance - 1) * 0.25) * (danger?.dmgMul ?? 1));
      const res = enemies.damageEnemy(enemyId, dmg, dir, 0, { source: 'shot' });
      if (res) {
        startMatch();
        melee.onShot(res, enemies.byId(enemyId)); // shots interrupt wind-ups, fill the stagger meter, keep launched enemies up; a strike right after closes in (gun-fu)
        if (!quiet || res.killed) rhythm.playHit(res.killed);
        if (!quiet) rhythm.playSfx(w.sounds.impact, { gain: 0.55, send: 0.3 });
        showHit(hits[0].point, dmg, res.killed);
        vfx.spawn(recipe(quality === 'PERFECT' ? w.fx.impactPerfect : w.fx.impact), hits[0].point, { dir: [-dir.x, -dir.y, -dir.z], tint: primaryHex, count: quality === 'PERFECT' && spreadRad > 0.03 ? 0.5 : 1 });
        if (res.killed) vfx.spawn(KILL_BURST, res.pos.clone().setY(res.pos.y + 1), { tint: primaryHex });
        if (res.killed) {
          const pts = Math.round(100 * resonance);
          score += pts;
          plajah.creditXp(Math.round(15 * resonance), enemies.wave);
          plajah.unlock('rift_realm_first_blood');
          if (enemies.wave >= 3) plajah.unlock('rift_realm_trial_3');
        }
      }
    }

    enemies.shotFired(origin, dir); // enemies near the line may juke the next shot
    if (!hits.length && worldDist < 120) {
      vfx.spawn(recipe(w.fx.impact), endPt, { dir: [-dir.x, -dir.y, -dir.z], tint: primaryHex, count: 0.7 });
      if (!quiet) rhythm.playSfx(w.sounds.impact, { gain: 0.3, send: 0.5 });
    }
    tracers.spawn(muzzle, endPt, w.fx.tracer, primaryHex, quality === 'PERFECT');
    return hits.length > 0;
  }

  function fireShot() {
    if (!player.enabled) return;
    const beat = rhythm.evaluateBeat(); // first: on the beat a shot costs less spirit charge and builds less heat
    if (!player.useRound(beat.quality)) return; // venting, switching, down, overheated, or drained (player.onDryFire clicks)
    play.emit('fire');
    melee.shotFired(); // gun-fu: a strike that has landed cancels into the shot (combat/melee.ts)
    combatT = Math.min(combatT, 3); // firing keeps the combat music going
    player.faceAimNow(); // third person: the gun points at the crosshair point when the shot leaves it
    const spec = player.vessel;
    showQuality(beat.quality);
    danger?.noise(player.object.position, 60); // predators hear gunshots

    // resonance only builds on the beat (it fades slowly by itself when you stop landing beats; see frame())
    if (beat.quality === 'PERFECT') { resonance = Math.min(4.0, resonance + 0.35); lastBeatHit = performance.now(); }
    else if (beat.quality === 'GOOD') { resonance = Math.min(4.0, resonance + 0.15); lastBeatHit = performance.now(); }

    if (resonance >= 4.0) plajah.unlock('rift_realm_perfect_resonance');

    // a normal shot does the vessel's full damage scaled by equipped Armory weapon/gear bonuses
    const baseDmg = Math.round((
      beat.quality === 'PERFECT' ? spec.dmgPerfect : beat.quality === 'GOOD' ? Math.round((spec.dmgGood + spec.dmgPerfect) / 2) : spec.dmgGood
    ) * player.loadoutStats.dmgMul);
    const shotColor = player.loadoutStats.accentColor ?? spec.primaryColor;
    const totalPellets = spec.pellets + player.loadoutStats.pelletsBonus;

    const triggerBurst = () => {
      if (player.vessel.id !== spec.id || player.downed) return; // switched away mid-burst
      rhythm.playShot(beat.quality, spec.id);
      player.triggerMuzzleFlash();
      // the shot leaves the real barrel tip (the Chord Repeater cycles its three barrels)
      const muzzle = player.getMuzzleWorldPos(true), d = player.getAimRay().dir;
      vfx.spawn(recipe(player.weapon.fx.muzzle), muzzle, { dir: [d.x, d.y, d.z], tint: shotColor });
      // bloom: hip fire on the move sprays, standing and aiming is near-exact (player.spreadRad, weapons.ts spread)
      const spread = player.spreadRad(spec.spreadRad);
      for (let p = 0; p < totalPellets; p++) {
        fireSingleRay(beat.quality, spread, baseDmg, shotColor, muzzle, p > 0);
      }
      player.recoil();
    };

    triggerBurst();
    for (let b = 1; b < spec.burstCount; b++) {
      window.setTimeout(triggerBurst, b * spec.burstDelayMs);
    }
  }

  function triggerSoulSurge() {
    // a Banyan root cage's Void Burst window (danger/wardens.ts) lets Surge fire at any resonance
    const wardenSurge = danger?.wardens.info().window?.key === 'surge';
    if (resonance < 2.0 && !wardenSurge) {
      play.emit('surge_empty');
      showBeatFeedback('NEED 2.0x RESONANCE', '#f43f5e');
      return;
    }
    resonance = Math.max(1.0, resonance - 1.0);
    play.emit('surge');
    rhythm.playSurge();
    plajah.unlock('rift_realm_soul_surge');
    showBeatFeedback('SOUL SURGE!', '#f59e0b');

    const center = player.object.position.clone();
    const ringGeo = new THREE.TorusGeometry(1.0, 0.12, 8, 36);
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = new THREE.MeshBasicNodeMaterial({
      color: player.vessel.accentColor,
      transparent: true,
      opacity: 0.9,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(center.x, center.y + 0.6, center.z);
    scene.add(ring);
    surges.push({ mesh: ring, life: 0.35 });

    // Damage & knock back all enemies within 8.5 m
    const targets = [...enemies.enemies];
    for (const e of targets) {
      const toEnemy = new THREE.Vector3().subVectors(e.mesh.position, center);
      toEnemy.y = 0;
      const d = toEnemy.length();
      if (d <= 8.5) {
        if (d > 0.01) toEnemy.divideScalar(d);
        const res = enemies.damageEnemy(e.id, 45, toEnemy, 3.6, { source: 'surge', hitstun: 0.7, guardDmg: 80, launch: 7 });
        if (res?.killed) score += Math.round(125 * resonance);
      }
    }
    danger?.blast(center, 8.5, 45);
  }

  function updateVesselUI(activeId: VesselId) {
    const spec = VESSELS[activeId];
    vesselTag.textContent = `${spec.name} · ${spec.weaponName}`;
    for (const id of VESSEL_ORDER) {
      const el = document.getElementById(`v-${id}`);
      el?.classList.toggle('active', id === activeId);
    }
  }

  for (const id of VESSEL_ORDER) {
    const el = document.getElementById(`v-${id}`);
    el?.addEventListener('click', () => {
      if (player.enabled) player.setVessel(id);
    });
    el?.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (player.enabled) player.setVessel(id);
    }, { passive: false });
  }

  player.onSwitchVessel = (spec) => {
    play.emit('vessel_switch');
    usedVessels.add(spec.id);
    if (usedVessels.size === VESSEL_ORDER.length) {
      plajah.unlock('rift_realm_vessel_master');
    }
    updateVesselUI(spec.id);
  };
  updateVesselUI(player.vessel.id);

  player.onToggleView = (fp) => {
    const k = lastPadUi ? 'VIEW' : 'V';
    camText.textContent = fp ? `1ST PERSON [${k}]` : `3RD PERSON [${k}]`;
  };

  player.onDash = () => {
    play.emit('dash');
    melee.noteDash(); // i-frames; a strike right after is the lunge
    dashTrail.setColor(player.vessel.primaryColor); dashTrail.emitting = true; dashT = 0.32;
    const evalRes = rhythm.evaluateBeat();
    const onBeat = evalRes.quality !== 'OFF';
    rhythm.playDash(onBeat);
    if (onBeat) {
      resonance = Math.min(4.0, resonance + 0.25);
      showQuality(evalRes.quality);
    }
  };

  player.onSoulSurge = triggerSoulSurge;
  const reticleEl = document.getElementById('reticle') as HTMLElement | null;
  let lastAim = 0;

  // Close combat (combat/melee.ts): light / heavy chains, guard + perfect parry, launchers, guard breaks, Soul-Rend.
  const melee = new Melee({
    player, enemies, vfx, rhythm, targeting, camera,
    dmgMul: () => (danger?.dmgMul ?? 1) * player.loadoutStats.dmgMul, // Furyberry + Armory weapon/gear bonus
    rayDistance: (o, d, m) => collision.rayDistance(o, d, m),
    resonance: { get: () => resonance, set: (v) => { resonance = v; if (resonance >= 4.0) plajah.unlock('rift_realm_perfect_resonance'); } },
    addScore: (pts) => { score += pts; },
    feedback: showBeatFeedback,
    showHit,
    onKill: (_e, how) => {
      plajah.creditXp(Math.round((how === 'rend' ? 30 : 20) * resonance), enemies.wave);
      plajah.unlock('rift_realm_first_blood');
      if (how === 'rend') plajah.unlock('rift_realm_soul_rend');
      if (enemies.wave >= 3) plajah.unlock('rift_realm_trial_3');
    },
    onContact: () => { startMatch(); combatT = 0; },
    onSwing: (tint, perfect) => {
      blade.setColor(perfect ? 0xffd36a : tint, perfect ? 0xff9a2a : tint); blade.emitting = true; bladeT = 0.42;
      if (danger) { // the swing also lands on predators in reach (combat/melee.ts handles the rift's creatures)
        const pp = player.object.position, fwd = new THREE.Vector3(-Math.sin(player.bodyYaw), 0, -Math.cos(player.bodyYaw)), t = targeting.target;
        if (t && danger.isPredator(t)) { const to = t.mesh.position.clone().sub(pp).setY(0); if (to.length() < 4.5 && to.length() > 0.2) fwd.copy(to.normalize()); }
        for (const h of danger.melee(pp, fwd, perfect ? 36 : 24)) { showHit(h.pos, perfect ? 36 : 24, h.killed); vfx.spawn(perfect ? HIT_PERFECT : HIT_SPARKS, h.pos, { tint }); rhythm.playHit(h.killed); }
      }
    },
  });
  const triggerMeleeStrike = () => { if (player.enabled) melee.light(); };
  melee.wireEnemyFx(); // enemy tells: wind-up sounds, the slam's shock ring, bolts bursting on walls
  const camSave = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() }, cinPos = new THREE.Vector3(), cinLook = new THREE.Vector3(), cinM = new THREE.Matrix4(), cinQ = new THREE.Quaternion();

  player.onStrike = triggerMeleeStrike;
  player.onReload = () => rhythm.playReload();
  player.onFists = (on) => showBeatFeedback(on ? 'HAND TO HAND' : 'WEAPON DRAWN', on ? '#fb7185' : '#38bdf8');

  // Mouse: right = fire (hold to keep firing on the beat), left = melee strike, middle / Tab = lock-on — all read
  // through UnifiedControls (controls.ts). Soul Surge is Q (Y on a controller), LT holds the lock.
  renderer.domElement.addEventListener('contextmenu', (e) => e.preventDefault());
  document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) targeting.release(); });

  // ── score: the music fits the moment (rhythm.ts music director); N skips to another song of the same mood ──
  let combatT = 99; // seconds since the last fight contact (shot, hit, enemy close)
  const nowPlaying = document.createElement('div');
  nowPlaying.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:12;pointer-events:none;font:600 11px/1.3 system-ui,sans-serif;letter-spacing:.12em;color:#bfe9ff;text-shadow:0 0 6px #000;opacity:0;transition:opacity .6s';
  document.body.appendChild(nowPlaying);
  let npTimer: number | undefined;
  rhythm.onTrackChange = (title) => {
    nowPlaying.textContent = `♪ ${title.toUpperCase()}`;
    nowPlaying.style.opacity = '0.9';
    window.clearTimeout(npTimer); npTimer = window.setTimeout(() => { nowPlaying.style.opacity = '0'; }, 5000);
  };
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyN' && player.enabled) rhythm.skip(); });
  const updateMood = (dt: number) => {
    if (match.over || !player.enabled) return;
    const pp = player.object.position;
    const near = enemies.enemies.some((e) => e.mesh.position.distanceToSquared(pp) < 28 * 28) || !!danger?.engaged;
    combatT = near ? 0 : combatT + dt;
    player.inCombat = combatT < 1.5; // A / D strafe in a fight, turn when exploring
    const boss = enemies.enemies.some((e) => e.boss);
    const tight = match.on && MATCH_SECONDS - match.time < 60 && Math.abs(objectives.score.blue - objectives.score.orange) <= 15;
    rhythm.setMood(boss ? 'boss' : tight ? 'showdown' : combatT < 10 ? 'combat' : 'explore');
  };

  // Weapon sounds (weapons.ts names them, rhythm.ts banks them): the vent plays beat by beat in step with the body's
  // attune clip (hiss as the cell slides out, a chime as it seats, the power-up), with steam off the gun; a dry click
  // when the spirit charge is gone, a holster rattle on a switch.
  player.onReload = () => { /* the reload sounds now play per beat (onReloadBeat) */ };
  player.onReloadBeat = (beat, w) => {
    const name = beat === 'out' ? w.sounds.magOut : beat === 'in' ? w.sounds.magIn : beat === 'charge' ? w.sounds.charge : w.sounds.dry;
    rhythm.playSfx(name, { gain: beat === 'release' ? 0.45 : 0.85, send: 0.15 });
    if (beat === 'out' || beat === 'in') vfx.spawn(recipe('vent_steam'), player.getMuzzleWorldPos(), { dir: [0, 1, 0], tint: player.vessel.primaryColor });
  };
  player.onDryFire = (w) => { if (!rhythm.playSfx(w.sounds.dry, { gain: 0.8, send: 0.1 })) rhythm.playEmpty(); };
  player.onWeaponSwitch = (w) => rhythm.playSfx(w.sounds.switch, { gain: 0.7, send: 0.15 });
  // Spirit energy (weapons.ts WeaponEnergy): an overheat warns and forces the vent; a drained vessel says so; charge
  // from the world (fungus pulses, mushrooms, creature gifts: player.weapons.addCharge) shimmers in.
  player.weapons.onOverheat = () => { rhythm.playSfx(player.weapon.sounds.overheat, { gain: 0.9, send: 0.3 }); showBeatFeedback('OVERHEATED', '#fb923c'); };
  player.weapons.onDry = () => showBeatFeedback('SPIRIT DRAINED · FIND CHARGE', '#fb7185');
  let chargeFxAt = 0;
  player.weapons.onCharge = () => {
    const now = performance.now();
    if (now - chargeFxAt < 450) return; // a steady flow (a fungus pulse every frame) sounds once in a while
    chargeFxAt = now;
    rhythm.playSfx(player.weapon.sounds.recharge, { gain: 0.6, send: 0.4 });
    vfx.spawn(recipe('charge_in'), player.chestPos(new THREE.Vector3()), { tint: player.vessel.primaryColor });
  };

  let playStarted = false;
  const enterRift = (fromTouch = false) => {
    if (!playStarted) {
      playStarted = true;
      play.emit('level_start', { level: levelId, mode: mode?.id ?? (camp ? 'campaign' : 'explore') });
      // First-timers: the playthrough starts a beat after the world appears (after the campaign's opening cards, if any).
      window.setTimeout(() => play.coach.start(), camp ? 4000 : 1200);
    } else play.coach.setHidden(false);
    rhythm.setMood('explore');
    rhythm.start();
    applyVolume(rhythm); // the menus' volume setting
    const coarseOnly = window.matchMedia('(pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches;
    if (fromTouch || controls.isTouchDevice || coarseOnly) {
      controls.isTouchDevice = true;
      player.enabled = true;
      overlay.classList.add('hidden');
      touchHud.classList.add('on');
      document.body.classList.add('rr-touch');
    } else {
      // A refused pointer lock (embedded views, some browsers) must never block play: drag-look takes over.
      const enterUnlocked = () => { player.enabled = true; overlay.classList.add('hidden'); };
      // third person aims with the cursor: no pointer lock to take (taking it, then dropping it for the cursor, read
      // as Esc and paused the game on entry and on every resume)
      if (!player.firstPerson && AIM_STYLE !== 'look') { enterUnlocked(); return; }
      try {
        const p = renderer.domElement.requestPointerLock?.() as Promise<void> | undefined;
        if (p && typeof p.catch === 'function') p.catch(enterUnlocked); else if (!p) enterUnlocked();
      } catch { enterUnlocked(); }
    }
  };

  startBtn.addEventListener('touchend', (e) => {
    e.preventDefault();
    enterRift(true);
  }, { passive: false });
  startBtn.addEventListener('click', () => enterRift(false));
  // Sound must never stay off while you play: browsers only start / resume audio on a click or key, and a
  // suspended context (tab hidden, debug entry that skipped the menu) stays silent until then — so any click or key
  // during play (re)starts the score.
  const wakeAudio = () => { if (player.enabled) rhythm.start(); };
  window.addEventListener('pointerdown', wakeAudio, true);
  window.addEventListener('keydown', wakeAudio, true);

  document.addEventListener('pointerlockchange', () => {
    if (controls.isTouchDevice) return;
    const locked = document.pointerLockElement === renderer.domElement;
    if (locked) { player.enabled = true; overlay.classList.add('hidden'); return; }
    // released by the game itself (switching to cursor aim): not a pause
    if (releasingLock) { releasingLock = false; return; }
    // lock released (Esc): pause on the menu
    player.enabled = false;
    overlay.classList.remove('hidden');
  });

  const applyResize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    const mobileNow = isMobileClient();
    const nextPr = gfx.profile === 'low'
      ? 0.7
      : mobileNow
        ? cappedPixelRatio(w, h, window.devicePixelRatio, 1_550_000, 1.25)
        : gfx.profile === 'high'
          ? cappedPixelRatio(w, h, window.devicePixelRatio, 4_800_000, 2)
          : cappedPixelRatio(w, h, window.devicePixelRatio, 2_600_000, 1.5);
    renderer.setPixelRatio(nextPr);
    renderer.setSize(w, h);
  };
  window.addEventListener('resize', applyResize);
  window.addEventListener('orientationchange', () => window.setTimeout(applyResize, 120));

  let last = performance.now();
  let trapDamageCooldown = 0;
  // Downed: the mocap death fall plays and holds on the floor, then you respawn (match / hazard) or get back up.
  function downPlayer(toSpawn: boolean, cause = 'enemy') {
    if (player.downed) return;
    play.emit('death', { cause, level: levelId, mode: mode?.id ?? (camp ? 'campaign' : 'explore') });
    resonance = 1.0;
    score = Math.max(0, score - 150);
    rules?.playerDowned();
    modes?.playerDowned();
    campaign?.playerDowned();
    if (match.on) match.downs++;
    showBeatFeedback(toSpawn ? 'DOWNED · BACK AT SPAWN' : 'DOWNED', '#fb7185');
    player.goDown(() => {
      player.hp = player.maxHp;
      if (toSpawn) player.spawnAt(arena.spawns.a.pos, arena.spawns.a.yaw);
      else player.playClip('get_up', 1);
    });
  }
  const hudBottomEl = document.getElementById('hudBottom');
  const vesselBarEl = document.querySelector<HTMLElement>('.vessel-bar');
  const pauseMetaEl = document.getElementById('pauseMeta');
  const pauseStatusEl = document.getElementById('pauseStatus');
  const pauseTabPad = document.getElementById('pauseTabPad');
  const pauseTabKbm = document.getElementById('pauseTabKbm');
  const pauseGuidePad = document.getElementById('pauseGuidePad');
  const pauseGuideKbm = document.getElementById('pauseGuideKbm');
  const pauseVesselRowPad = document.getElementById('pauseVesselRowPad');
  const pauseVesselRowKbm = document.getElementById('pauseVesselRowKbm');
  let pauseGuideTab: 'pad' | 'kbm' = 'pad';
  const setPauseTab = (tab: 'pad' | 'kbm') => {
    pauseGuideTab = tab;
    pauseTabPad?.classList.toggle('on', tab === 'pad');
    pauseTabKbm?.classList.toggle('on', tab === 'kbm');
    if (pauseGuidePad) pauseGuidePad.style.display = tab === 'pad' ? 'block' : 'none';
    if (pauseGuideKbm) pauseGuideKbm.style.display = tab === 'kbm' ? 'block' : 'none';
  };
  pauseTabPad?.addEventListener('click', () => setPauseTab('pad'));
  pauseTabKbm?.addEventListener('click', () => setPauseTab('kbm'));

  const buildBottomHud = (pad: boolean, canSwitch: boolean) => pad
    ? `<kbd>LS</kbd> Move/Climb · <kbd class="btn-a">A</kbd> Jump/Swim Up · <kbd>LB</kbd> Grapple · <kbd>D-Up</kbd> Pick Up · <kbd>D-Down</kbd> Dive/Drop · <kbd>LT</kbd>+<kbd>D-◀▶</kbd> Loadout · <kbd>Hold View</kbd> Armory${canSwitch ? ' · <kbd>RB</kbd> Character' : ''} · <kbd>Start</kbd> Pause`
    : `<kbd>WASD</kbd> Move/Climb · <kbd>Space</kbd> Double Jump/Swim Up · <kbd>E</kbd> Grapple · <kbd>H</kbd> Pick Up · <kbd>[</kbd><kbd>]</kbd> Loadout · <kbd>L</kbd> Armory · <kbd>C</kbd> Dive/Drop${canSwitch ? ' · <kbd>1-7</kbd> Character' : ''} · <kbd>V</kbd> View · <kbd>Esc</kbd> Pause`;

  const syncPauseScreen = () => {
    const canSwitch = allowVesselSwitch();
    if (pauseMetaEl) pauseMetaEl.textContent = `${arena.info.name} · ${activeModeLabel()}`;
    if (pauseStatusEl) {
      const lo = armory.active;
      pauseStatusEl.textContent = `${player.vessel.name} · Loadout ${armory.activeIdx + 1}: ${lo.name}${canSwitch ? ' · Character switching open' : ' · Character locked in this mode'}`;
    }
    if (pauseVesselRowPad) pauseVesselRowPad.style.opacity = canSwitch ? '1' : '0.35';
    if (pauseVesselRowKbm) pauseVesselRowKbm.style.opacity = canSwitch ? '1' : '0.35';
    setPauseTab(lastPadUi ? 'pad' : 'kbm');
  };

  let lastCanSwitch = !allowVesselSwitch(); // force initial HUD sync on first frame
  let pauseFocusIdx = 0;
  let pauseNavCd = 0;
  let wasOverlayHidden = true;
  const pauseBtns = () => ['#startBtn', '#fullBtn', '#perfBtn', '#armoryBtn', '#controlsBtn', '#menuBtn']
    .map((sel) => document.querySelector<HTMLButtonElement>(sel))
    .filter((b): b is HTMLButtonElement => !!b);
  bindFullscreenButton(document.getElementById('fullBtn'), { enterLabel: '⛶ Full Screen', exitLabel: '✕ Exit Full Screen', lockLandscape: true });
  bindFullscreenButton(document.getElementById('btnFull'), { enterLabel: '⛶ FS', exitLabel: '✕ FS', lockLandscape: true });
  const perfBtn = document.getElementById('perfBtn');
  const syncPerfBtn = () => {
    const m = getMobilePerfMode();
    if (perfBtn) perfBtn.textContent = `Mobile Tune: ${MOBILE_PERF_LABELS[m]}`;
  };
  syncPerfBtn();
  perfBtn?.addEventListener('click', () => {
    const next = cycleMobilePerfMode();
    syncPerfBtn();
    const w = window.innerWidth, h = window.innerHeight;
    const capPx = next === 'performance' ? 860_000 : next === 'balanced' ? 1_250_000 : next === 'quality' ? 2_100_000 : 1_550_000;
    const capDpr = next === 'performance' ? 1.0 : next === 'balanced' ? 1.25 : next === 'quality' ? 1.65 : 1.25;
    renderer.setPixelRatio(cappedPixelRatio(w, h, window.devicePixelRatio, capPx, capDpr));
    renderer.shadowMap.enabled = next !== 'performance' && gfx.shadows;
  });
  // Keyboard navigation inside the redesigned Pause Menu (matching main system menu)
  window.addEventListener('keydown', (e) => {
    if (overlay.classList.contains('hidden') || controlsOpen() || armory.isOpen || document.querySelector('.rr-load')) return;
    const btns = pauseBtns();
    if (!btns.length) return;
    if (e.code === 'ArrowUp' || e.code === 'KeyW') { e.preventDefault(); pauseFocusIdx = (pauseFocusIdx - 1 + btns.length) % btns.length; btns.forEach((b, i) => b.classList.toggle('pad-focus', i === pauseFocusIdx)); }
    else if (e.code === 'ArrowDown' || e.code === 'KeyS') { e.preventDefault(); pauseFocusIdx = (pauseFocusIdx + 1) % btns.length; btns.forEach((b, i) => b.classList.toggle('pad-focus', i === pauseFocusIdx)); }
    else if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); btns[pauseFocusIdx]?.click(); }
    else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') { setPauseTab(pauseGuideTab === 'pad' ? 'kbm' : 'pad'); }
  });
  pauseBtns().forEach((b, i) => b.addEventListener('pointerenter', () => {
    pauseFocusIdx = i;
    pauseBtns().forEach((btn, idx) => btn.classList.toggle('pad-focus', idx === pauseFocusIdx));
  }));

  function frame(now: number, once = false) {
    const realDt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    // hit-stop freezes the world for a few frames, a parry / Soul-Rend slows it (combat/melee.ts)
    melee.update(realDt);
    const dt = realDt * melee.timeScale * (liveVibe?.getTimeScale() ?? 1);
    liveVibe?.update(realDt);
    trapDamageCooldown = Math.max(0, trapDamageCooldown - dt);

    const input = controls.poll(dt);
    if (input.isTouchActive) {
      touchHud.classList.add('on');
      document.body.classList.add('rr-touch');
    }
    const usePad = input.padAim || input.padConnected;
    const canSwitchNow = allowVesselSwitch();
    if (usePad !== lastPadUi || canSwitchNow !== lastCanSwitch) {
      lastPadUi = usePad;
      lastCanSwitch = canSwitchNow;
      armory.setPadMode(usePad);
      armory.refreshModeLock();
      if (vesselBarEl) vesselBarEl.style.display = canSwitchNow ? 'flex' : 'none';
      if (hudBottomEl) hudBottomEl.innerHTML = buildBottomHud(usePad, canSwitchNow);
      camText.textContent = player.firstPerson
        ? (usePad ? '1ST PERSON [VIEW]' : '1ST PERSON [V]')
        : (usePad ? '3RD PERSON [VIEW]' : '3RD PERSON [V]');
    }
    // Controller Pause / Armory toggles (Start = Pause/Resume, Hold View = Armory & Loadouts)
    if (input.pausePressed && !document.querySelector('.rr-load')) {
      if (controlsOpen()) closeControls();
      else if (armory.isOpen) armory.toggle(false);
      else if (player.enabled) { player.enabled = false; overlay.classList.remove('hidden'); pauseFocusIdx = 0; syncPauseScreen(); }
      else if (!overlay.classList.contains('hidden')) enterRift(false);
    }
    if (input.armoryTogglePressed && !controlsOpen() && overlay.classList.contains('hidden') && !document.querySelector('.rr-load')) {
      armory.toggle();
      controls.rumble(0.18, 0.14, 55);
    }
    const overlayHidden = overlay.classList.contains('hidden');
    if (!overlayHidden && wasOverlayHidden) { pauseFocusIdx = 0; syncPauseScreen(); }
    if (overlayHidden !== wasOverlayHidden && playStarted) { play.coach.setHidden(!overlayHidden); if (!overlayHidden) play.emit('pause'); }
    wasOverlayHidden = overlayHidden;
    // Controller navigation on Pause overlay (#overlay): Up/Down list, A select, B resume, LB/RB switch control guide tab
    if (!overlayHidden && !controlsOpen() && !armory.isOpen) {
      const btns = pauseBtns();
      const pad = findActiveGamepad(navigator.getGamepads?.());
      if (pad && btns.length) {
        pauseNavCd = Math.max(0, pauseNavCd - realDt);
        const ly = pad.axes[1] ?? 0;
        const up = Boolean(pad.buttons[12]?.pressed) || ly < -0.55;
        const down = Boolean(pad.buttons[13]?.pressed) || ly > 0.55;
        if ((up || down) && pauseNavCd <= 0) {
          pauseFocusIdx = (pauseFocusIdx + (down ? 1 : -1) + btns.length) % btns.length;
          pauseNavCd = 0.19;
        }
        btns.forEach((b, i) => b.classList.toggle('pad-focus', i === pauseFocusIdx));
        if (input.grapplePressed || input.cycleVesselPressed) setPauseTab(pauseGuideTab === 'pad' ? 'kbm' : 'pad');
        if (input.jumpPressed) btns[pauseFocusIdx]?.click();
        else if (input.dashPressed) enterRift(false);
      }
    }

    rhythm.update();
    updateMood(dt);
    arena.update(dt, rhythm.pulse, rhythm.beatIndex);
    // targeting: soft target under the crosshair, lock-on follows its enemy (the view turns to it while you move)
    moveAmt = Math.min(1, Math.hypot(input.moveX, input.moveY) + (['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((k) => player.keys.has(k)) ? 1 : 0));
    if (play.coach.active && player.enabled) { if (moveAmt > 0.5) play.emit('move'); if (Math.abs(input.lookDeltaX) + Math.abs(input.lookDeltaY) > 0.02) play.emit('look'); }
    targeting.setView(player.firstPerson, (o) => player.chestPos(o)); // each view has its own catch / assist tuning
    // third person: cursor aim — the crosshair is where the mouse points, shots and the body go there, the camera turns
    // with A / D and the screen edges (Kenne: "the crosshair is never where I'm pointing the mouse"). First person and
    // ?aim=look keep mouse-look.
    controls.cursorAim = !player.firstPerson && AIM_STYLE !== 'look';
    if (controls.cursorAim && document.pointerLockElement) { releasingLock = true; document.exitPointerLock?.(); }
    targeting.cursor = input.cursor; player.aimNdc = input.cursor;
    if (input.lockPressed && player.enabled) targeting.toggle(foes());
    targeting.update(realDt, foes(), input.lockHeld, player.enabled, moveAmt);
    hitMarker.style.left = `${targeting.screenX}px`; hitMarker.style.top = `${targeting.screenY}px`; // hit marks sit on the crosshair
    {
      const tp = targeting.profile;
      // aim assist (Settings → Aim assist): Auto = light on a captured mouse, strong on a controller / touch or where
      // the mouse can't be captured (the fallback turns with A / D and aims for you)
      const pref = menuSettings.aimAssist ?? 'auto';
      const level: 'off' | 'light' | 'strong' = pref === 'auto' ? (input.padAim || controls.lockRefused ? 'strong' : 'light') : pref;
      targeting.assistLevel = level; targeting.assistOn = level !== 'off';
      player.keyTurnMode = false; // the mouse turns the view in every mode (Kenne: first person needs it)
      // the assist's pull never fights your own hand: only while you aren't moving the view yourself
      const steering = Math.abs(input.lookDeltaX) + Math.abs(input.lookDeltaY) > 0.5;
      const pull = steering ? 0 : level === 'strong' ? 1.2 : input.padAim && level === 'light' ? tp.assist : 0;
      if (targeting.locked) player.aimAt(targeting.aimPoint(targeting.locked), dt, tp.lockRate);
      else if (pull > 0) { const ap = targeting.assistPoint(assistV); if (ap) player.aimAt(ap, dt, pull * (0.35 + Math.min(1, moveAmt)), false); }
      // strong assist: pressing aim snaps onto the enemy near the crosshair (console-style aim snap)
      if (level === 'strong' && input.aimHeld && !wasAimHeld && targeting.soft && !targeting.locked) player.aimAt(targeting.aimPoint(targeting.soft), 1, 60, false);
      wasAimHeld = input.aimHeld;
      player.aimFriction = level !== 'off' && targeting.soft && !targeting.locked ? (level === 'strong' ? 0.6 : 0.8) : 1;
      player.lockedOn = targeting.isLocked;
      // locked: a sideways flick hops to the next enemy that way; slow drift decays and never adds up to a switch
      if (player.lockedOn && Math.abs(player.flickX) > tp.flick) { targeting.flickSwitch(foes(), player.flickX); player.flickX = 0; }
      player.flickX *= Math.exp(-dt * 6);
    }
    player.aiming = targeting.isLocked || input.aimHeld; // right mouse / LT holds aim down sights
    // Retracting Grapple Hook probe & active reel pull
    const gRay = player.getAimRay();
    const gStatus = grapple.probe(player.vessel, gRay.origin, gRay.dir, collision, player.loadoutStats.grappleRangeMul);
    const gStep = grapple.update(dt, player.vessel, player.grappleHandPos(), player.object.position);
    if (gStep.arrived) {
      player.finishGrappleVault();
    } else {
      player.setGrapplePull(gStep.pulling, gStep.vx, gStep.vy, gStep.vz);
    }
    if (galeHasteT > 0) galeHasteT = Math.max(0, galeHasteT - dt);
    if (player.loadoutStats.chargeRegenMul > 1 && player.enabled && !player.downed) {
      player.weapons.addCharge((player.loadoutStats.chargeRegenMul - 1) * 3.5 * dt, 'gear');
    }
    player.update(dt, rhythm.pulse, input);
    if (galeHasteT > 0) player.moveMul *= 1.28;
    if (player.enabled && !player.downed && !armory.isOpen) {
      if (input.pickupPressed && armory.nearbyPickup && armory.tryPickup()) {
        rhythm.playDash(true);
        controls.rumble(0.45, 0.35, 110);
      }
      if (input.restorePressed && danger?.triggerRestore()) {
        controls.rumble(0.32, 0.26, 95);
      }
      if (input.wardenPressed) {
        danger?.triggerWarden();
        controls.rumble(0.4, 0.3, 100);
      }
      if (input.loadoutNextPressed) { armory.selectLoadout(armory.activeIdx + 1); controls.rumble(0.2, 0.14, 55); }
      if (input.loadoutPrevPressed) { armory.selectLoadout(armory.activeIdx - 1); controls.rumble(0.2, 0.14, 55); }
    }
    armory.update(realDt, player.object.position, player.enabled && !player.downed);
    uwOverlay.style.opacity = player.underwater ? '1' : '0';
    {
      const pills: string[] = [];
      const kJump = usePad ? 'A' : 'SPACE';
      const kDrop = usePad ? 'D-DOWN' : 'C';
      const kGrap = usePad ? 'LB' : 'E';
      if (gStatus.available) {
        const gc = `#${(player.vessel.grapple?.color ?? 0x38bdf8).toString(16).padStart(6, '0')}`;
        const txt = gStatus.phase !== 'idle'
          ? `${gStatus.label} RETRACTING · [${kJump}] SLINGSHOT`
          : gStatus.cooldown > 0
            ? `${gStatus.label} ${gStatus.cooldown.toFixed(1)}s`
            : gStatus.aimDist !== null
              ? `[${kGrap}] ${gStatus.label} · ${Math.round(gStatus.aimDist)}m`
              : `${gStatus.label} READY`;
        pills.push(`<div style="padding:4px 9px;border:1px solid ${gStatus.aimDist !== null || gStatus.phase !== 'idle' ? gc : '#475569'};border-radius:4px;background:#030d18cc;color:${gStatus.aimDist !== null || gStatus.phase !== 'idle' ? gc : '#94a3b8'}">${txt}</div>`);
      }
      if (player.climbing) {
        pills.push(`<div style="padding:4px 9px;border:1px solid #c084fc;border-radius:4px;background:#0f061acc;color:#e9d5ff">CLIMBING · GRIP ${Math.round(player.climbStamina)}% · [${kJump}] KICK · [${kDrop}] DROP</div>`);
      }
      if (player.swimming) {
        const curTxt = player.waterFlowSpeed > 0.6 ? ` · CURRENT ${player.waterFlowSpeed.toFixed(1)}m/s` : '';
        const airTxt = player.underwater || player.breath < 99 ? ` · AIR ${Math.round(player.breath)}%` : '';
        pills.push(`<div style="padding:4px 9px;border:1px solid #2dd4bf;border-radius:4px;background:#031820cc;color:#99f6e4">SWIMMING${curTxt}${airTxt} · [${kJump}] UP · [${kDrop}] DIVE</div>`);
      }
      if (galeHasteT > 0) {
        pills.push(`<div style="padding:4px 9px;border:1px solid #fbbf24;border-radius:4px;background:#1a1204cc;color:#fde68a">GALE SURGE ${Math.ceil(galeHasteT)}s</div>`);
      }
      const html = pills.join('');
      if (html !== lastTravHtml) { lastTravHtml = html; travHud.innerHTML = html; }
      if (btnGrappleEl) {
        const gState = !gStatus.available ? 'off' : gStatus.phase !== 'idle' ? 'pull' : gStatus.aimDist !== null ? 'aim' : 'idle';
        if (gState !== lastTouchGrappleState) {
          lastTouchGrappleState = gState;
          btnGrappleEl.style.display = gState === 'off' ? 'none' : 'grid';
          btnGrappleEl.classList.toggle('ready', gState === 'aim' || gState === 'pull');
          btnGrappleEl.textContent = gState === 'pull' ? 'REEL' : 'GRAPPLE';
        }
      }
      if (btnPickupEl) {
        const pState = armory.nearbyPickup ? 'loot' : 'forage';
        if (pState !== lastTouchPickupState) {
          lastTouchPickupState = pState;
          btnPickupEl.classList.toggle('ready', pState === 'loot');
          btnPickupEl.textContent = pState === 'loot' ? 'PICK UP' : 'FORAGE';
        }
      }
    }
    if (document.body.classList.contains('rr-ingame') !== player.enabled) document.body.classList.toggle('rr-ingame', player.enabled); // no OS cursor in play
    // bodies are solid: the player can't walk through enemies or predators (pushed out sideways, a boss is wider)
    if (player.enabled) {
      const pp = player.object.position;
      for (const f of foes()) {
        if (!f.mesh || (f as { hp?: number }).hp! <= 0) continue;
        const fp = f.mesh.position, dx = pp.x - fp.x, dz = pp.z - fp.z, d = Math.hypot(dx, dz);
        const min = 0.38 + ((f as { boss?: boolean }).boss ? 1.1 : 0.5);
        if (d >= min || d < 1e-4 || Math.abs(pp.y - fp.y) > 1.6) continue;
        pp.x += (dx / d) * (min - d); pp.z += (dz / d) * (min - d);
      }
    }
    // the reticle shows the spread: it opens with bloom (moving, jumping, firing) and tightens while aiming
    if (reticleEl) { const k = player.aimBlend; const sc = (0.8 + player.bloom * 0.9) * (1 - k * 0.4); if (Math.abs(sc - lastAim) > 0.005) { lastAim = sc; reticleEl.style.transform = `translate(-50%, -50%) scale(${sc.toFixed(3)})`; reticleEl.style.opacity = String(1 - k * 0.15); } }
    arena.resolveDynamicGates(player.object.position, 0.38);

    if (player.enabled) {
      jumpPads?.update(dt, player);
      if (modeNote) { showBeatFeedback(modeNote.toUpperCase(), '#94a3b8'); modeNote = null; }
      if (modePending) { modes!.start(modePending); modePending = null; }
      modes?.update(dt);
      if (campaignPending) { campaignPending = false; void campaign!.start(); }
      campaign?.update(dt);
      portals?.update(dt, player.object.position, player.enabled && !player.downed);
      // lava / abyss hazard
      hazardCooldown = Math.max(0, hazardCooldown - dt);
      if (arena.hazardBelow !== undefined && player.object.position.y < arena.hazardBelow && hazardCooldown <= 0) {
        hazardCooldown = 0.4;
        player.hp = Math.max(0, player.hp - 20);
        showBeatFeedback('BURNING! -20 HP', '#f97316');
        if (player.hp === 0) downPlayer(true, 'lava');
      }
      if (match.on && !match.started && arena.controlPoints!.some((c) => Math.hypot(player.object.position.x - c.pos.x, player.object.position.z - c.pos.z) < c.radius)) startMatch();
      objectives.update(dt, player.object.position, !match.on || match.started ? enemies.enemies.map((e) => e.mesh.position) : [], !match.on || match.started);
      if (match.on && match.started && !match.over) {
        match.time += dt;
        const { blue, orange } = objectives.score;
        if (blue >= MATCH_SCORE || orange >= MATCH_SCORE || match.time >= MATCH_SECONDS) endMatch(blue > orange, blue === orange);
      }
      // gun out: left fires, right throws a quick strike. Fists: left = light, right = heavy (combat/melee.ts chains them)
      if (input.fistsPressed && player.enabled) player.setFists(!player.fists);
      if (input.firePressed) { if (player.fists) { if (player.enabled) { melee.light(); play.emit('melee'); } } else fireShot(); }
      if (input.meleePressed && player.enabled) { if (player.fists) melee.heavy(); else melee.light(); play.emit('melee'); }
      if (rules) { rules.start(); rules.update(dt, objectives.heldSeconds, score); }
      enemies.playerForward.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
      enemies.playerChest = player.crouched ? 1.0 : 1.3;
      enemies.update(dt, rhythm.pulse, player.object.position, collision, (_dmg, strike) => {
        if (player.downed) return 'evaded';
        startMatch();
        combatT = 0;
        // evade (dash i-frames), block, perfect parry or take it (combat/melee.ts)
        const { outcome, dmg: raw } = melee.incoming(strike);
        if (outcome === 'hit' || outcome === 'blocked') player.faceThreat(strike.from); // a hit from behind turns you to face it
        const soaked = danger && raw > 0 ? danger.absorb(raw) : raw; // a Shellfruit shield soaks it first
        const dmg = soaked > 0 ? Math.max(1, Math.round(soaked * (1 - player.loadoutStats.dmgReduce))) : 0;
        if (dmg > 0) {
          player.hp = Math.max(0, player.hp - dmg);
          if (player.hp === 0) downPlayer(match.on);
          else if (outcome === 'hit') player.takeHit(dmg);
        }
        return outcome;
      });
    }

    danger?.update(dt);
    ents?.update(dt);
    if (bladeT > 0) { bladeT -= dt; if (player.bladeEdge(bladeA, bladeB)) blade.push(bladeA, bladeB); if (bladeT <= 0) blade.emitting = false; }
    if (dashT > 0) { dashT -= dt; dashTrail.push(dashP.copy(player.object.position).setY(player.object.position.y + 1.0)); if (dashT <= 0) dashTrail.emitting = false; }
    vfx.update(dt, camera);
    tracers.update(dt);

    for (let i = surges.length - 1; i >= 0; i--) {
      const s = surges[i];
      s.life -= dt;
      const t = 1 - Math.max(0, s.life) / 0.35;
      s.mesh.scale.setScalar(1 + t * 7.5);
      (s.mesh.material as THREE.MeshBasicNodeMaterial).opacity = 1 - t;
      if (s.life <= 0) {
        scene.remove(s.mesh);
        surges.splice(i, 1);
      }
    }

    // resonance fades slowly once you stop landing beats (2 s grace, then ~0.1 / s) instead of dropping on each miss
    if (resonance > 1 && performance.now() - lastBeatHit > 2000) resonance = Math.max(1, resonance - dt * 0.1);
    const ringScale = 1.0 - rhythm.phase * 0.62;
    beatRing.style.transform = `translate(-50%, -50%) scale(${ringScale.toFixed(3)})`;
    beatRing.style.borderColor = rhythm.pulse > 0.65 ? '#fbbf24' : '#38bdf8aa';

    const hpFrac = player.maxHp > 0 ? player.hp / player.maxHp : 1;
    hpText.textContent = `${player.hp}/${player.maxHp}`;
    hpBar.style.width = `${hpFrac * 100}%`;
    if (hpBarWrap) {
      hpBarWrap.classList.toggle('low', hpFrac < 0.45 && hpFrac >= 0.25);
      hpBarWrap.classList.toggle('crit', hpFrac < 0.25);
    }
    if (lowHpVignette) {
      const vigOp = !player.enabled || player.downed || hpFrac >= 0.42 ? 0 : Math.min(1, (0.42 - hpFrac) / 0.34);
      lowHpVignette.style.opacity = vigOp.toFixed(2);
      lowHpVignette.classList.toggle('crit', hpFrac < 0.25 && player.enabled && !player.downed);
    }
    const lwHud = danger?.livingWorldHud();
    if (lowHpBanner) {
      const showWarn = player.enabled && !player.downed && hpFrac < 0.35;
      lowHpBanner.classList.toggle('on', showWarn);
      if (showWarn) {
        const helping = lwHud?.disposition === 'helping';
        const keyUse = usePad ? 'D-UP' : 'H';
        const keyWater = usePad ? 'LT+D-UP' : 'U';
        const msg = hpFrac < 0.22
          ? (helping
              ? `CRITICAL INTEGRITY · <b>FOLLOW EMERALD VINES TO HEAL</b> · [${keyUse}] EAT / DRINK · [${keyWater}] LIVING WATER`
              : `CRITICAL INTEGRITY · FIND BERRIES, CLEAR WATER OR BAG HEAL ([${keyUse}])`)
          : (helping
              ? `LOW INTEGRITY · <b>EMERALD VINES POINT TO AID</b> · HOLD [${keyUse}] TO EAT / DRINK`
              : `LOW INTEGRITY · FOREST IS SILENT · FORAGE OR DRINK CLEAR WATER`);
        if (msg !== lastLowHpText) { lastLowHpText = msg; lowHpBanner.innerHTML = msg; }
      }
    }
    if (forestHud && lwHud) {
      if (!forestHud.classList.contains('on')) forestHud.classList.add('on');
      const noteTxt = usePad ? lwHud.note.replace(/\[U\]/g, '[LT+D-UP]') : lwHud.note;
      const key = `${lwHud.label}|${lwHud.health}|${lwHud.waterCharges}|${lwHud.seedCharges}|${lwHud.friends}|${noteTxt}`;
      if (key !== lastForestHudKey) {
        lastForestHudKey = key;
        if (fhState) fhState.textContent = `ELDERWOOD · ${lwHud.label}`;
        if (fhPct) fhPct.textContent = `${lwHud.health}%`;
        if (fhBar) fhBar.style.width = `${lwHud.health}%`;
        if (fhWater) fhWater.textContent = `${lwHud.waterCharges}/${lwHud.maxWater}`;
        if (fhSeeds) fhSeeds.textContent = `${lwHud.seedCharges}/${lwHud.maxSeeds}`;
        if (fhAllies) fhAllies.textContent = String(lwHud.friends);
        if (fhNote) fhNote.textContent = noteTxt;
      }
    }
    resText.textContent = `${resonance.toFixed(1)}x`;
    resBar.style.width = `${((resonance - 1) / 3) * 100}%`;
    scoreText.textContent = String(score);
    if (enemies.wave !== lastWave) {
      lastWave = enemies.wave;
      const b = arena.setBiome(enemies.wave - 1);
      currentBiomeName = b.name;
      rhythm.setTrack(b.track);
      showBeatFeedback(`TRIAL ${enemies.wave} · ${b.name.toUpperCase()}`, '#fbbf24');
    }
    waveText.textContent = rules ? rules.title : campaign?.title() ?? modes?.title() ?? (arena.hub ? `${currentBiomeName} · stand on a mode rune or take a portal` : `Trial ${enemies.wave} · ${currentBiomeName}`);
    surgeTag.textContent = resonance >= 2.0 ? (usePad ? 'SOUL SURGE READY [Y]' : 'SOUL SURGE READY [Q]') : 'SURGE AT 2.0x RESONANCE';
    {
      const c = player.weapons.getCharge();
      const label = player.fists ? (usePad ? 'FISTS  ·  D-RIGHT: gun' : 'FISTS  ·  MMB / 5: gun') : c.overheated ? 'OVERHEATED' : c.venting ? 'VENTING' : c.shotsLeft === 0 ? 'SPIRIT DRAINED · FIND CHARGE'
        : `SPIRIT ${Math.round(c.charge)} / ${c.max}${c.heat > 0.6 ? (usePad ? '  ·  [D-LEFT] VENT' : '  ·  [R] VENT') : ''}${player.crouched ? '  · CROUCHED' : ''}`;
      if (hudLabel.textContent !== label) { hudLabel.textContent = label; hudLabel.style.color = c.overheated ? '#fb923c' : c.shotsLeft === 0 ? '#fb7185' : '#e2f3ff'; }
      const cw = `${(c.frac * 100).toFixed(1)}%`, hw = `${(c.heat * 100).toFixed(1)}%`;
      if (hudCharge.style.width !== cw) hudCharge.style.width = cw;
      if (hudHeat.style.width !== hw) hudHeat.style.width = hw;
      hudHeat.style.opacity = c.overheated ? (0.55 + 0.45 * Math.sin(performance.now() * 0.02)).toFixed(2) : '1';
    }
    surgeTag.style.color = resonance >= 2.0 ? '#fbbf24' : '#64748b';

    // a kill's shake, applied for this render only (the player controller owns the camera)
    const shk = vfx.shake * 0.06;
    if (shk > 0.001) camera.position.add(shakeV.set((Math.random() - 0.5) * shk, (Math.random() - 0.5) * shk, (Math.random() - 0.5) * shk));
    // Soul-Rend: a side-on camera beat, for this render only
    const cinW = melee.cinematic(cinPos, cinLook);
    if (cinW > 0) {
      camSave.pos.copy(camera.position); camSave.quat.copy(camera.quaternion);
      cinQ.setFromRotationMatrix(cinM.lookAt(cinPos, cinLook, THREE.Object3D.DEFAULT_UP));
      camera.position.lerp(cinPos, cinW); camera.quaternion.slerp(cinQ, cinW);
    }
    softGround?.update(dt, player.object, enemies.enemies);
    shadowRig?.tick(); emptySkip?.tick(realDt); heavyLod?.tick(realDt, renderer.domElement.height);
    // light through the canopy follows the level's sun (skyCycle tags it scene.userData.godrays; fades out at night)
    syncLeafLight((scene.userData.godrays as THREE.DirectionalLight | undefined) ?? shadowRig?.light, 0.5 * ((scene.userData.godraysGain as { value: number } | undefined)?.value ?? 1));
    if (post) post.render(); else renderer.render(scene, camera);
    desktopUltraSync?.pushFrame(realDt);
    if (!once) dynres?.afterRender(realDt);
    if (cinW > 0) { camera.position.copy(camSave.pos); camera.quaternion.copy(camSave.quat); }
    if (shk > 0.001) camera.position.sub(shakeV);
    if (!once) requestAnimationFrame(frame);
  }

  // ── loading: compile shadow / MRT / post / scene pipelines ONCE in parallel for the active render pass, draw one
  //    frame behind the loading screen so the first visible frame doesn't stall, then wait for the player to enter ──
  await loading.stage('spawn');
  const tSpawn = performance.now();
  // When post is active (high / intel), skip swapchain compileAsync (it compiles for the wrong non-MRT / MSAA pass and
  // would be discarded); warmFrame compiles every active shadow, MRT, scene, AO, godrays, bloom & FSR pipeline ONCE in parallel!
  if (!post || new URLSearchParams(location.search).get('fastcompile') === '0') {
    try { await renderer.compileAsync(scene, camera); } catch (e) { console.warn('[load] spawn precompile', e); }
  }
  const tFirst = performance.now();
  const warmed = new URLSearchParams(location.search).get('fastcompile') === '0' ? 0
    : await warmFrame(renderer, () => frame(performance.now(), true), (n, t) => loading.progress(0.08 + 0.88 * (n / Math.max(1, t)), `${n} / ${t} shaders`));
  const tWarm = performance.now();
  frame(performance.now(), true);
  const workDone = (renderer.backend as any).device?.queue?.onSubmittedWorkDone?.();
  if (workDone) {
    await Promise.race([workDone.catch(() => undefined), new Promise<void>((r) => window.setTimeout(r, 12000))]);
  }
  console.info(`[load] spawn: precompile ${Math.round(tFirst - tSpawn)} ms, warm frame ${Math.round(tWarm - tFirst)} ms (${warmed} pipelines), first frame ${Math.round(performance.now() - tWarm)} ms`);
  console.info(`[load] precompile: ${compileStats.objects} objects, ${compileStats.pipelines} pipelines, ${Math.round(compileStats.ms)} ms in ${compileStats.calls} passes`);
  const entered = loading.ready().then(() => {
    loading.hide();
    prefetch.remember(levelId);
    if (!new URLSearchParams(location.search).has('rrdebug')) enterRift(controls.isTouchDevice);
    // Stream sculpted Grovewarden GLBs & remaining playable vessels gently in the background after gameplay begins
    ents?.startRigStreaming();
    trickleRemainingVessels(pickChar.id);
    // Off-camera swapchain warm-up is only relevant for direct rendering (post-pass materials are shared and already warm)
    if (!post) {
      window.setTimeout(() => { void compileEverything(renderer, scene, camera).then(() => console.info('[load] background warm-up done')); }, 1500);
    }
  });
  document.getElementById('menuBtn')?.addEventListener('click', () => { play.emit('quit', { where: 'pause' }); play.tm.flush(true); location.href = location.pathname; }); // pause → back to the menus
  document.getElementById('armoryBtn')?.addEventListener('click', () => { overlay.classList.add('hidden'); wasEnabledBeforeArmory = true; armory.toggle(true); }); // pause → Armory & Loadouts
  document.getElementById('controlsBtn')?.addEventListener('click', () => openControls()); // pause → Controls page
  document.getElementById('tutorialBtn')?.addEventListener('click', () => { play.coach.reset(); enterRift(controls.isTouchDevice); play.coach.start({ force: true }); }); // pause → replay the playthrough
  // Esc pauses drag-look play too (no pointer lock to release, e.g. an embedded view that refused the lock)
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || controls.isTouchDevice || document.pointerLockElement || document.querySelector('.rr-load')) return;
    if (player.enabled) { player.enabled = false; overlay.classList.remove('hidden'); } else if (!overlay.classList.contains('hidden')) enterRift(false);
  });

  if (new URLSearchParams(location.search).has('rrdebug')) {
    loading.release(); await entered;
    (window as any).__rr = { vfx, tracers, player, camera, enemies, arena, collision, renderer, scene, post, THREE, frame, tier, gfx, dynres, heavyLod, objectives, match, targeting, rhythm, danger, ents, grapple, armory, pads: jumpPads, modes, arenaDesc, portals };
    (window as any).__rr.campaign = campaign; (window as any).__rr.softGround = softGround;
    // combat checks: __rr.combat.arena(['rusher', 'caster', 'brute']) clears the field and rings those around you;
    // .passive(true) freezes their AI; .tune({...}) edits the table live; .state() reads the fight
    (window as any).__rr.combat = {
      melee, tuning: COMBAT, defaults: DEFAULT_TUNING, tune: applyCombatTuning, reset: resetCombatTuning,
      passive: (on = true) => { enemies.passive = on; },
      arena: (kinds: Archetype[] = ['rusher', 'rusher', 'caster', 'brute'], radius = 9) => {
        enemies.clear();
        const pp = player.object.position;
        kinds.forEach((k, i) => {
          const a = (i / kinds.length) * Math.PI * 2 + player.yaw + Math.PI;
          const at = new THREE.Vector3(pp.x + Math.sin(a) * radius, pp.y, pp.z + Math.cos(a) * radius);
          at.y = collision.groundAt(at.x, at.z, pp.y + 4, 12) ?? pp.y;
          enemies.spawnAt(at, k);
        });
        return enemies.enemies.map((e) => `${e.id}:${e.archetype}`);
      },
      light: () => melee.light(), heavy: () => melee.heavy(),
      state: () => ({
        combo: melee.combo, chain: melee.chain, move: melee.move?.id ?? null, guard: Math.round(melee.guard), counter: melee.counterT > 0, exec: !!melee.exec, stats: { ...melee.stats }, tokens: enemies.tokenState,
        enemies: enemies.enemies.map((e) => ({ id: e.id, a: e.archetype, s: e.state, hp: e.hp, air: +e.air.toFixed(2), d: +e.mesh.position.distanceTo(player.object.position).toFixed(1), fin: e.staggered })),
      }),
    };
    player.enabled = true;
    overlay.classList.add('hidden');
    // a hidden Browser pane freezes rAF; drive the loop from a timer in that case
    if (document.hidden) (window as any).requestAnimationFrame = (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16);
  }
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('[rift-realm] Boot error:', err);
  const lore = document.querySelector('#overlay .lore');
  if (lore) lore.textContent = `Renderer error: ${err instanceof Error ? err.message : String(err)}`;
  document.getElementById('overlay')?.classList.remove('hidden');
  document.querySelector('.rr-load')?.remove();
});

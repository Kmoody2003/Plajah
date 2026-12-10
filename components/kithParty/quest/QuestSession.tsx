import {useKithPlay, type KithKit} from '../playthrough';
import React, {useEffect, useRef, useState} from 'react';
import {ArrowLeft, Lock, Maximize, Pause, Play, RotateCcw, Star, Trophy, Volume2, VolumeX} from 'lucide-react';
import {gameAudio} from '../audio';
import {createQuestState, stepQuest, kithTraits, levelProgress, SUB_NAMES, ASSIST_INFO, type Assist, type QuestInput, type QuestState} from './sim';
import {LEVEL_INFO, WORLDS, ROUTE_INFO, moodAt} from './level';
import {QUEST_KITH, questCharacter, questPortrait} from './roster';
import {readPad, rumble, usePadActive, usePadMenu, GLYPH} from './gamepad';
import {createQuestRenderer, type QuestRenderer} from './render2d';
import {questSfx} from './sfx';
import {type QuestMood} from './score';
import {questMusic} from './questMusic';
import {TouchControls, emptyTouch, useTouchDevice, type TouchInput} from './touch';
import '../kith-party.css';
import '../plajah-layout.css';
import './quest.css';

const SAVE_KEY = 'kith-quest-v1';
interface Best { score: number; time: number; seeds: number; feathers?: number; shells?: number; routes?: number }
interface Save { unlocked: number; best: Record<string, Best>; }
const ASSIST_KEY = 'kith-quest-assist';
const readAssist = (): Assist => { try { const a = localStorage.getItem(ASSIST_KEY); if (a === 'breezy' || a === 'classic' || a === 'daring') return a; } catch { /* blocked */ } return 'classic'; };
/** Playtest builds (phone test page) set this so every stage is open. */
const playtest = () => !!(globalThis as {__kithQuestPlaytest?: boolean}).__kithQuestPlaytest;
function readSave(): Save { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); return {unlocked: playtest() ? LEVEL_INFO.length : Math.max(1, Math.min(LEVEL_INFO.length, s.unlocked || 1)), best: s.best || {}}; } catch { return {unlocked: playtest() ? LEVEL_INFO.length : 1, best: {}}; } }
/** Tutorial signs name keyboard keys; on phones, name the on-screen controls instead. */
function touchSign(t: string) {
 return t.replace('← → to run. Press Jump (Space / Z / Ⓐ) — hold it to jump higher.', 'Drag the left stick to run. Tap JUMP — hold it to jump higher.')
  .replace(/Press X \/ Ⓧ to lash/, 'Tap LASH')
  .replace(/Special \(C \/ Ⓨ\)/, 'the ✸ button')
  .replace(/Dash \(Shift \/ V \/ Ⓡ\)/, 'DASH')
  .replace('press Dash to BASH: hold a direction and launch', 'tap DASH to BASH: aim with the stick and let go')
  .replace('Hold ↓ while running to roll', 'Pull the stick down while running to roll')
  .replace(/\s*\([^)]*[ⒶⓍⓎⓇ][^)]*\)/g, '');
}
function writeSave(s: Save) { try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* storage blocked */ } }

const KEYS = {
 left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
 jump: ['Space', 'KeyZ', 'KeyK'], attack: ['KeyX', 'KeyJ'], dash: ['ShiftLeft', 'ShiftRight', 'KeyV', 'KeyL'], special: ['KeyC', 'KeyI', 'ControlLeft'],
};
const ALL_KEYS = Object.values(KEYS).flat();
const HERO_KEY = 'kith-quest-hero';

interface Hud {
 phase: QuestState['phase']; time: number; hp: number; lives: number; motes: number; sparks: number; seeds: boolean[]; score: number;
 feathers: number; shells: number; featherTotal: number; shellTotal: number;
 sign: string | null; boss: {hp: number; max: number; phase: number; name?: string} | null; progress: number; result: QuestState['result']; intro: boolean;
}
const snap = (s: QuestState): Hud => ({
 phase: s.phase, time: s.time, hp: s.player.hp, lives: s.player.lives, motes: s.player.motes, sparks: s.player.sparks, seeds: [...s.player.seeds], score: s.player.score,
 feathers: s.player.feathers, shells: s.player.shells, featherTotal: s.totals.feathers, shellTotal: s.totals.shells,
 sign: s.signT > 0 && s.sign >= 0 ? s.level.signs[s.sign] : null,
 boss: s.arenaLocked && s.boss && s.boss.state !== 'dead' ? {hp: s.boss.hp, max: s.boss.maxHp, phase: s.boss.phase, name: s.boss.name} : null,
 progress: levelProgress(s), result: s.result, intro: s.phase === 'intro',
});
const fmt = (t: number) => { const s = Math.max(0, t); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
const Art = ({id, className = ''}: {id: string; className?: string}) => <img className={className} src={questPortrait(questCharacter(id))} alt={questCharacter(id).name} draggable={false}/>;
/** Sky route = bit 1, deep route = bit 2 (from the chests a run opened). */
const routeBits = (chests: boolean[]) => (chests[1] ? 1 : 0) | (chests[2] ? 2 : 0);

export function QuestSession({characters, onExit}: {characters: string[]; onExit: () => void}) {
 const [hero, setHeroState] = useState(() => { try { const h = localStorage.getItem(HERO_KEY); if (h && QUEST_KITH.some(c => c.id === h) && !characters[0]) return h; } catch { /* blocked */ } return characters[0] || 'rello'; });
 const setHero = (h: string) => { setHeroState(h); try { localStorage.setItem(HERO_KEY, h); } catch { /* blocked */ } };
 const touchDevice = useTouchDevice();
 const [assist, setAssistState] = useState<Assist>(readAssist);
 const setAssist = (a: Assist) => { setAssistState(a); try { localStorage.setItem(ASSIST_KEY, a); } catch { /* blocked */ } };
 const [padOn, padToast] = usePadActive();
 const [save, setSave] = useState<Save>(readSave);
 const [stage, setStage] = useState<number | null>(null);
 const [run, setRun] = useState(0);
 const carry = useRef<{lives: number; motes: number; score: number; sparks: number} | undefined>(undefined);
 const play = useKithPlay('quest', 'story');   // playthrough tutorial + telemetry, one session across stages (../playthrough.ts)
 const start = (i: number, fresh = true) => {
  gameAudio.unlock(); gameAudio.uiClick(); if (fresh) carry.current = undefined; setStage(i); setRun(r => r + 1);
  // phones: go full screen + landscape where the browser allows it (Android Chrome); iOS falls back to the fixed layout
  if (touchDevice && !document.fullscreenElement) document.documentElement.requestFullscreen?.({navigationUI: 'hide'}).then(() => (screen.orientation as unknown as {lock?: (o: string) => Promise<void>})?.lock?.('landscape')).catch(() => { /* not allowed */ });
 };
 const onClear = (s: QuestState) => {
  const id = s.level.id, r = s.result!;
  setSave(prev => {
   const old = prev.best[id];
   const next: Save = {unlocked: Math.max(prev.unlocked, Math.min(LEVEL_INFO.length, s.levelIndex + 2)), best: {...prev.best, [id]: {score: Math.max(old?.score || 0, r.score), time: old ? Math.min(old.time, r.time) : r.time, seeds: Math.max(old?.seeds || 0, r.seeds), feathers: Math.max(old?.feathers || 0, r.feathers), shells: Math.max(old?.shells || 0, r.shells), routes: (old?.routes || 0) | routeBits(r.chests)}}};
   writeSave(next); return next;
  });
  carry.current = {lives: s.player.lives, motes: s.player.motes, score: s.player.score, sparks: s.player.sparks};
  rumble('clear');
 };
 const toast = padToast && <div className="kq-padtoast" role="status">🎮 {padToast}</div>;
 if (stage === null) return <>{toast}<StageSelect hero={hero} setHero={setHero} assist={assist} setAssist={setAssist} padOn={padOn} save={save} onStart={i => start(i)} onExit={onExit}/></>;
 return <>{toast}<QuestPlay key={`${stage}-${run}`} play={play} mobile={touchDevice} padOn={padOn} assist={assist} hero={hero} stage={stage} carry={carry.current} onClear={onClear}
  onNext={() => { if (stage < LEVEL_INFO.length - 1) start(stage + 1, false); else { setStage(null); } }}
  onRetry={() => start(stage, true)} onStages={() => setStage(null)} onExit={onExit}/></>;
}

function StageSelect({hero, setHero, assist, setAssist, padOn, save, onStart, onExit}: {hero: string; setHero: (h: string) => void; assist: Assist; setAssist: (a: Assist) => void; padOn: boolean; save: Save; onStart: (i: number) => void; onExit: () => void}) {
 const tr = kithTraits(hero), c = questCharacter(hero);
 const root = useRef<HTMLElement>(null);
 usePadMenu(root, {enabled: true, onBack: onExit});
 const K = (key: string, pad: string) => padOn ? <kbd className="kq-glyph">{pad}</kbd> : <kbd>{key}</kbd>;
 // the title theme ("The Lantern Road", a Chora project) plays on the stage select
 useEffect(() => { questMusic.title(); return () => questMusic.stop(.6); }, []);
 return <main className={`kp-session kq-session ${padOn ? 'kq-pad' : ''}`} ref={root}>
  <div className="kp-session-title">
   <button className="kp-text-link" onClick={onExit}><ArrowLeft size={17}/> Playground</button>
   <div><span className="kp-eyebrow">2D PLATFORM ADVENTURE · {LEVEL_INFO.length} STAGES · {WORLDS.length} WORLDS · 4 BOSSES</span><h2>Kith Quest: The Lantern Road</h2></div>
   <span/>
  </div>
  <section className="kq-brief">
   <div className="kq-brief-hero"><Art id={hero}/><div><span className="kp-eyebrow">YOUR KITH</span><b>{c.name}</b><small>{SUB_NAMES[tr.sub]} sub-weapon{tr.airJumps > 1 ? ' · triple jump' : ''}{tr.glideMul > 1.2 ? ' · long glide' : ''}{tr.runMul > 1 ? ' · fast feet' : ''}{tr.heavy ? ' · heavy stomp' : ''}</small>
    <div className="kq-ability" style={{borderColor: tr.glow}}><b style={{color: tr.glow}}>✦ {tr.abilityName}</b><span>{tr.abilityDesc}</span></div></div></div>
   <div className="kq-pick" role="radiogroup" aria-label="Choose your Kith">{QUEST_KITH.map(k => <button key={k.id} role="radio" aria-checked={k.id === hero} data-pad-default={k.id === hero ? '' : undefined} className={k.id === hero ? 'on' : ''} onClick={() => { gameAudio.uiClick(); setHero(k.id); }} onFocus={() => { if (padOn && k.id !== hero) setHero(k.id); }} title={kithTraits(k.id).abilityName}><Art id={k.id}/><small>{k.name}</small></button>)}</div>
   <div className="kq-assist" role="radiogroup" aria-label="Difficulty">
    <span className="kp-eyebrow">HOW IT FEELS</span>
    {(Object.keys(ASSIST_INFO) as Assist[]).map(a => <button key={a} role="radio" aria-checked={a === assist} className={a === assist ? 'on' : ''} onClick={() => { gameAudio.uiClick(); setAssist(a); }}><b>{ASSIST_INFO[a].name}</b><small>{ASSIST_INFO[a].desc}</small></button>)}
   </div>
   <p>The Heartflame that lights every lantern in the Kithlands has gone quiet, and its shards are scattered. Run, roll, swim and glide across twelve realms, each Kith in their own way. Beyond the first world every stage splits into three roads: the Lantern Road, a Skyward Route of Sun Feathers and a Deep Route of Tide Shells, each with its own chest and story page. Find all three Star Seeds, then face the Hush.</p>
  </section>
  {WORLDS.map((w, wi) => <section key={w.name} className="kq-world">
   <h3><span className="kp-eyebrow">WORLD {wi + 1}</span>{w.name}</h3>
   <div className="kq-stages">
    {w.stages.map(i => {
     const L = LEVEL_INFO[i], locked = i >= save.unlocked, best = save.best[L.id], routes = best?.routes || 0, branched = i >= 5;
     return <button key={L.id} className={`kq-stage kq-${L.biome}`} disabled={locked} onClick={() => onStart(i)}>
      <div className="kq-stage-art"><span className="kq-stage-num">STAGE {i + 1}</span>{locked ? <Lock size={28}/> : <Play size={26}/>}</div>
      <div className="kq-stage-body"><b>{L.name}</b><span>{L.subtitle}</span>
       <em>{best ? <>{[0, 1, 2].map(k => <Star key={k} size={13} fill={k < best.seeds ? '#ffd24a' : 'none'} color="#ffd24a"/>)} · {fmt(best.time)} · {best.score.toLocaleString()} pts</> : locked ? 'Clear the previous stage to unlock' : 'Not cleared yet'}</em>
       {branched && !locked && <i className="kq-routes"><span className={routes & 1 ? 'on' : ''} style={{color: ROUTE_INFO.sky.color}} title={ROUTE_INFO.sky.name}>☀ Sky</span><span className={routes & 2 ? 'on' : ''} style={{color: ROUTE_INFO.deep.color}} title={ROUTE_INFO.deep.name}>◎ Deep</span></i>}
      </div>
     </button>;
    })}
   </div>
  </section>)}
  <dl className="kq-controls">
   <dt>Move</dt><dd>{padOn ? <><kbd className="kq-glyph">L-stick</kbd> / <kbd className="kq-glyph">d-pad</kbd></> : <><kbd>← →</kbd> / <kbd>A D</kbd></>}</dd>
   <dt>Jump · double jump · glide</dt><dd>{K('Space', GLYPH.jump)} — hold to jump higher, hold in the air to glide</dd>
   <dt>Lash</dt><dd>{K('X', GLYPH.attack)} — with ↑ to lash up, ↓ in the air to pogo</dd>
   <dt>Dash · Bash</dt><dd>{K('Shift', GLYPH.dash)}{padOn && <> / <kbd className="kq-glyph">RB</kbd></>} — near a glowing lantern, enemy or shot it becomes a Bash: aim, release</dd>
   <dt>Ground pound</dt><dd>{padOn ? <kbd className="kq-glyph">{GLYPH.pound}</kbd> : <><kbd>↓</kbd> + <kbd>Shift</kbd></>} in the air — cracks the glowing floors that hide each Deep Route</dd>
   <dt>Swim</dt><dd>In water: move freely, {K('Space', GLYPH.jump)} to stroke or leap out, {K('Shift', GLYPH.dash)} to dart</dd>
   <dt>Roll · spin charge</dt><dd><kbd>↓</kbd> while running · hold ↓ and tap Jump to rev, let go to launch</dd>
   <dt>Sub-weapon</dt><dd>{K('C', GLYPH.special)}{padOn && <> / <kbd className="kq-glyph">LB</kbd></>} — spends one spark</dd>
   <dt>Wall jump</dt><dd>Hold toward a wall while falling, then Jump</dd>
   <dt>Pause</dt><dd>{padOn ? <kbd className="kq-glyph">Start</kbd> : <kbd>Esc</kbd>}{padOn ? ' · menus: stick or d-pad to choose, Ⓐ to pick, Ⓑ to go back' : ''}</dd>
  </dl>
 </main>;
}

function QuestPlay({play, mobile, padOn, assist, hero, stage, carry, onClear, onNext, onRetry, onStages, onExit}: {play: React.MutableRefObject<KithKit>; mobile: boolean; padOn: boolean; assist: Assist; hero: string; stage: number; carry?: {lives: number; motes: number; score: number; sparks: number}; onClear: (s: QuestState) => void; onNext: () => void; onRetry: () => void; onStages: () => void; onExit: () => void}) {
 const canvas = useRef<HTMLCanvasElement>(null), wrap = useRef<HTMLDivElement>(null), container = useRef<HTMLElement>(null);
 const state = useRef<QuestState>(createQuestState(hero, stage, carry, assist));
 const keys = useRef(new Set<string>());
 const touch = useRef<TouchInput>(emptyTouch());
 const [portraitOk, setPortraitOk] = useState(false);
 const [hud, setHud] = useState<Hud>(() => snap(state.current));
 const [paused, setPausedState] = useState(false); const pauseRef = useRef(false);
 const [sound, setSound] = useState(() => !gameAudio.isMuted);
 const [err, setErr] = useState('');
 const setPause = (v: boolean) => { play.current.coach.setHidden(v); pauseRef.current = v; setPausedState(v); keys.current.clear(); gameAudio.pauseBlip(); questMusic.setPaused(v); };
 const L = state.current.level;
 const menuOpen = (paused && hud.phase === 'play') || (hud.phase === 'clear' && !!hud.result) || hud.phase === 'over';
 usePadMenu(container, {enabled: menuOpen, onBack: () => { if (pauseRef.current) { setPause(false); canvas.current?.focus(); } else onStages(); }, onStart: paused ? () => { setPause(false); canvas.current?.focus(); } : undefined});
 // debug handle for automated checks (labs/kith-quest, Playwright): read-only use expected
 if (typeof window !== 'undefined') (window as unknown as {__kithQuest?: QuestState}).__kithQuest = state.current;

 useEffect(() => {
  const down = (e: KeyboardEvent) => {
   if (e.code === 'Escape' || e.code === 'KeyP') { if (state.current.phase === 'play') setPause(!pauseRef.current); return; }
   if (ALL_KEYS.includes(e.code)) { e.preventDefault(); keys.current.add(e.code); }
  };
  const up = (e: KeyboardEvent) => keys.current.delete(e.code);
  const blur = () => { keys.current.clear(); if (state.current.phase === 'play') setPause(true); };
  const vis = () => { if (document.hidden) blur(); };
  window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur); document.addEventListener('visibilitychange', vis);
  return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); window.removeEventListener('blur', blur); document.removeEventListener('visibilitychange', vis); };
 }, []);

 useEffect(() => {
  if (!canvas.current) return;
  let view: QuestRenderer;
  try { view = createQuestRenderer(canvas.current, state.current); } catch (e) { setErr(e instanceof Error ? e.message : 'Canvas unavailable'); return; }
  const ro = new ResizeObserver(() => view.resize()); ro.observe(canvas.current);
  gameAudio.unlock(); questMusic.start(state.current.level.musicTheme ?? Math.min(stage, 2), state.current.level.id);
  let raf = 0, last = performance.now(), acc = 0, lastHud = 0, lastSeq = 0, cleared = false, padStart = true, ptFell = -9;
  const moodWant: {mood: QuestMood; since: number} = {mood: 'calm', since: 0};
  const has = (list: string[]) => list.some(k => keys.current.has(k));
  const loop = (now: number) => {
   raf = requestAnimationFrame(loop);
   const elapsed = Math.min(.1, (now - last) / 1000); last = now;
   const s = state.current;
   const pad = readPad();
   const t = touch.current;
   // LT = ground pound: in the air it is ↓ + Dash (the sim's pound gesture); on the ground it does nothing
   const pound = !!pad?.pound && !s.player.onGround && !s.player.swimming;
   const input: QuestInput = {
    x: (has(KEYS.right) ? 1 : 0) - (has(KEYS.left) ? 1 : 0) || t.x || (pad?.x ?? 0),
    y: pound ? 1 : (has(KEYS.down) ? 1 : 0) - (has(KEYS.up) ? 1 : 0) || t.y || (pad?.y ?? 0),
    jump: has(KEYS.jump) || t.jump || !!pad?.jump, attack: has(KEYS.attack) || t.attack || !!pad?.attack,
    dash: has(KEYS.dash) || t.dash || !!pad?.dash || pound, special: has(KEYS.special) || t.special || !!pad?.special,
   };
   if (pound) input.x = 0;
   const st = !!pad?.start; if (st && !padStart && s.phase === 'play' && !pauseRef.current) setPause(true); padStart = st;
   if (!pauseRef.current) { acc += elapsed; let n = 0; while (acc >= 1 / 120 && n++ < 24) { stepQuest(s, input, 1 / 120); acc -= 1 / 120; } }
   if (play.current.coach.active && s.phase === 'play' && Math.abs(input.x) > .4) play.current.emit('move');
   for (const e of s.events) if (e.seq > lastSeq) { lastSeq = e.seq; questSfx(e);
    { const k = play.current, lvl = `s${stage + 1}`;
      switch (e.type) {
       case 'go': k.emit('level_start', { level: lvl }); if (stage === 0) window.setTimeout(() => k.coach.start(), 1200); break;
       case 'jump': k.emit('jump'); break;
       case 'djump': k.emit('double_jump'); break;
       case 'lash': k.emit('lash'); break;
       case 'dash': k.emit('dash'); break;
       case 'mote': k.emit('mote'); break;
       case 'checkpoint': k.emit('checkpoint'); break;
       case 'seed': k.emit('seed'); break;
       case 'bossDead': k.emit('boss_down'); break;
       case 'fall': ptFell = s.time; break;
       case 'die': k.emit('death', { cause: s.time - ptFell < .5 ? 'pit' : s.boss && s.arenaLocked ? 'boss' : 'hurt', level: lvl }); break;
       case 'gameover': k.emit('game_over'); k.emit('level_fail', { level: lvl }); break;
       case 'clear': k.emit('level_done', { level: lvl, ms: Math.round(s.time * 1000), motes: s.player.motes }); break;
      } }
    if (e.type === 'hurt' || e.type === 'die') { navigator.vibrate?.(e.type === 'die' ? [60, 40, 90] : 45); rumble(e.type === 'die' ? 'die' : 'hurt'); }
    else if (e.type === 'bossSlam') { navigator.vibrate?.(30); rumble('boss'); }
    else if (e.type === 'pound' || e.type === 'crack') rumble('pound');
    else if (e.type === 'chest' || e.type === 'rebirth') rumble('chest');
    else if (e.type === 'seed' || e.type === 'oneup' || e.type === 'flap') rumble('tap'); }
   view.render(s, pauseRef.current ? 0 : elapsed);
   // adaptive score: boss → battle; low health → fear; otherwise the stage's music zone (with a short settle so it never flickers)
   {
    const B = s.boss, p = s.player;
    let want: QuestMood = moodAt(s.level, p.x + p.w / 2), inten = 0;
    if (s.arenaLocked && B && B.state !== 'dead' && B.state !== 'dying' && B.state !== 'dormant') { want = 'battle'; inten = B.phase / 2; }
    else if (p.hp <= 1 && p.dead <= 0 && s.phase === 'play') { want = 'danger'; inten = 1; }
    else if (want === 'danger') inten = p.hp <= 2 ? .5 : 0;
    if (want !== moodWant.mood) { moodWant.mood = want; moodWant.since = now; }
    if (s.phase === 'play' && (now - moodWant.since > (want === 'battle' || inten === 1 ? 0 : 900))) questMusic.setMood(want, inten);
   }
   if (s.phase === 'clear' && !cleared) { cleared = true; onClear(s); questMusic.cadence(); }
   if (s.phase === 'over' && !cleared) { cleared = true; questMusic.gameOver(); }
   if (now - lastHud > 80) { setHud(snap(s)); lastHud = now; }
  };
  raf = requestAnimationFrame(loop);
  return () => { cancelAnimationFrame(raf); ro.disconnect(); view.dispose(); questMusic.stop(); };
 }, []);

 const c = questCharacter(hero), tr = kithTraits(hero);
 const maxHp = ASSIST_INFO[assist].hp;
 const r = hud.result;
 return <main className={`kp-session kq-session ${mobile ? 'kq-mobile' : ''}`} ref={container}>
  <div className="kp-session-title">
   <button className="kp-text-link" onClick={onExit}><ArrowLeft size={17}/> Playground</button>
   <div><span className="kp-eyebrow">KITH QUEST · STAGE {stage + 1} OF {LEVEL_INFO.length}</span><h2>{L.name}</h2></div>
   <div className="kp-session-tools">
    <button className="kp-icon" onClick={() => { const m = gameAudio.toggleMute(); setSound(!m); }} aria-label={sound ? 'Mute' : 'Unmute'}>{sound ? <Volume2 size={19}/> : <VolumeX size={19}/>}</button>
    <button className="kp-icon" onClick={() => { if (document.fullscreenElement) document.exitFullscreen(); else container.current?.requestFullscreen?.(); }} aria-label="Fullscreen"><Maximize size={19}/></button>
    <button className="kp-icon" disabled={hud.phase !== 'play'} onClick={() => setPause(!paused)} aria-label={paused ? 'Resume' : 'Pause'}>{paused ? <Play size={19}/> : <Pause size={19}/>}</button>
   </div>
  </div>
  <div className="kq-field" ref={wrap}>
   <canvas ref={canvas} tabIndex={0} aria-label={`${L.name}. Side-scrolling platform stage.`}/>
   <div className="kq-hud" aria-live="polite">
    <div className="kq-hud-left">
     <Art id={hero} className="kq-face"/>
     <div>
      <div className="kq-petals" aria-label={`${hud.hp} of ${maxHp} petals`}>{Array.from({length: maxHp}, (_, i) => <i key={i} className={i < hud.hp ? 'on' : ''}/>)}</div>
      <div className="kq-counts"><span title="Lives">✦ ×{hud.lives}</span><span title="Motes">◇ {hud.motes}</span><span title={`${SUB_NAMES[tr.sub]} sparks`} style={{color: tr.glow}}>✸ {hud.sparks}</span>{hud.featherTotal > 0 && <span title={ROUTE_INFO.sky.token} style={{color: ROUTE_INFO.sky.color}}>☀ {hud.feathers}/{hud.featherTotal}</span>}{hud.shellTotal > 0 && <span title={ROUTE_INFO.deep.token} style={{color: ROUTE_INFO.deep.color}}>◎ {hud.shells}/{hud.shellTotal}</span>}</div>
     </div>
    </div>
    <div className="kq-hud-center"><div className="kq-progress"><i style={{width: `${hud.progress * 100}%`}}/><b style={{left: `${hud.progress * 100}%`}}/></div></div>
    <div className="kq-hud-right">
     <div className="kq-seeds">{hud.seeds.map((on, i) => <Star key={i} size={18} fill={on ? '#ffd24a' : 'none'} color={on ? '#ffd24a' : 'rgba(255,255,255,.45)'}/>)}</div>
     <b>{fmt(hud.time)}</b><small>{hud.score.toLocaleString()}</small>
    </div>
    {mobile && <button className="kq-mpause" aria-label="Pause" onPointerDown={e => { e.preventDefault(); if (hud.phase === 'play') setPause(true); }}><Pause size={20}/></button>}
   </div>
   {mobile && hud.phase === 'play' && !paused && <TouchControls input={touch} sparks={hud.sparks} subLabel={SUB_NAMES[tr.sub].split(' ')[0].toUpperCase()}/>}
   {mobile && !portraitOk && <div className="kq-rotate"><div><span>⟲</span><b>Turn your phone sideways</b><small>Kith Quest plays in landscape.</small><button className="kp-button" onClick={() => setPortraitOk(true)}>Play anyway</button></div></div>}
   {hud.boss && <div className="kq-bossbar"><span>{hud.boss.name || 'THE HOLLOW WARDEN'}{hud.boss.phase ? ` · PHASE ${hud.boss.phase + 1}` : ''}</span><div><i style={{width: `${hud.boss.hp / hud.boss.max * 100}%`}}/></div></div>}
   {hud.sign && hud.phase === 'play' && <div className="kq-sign">{mobile ? touchSign(hud.sign) : hud.sign}</div>}
   {hud.intro && <div className="kq-titlecard"><small>STAGE {stage + 1}</small><b>{L.name}</b><span>{L.subtitle}</span>{L.story && <p>{L.story}</p>}</div>}
   {err && <div className="kp-game-overlay"><div className="kp-ready" role="alert"><h2>Graphics unavailable</h2><p>{err}</p><button className="kp-button kp-primary" onClick={onRetry}>Try again</button></div></div>}
   {paused && hud.phase === 'play' && <div className="kp-game-overlay"><div className="kp-ready"><span className="kp-eyebrow">TAKE A BREATHER</span><h2>Paused</h2>
    <div className="kp-actions"><button className="kp-button kp-primary" data-pad-default="" onClick={() => { setPause(false); canvas.current?.focus(); }}>Resume <Play size={16}/></button><button className="kp-button" onClick={onRetry}><RotateCcw size={16}/> Restart stage</button></div>
    <button className="kp-text-link" onClick={onStages}>Stage select</button>
    {mobile && <div className="kp-actions"><button className="kp-button" onClick={() => { const m = gameAudio.toggleMute(); setSound(!m); }}>{sound ? <><Volume2 size={16}/> Sound on</> : <><VolumeX size={16}/> Sound off</>}</button><button className="kp-button" onClick={onExit}><ArrowLeft size={16}/> Leave</button></div>}</div></div>}
   {hud.phase === 'clear' && r && <div className="kp-game-overlay kq-delay"><div className="kp-ready kp-results" role="status"><Trophy size={30}/>
    <span className="kp-eyebrow">{stage >= LEVEL_INFO.length - 1 ? 'THE LANTERN ROAD IS LIT' : 'STAGE CLEAR'}</span>
    <h2>{stage >= LEVEL_INFO.length - 1 ? `${c.name} rekindled the final star!` : `${L.name} cleared!`}</h2>
    <div className="kq-tally"><div><small>TIME</small><b>{fmt(r.time)}</b></div><div><small>MOTES</small><b>{r.motes}</b></div><div><small>STAR SEEDS</small><b>{r.seeds} / 3</b></div><div><small>SCORE</small><b>{r.score.toLocaleString()}</b></div>
     {r.featherTotal > 0 && <div style={{color: ROUTE_INFO.sky.color}}><small>SUN FEATHERS</small><b>{r.feathers} / {r.featherTotal}{r.chests[1] ? ' ✓' : ''}</b></div>}
     {r.shellTotal > 0 && <div style={{color: ROUTE_INFO.deep.color}}><small>TIDE SHELLS</small><b>{r.shells} / {r.shellTotal}{r.chests[2] ? ' ✓' : ''}</b></div>}</div>
    {L.lore && (r.chests[1] || r.chests[2]) && <div className="kq-lore">{r.chests[1] && L.lore.sky && <p style={{borderColor: ROUTE_INFO.sky.color}}>{L.lore.sky}</p>}{r.chests[2] && L.lore.deep && <p style={{borderColor: ROUTE_INFO.deep.color}}>{L.lore.deep}</p>}</div>}
    {L.lore && !(r.chests[1] && r.chests[2]) && <small className="kq-hint">{!r.chests[1] && L.lore.sky ? 'A Sky Chest waits up high. ' : ''}{!r.chests[2] && L.lore.deep ? 'A Deep Chest waits below a cracked floor.' : ''}</small>}
    <div className="kp-actions">{stage < LEVEL_INFO.length - 1 ? <button className="kp-button kp-primary" data-pad-default="" onClick={onNext}>Next stage <Play size={16}/></button> : <button className="kp-button kp-primary" onClick={onStages}>Stage select</button>}<button className="kp-button" onClick={onRetry}><RotateCcw size={16}/> Replay</button></div>
    <button className="kp-text-link" onClick={onExit}>Back to the playground</button></div></div>}
   {hud.phase === 'over' && <div className="kp-game-overlay kq-delay"><div className="kp-ready"><span className="kp-eyebrow">OUT OF LIVES</span><h2>The lanterns flicker…</h2><p>Every stage restarts with fresh lives{assist !== 'breezy' ? ' (Breezy mode gives five, and falls never hurt)' : ''}. Checkpoints and Star Seeds you found stay counted in your best run.</p>
    <div className="kp-actions"><button className="kp-button kp-primary" data-pad-default="" onClick={onRetry}><RotateCcw size={16}/> Try again</button><button className="kp-button" onClick={onStages}>Stage select</button></div></div></div>}
  </div>
  <div className="kp-session-bottom">{padOn ? <span>Ⓐ jump/glide · Ⓧ lash · Ⓑ/RB dash/bash · LT pound · Ⓨ/LB sub-weapon · ✦ {tr.abilityName}</span> : <span>←→ move · Space jump/glide · X lash · Shift dash/bash · ↓+Shift in air pound · C sub-weapon · ✦ {tr.abilityName}</span>}<span>{padOn ? 'Start' : 'Esc'} to pause · 3 Star Seeds · Sky &amp; Deep routes</span></div>
 </main>;
}

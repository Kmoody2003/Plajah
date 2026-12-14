// The Motion room (plan phase F): record a move with the camera or from a video (the Capture room), keep it in
// the library, and try it on any character — retargeted live onto the character's own skeleton, the same way
// Era Clash 3D plays captured moves (services/mocap/retarget.ts, CMU_TO_CONTRACT).

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BVHLoader } from 'three/examples/jsm/loaders/BVHLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Check, Clapperboard, Loader2, Pause, Play, UserRound, Video } from 'lucide-react';
import CaptureRoom from '../mocap/CaptureRoom';
import { retarget, autoRetargetSpec } from '../../services/mocap/retarget';
import { listMotions, loadMotion } from '../../services/mocap/library';
import { clipToBvh } from '../../services/mocap/bvh';
import { assetFileUrl, authedObjectUrl, listAssets, listForge, uploadMotion } from '../../services/gamestudio/library/client';
import { latest, type Asset } from '../../services/gamestudio/library/schema';
import type { GetToken } from '../../services/gamestudio/jobs/client';

type Level = 'simple' | 'pro';
const C = { panel: '#15131d', panel2: '#1a1724', line: 'rgba(255,255,255,.08)', text: 'rgba(255,255,255,.88)', dim: 'rgba(255,255,255,.52)', accent: '#38bdf8', ok: '#4ade80', bad: '#f87171' };

/** A character to try moves on: from the library, or straight from Character Forge. */
interface Wearer { key: string; name: string; url: string }

export function MotionRoom({ getToken, level }: { getToken: GetToken; level: Level }) {
  const [tab, setTab] = useState<'record' | 'try'>('try');
  const [motions, setMotions] = useState<Asset[]>([]);
  const [wearers, setWearers] = useState<Wearer[]>([]);
  const [device, setDevice] = useState<{ id: string; name: string; frames: number; fps: number; grade: string }[]>([]);
  const [motionId, setMotionId] = useState<string | null>(null);
  const [wearerKey, setWearerKey] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const [m, c] = await Promise.all([listAssets(getToken, { kind: 'motion' }), listAssets(getToken, { kind: 'character' })]);
      setMotions(m.assets);
      const forge = await listForge(getToken).catch(() => []);
      const ws: Wearer[] = [
        ...c.assets.map(a => ({ key: `lib:${a.id}`, name: a.name, url: assetFileUrl(a.id) })),
        ...forge.filter(f => f.model.exists && !c.assets.some(a => a.source.forgeCharacter === f.id)).map(f => ({ key: `forge:${f.id}`, name: `${f.name} (Forge)`, url: `/api/gamestudio/forge/${f.id}/model` })),
      ];
      setWearers(ws);
      setMotionId(id => id ?? m.assets[0]?.id ?? null);
      setWearerKey(k => k ?? ws[0]?.key ?? null);
      setErr(null);
    } catch (e: any) { setErr(e.message); }
    listMotions().then(setDevice).catch(() => setDevice([]));
  };
  useEffect(() => { refresh(); }, []);

  const addFromDevice = async (id: string) => {
    setNote(null);
    try {
      const saved = await loadMotion(id);
      if (!saved) throw new Error('That take is gone from this device.');
      const a = await uploadMotion(getToken, { name: saved.clip.name ?? id, bvh: clipToBvh(saved.clip), fps: saved.clip.fps, moves: saved.clip.moves, pipeline: 'capture' });
      setNote(`${a.name} is in the library.`); await refresh(); setMotionId(a.id);
    } catch (e: any) { setErr(e.errors?.join(' ') ?? e.message); }
  };

  const motion = motions.find(m => m.id === motionId) ?? null;
  const wearer = wearers.find(w => w.key === wearerKey) ?? null;

  return <div className="flex-1 min-h-0 flex flex-col" data-testid="gs-motion">
    <div className="flex items-center gap-1 px-4 h-11 shrink-0" style={{ borderBottom: `1px solid ${C.line}` }} role="tablist" aria-label="Motion">
      {([['try', 'Library & try-on', Clapperboard], ['record', 'Record a move', Video]] as const).map(([id, label, I]) =>
        <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className="h-8 px-3 rounded-lg text-[12.5px] font-semibold flex items-center gap-1.5" style={{ background: tab === id ? 'rgba(56,189,248,.14)' : 'transparent', border: `1px solid ${tab === id ? C.accent : 'transparent'}` }} data-testid={`gs-motion-tab-${id}`}><I size={14}/>{label}</button>)}
    </div>

    {tab === 'record' ? <div className="flex-1 min-h-0" data-testid="gs-motion-record">
      <CaptureRoom sendLabel="Save to library" sendToGame={async (name, bvh, moves, fps) => {
        const a = await uploadMotion(getToken, { name, bvh, fps, moves });
        refresh(); setMotionId(a.id);
        return `${a.name} is in the library. Open "Library & try-on" to see it on a character.`;
      }}/>
    </div>

    : <div className="flex-1 min-h-0 overflow-auto"><div className="max-w-[1100px] mx-auto p-5 grid gap-4" style={{ gridTemplateColumns: 'minmax(0,300px) minmax(0,1fr)' }}>
      <aside className="space-y-4">
        {err && <p className="text-[12.5px] p-3 rounded-lg" style={{ background: 'rgba(248,113,113,.08)', border: `1px solid ${C.bad}`, color: '#fecaca' }} role="alert" data-testid="gs-motion-error">{err}</p>}
        {note && <p className="text-[12.5px] flex items-center gap-1.5" style={{ color: C.ok }}><Check size={14}/>{note}</p>}
        <section>
          <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Motions</h3>
          {motions.length === 0 ? <p className="text-[12.5px] leading-relaxed" style={{ color: C.dim }}>None yet. Record one in <b style={{ color: C.text }}>Record a move</b>, or add a take saved on this device below.</p>
            : <div className="space-y-1">{motions.map(m => { const v = latest(m); const fps = (m.source.settings as any)?.fps; return <button key={m.id} onClick={() => setMotionId(m.id)} className="w-full text-left p-2 rounded-lg" style={{ background: m.id === motionId ? 'rgba(56,189,248,.12)' : C.panel, border: `1px solid ${m.id === motionId ? C.accent : C.line}` }} data-testid={`gs-motion-${m.id}`}>
              <div className="text-[13px] font-semibold truncate">{m.name}</div>
              <div className="text-[11px]" style={{ color: C.dim }}>{m.source.pipeline}{fps ? ` · ${fps} fps` : ''} · v{v?.n}</div>
            </button>; })}</div>}
        </section>
        <section>
          <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Character</h3>
          {wearers.length === 0 ? <p className="text-[12.5px]" style={{ color: C.dim }}>No characters yet. Build one in the Characters room.</p>
            : <select aria-label="Character to try it on" value={wearerKey ?? ''} onChange={e => setWearerKey(e.target.value)} className="w-full h-9 px-2 rounded-lg text-[13px] outline-none" style={{ background: C.panel, border: `1px solid ${C.line}`, color: C.text }} data-testid="gs-motion-wearer">
              {wearers.map(w => <option key={w.key} value={w.key}>{w.name}</option>)}</select>}
        </section>
        {device.length > 0 && <section>
          <h3 className="text-[11px] font-bold tracking-[.16em] uppercase mb-2" style={{ color: C.dim }}>Saved on this device</h3>
          <div className="space-y-1">{device.map(d => <div key={d.id} className="p-2 rounded-lg flex items-center gap-2" style={{ background: C.panel, border: `1px solid ${C.line}` }}>
            <div className="flex-1 min-w-0"><div className="text-[12.5px] font-semibold truncate">{d.name}</div><div className="text-[11px]" style={{ color: C.dim }}>{(d.frames / d.fps).toFixed(1)} s · grade {d.grade}</div></div>
            <button onClick={() => addFromDevice(d.id)} className="h-7 px-2 rounded-md text-[11px] font-semibold shrink-0" style={{ border: `1px solid ${C.line}` }}>Add to library</button>
          </div>)}</div>
        </section>}
      </aside>
      <main className="space-y-2">
        {motion && wearer ? <TryOn key={`${motion.id}:${wearer.key}`} getToken={getToken} motionUrl={assetFileUrl(motion.id)} characterUrl={wearer.url} pro={level === 'pro'}/>
          : <div className="h-[460px] rounded-2xl grid place-items-center text-center px-8 text-[13px]" style={{ background: C.panel, border: `1px dashed ${C.line}`, color: C.dim }}><div><UserRound size={26} className="mx-auto mb-2"/>Pick a motion and a character to see the move on them.</div></div>}
      </main>
    </div></div>}
  </div>;
}

/** Plays a captured BVH on a character: both are loaded, the move is retargeted onto the character's skeleton. */
function TryOn({ getToken, motionUrl, characterUrl, pro }: { getToken: GetToken; motionUrl: string; characterUrl: string; pro: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const ctl = useRef<{ action?: THREE.AnimationAction; mixer?: THREE.AnimationMixer }>({});
  const [state, setState] = useState<{ phase: 'loading' | 'ready' | 'error'; msg?: string; info?: string }>({ phase: 'loading' });
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const el = host.current!; let disposed = false; const urls: string[] = [];
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio)); renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x302a40, 1.4));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(2, 3, 2.5); scene.add(key);
    const grid = new THREE.GridHelper(6, 12, 0x38bdf8, 0x2a2638); (grid.material as THREE.Material).opacity = 0.35; (grid.material as THREE.Material).transparent = true; scene.add(grid);
    const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 200);
    const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true;
    const size = () => { const w = el.clientWidth || 600, h = el.clientHeight || 460; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
    size(); const ro = new ResizeObserver(size); ro.observe(el);
    const clock = new THREE.Clock(); let raf = 0;
    const tick = () => { raf = requestAnimationFrame(tick); const dt = clock.getDelta(); ctl.current.mixer?.update(dt); controls.update(); renderer.render(scene, camera); };
    tick();
    (async () => {
      try {
        const [cu, mu] = await Promise.all([authedObjectUrl(getToken, characterUrl), authedObjectUrl(getToken, motionUrl)]);
        urls.push(cu, mu);
        const [gltf, bvh] = await Promise.all([new GLTFLoader().loadAsync(cu), new BVHLoader().loadAsync(mu)]);
        if (disposed) return;
        const dst = gltf.scene; scene.add(dst);
        const src = new THREE.Group(); src.add(bvh.skeleton.bones[0]); src.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(dst); const s = box.getSize(new THREE.Vector3()); const c = box.getCenter(new THREE.Vector3());
        // BVH is in centimetres or metres depending on the tool; scale the source to the character's height.
        const srcBox = new THREE.Box3().setFromObject(src); const srcH = srcBox.getSize(new THREE.Vector3()).y || 1;
        src.scale.setScalar(s.y / srcH); src.updateMatrixWorld(true);
        const baked = retarget(dst, src, bvh.clip, 'try-on', autoRetargetSpec(dst), { fps: 30 });
        if (!baked.tracks.length) throw new Error('This character’s skeleton doesn’t match the capture skeleton (no bones lined up). Characters from Character Forge, Era Clash, and Plajah Character Rigger (VRM body contract) are supported.');
        const mixer = new THREE.AnimationMixer(dst); const action = mixer.clipAction(baked); action.play();
        ctl.current = { mixer, action };
        controls.target.set(c.x, c.y, c.z); camera.position.set(c.x + s.y * 1.1, c.y + s.y * 0.2, c.z + s.y * 2.2);
        setState({ phase: 'ready', info: `${bvh.clip.duration.toFixed(1)} s · ${baked.tracks.length / 2 | 0} bones moved` });
      } catch (e: any) { if (!disposed) setState({ phase: 'error', msg: e?.message ?? String(e) }); }
    })();
    return () => { disposed = true; cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); renderer.domElement.remove(); urls.forEach(u => URL.revokeObjectURL(u)); ctl.current = {}; };
  }, [motionUrl, characterUrl]);

  useEffect(() => { const a = ctl.current.action; if (a) a.paused = !playing; }, [playing, state.phase]);
  useEffect(() => { const a = ctl.current.action; if (a) a.timeScale = speed; }, [speed, state.phase]);

  return <div className="space-y-2" data-testid="gs-motion-tryon">
    <div className="relative h-[460px] rounded-2xl overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 30%, rgba(56,189,248,.10), transparent 60%), #0b0a10', border: `1px solid ${C.line}` }}>
      <div ref={host} className="absolute inset-0"/>
      {state.phase !== 'ready' && <div className="absolute inset-0 grid place-items-center text-[13px] px-6 text-center" style={{ color: state.phase === 'error' ? '#fecaca' : C.dim }}>{state.phase === 'loading' ? <span className="flex items-center gap-2"><Loader2 size={15} className="animate-spin"/>Putting the move on the character…</span> : state.msg}</div>}
      {state.info && <div className="absolute left-2 bottom-2 text-[11px] px-2 py-0.5 rounded-md" style={{ background: 'rgba(10,9,16,.75)', color: 'rgba(255,255,255,.65)' }}>{state.info}</div>}
    </div>
    <div className="flex items-center gap-3">
      <button onClick={() => setPlaying(p => !p)} disabled={state.phase !== 'ready'} className="h-9 px-3 rounded-lg flex items-center gap-1.5 text-[12.5px] font-semibold disabled:opacity-40" style={{ border: `1px solid ${C.line}` }} data-testid="gs-motion-play">{playing ? <Pause size={13}/> : <Play size={13}/>}{playing ? 'Pause' : 'Play'}</button>
      <label htmlFor="gs-motion-speed" className="flex items-center gap-2 text-[12px]" style={{ color: C.dim }}>Speed {speed.toFixed(2)}×
        <input id="gs-motion-speed" type="range" min={0.1} max={pro ? 3 : 2} step={0.05} value={speed} onChange={e => setSpeed(Number(e.target.value))}/></label>
    </div>
  </div>;
}

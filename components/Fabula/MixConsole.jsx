// MixConsole — a DAW-style mixing console for Fabula's AUDIO page. One channel strip per audio
// track (meter · 3-band EQ · comp · pan · fader · mute · solo · MIDI-learn) plus a MASTER strip
// (brickwall limiter · master fader · GR + output meter) and the audio-engine panel (sample rate,
// latency, hardware output device, channel count, MIDI status). Reads the live DSP graph's meters
// and drives the shared AudioContext master. All state persists via setTrackSetting.

import { memo, useEffect, useRef, useState } from "react";
import {
  meterRegistry, setMasterGain, setMasterLimiter, masterReduction, setMasterInserts, masterMeterTap,
  setMasterEq, setMasterMastering, setGroupInserts,
  audioEngineInfo, listOutputDevices, setOutputDevice, setOutputChannels, resumeAudioCtx,
  setReverb, setDelay, REVERB_PRESETS, setImmersive, immersiveInfo,
} from "../../services/fabula/audioGraph";
import { IMMERSIVE_ROOMS, IMMERSIVE_DEFAULTS, spatialFromTrack } from "../../services/audio/immersive/ImmersiveBus";
import { ERA_PROFILES, ENGINEERS, defaultMastering, applyEra, eraById, defaultSpectra } from "../../services/fabula/audioFx";
import MeterBridge from "../shared/MeterBridge";
import AnalogFX from "./AnalogFX";
// Melos Studio's effect rack + catalog, shared verbatim so Fabula's audio FX
// mirror Melos exactly (see services/fabula/audioFx.ts).
import { FxRack } from "../melos/beats/project/FxRack";
import { WindowsVstBrowser } from "../melos/beats/instrument/WindowsVstBrowser";

// dB helpers for a musical fader taper (0..1.5 linear gain shown as dB).
const toDb = (g) => (g <= 0.0001 ? -Infinity : 20 * Math.log10(g));
const fmtDb = (g) => { const d = toDb(g); return d === -Infinity ? "-∞" : (d > 0 ? "+" : "") + d.toFixed(1); };

// Vertical meter driven imperatively (no React churn) from the DSP graph's peak sampler.
const Meter = memo(function Meter({ id, tall }) {
  const fill = useRef(null), peak = useRef(0);
  useEffect(() => {
    let raf, hold = 0;
    const tick = () => {
      const s = meterRegistry.get(id); const lv = s ? Math.min(1, s() * 1.1) : 0;
      hold = lv > hold ? lv : Math.max(lv, hold - 0.02);
      if (fill.current) fill.current.style.height = (100 - hold * 100).toFixed(1) + "%";
      raf = requestAnimationFrame(tick);
    };
    tick(); return () => cancelAnimationFrame(raf);
  }, [id]);
  return <div className="mcmeter" style={tall ? { height: 150 } : undefined}><i ref={fill} style={{ height: "100%" }} /></div>;
});

const EQ3 = [{ i: 0, label: "LO" }, { i: 2, label: "MID" }, { i: 4, label: "HI" }];

// Plajah-toned channel tab colors, cycled per strip (Bitwig-style multi-color channels).
const TAB_COLORS = ["#f97316", "#00A3FF", "#22c55e", "#a855f7", "#ffcf33", "#ff6b9d"];

// 3D placement knobs (immersive mix on): azimuth, height, distance. Double-click resets.
function SpatialKnobs({ ts, onPatch }) {
  const sp = spatialFromTrack(ts);
  const put = (k, v) => onPatch({ spatial: { ...(ts.spatial || {}), [k]: v } });
  const azLabel = sp.az === 0 ? "front" : Math.abs(sp.az) >= 179 ? "behind" : `${Math.round(Math.abs(sp.az))}° ${sp.az > 0 ? "L" : "R"}`;
  return (
    <div className="mctop" style={{ minHeight: 0 }}>
      <div className="mcknob" title={`Direction ${azLabel} (0 = front, ±180 = behind)`}>
        <input type="range" min="-180" max="180" step="5" value={-sp.az} onChange={(e) => put("az", -parseFloat(e.target.value))} onDoubleClick={() => put("az", undefined)} />
        <span>DIR</span>
      </div>
      <div className="mcknob" title={`Height ${Math.round(sp.el)}°`}>
        <input type="range" min="-30" max="90" step="5" value={sp.el} onChange={(e) => put("el", parseFloat(e.target.value))} onDoubleClick={() => put("el", 0)} />
        <span>HGT</span>
      </div>
      <div className="mcknob" title={`Distance ${sp.dist.toFixed(1)} m`}>
        <input type="range" min="0.5" max="30" step="0.5" value={sp.dist} onChange={(e) => put("dist", parseFloat(e.target.value))} onDoubleClick={() => put("dist", 2)} />
        <span>DIST</span>
      </div>
    </div>
  );
}

function ChannelStrip({ tr, ts, onPatch, midiLearnId, onMidiLearn, tab, selected, onSelect, immersive }) {
  const vol = ts.vol == null ? 1 : ts.vol, pan = ts.pan || 0;
  const eq = ts.eq || [0, 0, 0, 0, 0];
  const comp = ts.comp || {};
  const fxCount = Array.isArray(ts.inserts) ? ts.inserts.filter((i) => i && i.on).length : 0;
  const setEq = (i, v) => { const n = [...eq]; n[i] = v; onPatch({ eq: n }); };
  return (
    <div className="mcstrip" onClick={onSelect}
      style={{ "--tab": tab, cursor: "pointer", ...(selected ? { outline: "2px solid var(--tab)", outlineOffset: "-2px" } : {}) }}>
      <button className={`mcbtn ${fxCount ? "on" : ""}`} title="Edit this track's FX inserts (Melos effect rack)"
        onClick={(e) => { e.stopPropagation(); onSelect(); }} style={{ fontSize: 9 }}>FX{fxCount ? ` ${fxCount}` : ""}</button>
      <div className="mctop">
        {EQ3.map(({ i, label }) => (
          <div className="mcknob" key={i} title={`${label} EQ ${(eq[i] || 0) > 0 ? "+" : ""}${eq[i] || 0}dB`}>
            <input type="range" min="-12" max="12" step="0.5" value={eq[i] || 0} onChange={(e) => setEq(i, parseFloat(e.target.value))} onDoubleClick={() => setEq(i, 0)} />
            <span>{label}</span>
          </div>
        ))}
      </div>
      <button className={`mcbtn ${comp.on ? "on" : ""}`} title="Compressor" onClick={() => onPatch({ comp: { ...comp, on: !comp.on } })}>COMP</button>
      <div className="mctop" style={{ minHeight: 0 }}>
        <div className="mcknob" title={`Reverb send ${Math.round((ts.sendReverb || 0) * 100)}%`}>
          <input type="range" min="0" max="1" step="0.02" value={ts.sendReverb || 0} onChange={(e) => onPatch({ sendReverb: parseFloat(e.target.value) })} onDoubleClick={() => onPatch({ sendReverb: 0 })} />
          <span>RVB</span>
        </div>
        <div className="mcknob" title={`Delay send ${Math.round((ts.sendDelay || 0) * 100)}%`}>
          <input type="range" min="0" max="1" step="0.02" value={ts.sendDelay || 0} onChange={(e) => onPatch({ sendDelay: parseFloat(e.target.value) })} onDoubleClick={() => onPatch({ sendDelay: 0 })} />
          <span>DLY</span>
        </div>
      </div>
      {immersive && !ts.group && <SpatialKnobs ts={ts} onPatch={onPatch} />}
      <div className="mcpan" style={immersive && !ts.group ? { display: "none" } : undefined} title={`Pan ${pan === 0 ? "C" : pan < 0 ? "L" + Math.round(-pan * 100) : "R" + Math.round(pan * 100)}`}>
        <input type="range" min="-1" max="1" step="0.02" value={pan} onChange={(e) => onPatch({ pan: parseFloat(e.target.value) })} onDoubleClick={() => onPatch({ pan: 0 })} />
      </div>
      <div className="mcfaderrow">
        <div className="mcfader">
          <input type="range" min="0" max="1.5" step="0.005" value={vol} onChange={(e) => onPatch({ vol: parseFloat(e.target.value) })} onDoubleClick={() => onPatch({ vol: 1 })}
            style={{ writingMode: "vertical-lr", direction: "rtl" }} />
        </div>
        <Meter id={tr.id} tall />
      </div>
      <span className="mcdb">{fmtDb(vol)}</span>
      <div className="mcbtns">
        <button className={`mcms ${ts.mute ? "on mute" : ""}`} onClick={() => onPatch({ mute: !ts.mute })}>M</button>
        <button className={`mcms ${ts.solo ? "on solo" : ""}`} onClick={() => onPatch({ solo: !ts.solo })}>S</button>
        <button className={`mcms ${midiLearnId === tr.id ? "on learn" : ""}`} title="MIDI-learn this fader: click, then move a MIDI control" onClick={() => onMidiLearn(tr.id)}>◎</button>
      </div>
      <button className={`mcms ${ts.group ? "on" : ""}`} style={{ width: "100%", fontSize: 9 }}
        title="Route this track to a group submix bus (A–D) or straight to master. Click to cycle."
        onClick={() => { const order = ["", "A", "B", "C", "D"]; const i = (order.indexOf(ts.group || "") + 1) % order.length; onPatch({ group: order[i] || undefined }); }}>
        {ts.group ? `▸ BUS ${ts.group}` : "▸ MASTER"}</button>
      <span className="mcname">{tr.name}</span>
    </div>
  );
}

export default function MixConsole({ audioTracks, trackSettings, setTrackSetting }) {
  const [info, setInfo] = useState(() => audioEngineInfo());
  const [devices, setDevices] = useState([]);
  const [sink, setSink] = useState("default");
  const [limiterOn, setLimiterOn] = useState(true);
  const [masterVol, setMasterVol] = useState(() => (trackSettings?.master?.vol == null ? 1 : trackSettings.master.vol));
  const [midiStatus, setMidiStatus] = useState("MIDI: not connected");
  const [midiLearnId, setMidiLearnId] = useState(null);
  const [showMeters, setShowMeters] = useState(true);
  // Which track's FX-insert rack is open below the console.
  const [selTrack, setSelTrack] = useState(null);
  useEffect(() => {
    // 'master' and 'group:*' are valid non-track selections; only reset a STALE track id.
    const special = selTrack === "master" || (typeof selTrack === "string" && selTrack.startsWith("group:"));
    if (!special && (selTrack == null || !audioTracks.some((t) => t.id === selTrack)) && audioTracks.length) setSelTrack(audioTracks[0].id);
    if (!audioTracks.length && !special && selTrack != null) setSelTrack(null);
  }, [audioTracks, selTrack]);
  const selName = selTrack === "master" ? "MASTER"
    : selTrack?.startsWith("group:") ? `BUS ${selTrack.slice(6)}`
    : (audioTracks.find((t) => t.id === selTrack)?.name || "");
  const selInserts = (trackSettings?.[selTrack]?.inserts) || [];
  // Apply each group bus's insert chain (flat keys group:A … group:D) to the graph.
  const groupInsertsKey = JSON.stringify(["A", "B", "C", "D"].map((g) => trackSettings?.[`group:${g}`]?.inserts || []));
  useEffect(() => {
    ["A", "B", "C", "D"].forEach((g, i) => setGroupInserts(i, trackSettings?.[`group:${g}`]?.inserts || []));
    /* eslint-disable-next-line */
  }, [groupInsertsKey]);
  // Master FX suite is on the master bus (not a track bus), so apply it directly.
  const masterInsertsKey = JSON.stringify(trackSettings?.master?.inserts || []);
  useEffect(() => { setMasterInserts(trackSettings?.master?.inserts || []); /* eslint-disable-next-line */ }, [masterInsertsKey]);
  // Master "Pressing" (Era × Engineer mastering chain) + surgical Spectra EQ.
  const masterMastering = trackSettings?.master?.mastering || null;
  // Immersive (3D) mix: headphone binaural from a computed head, room tail on the GPU.
  const immCfg = trackSettings?.master?.immersive || {};
  const setImm = (p) => setTrackSetting("master", { immersive: { ...IMMERSIVE_DEFAULTS, ...immCfg, ...p } });
  useEffect(() => { setImmersive(immCfg); /* eslint-disable-next-line */ }, [JSON.stringify(immCfg)]);
  const [immPath, setImmPath] = useState("off");
  useEffect(() => {
    if (!immCfg.on) { setImmPath("off"); return; }
    const t = setInterval(() => setImmPath(immersiveInfo().roomPath), 1000);
    return () => clearInterval(t);
  }, [immCfg.on]);
  const masterEqState = trackSettings?.master?.eq || null;
  useEffect(() => { if (masterMastering) setMasterMastering(masterMastering); /* eslint-disable-next-line */ }, [JSON.stringify(masterMastering)]);
  useEffect(() => { if (masterEqState) setMasterEq(masterEqState); /* eslint-disable-next-line */ }, [JSON.stringify(masterEqState)]);
  const applyPressing = (patch) => {
    const base = trackSettings?.master?.mastering || defaultMastering();
    const eraId = patch.eraId !== undefined ? patch.eraId : base.eraId;
    const engineerId = patch.engineerId !== undefined ? patch.engineerId : base.engineerId;
    const era = eraById(eraId);
    const merged = { ...base, eraId, engineerId };
    const next = era ? { ...applyEra(merged, era, base.authenticity ?? 0.7), on: true } : { ...merged, on: !!eraId || !!engineerId ? base.on : false };
    setTrackSetting("master", { mastering: next });
  };
  const toggleMasterEq = () => { const cur = trackSettings?.master?.eq; setTrackSetting("master", { eq: cur ? { ...cur, on: !cur.on } : { ...defaultSpectra(), on: true } }); };
  const grRef = useRef(null);
  const midiMap = useRef({});      // CC number → trackId
  const learnRef = useRef(null);

  const masterCfg = trackSettings?.master || {};
  const rvb = { preset: "hall", wet: 0.9, ...(masterCfg.reverb || {}) };
  const dly = { time: 0.33, feedback: 0.35, wet: 0.8, ...(masterCfg.delay || {}) };
  const setRvb = (p) => { const n = { ...rvb, ...p }; setTrackSetting("master", { reverb: n }); setReverb(n); };
  const setDly = (p) => { const n = { ...dly, ...p }; setTrackSetting("master", { delay: n }); setDelay(n); };
  useEffect(() => { setMasterGain(masterVol); setTrackSetting("master", { vol: masterVol }); /* eslint-disable-next-line */ }, [masterVol]);
  useEffect(() => { setMasterLimiter(limiterOn); }, [limiterOn]);
  useEffect(() => { setReverb(rvb); setDelay(dly); /* eslint-disable-next-line */ }, []); // push saved FX to the engine on mount

  // Engine telemetry + master GR meter refresh.
  useEffect(() => {
    resumeAudioCtx();
    const t = setInterval(() => setInfo(audioEngineInfo()), 1000);
    let raf; const gr = () => { if (grRef.current) { const r = Math.min(1, -masterReduction() / 24); grRef.current.style.width = (r * 100).toFixed(0) + "%"; } raf = requestAnimationFrame(gr); };
    gr();
    listOutputDevices().then(setDevices);
    return () => { clearInterval(t); cancelAnimationFrame(raf); };
  }, []);

  // Web MIDI: map CC → the learned fader (0..127 → 0..1.5), or the fader whose CC is bound.
  useEffect(() => {
    if (!navigator.requestMIDIAccess) { setMidiStatus("MIDI: unsupported browser"); return undefined; }
    let access;
    navigator.requestMIDIAccess({ sysex: false }).then((a) => {
      access = a;
      const names = [...a.inputs.values()].map((i) => i.name).join(", ");
      setMidiStatus(a.inputs.size ? `MIDI: ${names}` : "MIDI: no devices");
      const onMsg = (e) => {
        const [status, cc, val] = e.data;
        if ((status & 0xf0) !== 0xb0) return; // control-change only
        if (learnRef.current != null) { midiMap.current[cc] = learnRef.current; learnRef.current = null; setMidiLearnId(null); return; }
        const tid = midiMap.current[cc];
        if (tid) { const v = (val / 127) * 1.5; if (tid === "master") setMasterVol(v); else setTrackSetting(tid, { vol: v }); }
      };
      a.inputs.forEach((inp) => { inp.onmidimessage = onMsg; });
      a.onstatechange = () => { const nm = [...a.inputs.values()].map((i) => i.name).join(", "); setMidiStatus(a.inputs.size ? `MIDI: ${nm}` : "MIDI: no devices"); a.inputs.forEach((inp) => { inp.onmidimessage = onMsg; }); };
    }).catch(() => setMidiStatus("MIDI: permission denied"));
    return () => { try { access?.inputs.forEach((i) => (i.onmidimessage = null)); } catch { /* */ } };
    // eslint-disable-next-line
  }, []);
  const learn = (id) => { learnRef.current = id; setMidiLearnId(id); };

  const chooseSink = async (id) => { setSink(id); const ok = await setOutputDevice(id); if (!ok) console.warn("Output routing needs Chromium (setSinkId)."); };

  return (
    <div className="mixconsole glass-dark">
      <div className="paneltitle">🎚 MIXING CONSOLE
        <span className="dim small" style={{ marginLeft: 8, letterSpacing: 0 }}>
          {info.sampleRate ? `${(info.sampleRate / 1000).toFixed(1)}kHz · ${info.outputLatencyMs || info.baseLatencyMs}ms out · ${info.maxChannels}ch max · ${midiStatus}` : "engine idle — press play"}
        </span>
        <button className="minibtn" style={{ marginLeft: "auto" }} onClick={() => setShowMeters((v) => !v)} title="Mastering-engineer meter bridge">{showMeters ? "▾ METERS" : "▸ METERS"}</button>
      </div>
      {showMeters && <div style={{ marginBottom: 12 }}><MeterBridge tap={masterMeterTap} /></div>}
      <div className="mcrow">
        {audioTracks.map((tr, i) => (
          <ChannelStrip key={tr.id} tr={tr} ts={trackSettings?.[tr.id] || {}} tab={TAB_COLORS[i % TAB_COLORS.length]}
            onPatch={(p) => setTrackSetting(tr.id, p)} midiLearnId={midiLearnId} onMidiLearn={learn}
            selected={selTrack === tr.id} onSelect={() => setSelTrack(tr.id)} immersive={!!immCfg.on} />
        ))}
        {!audioTracks.length && <div className="dim small" style={{ padding: 12 }}>No audio tracks. Add one from the timeline (+ AUDIO), or drop music/dialogue on A1/A2.</div>}
        {/* MASTER */}
        <div className="mcstrip master" onClick={() => setSelTrack("master")}
          style={{ cursor: "pointer", ...(selTrack === "master" ? { outline: "2px solid var(--org)", outlineOffset: "-2px" } : {}) }}>
          <div className="mctop"><div className="dim small" style={{ textAlign: "center", width: "100%", fontWeight: 900, letterSpacing: ".1em" }}>MASTER</div></div>
          <button className={`mcbtn ${(trackSettings?.master?.inserts || []).some((i) => i && i.on) ? "on" : ""}`} title="Edit the master FX suite (Melos effect rack on the whole mix)"
            onClick={(e) => { e.stopPropagation(); setSelTrack("master"); }} style={{ fontSize: 9 }}>FX{(() => { const n = (trackSettings?.master?.inserts || []).filter((i) => i && i.on).length; return n ? ` ${n}` : ""; })()}</button>
          <button className={`mcbtn ${limiterOn ? "on" : ""}`} title="Brickwall limiter — clip-proof output" onClick={(e) => { e.stopPropagation(); setLimiterOn((v) => !v); }}>LIMIT</button>
          <div className="mcgr" title="Limiter gain reduction"><i ref={grRef} style={{ width: "0%" }} /></div>
          <div className="mcfaderrow">
            <div className="mcfader">
              <input type="range" min="0" max="1.5" step="0.005" value={masterVol} onChange={(e) => setMasterVol(parseFloat(e.target.value))} onDoubleClick={() => setMasterVol(1)}
                style={{ writingMode: "vertical-lr", direction: "rtl" }} />
            </div>
            <Meter id="master" tall />
          </div>
          <span className="mcdb">{fmtDb(masterVol)}</span>
          <button className={`mcms ${midiLearnId === "master" ? "on learn" : ""}`} title="MIDI-learn the master fader" onClick={() => learn("master")}>◎</button>
          <span className="mcname">MAIN</span>
        </div>
      </div>
      {/* Group submix buses — route tracks with the ▸ BUS button on each strip, then
          add FX here to process the whole group (all drums, all vocals) at once. */}
      <div className="btnrow" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="lbl" title="Group submix buses">GROUP BUSES</span>
        {["A", "B", "C", "D"].map((g) => {
          const n = (trackSettings?.[`group:${g}`]?.inserts || []).filter((i) => i && i.on).length;
          return <button key={g} className={`minibtn ${selTrack === `group:${g}` ? "on" : ""}`} onClick={() => setSelTrack(`group:${g}`)} title={`Edit BUS ${g} insert FX`}>BUS {g}{n ? ` · ${n}` : ""}</button>;
        })}
        <span className="dim small">Add FX to a bus to process every track routed to it.</span>
      </div>
      {/* Immersive 3D mix — every track not on a group bus is placed around the listener */}
      <div className="btnrow" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="lbl" title="Immersive mix for headphones: tracks placed in 3D around you">3D MIX</span>
        <button className={`minibtn ${immCfg.on ? "on" : ""}`} onClick={() => setImm({ on: !immCfg.on })}
          title="Place every track in a 3D sound field and hear it on headphones (pan becomes direction)">{immCfg.on ? "ON" : "OFF"}</button>
        {immCfg.on && (
          <>
            <select className="sel" value={immCfg.order || IMMERSIVE_DEFAULTS.order} onChange={(e) => setImm({ order: parseInt(e.target.value, 10) })} title="Ambisonic order: higher = sharper placement">
              <option value={1}>Order 1</option><option value={2}>Order 2</option><option value={3}>Order 3</option>
            </select>
            <select className="sel" value={immCfg.room || IMMERSIVE_DEFAULTS.room} onChange={(e) => setImm({ room: e.target.value })} title="3D room around the listener">
              <option value="off">No room</option>
              {Object.entries(IMMERSIVE_ROOMS).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
            </select>
            <div className="mcknob" style={{ width: 90 }} title={`Room level ${Math.round((immCfg.wet ?? IMMERSIVE_DEFAULTS.wet) * 100)}%`}>
              <input type="range" min="0" max="1" step="0.02" value={immCfg.wet ?? IMMERSIVE_DEFAULTS.wet} onChange={(e) => setImm({ wet: parseFloat(e.target.value) })} />
            </div>
            <span className="dim small" title="Where the room's long tail is computed">room on {immPath === "gpu" ? "GPU" : immPath === "cpu" ? "CPU" : "—"}</span>
          </>
        )}
        <span className="dim small">Headphones. Tracks routed to a group bus stay stereo. Bakes into the export.</span>
      </div>
      {/* hardware output routing */}
      <div className="btnrow" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="lbl">OUTPUT</span>
        <select className="sel" value={sink} onChange={(e) => chooseSink(e.target.value)} title="Route the engine to a hardware output (Chromium)">
          <option value="default">System default</option>
          {devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
        </select>
        {info.maxChannels > 2 && (
          <>
            <span className="lbl">CH</span>
            <select className="sel" defaultValue="2" onChange={(e) => setOutputChannels(parseInt(e.target.value, 10))} title="Multi-channel output (surround interfaces)">
              {[2, 4, 6, 8].filter((n) => n <= info.maxChannels).map((n) => <option key={n} value={n}>{n}ch</option>)}
            </select>
          </>
        )}
        <button className="minibtn" onClick={() => listOutputDevices().then(setDevices)}>↻ DEVICES</button>
        <span className="dim small">Faders/pan/EQ/comp/sends are live and bake into the export. Solo mutes the rest. MIDI-learn (◎) maps a controller to any fader.</span>
      </div>
      <WindowsVstBrowser />
      {/* Master mastering "Pressing" (Era × Engineer) + surgical Spectra EQ — the same
          mastering chain Melos uses, on the whole mix. Bakes into the export. */}
      <div className="btnrow" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
        <span className="lbl" title="Master mastering chain — era voicing × mixing engineer, applied to the whole mix">MASTERING</span>
        <select className="sel" value={masterMastering?.eraId || ""} onChange={(e) => applyPressing({ eraId: e.target.value || null })} title="Pressing era — decade/medium voicing (tilt, drive, width, tape)">
          <option value="">— Pressing —</option>
          {ERA_PROFILES.map((er) => <option key={er.id} value={er.id}>{er.name}</option>)}
        </select>
        <select className="sel" value={masterMastering?.engineerId || ""} onChange={(e) => applyPressing({ engineerId: e.target.value || null })} title="Mastering engineer — a signature bias on top of the era">
          <option value="">— Engineer —</option>
          {ENGINEERS.map((en) => <option key={en.id} value={en.id}>{en.name}</option>)}
        </select>
        <button className={`minibtn ${masterMastering?.on ? "on" : ""}`} onClick={() => masterMastering && setTrackSetting("master", { mastering: { ...masterMastering, on: !masterMastering.on } })} disabled={!masterMastering?.eraId} title="Toggle the mastering chain">{masterMastering?.on ? "PRESS ON" : "PRESS OFF"}</button>
        <span className="lbl" style={{ marginLeft: 6 }}>MASTER EQ</span>
        <button className={`minibtn ${masterEqState?.on ? "on" : ""}`} onClick={toggleMasterEq} title="Master surgical / dynamic EQ (Spectra)">{masterEqState?.on ? "ON" : "OFF"}</button>
      </div>
      {/* Melos-shared FX insert rack for the selected track — the full 30-device
          catalog (EQ, dynamics, saturation, reverb/delay, modulation, amp rig,
          repair…). Writes to trackSettings[id].inserts; the engine applies them live. */}
      {selTrack && (
        <div className="mcfxrack" style={{ marginTop: 10, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 10 }}>
          <FxRack
            key={selTrack}
            instances={selInserts}
            onChange={(next) => setTrackSetting(selTrack, { inserts: next })}
            title={`INSERTS · ${selName}`}
            emptyHint="Add an effect — the same rack Melos Studio uses"
          />
        </div>
      )}
      {/* FX rack — vintage analog units (rotary knobs + VU needles) over the shared aux buses */}
      <AnalogFX rvb={rvb} setRvb={setRvb} dly={dly} setDly={setDly} />
    </div>
  );
}

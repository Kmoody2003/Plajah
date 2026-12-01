// Table read for Tela script mode (carried over from Lorea's screenwriter, and made a real read).
//
//   Read      the scene (or the script from the caret) aloud: each speaker gets their own voice from the
//             device's voices, parentheticals colour the delivery, the narrator reads headings and action
//             if you want it, and the page follows the line being read.
//   Live take while you type dialogue, the background dialogue synthesizer makes a timing take of the line
//             (word marks for lip-sync, Foley cues from [door slams]-style brackets). Fabula picks those
//             takes up by scene (backgroundDialogueSynthesizer.getTakesForScene).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Play, Square, Volume2 } from 'lucide-react';
import type { ScriptElement } from '../../../types';
import { assignVoices, castOf, cueName, deliveryFor, NARRATOR, readCues, sceneAt, type ReadCue } from '../../../services/script/loreaScript';
import type { BackgroundDialogueTakeResult } from '../../../services/anima/types';

const VOICE_KEY = (scriptId: string) => `plajah:tableRead:${scriptId}`;
const synth = (): SpeechSynthesis | null => (typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null);

function useVoices(): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const s = synth(); if (!s) return;
    const load = () => {
      const all = s.getVoices();
      const lang = (navigator.language || 'en').slice(0, 2);
      const mine = all.filter(v => v.lang.toLowerCase().startsWith(lang));
      setVoices(mine.length ? mine : all);
    };
    load();
    s.addEventListener?.('voiceschanged', load);
    return () => s.removeEventListener?.('voiceschanged', load);
  }, []);
  return voices;
}

export interface TableReadProps {
  scriptId: string;
  elements: ScriptElement[];
  activeId: string | null;
  /** Move the page to a line (the read follows along). */
  onReveal: (elementId: string) => void;
}

export default function TableRead({ scriptId, elements, activeId, onReveal }: TableReadProps) {
  const voices = useVoices();
  const [picked, setPicked] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(VOICE_KEY(scriptId)) || '{}'); } catch { return {}; } });
  const [narrator, setNarrator] = useState(true);
  const [rate, setRate] = useState(1);
  const [reading, setReading] = useState<ReadCue | null>(null);
  const [msg, setMsg] = useState('');
  const run = useRef(0);   // bumps on stop, so a finished utterance from an old read doesn't start the next line

  const speakers = useMemo(() => castOf(elements).map(c => c.name), [elements]);
  const voiceNames = useMemo(() => voices.map(v => v.name), [voices]);
  const assigned = useMemo(() => assignVoices([NARRATOR, ...speakers], voiceNames, picked), [speakers, voiceNames, picked]);
  const pick = (who: string, name: string) => setPicked(p => { const next = { ...p, [who]: name }; try { localStorage.setItem(VOICE_KEY(scriptId), JSON.stringify(next)); } catch { /* private mode */ } return next; });

  const speak = useCallback((cue: ReadCue, onEnd?: () => void) => {
    const s = synth(); if (!s) return;
    const u = new SpeechSynthesisUtterance(cue.text);
    const v = voices.find(x => x.name === assigned[cue.speaker]);
    if (v) { u.voice = v; u.lang = v.lang; }
    const d = deliveryFor(cue.parenthetical);
    u.rate = Math.min(2, rate * d.rate); u.pitch = d.pitch; u.volume = d.volume;
    if (onEnd) { u.onend = onEnd; u.onerror = onEnd; }
    s.speak(u);
  }, [voices, assigned, rate]);

  const stop = useCallback(() => { run.current++; synth()?.cancel(); setReading(null); }, []);
  useEffect(() => stop, [stop]);

  const play = (scope: 'scene' | 'script') => {
    const s = synth();
    if (!s) { setMsg('This browser can’t read aloud.'); return; }
    stop();
    const cues = readCues(elements, { fromId: activeId, scope, narrator });
    if (!cues.length) { setMsg(scope === 'scene' ? 'Nothing to read in this scene yet.' : 'Nothing to read from here.'); return; }
    setMsg('');
    const me = ++run.current;
    const next = (i: number) => {
      if (run.current !== me) return;
      if (i >= cues.length) { setReading(null); return; }
      setReading(cues[i]);
      onReveal(cues[i].elementId);
      speak(cues[i], () => next(i + 1));
    };
    next(0);
  };

  // ── live take: the dialogue line at the caret, a moment after it stops changing ──
  const [take, setTake] = useState<BackgroundDialogueTakeResult | null>(null);
  const engine = useRef<typeof import('../../../services/voice/backgroundDialogueSynthesizer')['backgroundDialogueSynthesizer'] | null>(null);
  useEffect(() => {
    let off = () => {};
    let live = true;
    void import('../../../services/voice/backgroundDialogueSynthesizer').then(m => { if (!live) return; engine.current = m.backgroundDialogueSynthesizer; off = m.backgroundDialogueSynthesizer.subscribe(setTake); }).catch(() => {});
    return () => { live = false; off(); };
  }, []);
  const i = activeId ? elements.findIndex(e => e.id === activeId) : -1;
  const line = i >= 0 && elements[i].type === 'DIALOGUE' ? elements[i] : null;
  useEffect(() => {
    if (!line?.text.trim() || !engine.current) return;
    const [cue] = readCues(elements, { fromId: line.id, scope: 'script', narrator: false });
    if (!cue) return;
    const sc = sceneAt(elements, line.id);
    engine.current.queueDialogueSynthesis({ id: `cue_${sc?.num ?? 0}_${line.id}`, speaker: cue.speaker, text: line.text, parenthetical: cue.parenthetical, sceneIndex: sc?.num ?? 0, lineIndex: i }, 450);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [line?.id, line?.text]);

  return (
    <>
      <p className="tsm-eyebrow">Table read</p>
      <div className="tsm-row">
        {reading
          ? <button type="button" className="tsm-cta" onClick={stop}><Square size={13} /> Stop</button>
          : <button type="button" className="tsm-cta" onClick={() => play('scene')}><Play size={13} /> Read this scene</button>}
        <button type="button" className="tsm-wide" disabled={!!reading} onClick={() => play('script')}><Play size={13} /> From here</button>
      </div>
      {reading && <p className="tsm-hint" role="status"><b>{reading.speaker === NARRATOR ? 'Narrator' : reading.speaker}</b>{reading.parenthetical ? ` ${reading.parenthetical}` : ''} — {reading.text.length > 90 ? `${reading.text.slice(0, 90)}…` : reading.text}</p>}
      {msg && <p className="tsm-hint" role="status">{msg}</p>}
      <label className="tsm-check"><input type="checkbox" checked={narrator} onChange={e => setNarrator(e.target.checked)} /> Narrator reads headings and action</label>
      <label className="tsm-check">Speed
        <input type="range" min={0.6} max={1.6} step={0.05} value={rate} onChange={e => setRate(Number(e.target.value))} aria-label="Reading speed" />
        <span>{rate.toFixed(2)}×</span>
      </label>

      <p className="tsm-eyebrow">Voices</p>
      {!voices.length ? <p className="tsm-hint">No voices on this device yet.</p> : (
        <ol className="tsm-list">
          {[NARRATOR, ...speakers].map(who => (
            <li key={who} className="tsm-voice">
              <span>{who === NARRATOR ? 'Narrator' : who}</span>
              <select className="tsm-input" value={assigned[who] ?? ''} onChange={e => pick(who, e.target.value)} aria-label={`Voice for ${who}`}>
                {voices.map(v => <option key={v.name} value={v.name}>{v.name.replace(/^Microsoft\s+/, '').replace(/\s+-\s+.*$/, '')}</option>)}
              </select>
              <button type="button" className="tsm-link" title="Hear this voice" onClick={() => { stop(); speak({ elementId: '', kind: 'dialogue', speaker: who, text: who === NARRATOR ? 'Interior. Harbor. Night.' : `This is ${who.toLowerCase()}.` }); }}><Volume2 size={12} /></button>
            </li>
          ))}
        </ol>
      )}

      <p className="tsm-eyebrow">Live take</p>
      {take ? (
        <div className="tsm-card">
          <b>{take.speaker}</b>
          <small>“{take.text.length > 80 ? `${take.text.slice(0, 80)}…` : take.text}”</small>
          <small>{take.durationSeconds}s · {take.wordMarks.length} words timed{take.synthesizedSfx.length ? ` · Foley: ${take.synthesizedSfx.map(s => s.preset).join(', ')}` : ''}</small>
          <button type="button" className="tsm-quiet" onClick={() => { stop(); speak({ elementId: take.cueId, kind: 'dialogue', speaker: cueName(take.speaker), text: take.text.replace(/\[[^\]]*\]/g, '') }); }}><Mic size={13} /> Hear the line</button>
        </div>
      ) : <p className="tsm-hint">Type a line of dialogue and a timing take is made for it — word marks for lip-sync and Foley from cues like [door slams]. Fabula uses these takes for the scene.</p>}
    </>
  );
}

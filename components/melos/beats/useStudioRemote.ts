/**
 * useStudioRemote — React hook owning the host WirelessStudioLink session for Chora Studio.
 *
 * Bridges incoming low-latency wireless MIDI pads & second-screen companion commands
 * directly into BeatsEngine + GrooveDoc mutations (same audio & recording path as hardware MIDI)
 * and streams live mixer/transport/lyrics/chords snapshots out to linked companions.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { BeatsEngine } from '../../../services/melos/beats/engine/BeatsEngine';
import type { GrooveDoc } from '../../../services/melos/beats/grooveDoc';
import { GROUP_NAMES } from '../../../services/melos/beats/grooveDoc';
import { docKey, keyLabel } from '../../../services/melos/beats/songKey';
import { chordLabel } from '../../../services/melos/beats/padModes';
import { writeInstrumentMacro } from '../../../services/melos/beats/controlPages';
import { pushTrackPatch } from '../../../services/melos/beats/presetHub';
import {
  WirelessStudioLink,
  parsePairingCodeFromUrl,
  type MixerStateMessage,
  type MixerTrackSnapshot,
  type StudioLinkMessage,
  type StudioLinkStatus,
  type WebMidiPortInfo,
} from '../../../services/melos/wirelessStudioLink';
import { GROUP_COLORS } from './theme';

export interface UseStudioRemoteParams {
  doc: GrooveDoc;
  beats: number;
  running: boolean;
  recording: boolean;
  metronomeOn: boolean;
  selectedPad: number;
  meters: { groups: number[]; master: number; sends: number[] };
  onSelectPad: (padIdx: number) => void;
  onMutate: (fn: (d: GrooveDoc) => void) => void;
  onPlay: () => void;
  onStop: () => void;
  onToggleRecord: () => void;
  onToggleMetronome: () => void;
  onUndo: () => void;
  onPlayFrom: (fromBeats: number) => void;
  flash?: (msg: string) => void;
}

export interface StudioRemoteHostApi {
  status: StudioLinkStatus | null;
  hosting: boolean;
  recordHits: boolean;
  setRecordHits: (on: boolean) => void;
  midiOutOn: boolean;
  setMidiOutOn: (on: boolean) => void;
  midiPorts: WebMidiPortInfo[];
  selectedMidiPort: string | null;
  setSelectedMidiPort: (id: string | null) => void;
  refreshMidiPorts: () => Promise<void>;
  startHost: (customCode?: string) => Promise<void>;
  stopHost: () => Promise<void>;
  pairingUrl: string;
  pendingPairCodeFromUrl: string | null;
  clearPendingPairCode: () => void;
}

export function buildMixerSnapshot(
  doc: GrooveDoc,
  beats: number,
  running: boolean,
  recording: boolean,
  metronomeOn: boolean,
  selectedPad: number,
  meters: { groups: number[]; master: number; sends: number[] },
): Omit<MixerStateMessage, 'type' | 'ts'> {
  const tracks: MixerTrackSnapshot[] = [];

  // 4 MEKA group buses
  doc.mixer.groups.slice(0, 4).forEach((g, idx) => {
    tracks.push({
      id: `group:${idx}`,
      name: doc.groupMeta?.[idx]?.name || `Bus ${GROUP_NAMES[idx] || idx + 1}`,
      color: doc.groupMeta?.[idx]?.color || GROUP_COLORS[idx % GROUP_COLORS.length],
      kind: 'group',
      gainDb: g.gainDb,
      pan: 0,
      mute: !!g.mute,
      solo: !!g.solo,
      level: meters.groups[idx] ?? 0,
    });
  });

  // Arrangement instrument / audio / vocal tracks (skip hidden padOwned helpers)
  const eng = BeatsEngine.get();
  doc.arrangement
    .filter((t) => !t.padOwned && !t.isFolder)
    .slice(0, 10)
    .forEach((t) => {
      tracks.push({
        id: t.id,
        name: t.name,
        color: t.color || '#00DAF3',
        kind: 'track',
        gainDb: t.gainDb,
        pan: t.pan,
        mute: !!t.mute,
        solo: !!t.solo,
        level: eng.trackMeter?.(t.id) ?? 0,
      });
    });

  // Master fader
  tracks.push({
    id: 'master',
    name: 'Master',
    color: '#06D6A0',
    kind: 'master',
    gainDb: doc.mixer.master.gainDb,
    pan: 0,
    mute: false,
    solo: false,
    level: meters.master ?? 0,
  });

  const bank = Math.floor(selectedPad / 16);
  const padNames = doc.kit.slice(bank * 16, bank * 16 + 16).map((p, i) => (p.empty ? `Pad ${i + 1}` : p.name));
  const key = docKey(doc);
  const chords = Array.from({ length: 7 }, (_, i) => chordLabel(i, { key, kind: 'triad' }));

  const markers = (doc.sectionMarkers && doc.sectionMarkers.length > 0)
    ? doc.sectionMarkers.map((m) => ({ id: m.id, title: m.title, startBeats: m.startBeats, color: m.color }))
    : (doc.sections || []).reduce<Array<{ id: string; title: string; startBeats: number; color: string }>>((acc, s, idx) => {
        const start = acc.length ? acc[acc.length - 1].startBeats + (doc.sections![idx - 1]?.bars || 4) * 4 : 0;
        const scene = doc.scenes?.find((sc) => sc.id === s.sceneId);
        acc.push({ id: s.id, title: s.name || scene?.name || `Section ${idx + 1}`, startBeats: start, color: scene?.color || '#6B0099' });
        return acc;
      }, []);

  return {
    projectName: doc.name || 'Chora Groove',
    keyLabel: key ? keyLabel(key) : 'C major',
    bpm: doc.bpm,
    bar: Math.floor(Math.max(0, beats) / 4) + 1,
    beats: Math.max(0, beats),
    running,
    recording,
    loopOn: !!doc.loop?.on,
    metronomeOn,
    activeBank: bank,
    padNames,
    tracks,
    markers,
    lyrics: (doc.lyrics || []).map((l) => ({ id: l.id, bar: l.bar, text: l.text })),
    chords,
  };
}

export function useStudioRemote(p: UseStudioRemoteParams): StudioRemoteHostApi {
  const [status, setStatus] = useState<StudioLinkStatus | null>(null);
  const [recordHits, setRecordHits] = useState(true);
  const [midiOutOn, setMidiOutOnState] = useState(false);
  const [midiPorts, setMidiPorts] = useState<WebMidiPortInfo[]>([]);
  const [selectedMidiPort, setSelectedMidiPortState] = useState<string | null>(null);
  const [pendingPairCodeFromUrl, setPendingPairCodeFromUrl] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parsePairingCodeFromUrl(window.location.search);
  });

  const linkRef = useRef<WirelessStudioLink | null>(null);
  const latestRef = useRef(p);
  latestRef.current = p;
  const recordHitsRef = useRef(recordHits);
  recordHitsRef.current = recordHits;

  // Handle inbound messages from connected wireless controllers & 2nd-screen companions
  const handleMessage = useCallback((_peerId: string, msg: StudioLinkMessage) => {
    const cur = latestRef.current;
    const engine = BeatsEngine.get();
    const doc = cur.doc;

    switch (msg.type) {
      case 'note_on': {
        const bank = msg.bank ?? Math.floor(cur.selectedPad / 16);
        if (msg.pad >= 0 && msg.pad < 16) {
          const padIdx = Math.min(doc.kit.length - 1, bank * 16 + msg.pad);
          const fire = () => {
            if (cur.recording && !recordHitsRef.current) {
              // Audition without recording when user switched "Phone hits record" off
              engine.trigger(padIdx, msg.vel);
            } else {
              engine.padDown(padIdx, msg.vel);
            }
          };
          if (engine.isInitialized()) fire();
          else void engine.init().then(fire);
          cur.onSelectPad(padIdx);
        } else {
          // Melodic / chord audition on armed instrument track or selected instrument pad
          const target = doc.arrangement.find((t) => t.kind === 'instrument' && t.armed && !t.padOwned)
            ?? doc.arrangement.find((t) => t.kind === 'instrument' && !t.padOwned);
          if (target) {
            const playNote = () => {
              if (engine.getInstrument(target.id)) engine.instrumentNoteOn(target, msg.note, msg.vel);
              else void engine.ensureInstrument(target).then((inst) => { if (inst) engine.instrumentNoteOn(target, msg.note, msg.vel); });
            };
            if (engine.isInitialized()) playNote();
            else void engine.init().then(playNote);
          }
        }
        return;
      }

      case 'note_off': {
        const bank = msg.bank ?? Math.floor(cur.selectedPad / 16);
        if (msg.pad >= 0 && msg.pad < 16) {
          const padIdx = Math.min(doc.kit.length - 1, bank * 16 + msg.pad);
          engine.padUp(padIdx);
        } else {
          const target = doc.arrangement.find((t) => t.kind === 'instrument' && t.armed && !t.padOwned)
            ?? doc.arrangement.find((t) => t.kind === 'instrument' && !t.padOwned);
          if (target) engine.instrumentNoteOff(target, msg.note);
        }
        return;
      }

      case 'cc': {
        const norm = Math.max(0, Math.min(1, msg.value / 127));
        const target = doc.arrangement.find((t) => t.kind === 'instrument' && t.armed && !t.padOwned)
          ?? doc.arrangement.find((t) => t.kind === 'instrument' && !t.padOwned);

        if (msg.cc === 1) {
          if (target) engine.setInstrumentModWheel(target, norm);
        } else if (msg.cc === 74) {
          // Filter Cutoff (XY X-axis): drive selected pad filter + armed instrument macro 0
          cur.onMutate((d) => {
            const pad = d.kit[cur.selectedPad];
            if (pad) {
              if (pad.filter.type === 'off') pad.filter.type = 'lowpass';
              pad.filter.cutoff = Math.round(120 * Math.pow(18000 / 120, norm));
            }
            if (target) {
              const how = writeInstrumentMacro(d, target.id, 0, norm);
              if (how === 'live') engine.getInstrument(target.id)?.setMacro(0, norm);
              else if (how === 'reload') pushTrackPatch(target.id);
            }
          });
        } else if (msg.cc === 91) {
          // Reverb / Space send (XY Y-axis): drive selected pad Send 0 + instrument macro 3/7
          cur.onMutate((d) => {
            const pad = d.kit[cur.selectedPad];
            if (pad) {
              const sends = [...(pad.sends ?? [0, 0])];
              sends[0] = Math.round(norm * 100) / 100;
              pad.sends = sends;
            }
            if (target) {
              const how = writeInstrumentMacro(d, target.id, 3, norm);
              if (how === 'live') engine.getInstrument(target.id)?.setMacro(3, norm);
              else if (how === 'reload') pushTrackPatch(target.id);
            }
          });
        } else if (msg.cc >= 20 && msg.cc <= 27 && target) {
          const macroIdx = msg.cc - 20;
          let how: 'live' | 'reload' | null = null;
          cur.onMutate((d) => { how = writeInstrumentMacro(d, target.id, macroIdx, norm); });
          if (how === 'live') engine.getInstrument(target.id)?.setMacro(macroIdx, norm);
          else if (how === 'reload') pushTrackPatch(target.id);
        }
        return;
      }

      case 'pitch_bend': {
        const target = doc.arrangement.find((t) => t.kind === 'instrument' && t.armed && !t.padOwned)
          ?? doc.arrangement.find((t) => t.kind === 'instrument' && !t.padOwned);
        if (target) engine.setInstrumentPitchBend(target, msg.value);
        return;
      }

      case 'transport': {
        switch (msg.action) {
          case 'play': cur.onPlay(); break;
          case 'stop': cur.onStop(); break;
          case 'record': cur.onToggleRecord(); break;
          case 'metronome': cur.onToggleMetronome(); break;
          case 'undo': cur.onUndo(); break;
          case 'bpm':
            if (msg.bpm && Number.isFinite(msg.bpm)) {
              cur.onMutate((d) => { d.bpm = Math.max(20, Math.min(300, Math.round(msg.bpm! * 10) / 10)); });
            }
            break;
          case 'bar':
            if (msg.beats !== undefined && Number.isFinite(msg.beats)) {
              cur.onPlayFrom(Math.max(0, msg.beats));
            } else if (msg.bar !== undefined && Number.isFinite(msg.bar)) {
              cur.onPlayFrom(Math.max(0, (msg.bar - 1) * 4));
            }
            break;
          case 'loop':
            cur.onMutate((d) => {
              const prev = d.loop ?? { on: false, startBeats: 0, endBeats: 16 };
              d.loop = { ...prev, on: msg.loopOn !== undefined ? msg.loopOn : !prev.on };
            });
            break;
          case 'repeat':
            if (msg.repeatRate !== undefined) {
              engine.setNoteRepeat(
                msg.repeatRate > 0 ? { on: true, rateBeats: msg.repeatRate } : { on: false },
              );
            }
            break;
        }
        return;
      }

      case 'mixer_set': {
        cur.onMutate((d) => {
          if (msg.kind === 'master') {
            if (msg.gainDb !== undefined) d.mixer.master.gainDb = Math.max(-48, Math.min(6, msg.gainDb));
            return;
          }
          if (msg.kind === 'group') {
            const idx = Number(msg.targetId.replace('group:', ''));
            const g = d.mixer.groups[idx];
            if (!g) return;
            if (msg.gainDb !== undefined) g.gainDb = Math.max(-48, Math.min(6, msg.gainDb));
            if (msg.mute !== undefined) g.mute = msg.mute;
            if (msg.solo !== undefined) g.solo = msg.solo;
            return;
          }
          const t = d.arrangement.find((tr) => tr.id === msg.targetId);
          if (!t) return;
          if (msg.gainDb !== undefined) t.gainDb = Math.max(-48, Math.min(6, msg.gainDb));
          if (msg.pan !== undefined) t.pan = Math.max(-1, Math.min(1, msg.pan));
          if (msg.mute !== undefined) t.mute = msg.mute;
          if (msg.solo !== undefined) t.solo = msg.solo;
        });
        return;
      }
    }
  }, []);

  const startHost = useCallback(async (customCode?: string) => {
    if (linkRef.current) {
      await linkRef.current.stop();
      linkRef.current = null;
    }
    const link = new WirelessStudioLink({
      role: 'host',
      roomCode: customCode,
      projectName: latestRef.current.doc.name || 'Chora Studio',
      onMessage: handleMessage,
      onStatus: (s) => setStatus(s),
      onStaleRelease: (_peerId, pads, notes) => {
        const eng = BeatsEngine.get();
        for (const pad of pads) eng.padUp(pad);
        const target = latestRef.current.doc.arrangement.find((t) => t.kind === 'instrument' && !t.padOwned);
        if (target) for (const n of notes) eng.instrumentNoteOff(target, n);
      },
    });
    link.midiOut.setEnabled(midiOutOn);
    link.midiOut.setPort(selectedMidiPort);
    linkRef.current = link;
    await link.start();
    const ports = await link.midiOut.init();
    setMidiPorts(ports);
    setStatus(link.getStatus());
  }, [handleMessage, midiOutOn, selectedMidiPort]);

  const stopHost = useCallback(async () => {
    if (!linkRef.current) return;
    await linkRef.current.stop();
    linkRef.current = null;
    setStatus(null);
  }, []);

  const setMidiOutOn = useCallback((on: boolean) => {
    setMidiOutOnState(on);
    if (linkRef.current) {
      linkRef.current.midiOut.setEnabled(on);
      if (on) void linkRef.current.midiOut.init().then(setMidiPorts);
    }
  }, []);

  const setSelectedMidiPort = useCallback((id: string | null) => {
    setSelectedMidiPortState(id);
    linkRef.current?.midiOut.setPort(id);
  }, []);

  const refreshMidiPorts = useCallback(async () => {
    if (!linkRef.current) return;
    const ports = await linkRef.current.midiOut.init();
    setMidiPorts(ports);
  }, []);

  // Push live mixer + transport + meter snapshots to linked companions every 250ms
  useEffect(() => {
    if (!status || status.peers.length === 0) return;
    const push = () => {
      const link = linkRef.current;
      if (!link) return;
      const cur = latestRef.current;
      link.sendMixerState(
        buildMixerSnapshot(
          cur.doc,
          cur.beats,
          cur.running,
          cur.recording,
          cur.metronomeOn,
          cur.selectedPad,
          cur.meters,
        ),
      );
    };
    push();
    const id = setInterval(push, 250);
    return () => clearInterval(id);
  }, [status?.peers.length, p.doc.bpm, p.running, p.recording, p.selectedPad]);

  // Clean shutdown when BeatsRoom unmounts
  useEffect(() => () => {
    void linkRef.current?.stop();
    linkRef.current = null;
  }, []);

  return {
    status,
    hosting: Boolean(linkRef.current && status && status.transport !== 'disconnected'),
    recordHits,
    setRecordHits,
    midiOutOn,
    setMidiOutOn,
    midiPorts,
    selectedMidiPort,
    setSelectedMidiPort,
    refreshMidiPorts,
    startHost,
    stopHost,
    pairingUrl: linkRef.current?.pairingUrl || '',
    pendingPairCodeFromUrl,
    clearPendingPairCode: () => setPendingPairCodeFromUrl(null),
  };
}

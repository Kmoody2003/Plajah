// Contract & Real-WASM Acoustic Verification for CLAVIS (Acoustic Pianos, Pipe Organs &
// Tonewheel/Combo Organs) and ELEKTRA (Classic Electric Keys: Rhodes, Wurlitzer, Clavinet, CP-70, Pianet).

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { CL, CLAVIS_ENGINES, CLAVIS_PIANO_MODELS, CLAVIS_PIPE_MODELS, CLAVIS_ORGAN_MODELS } from '../services/melos/instruments/clavis/params';
import { CLAVIS_PRESETS } from '../services/melos/instruments/clavis/presets';
import {
  clavisEngineParams,
  deserializeClavisPatch,
  newClavisPatch,
  serializeClavisPatch,
} from '../services/melos/instruments/clavis/patch';
import { EL, ELEKTRA_MODELS } from '../services/melos/instruments/elektra/params';
import { ELEKTRA_PRESETS } from '../services/melos/instruments/elektra/presets';
import {
  deserializeElektraPatch,
  elektraEngineParams,
  newElektraPatch,
  serializeElektraPatch,
} from '../services/melos/instruments/elektra/patch';
import { INSTRUMENTS, instrumentColor, instrumentLabel, makeInstrumentTrack } from '../services/melos/beats/instrumentFactory';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { applyPresetToDoc, listPresets } from '../services/melos/beats/presetHub';
import { getAuditionCatalog, AUDITION_ENGINES } from '../services/melos/beats/presetAuditionCatalog';
import { instrumentMacros, writeInstrumentMacro } from '../services/melos/beats/controlPages';

const WASM_PATH = path.resolve(process.cwd(), 'services/melos/beats/engine/dsp/plajah_audio.wasm');

type WasmExports = Record<string, (...args: number[]) => number> & { memory: WebAssembly.Memory };

function renderParamsThroughWasm(
  mod: WebAssembly.Module,
  params: Array<[number, number]>,
  note = 60,
  vel = 0.85,
  framesTotal = 16384,
): { rms: number; peak: number; finite: boolean } {
  const inst = new WebAssembly.Instance(mod, {});
  const x = inst.exports as unknown as WasmExports;
  const eng = x.pa_create(44100);
  x.pa_set_layout(eng, 0);
  for (const [id, val] of params) x.pa_set_param(eng, id, val);
  x.pa_note_on(eng, note, vel, 1, 0);

  let sumSq = 0;
  let peak = 0;
  let finite = true;
  const block = 256;
  let done = 0;
  while (done < framesTotal) {
    const n = Math.min(block, framesTotal - done);
    x.pa_render(eng, n);
    const lPtr = x.pa_out_ptr(eng, 0);
    const rPtr = x.pa_out_ptr(eng, 1);
    const L = new Float32Array(x.memory.buffer, lPtr, n);
    const R = new Float32Array(x.memory.buffer, rPtr, n);
    for (let i = 0; i < n; i++) {
      const m = 0.5 * (L[i] + R[i]);
      if (!Number.isFinite(m)) finite = false;
      sumSq += m * m;
      const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (a > peak) peak = a;
    }
    done += n;
  }
  x.pa_destroy(eng);
  return { rms: Math.sqrt(sumSq / framesTotal), peak, finite };
}

describe('CLAVIS & ELEKTRA — Studio Registration, Presets & Real WASM Rendering', () => {
  it('registers both CLAVIS and ELEKTRA as separate flagship instruments across Chora Studio', () => {
    assert.ok(INSTRUMENTS.some((i) => i.type === 'clavis' && i.ready));
    assert.ok(INSTRUMENTS.some((i) => i.type === 'elektra' && i.ready));
    assert.equal(instrumentLabel('clavis'), 'CLAVIS');
    assert.equal(instrumentLabel('elektra'), 'ELEKTRA');
    assert.ok(instrumentColor('clavis').startsWith('#'));
    assert.ok(instrumentColor('elektra').startsWith('#'));

    assert.equal(CLAVIS_ENGINES.length, 3);
    assert.equal(CLAVIS_PIANO_MODELS.length, 9);
    assert.equal(CLAVIS_PIPE_MODELS.length, 6);
    assert.equal(CLAVIS_ORGAN_MODELS.length, 6);
    assert.equal(ELEKTRA_MODELS.length, 5);

    assert.ok(AUDITION_ENGINES.some((e) => e.id === 'clavis'));
    assert.ok(AUDITION_ENGINES.some((e) => e.id === 'elektra'));
    const catalog = getAuditionCatalog();
    assert.ok(catalog.filter((i) => i.engine === 'clavis').length === CLAVIS_PRESETS.length);
    assert.ok(catalog.filter((i) => i.engine === 'elektra').length === ELEKTRA_PRESETS.length);
  });

  it('round-trips patches, applies factory presets via presetHub, and exposes 6 hardware macros each', () => {
    const doc = newGrooveDoc('test', 'Keys Test');
    const cTrack = makeInstrumentTrack('clavis', 0);
    const eTrack = makeInstrumentTrack('elektra', 1);
    doc.arrangement.push(cTrack, eTrack);

    const cList = listPresets('clavis');
    const eList = listPresets('elektra');
    assert.equal(cList.length, CLAVIS_PRESETS.length);
    assert.equal(eList.length, ELEKTRA_PRESETS.length);

    assert.ok(applyPresetToDoc(doc, cTrack.id, 'f_cathedral-grand-tutti'));
    assert.equal(cTrack.name, 'Cathedral Grand Tutti');
    const cPatch = deserializeClavisPatch(cTrack.instrument?.patch);
    assert.equal(cPatch.params[CL.ENGINE], 1);
    const cSer = serializeClavisPatch(cPatch);
    assert.equal(deserializeClavisPatch(cSer).params[CL.ENGINE], 1);

    assert.ok(applyPresetToDoc(doc, eTrack.id, 'f_clavinet-d6-autowah'));
    assert.equal(eTrack.name, 'Clavinet D6 Mu-Tron Auto-Wah');
    const ePatch = deserializeElektraPatch(eTrack.instrument?.patch);
    assert.equal(ePatch.params[EL.MODEL], 2);
    const eSer = serializeElektraPatch(ePatch);
    assert.equal(deserializeElektraPatch(eSer).params[EL.MODEL], 2);

    assert.equal(instrumentMacros(cTrack).length, 6);
    assert.equal(instrumentMacros(eTrack).length, 6);
    assert.equal(writeInstrumentMacro(doc, cTrack.id, 0, 0.77), 'reload');
    assert.equal(writeInstrumentMacro(doc, eTrack.id, 1, 0.81), 'reload');
  });

  it('renders EVERY CLAVIS and ELEKTRA factory preset cleanly through real plajah_audio.wasm (zero NaNs, rich audible level)', () => {
    const bytes = fs.readFileSync(WASM_PATH);
    const mod = new WebAssembly.Module(bytes);

    for (const preset of CLAVIS_PRESETS) {
      const patch = newClavisPatch(preset);
      const res = renderParamsThroughWasm(mod, clavisEngineParams(patch), 60, 0.85, 12288);
      assert.ok(res.finite, `CLAVIS "${preset.id}" produced non-finite samples`);
      assert.ok(res.rms > 0.015 && res.peak < 1.05, `CLAVIS "${preset.id}" out of bounds: rms=${res.rms.toFixed(4)}, peak=${res.peak.toFixed(4)}`);
    }

    for (const preset of ELEKTRA_PRESETS) {
      const patch = newElektraPatch(preset);
      const res = renderParamsThroughWasm(mod, elektraEngineParams(patch), 60, 0.85, 12288);
      assert.ok(res.finite, `ELEKTRA "${preset.id}" produced non-finite samples`);
      // Short felt-muted Clavinet reggae skanks decay within ~80 ms (high transient peak, lower 280 ms average RMS)
      assert.ok(res.peak > 0.05 && res.rms > 0.006 && res.peak < 1.05, `ELEKTRA "${preset.id}" out of bounds: rms=${res.rms.toFixed(4)}, peak=${res.peak.toFixed(4)}`);
    }
  });
});

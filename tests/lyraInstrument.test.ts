// LYRA physical-model instruments: the TS param ids mirror params.rs, presets are well-formed,
// patches survive a save/load, macros stay in range, and the band sits down at real LYRA presets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LY, LYRA_INDEX_PARAMS, LYRA_MODELS, LYRA_VARIANTS } from '../services/melos/instruments/lyra/params';
import { LYRA_PRESETS, lyraPresetById } from '../services/melos/instruments/lyra/presets';
import { deserializeLyraPatch, expandLyraMacros, newLyraPatch, serializeLyraPatch } from '../services/melos/instruments/lyra/patch';
import { BAND } from '../services/melos/beats/band/roster';

test('param ids mirror rust/plajah-audio/src/params.rs', () => {
  const rs = fs.readFileSync('rust/plajah-audio/src/params.rs', 'utf8');
  const base = Number(rs.match(/pub const LYRA_BASE: u32 = (\d+);/)![1]);
  const rust: Record<string, number> = {};
  for (const m of rs.matchAll(/pub const LY_([A-Z_]+): u32 = (\d+);/g)) rust[m[1]] = base + Number(m[2]);
  assert.deepEqual(Object.keys(rust).sort(), Object.keys(LY).sort());
  for (const [k, v] of Object.entries(LY)) assert.equal(v, rust[k], k);
  // Host and crate agree on the ABI (17 brought TONOS; later bumps keep it).
  const hostAbi = Number(fs.readFileSync("services/melos/beats/engine/InstrumentHost.ts", "utf8").match(/DSP_ABI_VERSION = (\d+)/)![1]);
  const crateAbi = Number(fs.readFileSync("rust/plajah-audio/src/lib.rs", "utf8").match(/ABI_VERSION: u32 = (\d+)/)![1]);
  assert.equal(hostAbi, crateAbi);
  assert.ok(crateAbi >= 17);
});

test('presets: every model has some, ids unique, values in range, variant valid', () => {
  const ids = new Set<string>();
  for (const m of LYRA_MODELS) assert.ok(LYRA_PRESETS.some((p) => p.model === m), m);
  for (const p of LYRA_PRESETS) {
    assert.ok(!ids.has(p.id), p.id); ids.add(p.id);
    assert.equal(p.params[LY.ENABLE], 1);
    assert.equal(p.params[LY.MODEL], LYRA_MODELS.indexOf(p.model));
    assert.ok(p.params[LY.VARIANT] < LYRA_VARIANTS[p.model].length, `${p.id} variant`);
    for (const [k, v] of Object.entries(p.params)) {
      if (LYRA_INDEX_PARAMS.includes(Number(k))) continue;
      assert.ok(v >= 0 && v <= 1, `${p.id} ${k}=${v}`);
    }
  }
});

test('patches round-trip and macros stay in range', () => {
  for (const p of LYRA_PRESETS) {
    const patch = newLyraPatch(p);
    patch.macros.tone = 1; patch.macros.space = 0;
    const back = deserializeLyraPatch(JSON.parse(JSON.stringify(serializeLyraPatch(patch))))!;
    assert.equal(back.model, p.model);
    assert.equal(back.presetId, p.id);
    assert.equal(back.macros.tone, 1);
    const flat = expandLyraMacros(back.params, back.macros);
    for (const [k, v] of Object.entries(flat)) if (!LYRA_INDEX_PARAMS.includes(Number(k))) assert.ok(v >= 0 && v <= 1, `${p.id} ${k}`);
  }
  assert.equal(deserializeLyraPatch(undefined), null);
});

test('the amp and cab selectors point at real amps and cabs', () => {
  for (const p of LYRA_PRESETS) {
    assert.ok(Number.isInteger(p.params[LY.AMP]) && p.params[LY.AMP] >= 0 && p.params[LY.AMP] < 4, p.id);
    assert.ok(Number.isInteger(p.params[LY.CAB]) && p.params[LY.CAB] >= 0 && p.params[LY.CAB] < 4, p.id);
  }
});

test('the strings and the rest of the horn section have presets, and the band reaches for them', () => {
  for (const v of [1, 2, 3, 4]) assert.ok(LYRA_PRESETS.some((p) => p.model === 'violin' && p.params[LY.VARIANT] === v), `violin variant ${v}`);
  for (const v of [0, 1, 2, 3, 4]) {
    assert.ok(LYRA_PRESETS.some((p) => p.model === 'brass' && p.params[LY.VARIANT] === v), `brass variant ${v}`);
    assert.ok(LYRA_PRESETS.some((p) => p.model === 'pluck' && p.params[LY.VARIANT] === v), `pluck variant ${v}`);
  }
  const elena = BAND.find((x) => x.id === 'elena')!;
  assert.ok(elena.seat.kind === 'instrument' && Object.values(elena.seat.byGenre ?? {}).every((id) => !id.startsWith('lyra-') || lyraPresetById(id)));
});

test('the band sits at real LYRA presets — no stand-ins left for guitar, piano, violin, horns, woodwinds', () => {
  for (const id of ['rosa', 'theo', 'priya', 'corny', 'lena', 'felix']) {
    const p = BAND.find((x) => x.id === id)!;
    assert.equal(p.seat.kind, 'instrument');
    if (p.seat.kind !== 'instrument') continue;
    assert.equal(p.seat.type, 'lyra', id);
    assert.ok(!p.seat.standIn, `${id} still a stand-in`);
    // Genres that move a player to another engine say so (`fulgur:…`, `clavis:…`) — tests/bandSeatsAllEngines.
    for (const pid of [p.seat.preset, ...Object.values(p.seat.byGenre ?? {})].filter((x) => !x.includes(':'))) assert.ok(lyraPresetById(pid), `${id}: ${pid}`);
  }
});

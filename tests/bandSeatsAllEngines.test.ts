// The Session Band on every Chora engine: each player's seat, in every genre the band plays,
// resolves to a real factory preset on a real engine; the seat track comes out with that patch;
// the horn chairs play the physical brass; and Pulse's on-air guests stay on the engines Pulse
// renders, so the channel's sound doesn't move underneath it. Pure — tsx --test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newGrooveDoc } from '../services/melos/beats/grooveDoc';
import { BAND, SEAT_ENGINES, parseSeatId, playerById, resolveSeat } from '../services/melos/beats/band/roster';
import { listPresets } from '../services/melos/beats/presetHub';
import { createSeatTrack, seatSound } from '../components/melos/beats/band/bandSeats';
import { LY } from '../services/melos/instruments/lyra/params';
import { chooseGuests } from '../services/pulse/composer/influences';
import { INFLUENCES, type InfluenceId } from '../services/pulse/composer/influences';

const GENRES = [...new Set(BAND.flatMap((p) => [
  ...p.genres,
  ...p.personas.flatMap((x) => x.affinity.genres ?? []),
  ...(p.seat.kind === 'instrument' ? Object.keys(p.seat.byGenre ?? {}) : []),
]))];

test('seat ids: engine:preset splits, a plain id stays on the seat engine', () => {
  assert.deepEqual(parseSeatId('gravis:funk-slap-active', 'bajo'), { type: 'gravis', preset: 'funk-slap-active' });
  assert.deepEqual(parseSeatId('upright-jazz', 'bajo'), { type: 'bajo', preset: 'upright-jazz' });
  // Only real engines split — a preset name with a colon stays whole.
  assert.deepEqual(parseSeatId('Pad: Warm', 'onda'), { type: 'onda', preset: 'Pad: Warm' });
  assert.ok(SEAT_ENGINES.length >= 21);
});

test('every player, every genre: a real factory preset on a real engine', () => {
  for (const p of BAND) {
    if (p.seat.kind !== 'instrument') continue;
    for (const g of GENRES) {
      const s = resolveSeat(p, g)!;
      assert.ok(SEAT_ENGINES.includes(s.type), `${p.id}/${g}: engine ${s.type}`);
      // LYRA presets reached from another seat type play on LYRA (seatSound's rule).
      const type = s.preset.startsWith('lyra-') ? 'lyra' : s.type;
      const ids = listPresets(type).map((x) => x.id);
      assert.ok(ids.includes(`f_${s.preset}`), `${p.id}/${g}: ${type} has no preset ${s.preset}`);
    }
  }
});

test('the band reaches the new engines', () => {
  const engines = (id: string) => new Set(GENRES.map((g) => resolveSeat(playerById(id)!, g)!.type));
  assert.ok(engines('dwayne').has('gravis') && engines('dwayne').has('klasma') && engines('dwayne').has('bajo'));
  assert.ok(engines('rosa').has('fulgur') && engines('rosa').has('lyra'));
  assert.ok(engines('theo').has('clavis') && engines('theo').has('elektra'));
  assert.equal(resolveSeat(playerById('hez')!, 'gospel')!.type, 'clavis');
  assert.equal(resolveSeat(playerById('ingrid')!, 'classical')!.type, 'arco');
  assert.equal(resolveSeat(playerById('elena')!, 'cinematic')!.type, 'arco');
  const hez = playerById('hez')!;
  assert.ok(hez.seat.kind === 'instrument' && !hez.seat.standIn, 'Hez has a real tonewheel organ now');
});

test('seat tracks carry the preset patch on every engine', () => {
  for (const p of BAND) {
    if (p.seat.kind !== 'instrument') continue;
    for (const g of GENRES) {
      const doc = newGrooveDoc('u', 'Seats');
      const s = seatSound(p, g)!;
      const t = createSeatTrack(doc, p, g, p.name);
      assert.equal(t.instrument?.type, s.type, `${p.id}/${g}`);
      assert.ok(t.instrument && Object.keys(t.instrument.patch).length > 0, `${p.id}/${g}: empty patch on ${s.type}`);
      assert.ok(t.instrument?.presetName, `${p.id}/${g}: no preset name on ${s.type}`);
      assert.equal(t.name, p.name);
    }
  }
});

test('horn chairs play the physical brass; the sax keeps its own physical model', () => {
  const corny = seatSound(playerById('corny')!, 'jazz')!;
  assert.equal(corny.type, 'lyra');
  assert.equal((corny.patch as { params: Record<number, number> }).params[LY.PHYS], 1);
  const lena = seatSound(playerById('lena')!, 'jazz')!;
  assert.ok(!(lena.patch as { params: Record<number, number> }).params[LY.PHYS]);
});

test('Pulse guests stay on the six engines Pulse renders on air', () => {
  const ids = Object.keys(INFLUENCES) as InfluenceId[];
  const onAir = new Set(['lyra', 'onda', 'aura', 'bajo', 'vela', 'volta']);
  let melodic = 0;
  for (const id of ids) {
    for (let seed = 1; seed < 40; seed++) {
      for (const gst of chooseGuests([id], seed * 7919, 0.1, 0)) {
        if (gst.kind !== 'melodic') continue;
        melodic++;
        assert.ok(gst.recipe && onAir.has(gst.recipe.engine), `${id}: ${gst.player.id} on ${gst.recipe?.engine}`);
        const type = gst.recipe!.preset.startsWith('lyra-') ? 'lyra' : gst.recipe!.engine;
        const names = listPresets(type).map((x) => x.id);
        assert.ok(names.includes(`f_${gst.recipe!.preset}`), `${id}: ${gst.player.id} preset ${gst.recipe!.preset}`);
      }
    }
  }
  assert.ok(melodic > 0);
  // Hez's funk guest spot still plays the combo organ Pulse has always used.
  const hezFunk = ids.flatMap((id) => Array.from({ length: 60 }, (_, s) => chooseGuests([id], s * 104729, 0.1, 0)).flat())
    .find((x) => x.player.id === 'hez' && x.recipe);
  if (hezFunk) assert.equal(hezFunk.recipe!.engine, 'aura');
});

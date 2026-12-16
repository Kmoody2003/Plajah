import {test} from 'node:test';
import assert from 'node:assert/strict';
import { PULSE_STYLES } from '../services/pulse/styles';
import { generatePulseTrack, makeStandalonePlan } from '../services/pulse/trackGenerator';
import { designShow } from '../services/pulse/vjCouncil';
import { findPreset } from '../services/melos/instruments/onda/presets';
import { AURA_PRESETS } from '../services/melos/instruments/aura/presets';
import { VOLTA_PRESETS } from '../services/melos/instruments/volta/presets';
import { CLAVIS_PRESETS } from '../services/melos/instruments/clavis/presets';
import { ELEKTRA_PRESETS } from '../services/melos/instruments/elektra/presets';
import { findBajoPreset } from '../services/melos/instruments/bajo/presets';

test('FAST sound and light direction across all station styles', () => {
  const sounds = new Set<string>(), scenes = new Set<string>();
  let changed = 0;
  for (const [i,style] of PULSE_STYLES.entries()) {
    const plan = makeStandalonePlan({styleId: style.id, seed: 1707+i, bars: 80});
    const t = generatePulseTrack(plan,{deviceSeed: 7, enableUniqueSection: true, ephemeralSalt: 23});
    assert.ok(t.soundDecisions?.length,style.id);
    for (const d of t.soundDecisions) {
      const s = t.seats[d.seat];
      assert.equal(s.preset,d.preset);
      assert.ok(Number.isFinite(s.level) && s.level >= 0);
      sounds.add(s.preset);
      if (d.from === d.preset) continue;
      changed++;
      assert.ok(s.engine === 'onda' ? findPreset(s.preset) : s.engine === 'bajo' ? findBajoPreset(s.preset) :
        (s.engine === 'aura' ? AURA_PRESETS : s.engine === 'elektra' ? ELEKTRA_PRESETS : s.engine === 'clavis' ? CLAVIS_PRESETS : VOLTA_PRESETS).some(p=>p.id===s.preset),s.preset);
    }
    const cues = designShow(t,{liveLight:true,lowPower:true}).cues;
    for (const c of cues) if(c.light) scenes.add(c.light);
    if (i%6===0) {
      const shared = generatePulseTrack(plan);
      for (const d of shared.soundDecisions!) assert.deepEqual(t.seats[d.seat],shared.seats[d.seat]);
    }
  }
  console.log({styles:PULSE_STYLES.length,changed,patches:sounds.size,scenes:[...scenes]});
  assert.equal(scenes.size,3);
  assert.ok(changed>0);
});

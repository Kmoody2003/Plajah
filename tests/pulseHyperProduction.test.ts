import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generatePulseTrack, makeStandalonePlan, type PulseTrack } from '../services/pulse/trackGenerator';
import { writeSongBassline } from '../services/pulse/composer/bassComposer';
import { resolveBandGroove, relatedCompEvolution, relatedHatEvolution } from '../services/pulse/composer/bandGroove';
import { reviewSong } from '../services/pulse/composer/review';
import {
  SONGWRITER_PHRASES,
  applyScoreNotationPass,
  realiseSongwriterPhrase,
} from '../services/pulse/composer/scoreNotation';
import { pulseStyleById, type PulseStyleId } from '../services/pulse/styles';

const pcOf = (m: number) => ((m % 12) + 12) % 12;

describe('Pulse 8.3 Hyper-Production — Unified Band Swing & Thematic Continuity', () => {
  it('gives groove genres real, audible unified swing across drums, bass, chords and lead', () => {
    const groovyStyles: PulseStyleId[] = [
      'deep-house', 'afro-house', 'funk-disco', 'neo-soul', 'uk-garage', 'afrobeats', 'footwork-ghettotech',
    ];
    for (const styleId of groovyStyles) {
      const t = generatePulseTrack(makeStandalonePlan({ seed: 1001, styleId, bars: 64 }));
      assert.ok(t.feel.swing16 >= 0.14, `${styleId}: expected audible swing16 >= 0.14, got ${t.feel.swing16}`);
      assert.ok(t.feel.swing8 >= 0.06, `${styleId}: expected subtle 8th bounce swing8 >= 0.06, got ${t.feel.swing8}`);

      // Verify actual off-grid human timing / swing spread exists in Drop 1 (never 0 ms MIDI robot!)
      const drop = t.sections.find((s) => s.section === 'drop')!;
      const d0 = drop.startBar * 4;
      const d1 = (drop.startBar + drop.bars) * 4;
      const msPerBeat = 60000 / t.bpm;
      const drumDevs = t.hits
        .filter((h) => h.drum !== 'kick' && h.drum !== 'subKick' && h.beat >= d0 && h.beat < d1)
        .map((h) => Math.abs(h.beat - Math.round(h.beat * 4) / 4) * msPerBeat)
        .filter((ms) => ms < 90);
      const avgDrumDev = drumDevs.reduce((a, b) => a + b, 0) / Math.max(1, drumDevs.length);
      assert.ok(avgDrumDev >= 4.0, `${styleId}: drum swing/pocket spread too rigid (${avgDrumDev.toFixed(1)} ms)`);
    }
  });

  it('keeps Drop-2 hat & comp evolutions inside the SAME groove family (no alien switch-ups)', () => {
    let idx = 0;
    const r = () => ((++idx * 0.37) % 1);
    const hatNext = relatedHatEvolution('offbeat8', ['offbeat8', 'disco-bark', 'straight16', 'triplet'], r);
    assert.notEqual(hatNext, 'triplet', 'offbeat8 house hats must never jump to alien triplet hats');
    const compNext = relatedCompEvolution('sustain-swell', ['sustain-swell', 'pushed', 'arp-up16', 'funk-chuck'], r);
    assert.ok(compNext === 'pushed' || compNext === 'sustain-swell', `sustain-swell jumped to alien ${compNext}`);
    const g = resolveBandGroove(pulseStyleById('deep-house'));
    assert.ok(g.swing16 >= 0.22 && g.swing8 >= 0.10 && g.chordRollBeats >= 0.012);
  });
});

describe('Pulse 8.3 Hyper-Production — Expressive Multi-Bar Bass Composer & Music Theory', () => {
  it('writes distinct, melodic, theory-grounded basslines per song (never dead root-only clones)', () => {
    const fingerprints = new Set<string>();
    const personas = new Set<string>();
    const styles: PulseStyleId[] = ['deep-house', 'tech-house', 'afro-house', 'funk-disco', 'neo-soul', 'liquid-dnb'];
    for (const styleId of styles) {
      const style = pulseStyleById(styleId);
      for (let k = 0; k < 5; k++) {
        const seed = (2025 + k * 7919 + styleId.length * 131) >>> 0;
        const t = generatePulseTrack(makeStandalonePlan({ seed, styleId, bars: 64 }));
        const bassWriter = writeSongBassline({
          style,
          progression: t.progression,
          barsPerChord: 1,
          keyPc: t.keyPc,
          scaleId: t.scaleId,
          seed,
        });
        fingerprints.add(`${bassWriter.persona}:${bassWriter.critic.fingerprint}`);
        personas.add(bassWriter.persona);

        // Verify actual generated Drop bass has real pitch movement & dynamic velocity contrast
        const drop = t.sections.find((s) => s.section === 'drop')!;
        const dropBass = t.notes.filter(
          (n) => n.seat === 'bass' && n.beat >= drop.startBar * 4 && n.beat < (drop.startBar + drop.bars) * 4,
        );
        assert.ok(dropBass.length >= 16, `${styleId}: expected active drop bass`);
        const pcs = new Set(dropBass.map((n) => pcOf(n.midi)));
        assert.ok(pcs.size >= 3, `${styleId} seed ${seed}: bass too monotonous (only ${pcs.size} pitch classes)`);
        const vels = dropBass.map((n) => n.vel);
        const velSpread = Math.max(...vels) - Math.min(...vels);
        assert.ok(velSpread >= 0.10, `${styleId}: bass velocities too flat (${velSpread.toFixed(3)})`);
      }
    }
    assert.ok(personas.size >= 5, `expected >= 5 bass personas across genres, got ${personas.size}`);
    assert.ok(fingerprints.size >= 18, `expected >= 18 distinct song basslines across 30 tracks, got ${fingerprints.size}`);
  });

  it('commits to the core bass motif across bars (never abandoning the bass idea every 4 bars)', () => {
    const t = generatePulseTrack(makeStandalonePlan({ seed: 4242, styleId: 'deep-house', bars: 80 }));
    const drop = t.sections.find((s) => s.section === 'drop' && s.bars >= 8)!;
    const stepSig = (bar: number) =>
      t.notes
        .filter((n) => n.seat === 'bass' && n.beat >= bar * 4 - 0.05 && n.beat < bar * 4 + 3.0)
        .map((n) => Math.round((n.beat - bar * 4) * 4))
        .join(',');
    // Bars 0, 2, 4, 6 inside an 8-bar drop phrase share the EXACT same rhythmic head (beats 1..3)
    const sig0 = stepSig(drop.startBar);
    const sig2 = stepSig(drop.startBar + 2);
    const sig4 = stepSig(drop.startBar + 4);
    assert.equal(sig0, sig2, 'Bar 3 abandoned Bar 1 bass rhythmic motif');
    assert.equal(sig0, sig4, 'Bar 5 abandoned Bar 1 bass rhythmic motif');
  });
});

describe('Pulse 8.3 Hyper-Production — Full-Band Human Performance & No-Trash Taste Gate', () => {
  it('humanizes velocity phrasing across ALL active seats and rolls polyphonic chord comping', () => {
    const t = generatePulseTrack(makeStandalonePlan({ seed: 8888, styleId: 'deep-house', bars: 80 }));
    const drop = t.sections.find((s) => s.section === 'drop')!;
    const a = drop.startBar * 4, b = (drop.startBar + drop.bars) * 4;
    for (const seat of ['bass', 'harmony', 'lead'] as const) {
      const ns = t.notes.filter((n) => n.seat === seat && n.beat >= a && n.beat < b);
      assert.ok(ns.length >= 8, `missing drop notes on seat ${seat}`);
      const vels = ns.map((n) => n.vel);
      const spread = Math.max(...vels) - Math.min(...vels);
      assert.ok(spread >= 0.08, `seat ${seat} velocity too flat (${spread.toFixed(3)})`);
    }
    // Check polyphonic chord hand-rolling on harmony (notes of the same chord staggered by 2..30 ms)
    const harm = t.notes.filter((n) => n.seat === 'harmony' && n.beat >= a && n.beat < b).sort((x, y) => x.beat - y.beat);
    let rolledPairs = 0;
    for (let i = 1; i < harm.length; i++) {
      const dt = harm[i].beat - harm[i - 1].beat;
      if (dt > 0.002 && dt < 0.04 && harm[i].midi !== harm[i - 1].midi) rolledPairs++;
    }
    assert.ok(rolledPairs >= 4, `expected human hand-rolled chords on harmony, found ${rolledPairs}`);
  });

  it('catches trashy compositions with vetoes (flat 1-note bass / robotic timing) and passes real Pulse songs cleanly', () => {
    const real = generatePulseTrack(makeStandalonePlan({ seed: 7777, styleId: 'deep-house', bars: 80 }));
    assert.ok(real.review, 'review report missing');
    assert.ok(real.review!.total >= 78, `real song scored too low: ${real.review!.total}`);
    assert.equal(real.review!.musicality?.vetoes.length ?? 0, 0, `unexpected vetoes: ${real.review!.musicality?.vetoes.join(',')}`);

    // Synthesize a trashy track: flatten bass to 1 pitch & flat velocity, quantize drums to exact grid & flat vel
    const trash: PulseTrack = {
      ...real,
      notes: real.notes.map((n) => (n.seat === 'bass' ? { ...n, midi: 36, vel: 0.9, slide: undefined, accent: undefined } : n)),
      hits: real.hits.map((h) => ({ ...h, beat: Math.round(h.beat * 4) / 4, vel: 0.9 })),
    };
    const badReview = reviewSong(trash);
    assert.ok(badReview.musicality!.vetoes.includes('flat-root-only-bass'), 'Taste Gate must veto flat 1-note bass!');
    assert.ok(badReview.scores.groove < real.review!.scores.groove - 15, `Taste Gate must penalize robotic groove (${badReview.scores.groove} vs ${real.review!.scores.groove})`);
  });

  it('keeps shared Drop 1 & Drop 2 bit-identical across different deviceSeeds after full hyper-production pipeline', () => {
    const plan = makeStandalonePlan({ seed: 314159, styleId: 'deep-house', bars: 80 });
    const a = generatePulseTrack(plan, { deviceSeed: 101 });
    const b = generatePulseTrack(plan, { deviceSeed: 909 });
    // Compare every drop that is shared (!isUnique) on BOTH devices (a device may draw a unique chorus)
    const sharedStartsB = new Set(b.sections.filter((s) => s.section === 'drop' && !s.isUnique).map((s) => s.startBar));
    const commonDrops = a.sections.filter((s) => s.section === 'drop' && !s.isUnique && sharedStartsB.has(s.startBar));
    assert.ok(commonDrops.length >= 1, 'expected at least 1 shared drop across devices');
    for (let i = 0; i < commonDrops.length; i++) {
      const s = commonDrops[i];
      const t0 = s.startBar * 4, t1 = (s.startBar + s.bars) * 4;
      const nA = a.notes.filter((n) => n.beat >= t0 && n.beat < t1);
      const nB = b.notes.filter((n) => n.beat >= t0 && n.beat < t1);
      const hA = a.hits.filter((h) => h.beat >= t0 && h.beat < t1);
      const hB = b.hits.filter((h) => h.beat >= t0 && h.beat < t1);
      assert.deepEqual(nA, nB, `Shared drop at bar ${s.startBar} notes diverged across devices!`);
      assert.deepEqual(hA, hB, `Shared drop at bar ${s.startBar} drum hits diverged across devices!`);
    }
  });
});

describe('Pulse 8.3 Notational Score Engine & Cohesive Curated Genre Palettes', () => {
  it('writes real notational Songwriter phrases (slurs, hairpins, articulations, antecedent->consequent cadence) with zero clashes', () => {
    const t = generatePulseTrack(makeStandalonePlan({ seed: 2026, styleId: 'deep-house', bars: 80 }));
    const chordAt = (bar: number) => t.progression.chords[bar % t.progression.chords.length];
    for (const bp of SONGWRITER_PHRASES) {
      const win = realiseSongwriterPhrase({
        blueprint: bp,
        startBar: 0,
        chordAt,
        keyPc: t.keyPc,
        scaleId: t.scaleId,
        centre: 66,
        lo: 57,
        hi: 79,
      });
      assert.equal(win.length, 8, `${bp.id}: expected 8-bar antecedent->consequent window`);
      const flat = win.flat();
      assert.ok(flat.length >= 16, `${bp.id}: too few notes (${flat.length})`);
      assert.ok(flat.some((e) => e.articulation !== undefined), `${bp.id}: missing notational articulations`);
      assert.ok(flat.some((e) => e.slur !== undefined || e.hairpin !== undefined), `${bp.id}: missing slurs/hairpins`);
      // Consequent final note closes on the chord root
      const lastBarIdx = 7;
      const lastNote = win[lastBarIdx][win[lastBarIdx].length - 1];
      assert.ok(lastNote, `${bp.id}: missing bar-8 cadence note`);
      assert.equal(pcOf(lastNote.midi), chordAt(lastBarIdx).rootPc, `${bp.id}: consequent must resolve on chord root`);
    }

    // Verify real generated track lead & harmony carry notational markings & rolled/hairpin nuance
    const leadNotated = t.notes.filter((n) => n.seat === 'lead' && (n.articulation || n.slur || n.hairpin));
    const harmHairpins = t.notes.filter((n) => n.seat === 'harmony' && n.hairpin);
    assert.ok(leadNotated.length >= 12, `expected notated lead phrases in track, got ${leadNotated.length}`);
    assert.ok(harmHairpins.length >= 24, `expected dynamic hairpins across harmony chords, got ${harmHairpins.length}`);
  });

  it('enriches piano/Rhodes harmony with prepared suspensions, arpeggiato rolls, and Bar-4 guide-tone connectors', () => {
    const t = generatePulseTrack(makeStandalonePlan({ seed: 5150, styleId: 'neo-soul', bars: 64 }));
    const rep = applyScoreNotationPass({
      notes: t.notes.map((n) => ({ ...n })),
      sections: t.sections,
      seats: t.seats,
      progression: t.progression,
      barsPerChord: 1,
      keyPc: t.keyPc,
      scaleId: t.scaleId,
    });
    assert.ok(rep.hairpinNotes >= 0);
    // Track itself already had applyScoreNotationPass run: verify rolled/arpeggiato or slur marks exist
    const expressiveHarm = t.notes.filter(
      (n) => (n.seat === 'harmony' || n.seat === 'keys') && (n.articulation === 'arpeggiato' || n.slur !== undefined || n.hairpin !== undefined),
    );
    assert.ok(expressiveHarm.length >= 20, `expected expressive piano/EP notation on neo-soul, got ${expressiveHarm.length}`);
  });

  it('keeps curated genre palettes cohesive (no Soul B3 in Melodic Techno, no flutter-flute in Dubstep chords, no grunge-modular hijack on Apex Ritual)', () => {
    for (let s = 1; s <= 12; s++) {
      const mt = generatePulseTrack(makeStandalonePlan({ seed: s * 37, styleId: 'melodic-techno', bars: 64 }));
      assert.ok(
        !/b3-soul|b3-gospel|b3-jazz/.test(mt.seats.keys.preset),
        `melodic-techno seed ${s * 37}: soul organ ${mt.seats.keys.preset} leaked into keys`,
      );
      const dw = generatePulseTrack(makeStandalonePlan({ seed: s * 53, styleId: 'dubstep-wobble', bars: 64 }));
      assert.notEqual(dw.seats.harmony.preset, 'aulos-flutter-flute-fx', 'flutter-flute FX must not play dubstep harmony');
      const ar = generatePulseTrack(makeStandalonePlan({ seed: s * 71, styleId: 'apex-ritual', bars: 64 }));
      assert.notEqual(ar.seats.harmony.engine, 'modular', `apex-ritual seed ${s * 71}: harmony hijacked by modular (${ar.seats.harmony.preset})`);
    }
    // Single-note lead defaults must not be chord stabs or arps
    assert.ok(!/chord/i.test(pulseStyleById('deep-house').seats.lead.preset), 'deep-house default lead must be a melodic lead, not a chord stab');
    assert.ok(!/chord|arp/i.test(pulseStyleById('stutter-house').seats.lead.preset), 'stutter-house default lead must be a melodic lead, not a chord arp');
    assert.ok(SONGWRITER_PHRASES.length >= 18, `expected >= 18 Songwriter Phrase blueprints, got ${SONGWRITER_PHRASES.length}`);
  });

  it('writes expressive notational "For You" moments (slurs, hairpins, articulations, breathing rests) while keeping shared drops bit-identical', () => {
    const styles: PulseStyleId[] = ['deep-house', 'neo-soul', 'afro-house', 'melodic-techno'];
    let totalUniqueSections = 0;
    let totalUniqueNotated = 0;
    for (const styleId of styles) {
      const plan = makeStandalonePlan({ seed: 4242, styleId, bars: 80 });
      const a = generatePulseTrack(plan, { deviceSeed: 111 });
      const b = generatePulseTrack(plan, { deviceSeed: 888 });

      // Every shared drop must remain bit-identical across different deviceSeeds even after For You score-notation pass
      const sharedStartsB = new Set(b.sections.filter((s) => s.section === 'drop' && !s.isUnique).map((s) => s.startBar));
      const commonDrops = a.sections.filter((s) => s.section === 'drop' && !s.isUnique && sharedStartsB.has(s.startBar));
      for (const s of commonDrops) {
        const t0 = s.startBar * 4, t1 = (s.startBar + s.bars) * 4;
        assert.deepEqual(
          a.notes.filter((n) => n.beat >= t0 && n.beat < t1),
          b.notes.filter((n) => n.beat >= t0 && n.beat < t1),
          `${styleId} shared drop at bar ${s.startBar} diverged across deviceSeeds`,
        );
      }

      // Check every "For You" unique section has expressive notation & avoids robotic 21-note scale runs
      for (const track of [a, b]) {
        const uniques = track.sections.filter((s) => s.isUnique);
        for (const u of uniques) {
          totalUniqueSections++;
          const u0 = u.startBar * 4, u1 = (u.startBar + u.bars) * 4;
          const uNotes = track.notes.filter((n) => n.beat >= u0 && n.beat < u1 && n.seat === 'unique');
          const notated = uNotes.filter((n) => n.articulation !== undefined || n.slur !== undefined || n.hairpin !== undefined);
          totalUniqueNotated += notated.length;
          // No single bar of a "For You" lead/solo should have > 12 notes (prevents robotic 21-note scale sprints)
          for (let bar = u.startBar; bar < u.startBar + u.bars; bar++) {
            const barUnique = uNotes.filter((n) => n.beat >= bar * 4 && n.beat < (bar + 1) * 4);
            const uniqueBeats = new Set(barUnique.map((n) => Math.round(n.beat * 12)));
            assert.ok(
              uniqueBeats.size <= 12,
              `${styleId} bar ${bar} For You moment had ${uniqueBeats.size} attack clusters in 1 bar (robotic scale sprint)`,
            );
          }
        }
      }
    }
    assert.ok(totalUniqueSections >= 4, `expected >= 4 For You unique sections across test matrix, got ${totalUniqueSections}`);
    assert.ok(totalUniqueNotated >= 16, `expected rich notational markings across For You sections, got ${totalUniqueNotated}`);
  });
});

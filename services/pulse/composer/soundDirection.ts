import type { PulseTrack } from '../trackGenerator';
import type { SeatRecipe } from '../styles';

const roles = ['bass','keys','harmony','lead','pad'] as const;
type Role = typeof roles[number];
export interface SoundDecision {
  seat: Role;
  player: string;
  persona: string;
  from: string;
  preset: string;
  reason: string;
  medianMs: number;
  register: number;
  overlap: number;
}

// Use the shared performance as the chart. A personal solo must not change
// the instruments heard in the common sections on another listener's device.
export function directSession(t: PulseTrack, shared?: PulseTrack): PulseTrack {
  if (!t.session) return t;
  const source = shared ?? t;
  const decisions: SoundDecision[] = [];
  const producer = source.artist?.id ?? '';
  const spacious = ['journey','storyteller','dawn-painter','slow-burner'].includes(producer);
  const driving = ['double-drop','three-peaks','groove-tool','rodeo-switch'].includes(producer);
  const genre = t.style.id;
  const soul = /^(neo-soul|jazz-club|funk-disco|boom-bap|trap-soul|tokyo-deep)$/.test(genre);
  const club = /house|garage|afrobeats|3step|amapiano/.test(genre);
  const heavy = /hard|riddim|dubstep|neuro|grime|industrial|peak-techno|glitch/.test(genre);
  // Mark the top line on an eighth-note grid, including sustained notes.
  const front = new Float32Array(t.bars * 8 + 2);
  for (const n of source.notes) {
    if (n.seat !== 'lead' && n.seat !== 'guest') continue;
    for (let i = Math.max(0, Math.round(n.beat*2)); i < Math.ceil((n.beat+n.len)*2) && i < front.length; i++)
      front[i] = Math.max(front[i], n.midi);
  }
  for (const p of source.vocal) front.fill(66, p.bar*8, (p.bar+p.bars)*8);
  for (const seat of roles) {
    const old = t.seats[seat];
    const chair = t.session[seat];
    const player = chair.traits;
    const inherited = shared?.soundDecisions?.find(d => d.seat === seat);
    if (shared && inherited) {
      t.seats[seat] = shared.seats[seat];
      if (old.credit) t.creditsLine = t.creditsLine.replace(old.credit, t.seats[seat].credit);
      decisions.push({...inherited});
      continue;
    }
    const notes = source.notes.filter(n => n.seat === seat);
    if (!notes.length) continue;
    const median = (values: number[]) => values.sort((a,b) => a-b)[values.length >> 1];
    const ms = Math.round(median(notes.map(n => n.len))*60000/source.bpm);
    const register = median(notes.map(n => n.midi));
    const overlap = seat === 'lead' ? 0 : notes.filter(n => {
      const lead = front[Math.round(n.beat*2)];
      return lead && Math.abs(lead-n.midi) <= 12;
    }).length / notes.length;
    const short = ms < 230, held = ms >= 440;
    const forward = player.energy > 0.15;
    const restrained = player.space > 0.4 || player.energy < 0;
    const crowded = overlap > 0.22;
    const reserved = old.engineParams?.length || old.fallback || /^(pulse-|Pulse )/.test(old.preset);
    let next: SeatRecipe = {...old};
    let reason = 'Keep the instrument and shape its room around the phrase';
    function choose(preset: string, why: string) {
      reason = why;
      if (preset === old.preset) return;
      next.preset = preset;
      next.credit = old.engine.toUpperCase() + ' (' + preset.replace(/^(volta-|aura-)/,'').replace(/-/g,' ') + ')';
    }
    if (!reserved) {
      if (old.engine === 'bajo' && soul && !/808|trap/.test(genre + old.preset)) {
        if (genre === 'jazz-club') choose('upright-jazz','Acoustic walking line');
        else if (forward && short) choose('bernie-funk-boogie','Short accented bass answers');
        else if (held && notes.some(n => n.slide)) choose('fretless-glass','Sustain the slides');
        else choose(player.dynamics < 0.5 ? 'fingered-electric' : 'motown-james-flatwound','Leave a rounded attack beneath the chords');
      } else if (old.engine === 'clavis' && /grand|fazioli|imperial|felt|bluthner|salon/.test(old.preset)) {
        if (restrained || (crowded && !driving)) choose('nordic-felt-upright','Keep the hammer below the melody');
        else if (soul || (short && forward)) choose('jazz-club-grand','Articulate syncopated chords');
        else if (held && spacious) choose('bosendorfer-imperial','Let the low chord voicings ring');
      } else if (old.engine === 'elektra' && /rhodes|wurli/.test(old.preset)) {
        if (restrained || crowded) choose('rhodes-velvet-lofi','Soft tine behind the lead');
        else if (forward && short) choose('wurli-200a-soul','Dry reed accent for short answers');
        else if (held) choose('rhodes-73-suitcase','Sustained stereo keys');
      } else if (old.engine === 'aura') {
        if (seat === 'lead' && /rage-sync|sync-screamer/.test(old.preset) && (genre === 'uk-grime' || register >= 72)) {
          choose('aura-odyssey-duolead','Reduce harsh sync harmonics in the upper register');
          next.level *= 0.83;
          next.delaySend = 0.055;
        } else if (seat === 'harmony' && /gate|stutter/.test(old.preset) && (short || crowded)) {
          choose('aura-edm-deep-house-stabs','Let the written rhythm supply the accents');
        } else if (seat === 'pad' && short && /underwater/.test(old.preset)) {
          choose('aura-soft-77-pad','Soften the repeated pad behind the pizzicato');
          next.level *= 0.76;
        }
      } else if (old.engine === 'clavis' && heavy && /cathedral-grand-tutti/.test(old.preset)) {
        choose('nordic-felt-upright','Leave the upper harmonics to the lead');
      } else if (old.engine === 'onda' || old.engine === 'volta') {
        const onda = old.engine === 'onda';
        if (seat === 'pad' && (short || crowded || /bell|gate/i.test(old.preset))) {
          if (short) choose(onda ? 'Warm Jazz Poly-Keys' : 'volta-deep-house-chord','Fast onset for a written rhythmic bed');
          else choose(onda ? (spacious ? 'Pulse Velvet Noir Strings' : 'Wide Warm Pad') :
            (restrained ? 'volta-noir-rain-pad' : 'volta-juno-strings'),'Sustained bed without a second gate');
        } else if (seat === 'harmony' && (crowded || soul || short || /gate|bell/i.test(old.preset))) {
          if (crowded || soul || restrained) choose(onda ? 'Warm Jazz Poly-Keys' : 'volta-neosoul-velvet-poly','Keep chord transients behind the melody');
          else if (short || driving) choose(onda ? (heavy || forward ? 'Warehouse Rave Chord Stab' : 'House Stab') :
            (heavy || forward ? 'volta-tech-house-punch' : 'volta-deep-house-chord'),'Follow the written syncopation');
          else choose(onda ? 'Future Bass Chord' : 'volta-future-bass-chords','Let the chord rhythm come from the player');
        } else if (seat === 'lead' && !heavy && !/acid|303|psy|growl/i.test(old.preset)) {
          if (short || /bell|chime/i.test(old.preset)) choose(onda ? (club && forward ? 'Festival Pluck' : 'Bloom Pluck') :
            (restrained ? 'volta-buchla-pluck' : 'volta-prog-house-pluck'),'Short answer with a defined attack');
          else if (held && (spacious || restrained || register >= 74)) choose(onda ? 'CS-80 Blade Scoring Brass' :
            'volta-blade-runner-cs80','Let a long answer unfold after the attack');
        }
      }
    }
    // Preserve custom sound design and modular inserts. Do not gate a part twice.
    if (!reserved && seat !== 'bass') {
      if (old.fx) next.fx = old.fx.filter(f =>
        !(f.type === 'gater' && (short || crowded)) &&
        !(f.type === 'exciter' && (register >= 70 || crowded || restrained)));
      const room = (spacious ? 1.14 : driving ? 0.84 : 1) * (0.85 + player.space * 0.5);
      if (old.verbSend !== undefined) next.verbSend = Math.min(1, old.verbSend * room * (short ? 0.72 : 1));
      if (next.delaySend !== undefined) next.delaySend = Math.min(1, next.delaySend * (crowded ? 0.5 : short ? 0.76 : room));
      if (crowded) next.level *= 0.91;
    } else if (reserved) reason = 'Retain the authored patch and its engine settings';
    if (old.credit && old.credit !== next.credit) t.creditsLine = t.creditsLine.replace(old.credit, next.credit);
    t.seats[seat] = next;
    decisions.push({seat, player: chair.name, persona: chair.persona, from: old.preset,
      preset: next.preset, reason, medianMs: ms, register, overlap});
  }
  t.soundDecisions = decisions;
  return t;
}

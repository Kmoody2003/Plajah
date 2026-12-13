// The MEKA drummer library: style families, the grooves in each (written here, original — played
// in the feel of a style, never a transcription of a known record's break), and the drummers who
// play them (invented players with their own time feel, touch and fill vocabulary). A preset in
// the browser is one groove played by one drummer (library.ts). Pure data.
//
// Lane key (performer.ts): . rest · x hit · X accent · g ghost · o open hat · f flam ·
// r two 32nds · q three 32nd-triplets · t three 16th-triplets over two steps (next = '.') ·
// T three 8th-triplets over the beat.

import type { Drummer, Groove, StyleFamilyId } from './performer';

export interface StyleFamily { id: StyleFamilyId; name: string; blurb: string; color: string }

export const STYLE_FAMILIES: StyleFamily[] = [
  { id: 'breakbeat', name: 'Breakbeat', blurb: 'Funk-break feel and big-beat weight: ghosts, swing, chopped endings.', color: '#FFB86B' },
  { id: 'dnb', name: 'Jungle & Drum and Bass', blurb: 'Two-step, rolling, liquid, neuro, jump-up and half-time at 160–178.', color: '#00C48C' },
  { id: 'hiphop', name: 'Hip Hop', blurb: 'By decade: electro machines, golden-era swing, the ’90s, 2000s bounce, trap and drill.', color: '#FF8C00' },
  { id: 'rnb', name: 'R&B', blurb: 'New jack swing, the slow jam and crisp 2000s R&B.', color: '#D0BCFF' },
  { id: 'neosoul', name: 'Neo-Soul', blurb: 'Loose, leaning, unquantized: a lazy snare against an eager kick.', color: '#E86A33' },
  { id: 'funk', name: 'Funk', blurb: 'Sixteenth hats, ghost-note conversation, linear and street-parade feels.', color: '#F5C542' },
  { id: 'soul', name: 'Soul & Motown', blurb: 'Snare on every beat with tambourine, southern-soul pocket, triplet ballads.', color: '#C9A15B' },
  { id: 'rock', name: 'Rock', blurb: 'Straight eighths, ride-driven, half-time stomp — crashes and tom fills.', color: '#E8E2A8' },
  { id: 'metal', name: 'Metal', blurb: 'Double kick, gallops, blasts and breakdowns.', color: '#B0B0B8' },
  { id: 'reggae', name: 'Reggae & Dub', blurb: 'One drop, rockers and steppers — swung hats, cross-stick on three.', color: '#4CAF50' },
  { id: 'latin', name: 'Latin', blurb: 'Clave-led songo-style, bossa and samba grooves with cowbell and toms.', color: '#FF5E7E' },
  { id: 'house', name: 'House & Techno', blurb: 'Four on the floor: jackin’, deep and driving.', color: '#00DAF3' },
];

// ── Grooves ───────────────────────────────────────────────────────────────────

const G = (g: Omit<Groove, 'backbeat'> & { backbeat?: Groove['backbeat'] }): Groove => ({ backbeat: 'two-four', ...g });

export const GROOVES: Groove[] = [
  // Breakbeat
  G({ id: 'break-funk', name: 'Funk Break', family: 'breakbeat', hint: 'A two-bar break with ghost snares and an open hat at the end of the bar.', bpm: 100, tempo: [88, 112], kit: 'era-studio', recorded: 'gogodze',
    lanes: { kick: 'X... ..x. ..x. .... | X.x. .... ..x. .x..', snare: '.... X..g .g.. X..g | .g.. X..g .... X.g.', chat: 'x.x. x.x. x.x. x.o. | x.x. x.x. x.x. x.x.' } }),
  G({ id: 'break-bigbeat', name: 'Big Beat', family: 'breakbeat', hint: 'Heavy kick, clap-doubled snare, tambourine and open hats.', bpm: 122, tempo: [110, 135], kit: 'era-crunch', recorded: 'drskit',
    lanes: { kick: 'X..x ..X. ..X. .... | X..x ..X. X... ..x.', snare: '.... X... .... X... | .... X... .... X..X', clap: '.... x... .... x...', chat: 'x... x... x... x...', ohat: '..x. ..x. ..x. ..x.', perc: 'x.xx x.xx x.xx x.xx' } }),
  G({ id: 'break-shuffle', name: 'Shuffle Break', family: 'breakbeat', hint: 'Swung sixteenth hats over a lazy, ghosted break.', bpm: 94, tempo: [84, 104], kit: 'era-sp12', recorded: 'gogodze',
    lanes: { kick: 'X... ...x ..X. .... | X... .... ..X. ..x.', snare: '.... X..g ..g. X... | ..g. X... .g.. X..g', chat: 'x.xx x.xx x.xx x.xx' } }),

  // Jungle & drum and bass
  G({ id: 'dnb-twostep', name: 'Two-Step', family: 'dnb', hint: 'The bare two-step: kick on one, a kick before three, snare on two and four.', bpm: 174, tempo: [168, 178], kit: 'era-tr9',
    lanes: { kick: 'X... .... ..X. ....', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'dnb-rolling', name: 'Rolling', family: 'dnb', hint: 'Ghosted, shuffling two-bar roller with a shaker underneath.', bpm: 174, tempo: [170, 176], kit: 'era-jungle',
    lanes: { kick: 'X... .... ..x. .... | X... .... ..X. ..x.', snare: '.... X..g .g.. X..g | .... X..g .... X.g.', chat: 'x.xx x.x. x.xx x.x.', perc: 'gxgx gxgx gxgx gxgx' } }),
  G({ id: 'jungle-chop', name: 'Jungle Chop', family: 'dnb', hint: 'A busy chopped break under a ride — edits, doubles and ghosts.', bpm: 166, tempo: [158, 172], kit: 'era-jungle', recorded: 'gogodze',
    lanes: { kick: 'X.x. .... ..x. .x.. | X... ..x. ..X. ....', snare: '.... X..g .gX. .Xg. | .g.. X..g X... X.gg', chat: 'x.x. x.x. x.x. x.x.', ride: 'x... x... x... x...' } }),
  G({ id: 'dnb-liquid', name: 'Liquid', family: 'dnb', hint: 'Soft snare, ride and shaker — smooth and rolling.', bpm: 172, tempo: [168, 176], kit: 'era-studio', recorded: 'naked',
    lanes: { kick: 'X... .... ..x. .... | X... .... .... ..x.', snare: '.... X..g .... X... | .... X... ..g. X..g', ride: 'x.x. x.x. x.x. x.x.', perc: 'gxgx gxgx gxgx gxgx' } }),
  G({ id: 'dnb-neuro', name: 'Neuro', family: 'dnb', hint: 'Tight and mechanical: clap-stacked snare, kick stabs, sparse hats.', bpm: 174, tempo: [172, 176], kit: 'era-tr9',
    lanes: { kick: 'X... .... X.x. .... | X... .... ..x. ..x.', snare: '.... X... .... X...', clap: '.... x... .... x...', chat: '..x. ..x. ..x. ..x.' } }),
  G({ id: 'dnb-jumpup', name: 'Jump-Up', family: 'dnb', hint: 'Bouncy kick pickups, rim stabs, an open hat in the gap.', bpm: 175, tempo: [172, 178], kit: 'era-jungle',
    lanes: { kick: 'X... ...x ..X. .... | X... .... ..X. .x..', snare: '.... X... .... X...', rim: '.... ...x .... ..x.', chat: 'x.x. x.xo x.x. x.x.' } }),
  G({ id: 'dnb-halftime', name: 'Halftime', family: 'dnb', hint: 'Drum and bass tempo, half-time weight: one snare a bar on three.', bpm: 172, tempo: [160, 176], kit: 'era-tr9', backbeat: 'three',
    lanes: { kick: 'X... .... .... ..x. | X..x .... .... ....', snare: '.... .... X... ....', chat: 'x... x.x. x... x.x.', perc: '.... ..x. .... ..x.' } }),

  // Hip hop by decade
  G({ id: 'hh-electro', name: 'Electro ’83', family: 'hiphop', hint: 'Early-’80s drum-machine electro: busy machine kick, clap, sixteenth hats, cowbell.', bpm: 116, tempo: [106, 128], kit: 'era-electro',
    lanes: { kick: 'X... ..X. ..X. .... | X... ..X. .X.. ..x.', clap: '.... X... .... X...', chat: 'xxxx xxxx xxxx xxxx', perc: '..x. .... x... ..x.' } }),
  G({ id: 'hh-boombap', name: 'Golden-Era Boom Bap', family: 'hiphop', hint: 'Late-’80s/early-’90s swing: dusty 12-bit drums, kick pickups, an open hat to end the bar.', bpm: 92, tempo: [84, 98], kit: 'era-sp12', recorded: 'gogodze',
    lanes: { kick: 'X... ...x ..X. .... | X.x. .... ..X. .x..', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.o.' } }),
  G({ id: 'hh-dusty90s', name: 'Mid-’90s Dusty', family: 'hiphop', hint: 'Lazy, heavy and dark: crunchy sampler drums, a rim tick, sixteenth hats that breathe.', bpm: 88, tempo: [82, 96], kit: 'era-crunch',
    lanes: { kick: 'X... ..x. ..xX .... | X... .... ..x. x...', snare: '.... X... .... X...', rim: '.... .... ..x. ....', chat: 'x.xx x.x. x.xx x.x.' } }),
  G({ id: 'hh-shiny', name: 'Late-’90s Shiny', family: 'hiphop', hint: 'Cleaner, brighter late-’90s: clap-stacked snare, syncopated kick, shaker.', bpm: 100, tempo: [94, 106], kit: 'era-tr9',
    lanes: { kick: 'X..x ..x. ..X. .x..', snare: '.... X... .... X...', clap: '.... x... .... x...', chat: 'xxxx xxxx xxxx xxxx', perc: '.... ..x. .... ..x.' } }),
  G({ id: 'hh-bounce', name: '2000s Bounce', family: 'hiphop', hint: 'Southern bounce: 808 under a busy kick, hard claps, eighth hats.', bpm: 96, tempo: [88, 104], kit: 'era-tr8',
    lanes: { kick: 'X..x ..X. ..X. x... | X..x ..X. X... ..x.', sub: 'X... .... ..X. .... | X... .... X... ....', clap: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.x.', perc: '..x. ..x. ..x. ..x.' } }),
  G({ id: 'hh-trap', name: 'Trap', family: 'hiphop', hint: 'Half-time snare on three, long 808, hats that roll in 32nds and triplets.', bpm: 140, tempo: [130, 160], kit: 'era-trap', backbeat: 'three',
    lanes: { kick: 'X... .... ..X. .... | X... ..x. .... .x..', sub: 'X... .... ..X. .... | X... ..x. .... .x..', snare: '.... .... X... ....', clap: '.... .... X... ....', chat: 'x.x. x.x. x.x. xrx. | x.x. x.t. x.x. qqx.' } }),
  G({ id: 'hh-drill', name: 'Drill', family: 'hiphop', hint: 'Sliding 808s, a late second snare, triplet hats that skip across the bar.', bpm: 142, tempo: [138, 146], kit: 'era-trap', backbeat: 'three',
    lanes: { kick: 'X... .... .... .... | X... .... ..x. ....', sub: 'X... ...x .... .... | X... .... ..x. ..x.', snare: '.... .... X... .x.. | .... .... X... ....', rim: '.... ..x. .... ....', chat: 'x.t. x.x. t.x. x.t.' } }),

  // R&B
  G({ id: 'rnb-newjack', name: 'New Jack Swing', family: 'rnb', hint: 'Hard-swung sixteenths, a big clap-snare, tambourine and a busy kick.', bpm: 106, tempo: [98, 112], kit: 'era-tr9',
    lanes: { kick: 'X..x ..x. ..X. .x.. | X..x ..x. X... ..x.', snare: '.... X... .... X...', clap: '.... x... .... x..x', chat: 'xxxx xxxx xxxx xxxx', perc: '..x. ..x. ..x. ..x.' } }),
  G({ id: 'rnb-slowjam', name: '’90s Slow Jam', family: 'rnb', hint: 'Slow and wide: machine kick, a fat snare, a shaker and a pickup on the last 16th.', bpm: 68, tempo: [60, 76], kit: 'era-tr8',
    lanes: { kick: 'X... .... ..x. .... | X... ..x. .... ..x.', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.xx', perc: '.... ..x. .... ..x.' } }),
  G({ id: 'rnb-2000s', name: '2000s R&B', family: 'rnb', hint: 'Crisp and syncopated: snap claps, rim ticks, hat stutters in 32nds.', bpm: 90, tempo: [82, 100], kit: 'era-rnb',
    lanes: { kick: 'X... ..x. x..x .... | X... .... x.x. ..x.', clap: '.... X... .... X...', rim: '...x .... ..x. ...x', chat: 'x.x. x.rx x.x. x.x. | x.x. x.x. x.xr x.x.' } }),

  // Neo-soul
  G({ id: 'neo-pocket', name: 'Neo-Soul Pocket', family: 'neosoul', hint: 'A loose pocket: early kick pickups, a late, fat snare.', bpm: 84, tempo: [74, 92], kit: 'era-neo', recorded: 'swirly',
    lanes: { kick: 'X... ...x ..x. ...x | X... .... ..x. ....', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'neo-lean', name: 'The Lean', family: 'neosoul', hint: 'Unquantized: sixteenth hats with ghosts between, kick rushing, snare dragging.', bpm: 88, tempo: [80, 96], kit: 'era-neo', recorded: 'swirly',
    lanes: { kick: 'X... ..x. ...x .... | X.x. .... ..x. ..x.', snare: '.... X... .... X...', chat: 'xgxg xgxg xgxg xgxg' } }),
  G({ id: 'neo-ride', name: 'Ride Pocket', family: 'neosoul', hint: 'Cross-stick backbeat under a talking ride.', bpm: 80, tempo: [72, 90], kit: 'era-neo', recorded: 'swirly',
    lanes: { kick: 'X... .... x... ..x.', rim: '.... X... .... X...', ride: 'x.x. x.xx x.x. x.x.' } }),

  // Funk
  G({ id: 'funk-16', name: 'Sixteenth Funk', family: 'funk', hint: 'Sixteenth hats, ghost snares and a syncopated kick.', bpm: 104, tempo: [96, 114], kit: 'era-studio', recorded: 'gogodze',
    lanes: { kick: 'X... ..x. ..X. .x.. | X.x. .... ..x. ..x.', snare: '.... X..g .g.. X... | .g.. X... .g.g X...', chat: 'xxxx xxxx xxxx xxox' } }),
  G({ id: 'funk-linear', name: 'Linear Funk', family: 'funk', hint: 'No two limbs at once: kick, snare and hat interlock in a single line.', bpm: 100, tempo: [92, 108], kit: 'era-studio', recorded: 'drskit',
    lanes: { kick: 'X... ..x. .X.. ..x.', snare: '..g. X... g... X..g', chat: '.x.x .x.x ..xx .x..' } }),
  G({ id: 'funk-street', name: 'Street Parade Funk', family: 'funk', hint: 'Marching-band snare chatter over a bass-drum push, swung eighths.', bpm: 100, tempo: [90, 110], kit: 'era-studio', recorded: 'swirly',
    lanes: { kick: 'X... ..x. X... ..x.', snare: '..g. X.g. g.g. X.gg | g.g. X..g .gg. Xg.g', chat: 'x... x... x... x...' } }),

  // Soul & Motown
  G({ id: 'soul-motor', name: 'Motor City Four', family: 'soul', hint: 'Snare on all four beats, tambourine on two and four, a bouncing kick.', bpm: 120, tempo: [110, 132], kit: 'era-studio', recorded: 'gogodze',
    lanes: { kick: 'X.x. .... X.x. ....', snare: 'X... X... X... X...', perc: '.... x... .... x...', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'soul-southern', name: 'Southern Soul', family: 'soul', hint: 'Deep and patient: kick on one and the and of three, a heavy backbeat.', bpm: 96, tempo: [86, 104], kit: 'era-studio', recorded: 'gogodze',
    lanes: { kick: 'X... .... ..x. .... | X... ..x. ..x. ....', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'soul-ballad', name: 'Triplet Ballad', family: 'soul', hint: 'A slow 12/8 feel: triplet hats over a simple kick and backbeat.', bpm: 66, tempo: [56, 74], kit: 'era-studio', recorded: 'swirly',
    lanes: { kick: 'X... .... ..x. ....', snare: '.... X... .... X...', chat: 'T... T... T... T...' } }),

  // Rock
  G({ id: 'rock-straight', name: 'Straight Eights', family: 'rock', hint: 'Eighth hats, kick on one and three with a push, backbeat.', bpm: 124, tempo: [100, 150], kit: 'era-studio', recorded: 'drskit',
    lanes: { kick: 'X... ..x. X... .... | X... ..x. X.x. ....', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'rock-ride', name: 'Ride Drive', family: 'rock', hint: 'Riding the ride, driving kick — the chorus.', bpm: 144, tempo: [128, 170], kit: 'era-studio', recorded: 'unruly',
    lanes: { kick: 'X... .... X.x. ....', snare: '.... X... .... X...', ride: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'rock-halftime', name: 'Half-Time Stomp', family: 'rock', hint: 'Fast tempo, half-time weight: the snare on three.', bpm: 140, tempo: [120, 160], kit: 'era-studio', recorded: 'big-rusty', backbeat: 'three',
    lanes: { kick: 'X... ..x. .... .... | X.x. .... .... ..x.', snare: '.... .... X... ....', chat: 'x.x. x.x. x.x. x.x.' } }),

  // Metal
  G({ id: 'metal-double', name: 'Double Kick', family: 'metal', hint: 'Sixteenth double kick under a ride and a backbeat.', bpm: 180, tempo: [150, 210], kit: 'era-studio', recorded: 'drskit',
    lanes: { kick: 'xxxx xxxx xxxx xxxx', snare: '.... X... .... X...', ride: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'metal-gallop', name: 'Gallop', family: 'metal', hint: 'Eighth-and-two-sixteenths gallop on the kicks.', bpm: 168, tempo: [140, 190], kit: 'era-studio', recorded: 'drskit',
    lanes: { kick: 'X.xx X.xx X.xx X.xx', snare: '.... X... .... X...', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'metal-blast', name: 'Blast', family: 'metal', hint: 'Kick and snare alternating sixteenths, ride on the eighths.', bpm: 200, tempo: [180, 230], kit: 'era-studio', recorded: 'drskit',
    lanes: { kick: 'x.x. x.x. x.x. x.x.', snare: '.x.x .x.x .x.x .x.x', ride: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'metal-breakdown', name: 'Breakdown', family: 'metal', hint: 'Half-time, syncopated kicks locked to the riff, a crash on one.', bpm: 140, tempo: [110, 160], kit: 'era-studio', recorded: 'big-rusty', backbeat: 'three',
    lanes: { kick: 'X..x x..x ...x x...', snare: '.... .... X... ....', crash: 'X... .... .... ....', chat: '..x. ..x. ..x. ..x.' } }),

  // Reggae & dub
  G({ id: 'reggae-onedrop', name: 'One Drop', family: 'reggae', hint: 'Nothing on one: kick and cross-stick together on three, swung hats.', bpm: 74, tempo: [64, 82], kit: 'era-studio', recorded: 'gogodze', backbeat: 'three',
    lanes: { kick: '.... .... X... ....', rim: '.... .... X... ....', chat: 'x.xx x.xx x.xx x.xx' } }),
  G({ id: 'reggae-rockers', name: 'Rockers', family: 'reggae', hint: 'Kick on one and three, rimshot on three, open hats on the offbeats.', bpm: 76, tempo: [68, 84], kit: 'era-studio', recorded: 'gogodze', backbeat: 'three',
    lanes: { kick: 'X... .... X... ....', snare2: '.... .... X... ....', chat: 'x... x... x... x...', ohat: '..x. ..x. ..x. ..x.' } }),
  G({ id: 'reggae-steppers', name: 'Steppers', family: 'reggae', hint: 'Four on the floor, cross-stick on three, running sixteenth hats.', bpm: 78, tempo: [70, 86], kit: 'era-studio', recorded: 'gogodze', backbeat: 'three',
    lanes: { kick: 'X... X... X... X...', rim: '.... .... X... ....', chat: 'xxxx xxxx xxxx xxxx' } }),

  // Latin
  G({ id: 'latin-songo', name: 'Songo-Style', family: 'latin', hint: 'Clave on the cross-stick (3-2), cowbell on the beat, ghosted snare and a low-tom answer.', bpm: 108, tempo: [96, 120], kit: 'era-studio', recorded: 'naked',
    lanes: { kick: '...x .... ...x ..x.', rim: 'x... ..x. .... x... | .... x... x... ....', perc: 'x... x... x... x...', snare: '...g ..g. .g.. ...g', tomLow: '.... ...x .... ..x.' } }),
  G({ id: 'latin-bossa', name: 'Bossa', family: 'latin', hint: 'A two-feel kick, the cross-stick pattern over two bars, soft eighth hats.', bpm: 132, tempo: [120, 144], kit: 'era-studio', recorded: 'swirly',
    lanes: { kick: 'X..x X..x X..x X..x', rim: 'x..x ..x. ..x. .x.. | ..x. .x.. x..x ....', chat: 'x.x. x.x. x.x. x.x.' } }),
  G({ id: 'latin-samba', name: 'Samba Groove', family: 'latin', hint: 'Surdo-like kick, running shaker, syncopated rim.', bpm: 100, tempo: [92, 108], kit: 'era-studio', recorded: 'naked',
    lanes: { kick: 'X..x X..x X..x X..x', perc: 'xggx xggx xggx xggx', rim: 'x.x. ..x. .x.. x.x.' } }),

  // House & techno
  G({ id: 'house-jack', name: 'Jackin’ House', family: 'house', hint: 'Four on the floor, clap on two and four, offbeat open hats, swung closed hats.', bpm: 124, tempo: [120, 128], kit: 'era-tr9',
    lanes: { kick: 'X... X... X... X...', clap: '.... X... .... X...', ohat: '..x. ..x. ..x. ..x.', chat: 'xx.x xx.x xx.x xx.x', perc: '...x .... ...x ..x.' } }),
  G({ id: 'house-deep', name: 'Deep House', family: 'house', hint: 'Soft clap, rim answers, shaker and open hats — warm and swung.', bpm: 120, tempo: [116, 124], kit: 'era-tr9',
    lanes: { kick: 'X... X... X... X...', clap: '.... X... .... X...', rim: '.... ...x .... ..x.', ohat: '..x. ..x. ..x. ..x.', perc: 'xgxg xgxg xgxg xgxg' } }),
  G({ id: 'techno-drive', name: 'Driving Techno', family: 'house', hint: 'Relentless kick and hats, clap on the backbeat, a percussion answer.', bpm: 132, tempo: [126, 140], kit: 'era-tr9',
    lanes: { kick: 'X... X... X... X...', clap: '.... x... .... x...', chat: 'xx.x xx.x xx.x xx.x', ohat: '..x. ..x. ..x. ..x.', perc: '..x. .... ..x. x...' } }),
];

export const grooveById = (id: string) => GROOVES.find((g) => g.id === id);

// ── Drummers ──────────────────────────────────────────────────────────────────

type DrummerSpec = Omit<Drummer, 'feel' | 'touch' | 'hats' | 'fills' | 'vary'> & {
  feel?: Partial<Drummer['feel']>; touch?: Partial<Drummer['touch']>; hats?: Partial<Drummer['hats']>;
  fills?: Partial<Drummer['fills']>; vary?: Partial<Drummer['vary']>;
};

const BASE: Pick<Drummer, 'feel' | 'touch' | 'hats' | 'fills' | 'vary'> = {
  feel: { swing: 50, swingGrid: 16, pushMs: 0, jitterMs: 4 },
  touch: { level: 0.95, range: 0.6, velJitter: 6, hatAccent: 'quarters', ghosts: 0, ghostVel: [26, 42] },
  hats: { openness: 0.1, pedal: 0, rolls: 0 },
  fills: { every: 8, pickup: 0.3, vocab: ['snare-16ths', 'tom-run'], beats: 2, crash: true, density: 0.8 },
  vary: { kick: 0.25, hats: 0.25, drop: 0.2 },
};

const D = (s: DrummerSpec): Drummer => ({
  ...s,
  feel: { ...BASE.feel, ...s.feel },
  touch: { ...BASE.touch, ...s.touch },
  hats: { ...BASE.hats, ...s.hats },
  fills: { ...BASE.fills, ...s.fills },
  vary: { ...BASE.vary, ...s.vary },
});

export const DRUMMERS: Drummer[] = [
  // Breakbeat
  D({ id: 'rollo', name: 'Rollo', family: 'breakbeat', blurb: 'Crate funk: loose, behind the beat, ghost notes everywhere, fills that tumble.',
    grooves: ['break-funk', 'break-shuffle', 'break-bigbeat'],
    feel: { swing: 56, pushMs: 6, roleMs: { snare: 8, chat: -3 }, jitterMs: 7 }, touch: { range: 0.8, ghosts: 0.7, ghostVel: [22, 40], hatAccent: 'eighths' },
    hats: { openness: 0.35 }, fills: { every: 4, pickup: 0.4, vocab: ['snare-tom', 'linear', 'flams'], beats: 1 }, vary: { kick: 0.4, hats: 0.4, drop: 0.35 } }),
  D({ id: 'vance', name: 'Vance', family: 'breakbeat', blurb: 'Big-beat bruiser: loud, tight, flams and tom runs every eight with a crash on the one.',
    grooves: ['break-bigbeat', 'break-funk'],
    feel: { swing: 52, pushMs: -2, jitterMs: 3 }, touch: { level: 1.08, range: 0.5, ghosts: 0.2 },
    hats: { openness: 0.25 }, fills: { every: 8, vocab: ['flams', 'tom-run', 'snare-16ths'], beats: 2, density: 1 }, vary: { kick: 0.2 } }),
  D({ id: 'mina', name: 'Mina', family: 'breakbeat', blurb: 'The chopper: plays like a resampled break — stops, edits, choppy endings.',
    grooves: ['break-funk', 'break-shuffle'],
    feel: { swing: 54, jitterMs: 2 }, touch: { range: 0.7, ghosts: 0.45 },
    fills: { every: 4, pickup: 0.2, vocab: ['break-chop', 'stop', 'break-chop'], beats: 2, crash: false }, vary: { kick: 0.5, hats: 0.3, drop: 0.4 } }),

  // Jungle & drum and bass
  D({ id: 'kade', name: 'Kade', family: 'dnb', blurb: 'Roller: tight hands, steady ghosts, a 32nd snare build into every eighth bar.',
    grooves: ['dnb-rolling', 'dnb-twostep', 'dnb-jumpup'],
    feel: { swing: 52, roleMs: { chat: -2, snare: 2 }, jitterMs: 2.5 }, touch: { ghosts: 0.5, ghostVel: [24, 38], hatAccent: 'offbeats' },
    fills: { every: 8, pickup: 0.35, vocab: ['roll-32', 'snare-16ths'], beats: 2 }, vary: { kick: 0.3, hats: 0.35, drop: 0.15 } }),
  D({ id: 'juno', name: 'Juno', family: 'dnb', blurb: 'Jungle chopper: loose, edits the break every four, ride bell and ragga energy.',
    grooves: ['jungle-chop', 'dnb-rolling', 'dnb-jumpup'],
    feel: { swing: 54, pushMs: -3, jitterMs: 5 }, touch: { range: 0.85, ghosts: 0.6, hatAccent: 'eighths' },
    hats: { openness: 0.25 }, fills: { every: 4, pickup: 0.2, vocab: ['break-chop', 'roll-32', 'stop'], beats: 1, crash: true }, vary: { kick: 0.55, hats: 0.4, drop: 0.35 } }),
  D({ id: 'sol', name: 'Sol', family: 'dnb', blurb: 'Liquid: light touch, ride and shaker, a soft fill every sixteen bars.',
    grooves: ['dnb-liquid', 'dnb-twostep', 'dnb-halftime'],
    feel: { swing: 53, pushMs: 2, jitterMs: 4 }, touch: { level: 0.82, range: 0.45, ghosts: 0.35, ghostVel: [20, 32], hatAccent: 'even' },
    hats: { pedal: 0.6 }, fills: { every: 16, pickup: 0.25, vocab: ['snare-tom', 'triplet-snare'], beats: 1, density: 0.6 }, vary: { kick: 0.2, hats: 0.25 } }),
  D({ id: 'rex', name: 'Rex', family: 'dnb', blurb: 'Neuro machine: dead tight, no ghosts, hard 32nd rolls and stops.',
    grooves: ['dnb-neuro', 'dnb-halftime', 'dnb-twostep'],
    feel: { jitterMs: 0.8 }, touch: { level: 1.05, range: 0.35, velJitter: 2 },
    fills: { every: 8, pickup: 0.15, vocab: ['roll-32', 'stop'], beats: 1, density: 1 }, vary: { kick: 0.25, hats: 0.1, drop: 0 } }),

  // Hip hop
  D({ id: 'ozzie', name: 'Ozzie', family: 'hiphop', blurb: 'Electro programmer, 1983: straight, machine-tight, synth-tom runs every eight.',
    grooves: ['hh-electro', 'hh-bounce'],
    feel: { jitterMs: 0 }, touch: { range: 0.3, velJitter: 0, hatAccent: 'even' },
    fills: { every: 8, pickup: 0.2, vocab: ['tom-run', 'snare-16ths'], beats: 1, crash: false, density: 1 }, vary: { kick: 0.3, hats: 0.25, drop: 0 } }),
  D({ id: 'dusty', name: 'Dusty', family: 'hiphop', blurb: 'Golden-era beatmaker: heavy swing, snare a touch late, the beat drops out before the turn.',
    grooves: ['hh-boombap', 'hh-dusty90s', 'break-shuffle'],
    feel: { swing: 62, roleMs: { snare: 9 }, jitterMs: 1.5 }, touch: { range: 0.55, velJitter: 4, ghosts: 0.15, hatAccent: 'offbeats' },
    hats: { openness: 0.2 }, fills: { every: 8, pickup: 0.15, vocab: ['stop', 'break-chop'], beats: 1, crash: false }, vary: { kick: 0.35, hats: 0.2, drop: 0.1 } }),
  D({ id: 'lou', name: 'Lou', family: 'hiphop', blurb: 'Mid-’90s head-nod: lazy kick, dragging snare, sixteenth hats that lean.',
    grooves: ['hh-dusty90s', 'hh-boombap', 'hh-shiny'],
    feel: { swing: 58, pushMs: 4, roleMs: { snare: 14, kick: -3 }, jitterMs: 3 }, touch: { range: 0.6, hatAccent: 'eighths', ghosts: 0.1 },
    fills: { every: 8, pickup: 0.2, vocab: ['stop'], beats: 1, crash: false }, vary: { kick: 0.4, hats: 0.3 } }),
  D({ id: 'tre', name: 'Tre', family: 'hiphop', blurb: '2000s bounce: tight claps, busy kick changes, snare rolls into the hook.',
    grooves: ['hh-bounce', 'hh-shiny', 'hh-electro'],
    feel: { swing: 54, jitterMs: 1 }, touch: { level: 1.02, range: 0.4, velJitter: 3 },
    fills: { every: 8, pickup: 0.3, vocab: ['snare-16ths', 'roll-32'], beats: 1, crash: true }, vary: { kick: 0.5, hats: 0.15, drop: 0.05 } }),
  D({ id: 'nova', name: 'Nova', family: 'hiphop', blurb: 'Trap programmer: hat rolls in 32nds and triplets, 808 drops, clap pickups.',
    grooves: ['hh-trap', 'hh-drill'],
    feel: { jitterMs: 0 }, touch: { range: 0.4, velJitter: 3, hatAccent: 'eighths' },
    hats: { rolls: 0.55 }, fills: { every: 4, pickup: 0.3, vocab: ['hat-roll', 'stop'], beats: 2, crash: false, density: 1 }, vary: { kick: 0.4, hats: 0.5, drop: 0.05 } }),
  D({ id: 'kilo', name: 'Kilo', family: 'hiphop', blurb: 'Drill: skipping triplet hats, late extra snares, sliding 808s.',
    grooves: ['hh-drill', 'hh-trap'],
    feel: { jitterMs: 0.5, roleMs: { snare: 3 } }, touch: { range: 0.45, velJitter: 4, hatAccent: 'eighths' },
    hats: { rolls: 0.4 }, fills: { every: 8, pickup: 0.35, vocab: ['hat-roll', 'triplet-snare'], beats: 1, crash: false }, vary: { kick: 0.45, hats: 0.5 } }),

  // R&B
  D({ id: 'dante', name: 'Dante', family: 'rnb', blurb: 'New jack swing: hard swung sixteenths, big claps, snare flams into the chorus.',
    grooves: ['rnb-newjack', 'hh-shiny'],
    feel: { swing: 64, jitterMs: 1.5 }, touch: { level: 1.02, range: 0.55, hatAccent: 'offbeats' },
    fills: { every: 8, pickup: 0.3, vocab: ['flams', 'snare-16ths'], beats: 1 }, vary: { kick: 0.35, hats: 0.2 } }),
  D({ id: 'imani', name: 'Imani', family: 'rnb', blurb: '2000s R&B: crisp, tight, hat stutters and rim ticks, short pickups.',
    grooves: ['rnb-2000s', 'rnb-slowjam'],
    feel: { swing: 55, jitterMs: 1 }, touch: { range: 0.5, velJitter: 3, hatAccent: 'eighths' },
    hats: { rolls: 0.15 }, fills: { every: 8, pickup: 0.45, vocab: ['roll-32', 'stop'], beats: 1, crash: false }, vary: { kick: 0.35, hats: 0.4 } }),
  D({ id: 'reggie', name: 'Reggie', family: 'rnb', blurb: 'Slow-jam player: wide dynamics, laid back, a tom sweep every eight bars.',
    grooves: ['rnb-slowjam', 'soul-ballad'],
    feel: { swing: 57, pushMs: 6, roleMs: { snare: 6 }, jitterMs: 4 }, touch: { range: 0.75, ghosts: 0.3, hatAccent: 'eighths' },
    hats: { openness: 0.2 }, fills: { every: 8, pickup: 0.25, vocab: ['tom-run', 'triplet-toms'], beats: 2 }, vary: { kick: 0.25 } }),

  // Neo-soul
  D({ id: 'ayo', name: 'Ayo', family: 'neosoul', blurb: 'The lean: kick rushes, snare drags, the hats float — unquantized and alive.',
    grooves: ['neo-lean', 'neo-pocket', 'neo-ride'],
    feel: { swing: 60, pushMs: 4, roleMs: { snare: 26, kick: -12, chat: 6, ride: 4 }, jitterMs: 7, driftMs: 10 },
    touch: { level: 0.88, range: 0.7, velJitter: 9, hatAccent: 'offbeats', ghosts: 0.55, ghostVel: [18, 34] },
    hats: { openness: 0.25 }, fills: { every: 8, pickup: 0.4, vocab: ['snare-tom', 'flams', 'triplet-toms'], beats: 1, density: 0.55 }, vary: { kick: 0.5, hats: 0.45, drop: 0.4 } }),
  D({ id: 'ezra', name: 'Ezra', family: 'neosoul', blurb: 'Warm pocket: lazy but steady, cross-stick and ride, a pedal hat on the backbeat.',
    grooves: ['neo-ride', 'neo-pocket', 'soul-southern'],
    feel: { swing: 58, pushMs: 8, roleMs: { snare: 12, rim: 10 }, jitterMs: 5, driftMs: 5 },
    touch: { level: 0.85, range: 0.6, ghosts: 0.35, hatAccent: 'eighths' },
    hats: { pedal: 0.8 }, fills: { every: 16, pickup: 0.35, vocab: ['snare-tom', 'triplet-snare'], beats: 1, density: 0.6 }, vary: { kick: 0.35, hats: 0.3 } }),

  // Funk
  D({ id: 'pell', name: 'Pell', family: 'funk', blurb: 'Ghost-note talker: busy left hand, accents on the hat, fills every four.',
    grooves: ['funk-16', 'funk-linear', 'break-funk'],
    feel: { swing: 52, pushMs: -2, roleMs: { snare: 3 }, jitterMs: 3 }, touch: { range: 0.85, ghosts: 0.75, ghostVel: [20, 38], hatAccent: 'quarters' },
    hats: { openness: 0.3 }, fills: { every: 4, pickup: 0.3, vocab: ['linear', 'snare-tom', 'flams'], beats: 1 }, vary: { kick: 0.45, hats: 0.4, drop: 0.25 } }),
  D({ id: 'marlow', name: 'Marlow', family: 'funk', blurb: 'Street-parade swing: snare chatter, a bass-drum push, press-roll endings.',
    grooves: ['funk-street', 'funk-16', 'soul-southern'],
    feel: { swing: 60, swingGrid: 8, pushMs: 3, jitterMs: 6 }, touch: { range: 0.75, ghosts: 0.5, hatAccent: 'quarters' },
    fills: { every: 4, pickup: 0.4, vocab: ['roll-32', 'snare-16ths', 'triplet-snare'], beats: 1 }, vary: { kick: 0.4, hats: 0.2, drop: 0.3 } }),

  // Soul & Motown
  D({ id: 'benny', name: 'Benny', family: 'soul', blurb: 'Hit-factory session man: four on the snare, tambourine, tidy two-beat fills.',
    grooves: ['soul-motor', 'soul-southern'],
    feel: { pushMs: -2, jitterMs: 3 }, touch: { range: 0.45, ghosts: 0.1, hatAccent: 'eighths' },
    fills: { every: 8, pickup: 0.25, vocab: ['snare-16ths', 'snare-tom'], beats: 1 }, vary: { kick: 0.2, hats: 0.15 } }),
  D({ id: 'earl', name: 'Earl', family: 'soul', blurb: 'Southern soul: way back in the pocket, heavy backbeat, few notes, big tom fills.',
    grooves: ['soul-southern', 'soul-ballad', 'soul-motor'],
    feel: { swing: 53, pushMs: 9, roleMs: { snare: 6 }, jitterMs: 5 }, touch: { range: 0.75, ghosts: 0.2 },
    fills: { every: 8, pickup: 0.2, vocab: ['tom-run', 'triplet-toms'], beats: 2, density: 0.7 }, vary: { kick: 0.2, drop: 0.25 } }),

  // Rock
  D({ id: 'hank', name: 'Hank', family: 'rock', blurb: 'Classic rock: a hair ahead, big crashes, tom runs every eight.',
    grooves: ['rock-straight', 'rock-ride', 'rock-halftime'],
    feel: { pushMs: -3, jitterMs: 4 }, touch: { level: 1.02, range: 0.55, hatAccent: 'quarters' },
    hats: { openness: 0.15 }, fills: { every: 8, pickup: 0.3, vocab: ['tom-run', 'snare-tom', 'triplet-toms'], beats: 2 }, vary: { kick: 0.25 } }),
  D({ id: 'jett', name: 'Jett', family: 'rock', blurb: 'Driving and punky: pushes hard, snare rolls every four, crash on everything.',
    grooves: ['rock-straight', 'rock-ride'],
    feel: { pushMs: -6, jitterMs: 5 }, touch: { level: 1.08, range: 0.35, hatAccent: 'even' },
    fills: { every: 4, pickup: 0.2, vocab: ['snare-16ths', 'flams'], beats: 1, density: 1 }, vary: { kick: 0.2, hats: 0.15 } }),

  // Metal
  D({ id: 'vex', name: 'Vex', family: 'metal', blurb: 'Precision metal: dead-even double kick, gallop fills, a crash every eight.',
    grooves: ['metal-double', 'metal-gallop', 'metal-blast'],
    feel: { jitterMs: 1 }, touch: { level: 1.05, range: 0.25, velJitter: 3, hatAccent: 'even' },
    fills: { every: 8, pickup: 0.2, vocab: ['gallop', 'tom-run', 'linear'], beats: 2, density: 1 }, vary: { kick: 0, hats: 0.35, drop: 0.05 } }),
  D({ id: 'thorn', name: 'Thorn', family: 'metal', blurb: 'Groove metal: half-time breakdowns, stops, triplet tom crashes.',
    grooves: ['metal-breakdown', 'metal-gallop', 'rock-halftime'],
    feel: { pushMs: 2, jitterMs: 2.5 }, touch: { level: 1.08, range: 0.45 },
    fills: { every: 4, pickup: 0.2, vocab: ['stop', 'triplet-toms', 'gallop'], beats: 1 }, vary: { kick: 0.2, drop: 0 } }),

  // Reggae & dub
  D({ id: 'kemar', name: 'Kemar', family: 'reggae', blurb: 'One-drop keeper: swung hats, the drop on three, snare-and-tom triplet rolls.',
    grooves: ['reggae-onedrop', 'reggae-rockers', 'reggae-steppers'],
    feel: { swing: 63, pushMs: 6, roleMs: { rim: 5 }, jitterMs: 4 }, touch: { range: 0.6, hatAccent: 'quarters' },
    hats: { openness: 0.15 }, fills: { every: 8, pickup: 0.3, vocab: ['triplet-snare', 'triplet-toms'], beats: 1, crash: true, density: 0.8 }, vary: { kick: 0.1, hats: 0.3 } }),
  D({ id: 'tobi', name: 'Tobi', family: 'reggae', blurb: 'Dub steppers: hypnotic, almost no fills, stops that leave space for the echo.',
    grooves: ['reggae-steppers', 'reggae-onedrop', 'reggae-rockers'],
    feel: { swing: 58, pushMs: 3, jitterMs: 2.5 }, touch: { level: 0.9, range: 0.4, hatAccent: 'eighths' },
    fills: { every: 16, pickup: 0.15, vocab: ['stop', 'triplet-snare'], beats: 1, crash: false }, vary: { kick: 0.05, hats: 0.2, drop: 0.3 } }),

  // Latin
  D({ id: 'luz', name: 'Luz', family: 'latin', blurb: 'Timbale hands: tight on the clave, rim and tom fills, cowbell drive.',
    grooves: ['latin-songo', 'latin-samba', 'latin-bossa'],
    feel: { pushMs: -2, jitterMs: 2.5 }, touch: { range: 0.65, ghosts: 0.3, hatAccent: 'quarters' },
    fills: { every: 8, pickup: 0.3, vocab: ['timbale', 'triplet-toms'], beats: 1 }, vary: { kick: 0.15, hats: 0.2 } }),
  D({ id: 'ramiro', name: 'Ramiro', family: 'latin', blurb: 'Brushes-and-bossa feel: soft, behind, few fills, all touch.',
    grooves: ['latin-bossa', 'latin-samba'],
    feel: { swing: 53, pushMs: 5, jitterMs: 5 }, touch: { level: 0.8, range: 0.5, hatAccent: 'even' },
    fills: { every: 16, pickup: 0.3, vocab: ['snare-tom', 'triplet-snare'], beats: 1, crash: false, density: 0.5 }, vary: { kick: 0.1, hats: 0.2 } }),

  // House & techno
  D({ id: 'mira', name: 'Mira', family: 'house', blurb: 'Jackin’ programmer: swung hats, clap rolls into every sixteenth bar.',
    grooves: ['house-jack', 'house-deep', 'techno-drive'],
    feel: { swing: 56, jitterMs: 0.5 }, touch: { range: 0.4, velJitter: 3, hatAccent: 'offbeats' },
    hats: { openness: 0.1 }, fills: { every: 16, pickup: 0.2, vocab: ['snare-16ths', 'roll-32'], beats: 2, crash: true }, vary: { kick: 0, hats: 0.3, drop: 0.05 } }),
  D({ id: 'jules', name: 'Jules', family: 'house', blurb: 'Deep and steady: soft swing, open hats, drops out before the turn.',
    grooves: ['house-deep', 'house-jack'],
    feel: { swing: 58, jitterMs: 1.5 }, touch: { level: 0.88, range: 0.35, hatAccent: 'offbeats' },
    fills: { every: 16, pickup: 0.1, vocab: ['stop'], beats: 2, crash: true }, vary: { kick: 0, hats: 0.35, drop: 0.1 } }),
  D({ id: 'axel', name: 'Axel', family: 'house', blurb: 'Driving techno: machine-tight, relentless, a snare build every eight.',
    grooves: ['techno-drive', 'house-jack'],
    feel: { jitterMs: 0 }, touch: { level: 1.02, range: 0.3, velJitter: 2, hatAccent: 'even' },
    fills: { every: 8, pickup: 0.1, vocab: ['roll-32', 'snare-16ths'], beats: 2, crash: true, density: 1 }, vary: { kick: 0, hats: 0.35, drop: 0 } }),
];

export const drummerById = (id: string) => DRUMMERS.find((d) => d.id === id);

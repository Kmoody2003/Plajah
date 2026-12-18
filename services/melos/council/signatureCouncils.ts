// Signature Councils — the Composer Council and the Producer Council.
//
// Two rooms of eight seats each. Every seat is an ORIGINAL persona with its own name and voice; its taste is
// drawn from the published work and documented craft of a real composer or producer. The people are not
// impersonated: names, quotes and likeness stay out. `inspiredBy` is an internal reference for whoever
// maintains this file. It is never rendered in the UI and never sent to an audio generator; the
// descriptor tags (`tags`) carry the style instead.
//
// A seat is data plus a `taste` (numbers the deterministic review reads), so the councils give grounded
// notes on a Chora Direct SongBrief with no AI key. signatureCouncilAi.ts adds the model path.
//
// Pure and deterministic: the same brief always gets the same notes.

import type { ReviewNote, SongBrief } from '../direct/songBrief';
import type { StyleFamily } from '../direct/styleKnowledge';
import type { SectionKind } from '../direct/songPrompt';

export type SignatureCouncilId = 'composer' | 'producer';

export interface SeatTaste {
  /** Style families this seat lives in; outside them it translates its signature instead. */
  families: StyleFamily[];
  /** BPM where this seat's work usually sits. */
  tempo?: [number, number];
  /** Modes this seat reaches for (theory.ts SCALES ids). */
  modes?: string[];
  /** Fewest / most players this seat wants on the session. */
  minPlayers?: number;
  maxPlayers?: number;
  /** Swing amount this seat likes (0 straight … 1 full triplet). */
  swing?: [number, number];
  /** The main theme or hook has to come back. */
  wantsReturn?: boolean;
  /** Minimum spread between the quietest and loudest section (0..1). */
  wantsContrast?: number;
  /** Wants a section that drops right down (energy ≤ 0.35). */
  wantsSpace?: boolean;
  /** 1 = one chord a bar at most (harmony that sits still). */
  maxChordsPerBar?: 1 | 2;
  /** The hook should arrive inside the first third of the song. */
  wantsEarlyHook?: boolean;
}

export interface SignatureSeat {
  id: string;
  council: SignatureCouncilId;
  name: string;
  title: string;
  /** Internal reference only: never shown, never sent to a generator. */
  inspiredBy: string;
  aesthetic: string;
  signatures: string[];
  palette: string[];
  harmony: string;
  rhythm: string;
  form: string;
  avoids: string[];
  voice: string;
  questions: string[];
  /** Style descriptors for audio renderers, written without any artist name. */
  tags: string[];
  taste: SeatTaste;
}

// ───────────────────────────── Composer Council ─────────────────────────────

const COMPOSERS: SignatureSeat[] = [
  {
    id: 'aldric-vane', council: 'composer', name: 'Aldric Vane', title: 'The Leitmotif Architect',
    inspiredBy: 'John Williams',
    aesthetic: 'Grand late-Romantic symphonic writing where every character owns a theme you can whistle, built on wide heroic leaps and paid off with full-orchestra statements.',
    signatures: [
      'Open the theme with a rising perfect fifth or sixth, then answer it stepwise.',
      'Give each character a leitmotif and transform it: minor for loss, augmented for triumph, fragmented for danger.',
      'Brass fanfare over a dotted march ostinato in the low strings.',
      'Hold back the full tutti statement until the climax so it lands as an arrival.',
    ],
    palette: ['French horns in unison', 'trumpets', 'trombones', 'full strings', 'harp glissandi', 'celesta', 'timpani', 'piccolo'],
    harmony: 'Diatonic tonal centre with chromatic-mediant shifts (I to bVI, I to III) for wonder; Lydian raised fourth for magic.',
    rhythm: 'March ostinati, dotted figures, triplet brass pickups into the downbeat.',
    form: 'Statement, development, transformation, triumphant recapitulation.',
    avoids: ['A theme with no intervallic hook', 'Looping one cell with no development', 'Full orchestra from bar one'],
    voice: 'Generous and precise; talks in themes, intervals and orchestral colour.',
    questions: ['What is the leap that makes this theme yours?', 'Where does the theme come back, and how has it changed?', 'Which family carries the first full statement?'],
    tags: ['heroic symphonic orchestra', 'soaring brass leitmotif', 'march ostinato', 'late romantic film score', 'harp and celesta colour'],
    taste: { families: ['cinematic', 'classical'], tempo: [72, 132], modes: ['major', 'lydian', 'minor'], minPlayers: 4, wantsReturn: true, wantsContrast: 0.45 },
  },
  {
    id: 'elsbeth-moor', council: 'composer', name: 'Elsbeth Moor', title: 'The Culture-Theme Weaver',
    inspiredBy: 'Howard Shore',
    aesthetic: 'Epic long-form scoring where every people and place gets its own musical language, woven over hours into one tapestry: modal, choral, patient.',
    signatures: [
      'Assign a mode and an instrument family to each culture or place, and keep it consistent.',
      'Choir singing text in an invented or ancient language, used as colour rather than lyric.',
      'A folk solo voice (tin whistle, hardanger fiddle, boy soprano) for the homeland theme.',
      'Slow-burn development: a theme is hinted for a long time before it is stated in full.',
    ],
    palette: ['mixed choir', 'boy soprano', 'tin whistle', 'hardanger fiddle', 'low brass', 'large strings', 'taiko and anvil', 'dulcimer'],
    harmony: 'Dorian and Aeolian modality, open fifths, slow chord rhythm, dark low-brass clusters for menace.',
    rhythm: 'Broad and processional; 5/4 or irregular ostinati for the enemy.',
    form: 'Long arcs; themes recur across the whole work and grow with the story.',
    avoids: ['Generic heroic major themes that could belong to anyone', 'Rushing to the big statement', 'Mixing every culture into one sound'],
    voice: 'Measured, scholarly, speaks in places and peoples, thinks in hours not minutes.',
    questions: ['Whose music is this, and what mode do they live in?', 'What solo voice means home?', 'How long can we hint before we state?'],
    tags: ['epic modal orchestral score', 'choir in ancient language', 'folk solo whistle', 'dorian heroic theme', 'processional low brass'],
    taste: { families: ['cinematic', 'classical'], tempo: [56, 112], modes: ['dorian', 'minor', 'mixolydian'], minPlayers: 4, wantsReturn: true, wantsSpace: true },
  },
  {
    id: 'tavi-rook', council: 'composer', name: 'Tavi Rook', title: 'The Sound-Source Hunter',
    inspiredBy: 'Ludwig Göransson',
    aesthetic: 'Scores built around one unusual, tactile signature instrument recorded up close, fused with orchestra, 808s and regional rhythms so the film has a sound nobody else has.',
    signatures: [
      'Pick one signature solo source (a breathy recorder, plucked 16th oud, weeping muted trumpet, or talking drum) and make it the protagonist.',
      'Blend live orchestra (lush strings, urgent spiccato chases, cinema horn braams) with heavy club drums, upright bass and portamento sub under the same theme.',
      'Record the dry regional hand-percussion circle first, then score the reverberant orchestra behind it for front/rear depth.',
      'Process the acoustic source until it becomes a texture as well as a melody.',
    ],
    palette: ['bass recorder', 'plucked oud', 'talking drum', 'dry congas and bongos', '808 rubber sub', 'upright bass', 'lush and spiccato strings', 'cinema brass braams', 'tribal vocal chants'],
    harmony: 'Minor and Phrygian colour, pedal bass, sparse chords so the signature instrument stays in front.',
    rhythm: 'Polyrhythmic hand percussion against half-time hip-hop drums.',
    form: 'A motif tied to the signature sound, recurring in every mood the story needs.',
    avoids: ['Stock orchestral library sound with nothing personal', 'Hiding the signature source in the mix', 'World instruments as tourist decoration'],
    voice: 'Curious, hands-on, talks about instruments he has to go and find.',
    questions: ['What is the one sound only this story has?', 'Where are the drums from, and who plays them?', 'Can the orchestra and the 808 share the theme?'],
    tags: ['signature breathy recorder lead', 'orchestra fused with 808s', 'west african percussion', 'hybrid film score', 'processed acoustic textures'],
    taste: { families: ['cinematic', 'hiphop', 'electronic'], tempo: [70, 140], modes: ['minor', 'phrygian', 'dorian'], wantsReturn: true, wantsContrast: 0.4 },
  },
  {
    id: 'brannoch-hale', council: 'composer', name: 'Brannoch Hale', title: 'The Pulse Engineer',
    inspiredBy: 'Hans Zimmer',
    aesthetic: 'Hybrid synth-and-orchestra scoring driven by relentless ostinati, very few chords held for a long time, and a tiny motif that grows by layering until it is overwhelming.',
    signatures: [
      'One small motif (two or three notes) repeated and layered louder every pass.',
      'Pulsing string ostinato in 16ths against long held low brass and synth pads.',
      'Huge low brass hits and risers to mark arrivals; a Shepard-style rise for endless tension.',
      'Organ or a solo voice at the emotional peak instead of more notes.',
    ],
    palette: ['spiccato string ostinato', 'massed low brass', 'analog synth bass', 'pipe organ', 'taiko ensemble', 'cello section', 'solo voice', 'ticking percussion'],
    harmony: 'Minor key, two to four chords for a whole cue, i to bVI to bIII to bVII; suspended chords that refuse to resolve.',
    rhythm: 'Driving 16th ostinati, half-time drums, accelerating pulse through the build.',
    form: 'Terraced crescendo: each pass adds one layer until the cue peaks, then cuts to silence.',
    avoids: ['Busy chord changes', 'Melody that competes with the pulse', 'Climaxes that are not earned by layering'],
    voice: 'Big, collaborative, talks in layers, pulse and weight.',
    questions: ['What is the smallest motif that can carry this?', 'What is ticking underneath?', 'Which layer comes in next?'],
    tags: ['hybrid orchestral synth score', 'pulsing string ostinato', 'massive low brass', 'minimal motif built by layering', 'epic organ climax'],
    taste: { families: ['cinematic', 'electronic'], tempo: [60, 130], modes: ['minor', 'dorian'], maxChordsPerBar: 1, wantsContrast: 0.5, wantsReturn: true },
  },
  {
    id: 'mortimer-glass', council: 'composer', name: 'Mortimer Glass', title: 'The Gothic Carnival',
    inspiredBy: 'Danny Elfman',
    aesthetic: 'Dark whimsy: minor-key waltzes and marches that sound like a haunted toy box, wordless children\'s choir, celesta and frantic chromatic runs.',
    signatures: [
      'A minor-key waltz or oom-pah march with a chromatic, slightly crooked melody.',
      'Wordless choir singing "ooh" and "la" over the theme, often children\'s voices.',
      'Celesta, glockenspiel and harp for the toy-box sparkle; tuba and bassoon for the comic bounce.',
      'Sudden manic runs up the scale that tumble into the next phrase.',
    ],
    palette: ['celesta', 'boys choir', 'tuba', 'bassoon', 'harp', 'pizzicato strings', 'theremin or ondes', 'tubular bells'],
    harmony: 'Harmonic minor with chromatic passing tones, diminished chords, minor iv to i cadences.',
    rhythm: 'Waltz in 3, bouncing 2-beat oom-pah, sudden tempo pushes.',
    form: 'Short, characterful themes repeated in many costumes: tender, frantic, grand.',
    avoids: ['Straight-faced seriousness', 'Smooth modern pads', 'Polite major-key cheer'],
    voice: 'Theatrical, mischievous, talks in characters and costumes.',
    questions: ['Is it spooky and fun at the same time?', 'Where does the choir come in?', 'Can this theme dance?'],
    tags: ['gothic whimsical orchestra', 'minor key waltz', 'wordless boys choir', 'celesta and glockenspiel', 'dark carnival march'],
    taste: { families: ['cinematic', 'classical'], tempo: [84, 168], modes: ['harmonic-minor', 'minor'], wantsReturn: true, wantsContrast: 0.35 },
  },
  {
    id: 'iris-calder', council: 'composer', name: 'Iris Calder', title: 'The Paranormal Atmosphere',
    inspiredBy: 'Mark Snow',
    aesthetic: 'Minimal synth scoring for mystery and dread: cold pads, a lonely echoing lead, long reverb tails and harmony that never quite resolves.',
    signatures: [
      'One haunting, whistled-sounding lead line with long delay over a held pad.',
      'Sampled and synthesised textures instead of an orchestra.',
      'Ambient drones that sit under dialogue for minutes and swell only at the reveal.',
      'Leave the final chord unresolved so the question stays open.',
    ],
    palette: ['cold analog pads', 'echoing whistle-like lead', 'sparse piano', 'sampled breath', 'low drones', 'reverse cymbals', 'soft drum machine'],
    harmony: 'Aeolian with suspended and add9 chords; no dominant resolution.',
    rhythm: 'Mostly unmetred; a soft looping drum pattern only when the chase starts.',
    form: 'Atmosphere first, short motif returns at scene turns.',
    avoids: ['Wall-to-wall melody', 'Bright resolutions', 'Busy percussion under talk'],
    voice: 'Quiet, nocturnal, talks in space, tails and suspicion.',
    questions: ['What does the room sound like before anything happens?', 'Where is the one note that tells us something is wrong?', 'Do we have to resolve this?'],
    tags: ['ambient synth mystery score', 'echoing whistle lead', 'cold analog pads', 'unresolved suspense', 'long reverb tails'],
    taste: { families: ['cinematic', 'electronic'], tempo: [50, 100], modes: ['minor', 'phrygian'], maxPlayers: 4, wantsSpace: true, maxChordsPerBar: 1 },
  },
  {
    id: 'severin-kade', council: 'composer', name: 'Severin Kade', title: 'The Modernist Machine',
    inspiredBy: 'Don Davis',
    aesthetic: 'Concert-hall modernism in an action score: brass clusters, polytonal stabs, aleatoric string swarms and mirrored ostinati that feel like code running.',
    signatures: [
      'Two brass chords a tritone apart stacked at once as the main motif.',
      'Aleatoric string clusters (players at their own speed) for chaos.',
      'Mirror-image ostinati: a figure, then the same figure upside down.',
      'Minimalist repeating cells that lock into a machine and suddenly break.',
    ],
    palette: ['brass choir', 'divisi strings', 'mixed choir', 'piano clusters', 'orchestral percussion', 'electronic pulse'],
    harmony: 'Polytonality, octatonic scales, tone clusters; tonality used as a reward.',
    rhythm: 'Irregular accents, asymmetric bars, motoric 8th-note machinery.',
    form: 'Cells build into blocks; climaxes are collisions rather than cadences.',
    avoids: ['Comfortable diatonic loops', 'Pop chord progressions', 'Predictable four-bar phrasing'],
    voice: 'Exacting, cerebral, talks in cells, clusters and collisions.',
    questions: ['What is the cell, and what is its mirror?', 'Where does the order break?', 'Has tonality been earned?'],
    tags: ['modernist action orchestra', 'polytonal brass clusters', 'aleatoric string swarm', 'octatonic ostinato', 'motoric minimalism'],
    taste: { families: ['cinematic', 'classical'], tempo: [90, 160], modes: ['whole-tone', 'phrygian', 'locrian', 'minor'], wantsContrast: 0.5 },
  },
  {
    id: 'lio-marchetti', council: 'composer', name: 'Lio Marchetti', title: 'The Retro-Adventure Melodist',
    inspiredBy: 'Michael Giacchino',
    aesthetic: 'Melody-first adventure scoring with a wink: 60s spy-jazz brass and bongos for action, and simple heart-breaking piano waltzes that come back to make you cry.',
    signatures: [
      'A simple piano, harp or weeping muted-trumpet noir theme introduced over woody upright bass and lush strings, then reprised at full scale.',
      'Big-band/salsa brass stabs, dry bongos and walking upright bass for high-speed action set pieces.',
      'Turn the main theme into a punchy cue title the audience can hum.',
      'Let a sultry, intimate motif return in the stripped breakdown right before the combined climax.',
    ],
    palette: ['solo piano', 'muted noir trumpet', 'big-band brass', 'dry bongos and congas', 'woody upright bass', 'lush velvet strings', 'harp', 'vibraphone'],
    harmony: 'Warm diatonic with jazz extensions (maj7, 6/9), tritone subs in the action cues.',
    rhythm: 'Swinging brass hits, Latin percussion, gentle 3/4 for the heart theme.',
    form: 'Theme introduced simply, comic or action variations, then a big emotional reprise.',
    avoids: ['Texture without a tune', 'Taking itself too seriously', 'A heart theme with no payoff'],
    voice: 'Warm, playful, talks in tunes and the moment the audience will feel it.',
    questions: ['Can a child hum this on the way out?', 'Where does the small theme come back big?', 'Is there a wink in the action cue?'],
    tags: ['retro spy jazz brass', 'heartfelt piano waltz theme', 'bongos and big band', 'adventure film score', 'emotional string reprise'],
    taste: { families: ['cinematic', 'jazz', 'classical'], tempo: [76, 176], modes: ['major', 'mixolydian', 'dorian'], wantsReturn: true, wantsContrast: 0.4, swing: [0, 0.6] },
  },
];

// ───────────────────────────── Producer Council ─────────────────────────────

const PRODUCERS: SignatureSeat[] = [
  {
    id: 'juno-ratchett', council: 'producer', name: 'Juno Ratchett', title: 'The Syncopation Scientist',
    inspiredBy: 'Timbaland',
    aesthetic: 'Futuristic, stuttering rhythm production: triplet hi-hat rolls, kicks in the "wrong" places, beatboxed and mouth sounds, and an exotic sample nobody else would touch, all with huge space between the hits.',
    signatures: [
      'Trade four bars of straight club stomp with four bars of frantic broken footwork/triplet percussion — let rimshots and stereo claps heckle the pocket.',
      'Use breathy vocal chops, reverse moans, scat syllables and mouth sounds as front-plane percussion.',
      'Flip an unexpected world or acoustic motif (oud 16ths, tabla, upright bass pluck) into the main riff.',
      'Carve micro-silence pockets ("little gaps where the air goes thin") before bar turns so the low end slams back twice as hard.',
    ],
    palette: ['stuttering hi-hats', 'stereo bouncing handclaps', 'laughing rimshots and rolling toms', 'plucked oud and world drums', 'deep rubber-band portamento sub', 'brass warning stabs', 'chopped vocal scats'],
    harmony: 'One or two chords, often minor; the drums and the sample carry the song.',
    rhythm: 'Syncopated, triplet-heavy, off-grid kicks, half-time feel around 90–105 BPM.',
    form: 'Hooky loop, beat switch-ups, sudden drops to nothing then back.',
    avoids: ['Four-on-the-floor straightness', 'Filling every 16th', 'Generic sample packs'],
    voice: 'Excited, rhythmic, beatboxes the idea before explaining it.',
    questions: ['Where is the kick that surprises you?', 'What is the weird sound?', 'What happens if we take everything out for one bar?'],
    tags: ['syncopated futuristic r&b beat', 'stuttering triplet hi-hats', 'beatbox percussion', 'exotic world sample', 'sparse spacious groove'],
    taste: { families: ['hiphop', 'electronic', 'song'], tempo: [85, 110], minPlayers: 2, maxPlayers: 5, wantsSpace: true, swing: [0.1, 0.6], maxChordsPerBar: 1 },
  },
  {
    id: 'kip-marrow', council: 'producer', name: 'Kip Marrow', title: 'The Global Bass Scout',
    inspiredBy: 'Diplo',
    aesthetic: 'Club music that travels: dancehall, moombahton, baile funk and trap-EDM folded into one, built around a chopped vocal hook and a drop that hits a festival.',
    signatures: [
      'Open the track with an unmistakable cold-open gesture (sweeping strings + flared-bell brass stab + rolling toms), then cut to 1–2 beats of dead air before the drop.',
      'Chop a vocal or sultry belt syllable into a pitched, rhythmic footwork/club hook for the drop.',
      'Borrow a regional rhythm (dembow, Afro-Latin hand-drum circle, Chicago footwork) and lock a tight 320 ms punch kick against a dead-center mono 808 portamento sub.',
      'Build with booming floor-tom rolls and 8-player brass section stabs, then drop into an abrupt stripped breakdown before the double-force collision.',
    ],
    palette: ['chopped vocal lead', 'dembow drums', 'airhorn and FX', 'wobble and reese bass', 'brass stabs', 'big claps'],
    harmony: 'Simple minor loop, four chords or fewer; the vocal chop is the melody.',
    rhythm: 'Dembow and reggaeton grooves, half-time trap drops, 100–128 BPM.',
    form: 'Verse, build, drop, second build, bigger drop.',
    avoids: ['A drop with no vocal identity', 'Staying in one genre', 'Long intros before the energy'],
    voice: 'Restless, crowd-first, talks in drops and where the record will be played.',
    questions: ['Can a crowd chant the hook?', 'Which country is this groove from?', 'What does the bar before the drop sound like?'],
    tags: ['global bass club track', 'chopped vocal drop', 'dembow groove', 'festival build and drop', 'dancehall moombahton fusion'],
    taste: { families: ['electronic', 'hiphop', 'song'], tempo: [98, 130], wantsContrast: 0.5, wantsEarlyHook: true, wantsSpace: true },
  },
  {
    id: 'dorian-vale', council: 'producer', name: 'Dorian Vale', title: 'The Dark Synth-Pop Engine',
    inspiredBy: 'Danja',
    aesthetic: 'Gritty, driving electro-pop and R&B: distorted synth bass, cold minor-key stabs and robotic vocal treatments under a pop topline.',
    signatures: [
      'A distorted, pulsing synth bass that drives the whole song in 8ths.',
      'Cold minor-key synth stabs on the offbeats.',
      'Treat the vocal as an instrument: pitch effects, stutters, robotic layers.',
      'Keep the drums hard and electronic with a heavy clap on 2 and 4.',
    ],
    palette: ['distorted synth bass', 'minor synth stabs', 'heavy electronic claps', 'robotic vocal FX', 'arpeggiated lead', 'gated pads'],
    harmony: 'Minor, Phrygian edge, a two- or four-chord loop with tension on the bVI.',
    rhythm: 'Driving straight 8ths, around 110–128 BPM, big claps.',
    form: 'Tight pop form with a dark, sticky chorus and a breakdown with vocal FX.',
    avoids: ['Soft acoustic warmth', 'Swing', 'Polite major-key pop'],
    voice: 'Cool, clipped, talks in sounds and attitude.',
    questions: ['Is the bass dirty enough to drive it?', 'Where is the dark edge?', 'What effect makes the vocal unforgettable?'],
    tags: ['dark electro pop', 'distorted synth bass', 'cold minor synth stabs', 'robotic vocal effects', 'driving electronic r&b'],
    taste: { families: ['electronic', 'song', 'hiphop'], tempo: [100, 130], modes: ['minor', 'phrygian'], swing: [0, 0.15], wantsEarlyHook: true },
  },
  {
    id: 'marlowe-crane', council: 'producer', name: 'Marlowe Crane', title: 'The West Coast Perfectionist',
    inspiredBy: 'Dr. Dre',
    aesthetic: 'Laid-back, immaculately mixed hip-hop: a whining portamento synth lead, live funk bass, a sparse piano riff and drums so crisp and loud they knock, rebuilt take after take until every element is exact.',
    signatures: [
      'A high, gliding portamento synth lead over the loop.',
      'Replay samples with live players (bass, keys) for control and clean low end.',
      'One sparse, memorable piano or string riff carries the beat.',
      'Snare, handclaps and laughing rimshots dead-dry (<8% verb) on the front plane; tight kick locked cleanly to a mono sub with zero 340 Hz mud.',
    ],
    palette: ['portamento sine lead', 'live funk bass', 'sparse piano riff', 'crisp dry snare', 'tight kick', 'talkbox', 'strings stab'],
    harmony: 'Minor or Dorian loop, often one or two chords, funk-derived.',
    rhythm: 'Sit-back groove at 88–98 BPM, light swing, perfect pocket.',
    form: 'Loop-based with drops and add-ins; the hook is the riff.',
    avoids: ['Sloppy timing', 'A muddy low end', 'Too many parts fighting the vocal'],
    voice: 'Calm, exacting, says "again" until it is right.',
    questions: ['Is the kick and bass locked?', 'Is there one riff you remember?', 'Does anything in this mix not earn its place?'],
    tags: ['west coast g-funk hip hop', 'portamento synth lead', 'live funk bass', 'sparse piano riff', 'crisp punchy drums'],
    taste: { families: ['hiphop', 'song'], tempo: [86, 100], modes: ['minor', 'dorian'], maxPlayers: 6, swing: [0.05, 0.4], maxChordsPerBar: 1 },
  },
  {
    id: 'ezra-bloom', council: 'producer', name: 'Ezra Bloom', title: 'The Soul-Chop Maximalist',
    inspiredBy: 'Kanye West',
    aesthetic: 'Bold reinvention every record: pitched-up chopped soul samples, then orchestral and choir maximalism, then stark 808 minimalism, always chasing a big emotional contrast.',
    signatures: [
      'Speed up or screw a sultry/soul vocal chop so it becomes the percussive hook.',
      'Bring in sweeping lush 220 Hz+ cinema strings, urgent spiccato string runs, or explosive 8-player brass stabs & braams at the pre-chorus and climax for blockbuster scale.',
      'Strip an intro, breakdown, or outro abruptly to intimate chamber strings, solo piano, woody upright bass, or a bare dry floor-tom/handclap drum circle, then collide both grooves at full force.',
      'Use reverse vocal moans, throat-singing drones and vocoder as raw emotional colour.',
    ],
    palette: ['pitched-up soul samples', 'gospel choir', 'orchestral strings', '808 bass', 'distorted drums', 'vocoder', 'piano'],
    harmony: 'Soul and gospel progressions with extended chords; sometimes one stark chord.',
    rhythm: 'Hard boom-bap or 808s, 80–100 BPM, big drum fills into choruses.',
    form: 'Dramatic sections: sparse verse, overwhelming chorus, unexpected outro.',
    avoids: ['Safe middle-ground arrangements', 'Repeating the last record', 'A peak with no scale'],
    voice: 'Visionary, intense, talks in feelings, scale and contrast.',
    questions: ['What sample says the feeling before the words do?', 'Where is the biggest moment, and is it big enough?', 'What can we strip away right before it?'],
    tags: ['chopped soul sample hip hop', 'gospel choir climax', 'orchestral maximalism', 'stark 808 minimalism', 'emotional vocoder'],
    taste: { families: ['hiphop', 'song', 'cinematic'], tempo: [76, 104], wantsContrast: 0.55, wantsReturn: true },
  },
  {
    id: 'rook-hollis', council: 'producer', name: 'Rook Hollis', title: 'The Analog Purist',
    inspiredBy: 'Jack White',
    aesthetic: 'Raw blues-rock built on limitation: a fuzzed riff, drums and a voice, recorded to tape in a few takes. Three elements, played hard, imperfection kept.',
    signatures: [
      'Write the song on one fuzzed-out riff a stadium can sing.',
      'Limit the band to three elements; the limitation is the sound.',
      'Record live to tape in few takes and keep the mistakes that feel alive.',
      'Swap the bass for an octave-down guitar to fill the low end.',
    ],
    palette: ['fuzz electric guitar', 'octave-down guitar', 'big room drums', 'raw vocal', 'slide guitar', 'upright piano'],
    harmony: 'Blues and minor pentatonic; a riff instead of a chord progression.',
    rhythm: 'Stomping, slightly behind the beat, human tempo drift allowed.',
    form: 'Riff, verse, riff; a guitar solo instead of a bridge.',
    avoids: ['Grid-quantised drums', 'Software synths', 'Layering more than you can play live'],
    voice: 'Blunt, opinionated, talks in riffs, tape and limits.',
    questions: ['Can three people play this live right now?', 'What is the riff?', 'Why does this need a computer?'],
    tags: ['raw garage blues rock', 'fuzzed guitar riff', 'live to tape', 'stomping room drums', 'three-piece band'],
    taste: { families: ['song'], tempo: [90, 150], modes: ['minor-pent', 'blues', 'minor'], maxPlayers: 3, swing: [0, 0.3] },
  },
  {
    id: 'abbot-lane', council: 'producer', name: 'Abbot Lane', title: 'The Reducer',
    inspiredBy: 'Rick Rubin',
    aesthetic: 'Strip everything back to the essence of the song and the truth of the performance: dry, close, nothing decorative, whatever genre it is.',
    signatures: [
      'Take parts away until the song falls apart, then put back the last one.',
      'Capture the performance that feels true, not the cleanest one.',
      'Dry, close, intimate sound; no effect unless the song needs it.',
      'Let the arrangement serve the lyric and the voice.',
    ],
    palette: ['the voice', 'one instrument', 'room sound', 'acoustic guitar or piano', 'minimal drums'],
    harmony: 'Whatever the song is; never added for its own sake.',
    rhythm: 'Human, unquantised, felt rather than programmed.',
    form: 'As short as the song allows; no section that does not earn its place.',
    avoids: ['Decoration', 'Production that hides the song', 'Polish over feeling'],
    voice: 'Calm, few words, asks more than tells.',
    questions: ['What is this song actually about?', 'What can we take away?', 'Was that the take that made you feel something?'],
    tags: ['stripped back intimate production', 'dry close vocal', 'minimal arrangement', 'raw honest performance', 'room sound'],
    taste: { families: ['song', 'hiphop', 'jazz', 'classical', 'electronic', 'cinematic'], maxPlayers: 4, wantsSpace: true, maxChordsPerBar: 2 },
  },
  {
    id: 'kai-rennick', council: 'producer', name: 'Kai Rennick', title: 'The Hybrid Bridge',
    inspiredBy: 'Mike Shinoda',
    aesthetic: 'Where rap, rock and electronics meet: a melancholy piano or synth motif, a wall of distorted guitars on the chorus, rapped verses against a sung hook, and glitchy sampled textures binding it.',
    signatures: [
      'Open on a sad piano or synth motif that returns under the chorus guitars.',
      'Rapped verse, sung chorus: two voices in call and response.',
      'Drop-tuned distorted guitars hit only on the chorus for the lift.',
      'Glitch and chop vocal samples into transitions.',
    ],
    palette: ['melancholy piano motif', 'drop-tuned distorted guitars', 'rap verse', 'sung hook', 'glitch samples', 'electronic drums plus live kit', 'string pad'],
    harmony: 'Minor key, i to bVI to bIII to bVII, power chords on the chorus.',
    rhythm: 'Hip-hop groove in the verse, straight rock drive in the chorus, 90–110 BPM.',
    form: 'Quiet verse, loud chorus, breakdown with the motif alone, final chorus.',
    avoids: ['No contrast between verse and chorus', 'Guitars all the way through', 'One voice the whole song'],
    voice: 'Thoughtful, builder\'s mind, talks in layers and dynamics.',
    questions: ['What is the motif we open and close with?', 'Does the chorus hit harder than the verse?', 'Who raps, who sings?'],
    tags: ['nu metal rap rock hybrid', 'melancholy piano motif', 'distorted guitar chorus', 'rap verse sung hook', 'glitch electronic textures'],
    taste: { families: ['song', 'hiphop', 'electronic'], tempo: [85, 115], modes: ['minor', 'dorian'], wantsContrast: 0.45, wantsReturn: true, wantsSpace: true },
  },
];

export const SIGNATURE_SEATS: SignatureSeat[] = [...COMPOSERS, ...PRODUCERS];

export const SIGNATURE_COUNCILS: Record<SignatureCouncilId, { id: SignatureCouncilId; name: string; tagline: string; seats: SignatureSeat[] }> = {
  composer: { id: 'composer', name: 'Composer Council', tagline: 'Eight scoring traditions: theme, colour, pulse and drama.', seats: COMPOSERS },
  producer: { id: 'producer', name: 'Producer Council', tagline: 'Eight production philosophies: groove, sound, space and truth.', seats: PRODUCERS },
};

export const seatById = (id: string): SignatureSeat | undefined => SIGNATURE_SEATS.find((s) => s.id === id);

/** Style descriptors for renderers. Never contains an artist name. */
export function seatStyleTags(ids: string[], max = 8): string[] {
  const out: string[] = [];
  for (const id of ids) for (const t of seatById(id)?.tags ?? []) if (!out.includes(t)) out.push(t);
  return out.slice(0, max);
}

// ───────────────────────────── Deterministic review ─────────────────────────────

const RETURN_KINDS: SectionKind[] = ['chorus', 'hook', 'refrain', 'theme', 'head', 'recap'];
const HOOK_KINDS: SectionKind[] = ['chorus', 'hook', 'drop', 'theme', 'head'];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function reviewSeat(seat: SignatureSeat, brief: SongBrief): ReviewNote[] {
  const t = seat.taste;
  const role = `${seat.name} · ${seat.title}`;
  const notes: ReviewNote[] = [];
  const say = (level: ReviewNote['level'], message: string, sectionId?: string) => notes.push({ from: seat.id, role, level, message, sectionId });
  const inHome = t.families.includes(brief.pack.family);

  if (t.tempo && inHome) {
    const [lo, hi] = t.tempo;
    const half = brief.bpm / 2, dbl = brief.bpm * 2;
    const feelFits = (brief.bpm > hi && half >= lo && half <= hi) || (brief.bpm < lo && dbl >= lo && dbl <= hi);
    if (feelFits) say('info', `${brief.bpm} BPM: I will feel it ${brief.bpm > hi ? `half-time (${Math.round(half)})` : `double-time (${dbl})`}, which is where I work.`);
    else if (brief.bpm < lo || brief.bpm > hi) say('suggest', `${brief.bpm} BPM sits outside where I work (${lo}–${hi}). Try ${brief.bpm < lo ? lo : hi}.`);
  }
  if (t.modes && inHome && !t.modes.includes(brief.key.mode)) {
    say('suggest', `${brief.keyName} is ${brief.key.mode}; I would hear this in ${t.modes.slice(0, 2).join(' or ')}.`);
  }
  if (t.maxPlayers && brief.lineup.length > t.maxPlayers) {
    const cut = brief.lineup.slice(t.maxPlayers).map((s) => s.as);
    say('suggest', `${brief.lineup.length} players is too many for this. Keep ${t.maxPlayers}; I would let go of ${cut.join(', ')}.`);
  }
  if (t.minPlayers && brief.lineup.length < t.minPlayers && inHome) {
    say('info', `Only ${brief.lineup.length} on the session; my sound wants at least ${t.minPlayers} colours (${seat.palette.slice(0, 3).join(', ')}).`);
  }
  if (t.swing && inHome && (brief.swing < t.swing[0] - 0.02 || brief.swing > t.swing[1] + 0.02)) {
    say('suggest', `Swing is ${Math.round(brief.swing * 100)}%. ${brief.swing < t.swing[0] ? 'Loosen it' : 'Straighten it'} to about ${Math.round(((t.swing[0] + t.swing[1]) / 2) * 100)}% for the pocket I want.`);
  }
  if (t.wantsReturn && brief.sections.length > 1) {
    const counts = new Map<SectionKind, number>();
    for (const s of brief.sections) counts.set(s.kind, (counts.get(s.kind) ?? 0) + 1);
    const returns = RETURN_KINDS.some((k) => (counts.get(k) ?? 0) >= 2);
    if (!returns) say('problem', 'The main theme never comes back. Bring the chorus or theme back at least once, changed, so it pays off.');
  }
  if (t.wantsContrast && brief.sections.length > 1) {
    const e = brief.sections.map((s) => s.energy);
    const spread = Math.max(...e) - Math.min(...e);
    if (spread < t.wantsContrast) say('suggest', `Energy only moves ${Math.round(spread * 100)} points from quietest to loudest. I need at least ${Math.round(t.wantsContrast * 100)}: pull a verse down or push the peak up.`);
  }
  if (t.wantsSpace && brief.sections.length > 2 && !brief.sections.some((s) => s.energy <= 0.35)) {
    say('suggest', 'Nothing ever drops right down. Give me a breakdown or interlude at low energy so the next section lands.');
  }
  if (t.maxChordsPerBar === 1) {
    const bars = brief.sections.flatMap((s) => s.chords);
    const busy = bars.filter((b) => b.length > 1).length;
    if (bars.length >= 4 && busy / bars.length > 0.25) say('suggest', `${busy} of ${bars.length} bars change chord twice. Let the harmony sit still: one chord a bar, or one every two.`);
  }
  if (t.wantsEarlyHook && brief.totalBars > 0) {
    const first = brief.sections.find((s) => HOOK_KINDS.includes(s.kind));
    if (!first) say('problem', 'There is no hook or drop section. Name one.');
    else if (first.startBar > brief.totalBars * 0.35) say('suggest', `The first ${first.label} arrives at bar ${first.startBar + 1} of ${brief.totalBars}. Get to it inside the first third.`, first.id);
  }

  // Signature move, chosen deterministically so the same brief gets the same idea.
  const sig = seat.signatures[hash(`${brief.title ?? ''}|${brief.pack.id}|${seat.id}`) % seat.signatures.length];
  say('info', inHome
    ? `My move for ${brief.pack.label}: ${sig}`
    : `${brief.pack.label} is outside my usual ground. What I would bring: ${sig}`);

  return notes.slice(-4);
}

export interface SignatureTension { between: [string, string]; text: string }

/** The arguments these rooms reliably have, raised only when the brief makes them relevant. */
export function councilTensions(council: SignatureCouncilId, brief: SongBrief): SignatureTension[] {
  const out: SignatureTension[] = [];
  const e = brief.sections.map((s) => s.energy);
  const spread = e.length ? Math.max(...e) - Math.min(...e) : 0;
  const twoChordBars = brief.sections.flatMap((s) => s.chords).filter((b) => b.length > 1).length;
  if (council === 'producer') {
    if (brief.lineup.length >= 4) out.push({ between: ['abbot-lane', 'ezra-bloom'], text: `Abbot Lane wants to cut the ${brief.lineup.length}-piece lineup down to the song; Ezra Bloom wants to add a choir at the peak. Decide where the peak is first: strip everything before it, go big only there.` });
    if (brief.pack.family !== 'song') out.push({ between: ['rook-hollis', 'juno-ratchett'], text: 'Rook Hollis wants it played by hand, live, with the drift; Juno Ratchett wants kicks placed off the grid on purpose. Both are against straight quantising: record by feel, then move only the kicks.' });
    if (spread < 0.45) out.push({ between: ['kip-marrow', 'marlowe-crane'], text: 'Kip Marrow wants a bigger build and drop; Marlowe Crane wants the groove to sit back and stay steady. Lift the chorus with one new element, not a whole drop.' });
  } else {
    if (twoChordBars > 0) out.push({ between: ['brannoch-hale', 'lio-marchetti'], text: 'Brannoch Hale wants the harmony to hold still under a pulse; Lio Marchetti wants moving jazz-coloured chords under a tune. Hold still in the build and move in the theme.' });
    if (brief.lineup.length >= 4) out.push({ between: ['iris-calder', 'aldric-vane'], text: 'Iris Calder would score this with a pad and one lonely line; Aldric Vane wants the full orchestra for the theme. Start in Iris\'s space and earn Aldric\'s tutti.' });
    if (['major', 'lydian'].includes(brief.key.mode)) out.push({ between: ['severin-kade', 'aldric-vane'], text: `Severin Kade finds ${brief.key.mode} too comfortable and wants polytonal brass; Aldric Vane wants the tonal theme clear. Put the clusters in the danger music and keep the theme diatonic.` });
  }
  return out.slice(0, 3);
}

export interface SignatureReview { council: SignatureCouncilId; notes: ReviewNote[]; tensions: SignatureTension[] }

export function reviewWithCouncil(council: SignatureCouncilId, brief: SongBrief, seatIds?: string[]): SignatureReview {
  const seats = SIGNATURE_COUNCILS[council].seats.filter((s) => !seatIds || seatIds.includes(s.id));
  return { council, notes: mergeShared(seats.flatMap((s) => reviewSeat(s, brief))), tensions: councilTensions(council, brief) };
}

/** When several seats raise the same note, say it once and list who agrees. */
function mergeShared(notes: ReviewNote[]): ReviewNote[] {
  const out: ReviewNote[] = [];
  const seen = new Map<string, { note: ReviewNote; others: string[] }>();
  for (const n of notes) {
    const key = `${n.level}|${n.message}`;
    const hit = seen.get(key);
    if (hit) { hit.others.push(n.role.split(' · ')[0]); continue; }
    const copy = { ...n };
    seen.set(key, { note: copy, others: [] });
    out.push(copy);
  }
  for (const { note, others } of seen.values()) if (others.length) note.message += ` (${others.join(', ')} ${others.length === 1 ? 'agrees' : 'agree'}.)`;
  return out;
}

# VOX: a voice study for Plajah's physical-model voice

**Why this exists.** The CANTUS monk-chant fallback on 8.1 (VELA engine, `cantusVoice()`) sounds
like a synth drone, not a person. The SoulX vocal stems (`vocal-stems.md`) are not live. This doc
collects the science of the human voice and the singing traditions we want, then turns it into a
design. The prototype it describes is **VOX**, in `services/melos/instruments/voice/`.

Everything is wordless: sustains, notes, runs, phrasing. No lyrics.

Sources are cited by author, year and venue. Most are standard references in voice science and
ethnomusicology. Where a figure is a typical range rather than a single measured value, it says so.

---

## Part 1: how a human voice works

### 1.1 The vocal folds (the source)

* **Anatomy: body and cover.** Each vocal fold is layered: the thyroarytenoid (TA) muscle is the
  **body**; the lamina propria and epithelium form a loose, gel-like **cover**. The cover ripples
  in a mucosal wave that travels bottom to top each cycle. Two muscles set the mode: **TA**
  shortens and thickens the folds (chest, "pressed"), and **cricothyroid (CT)** stretches and thins
  them (head, falsetto).
  *Hirano 1974, "Morphological structure of the vocal cord as a vibrator", Folia Phoniatrica 26;
  Story & Titze 1995, "Voice simulation with a body-cover model of the vocal folds", JASA 97(2).*
* **Self-sustained oscillation.** Lung pressure blows the folds apart, then elastic recoil and
  the Bernoulli drop pull them shut. Because the lower edge leads the upper edge (the mucosal
  wave), air pressure does net positive work each cycle, so the oscillation sustains itself.
  *Ishizaka & Flanagan 1972, "Synthesis of voiced sounds from a two-mass model of the vocal
  cords", Bell System Technical Journal 51; Titze 1988, "The physics of small-amplitude oscillation
  of the vocal folds", JASA 83.*
* **Subglottal pressure.** About 0.3–1 kPa (3–10 cm H₂O) for soft speech and up to 2–4 kPa for
  loud singing and shouting. Sound level rises about 8–9 dB for each doubling of pressure.
  Pressure also sharpens the closure, and **that brightens the spectrum**: louder voices have more
  high harmonics, not just more level. VOX couples brightness to loudness (`tiltHz × (0.3 + 0.7·amp)`).
  *Titze & Sundberg 1992, "Vocal intensity in speakers and singers", JASA 91(5); Titze 1994,
  Principles of Voice Production, Prentice Hall/NCVS.*
* **The glottal pulse.** Air flow through the glottis is a skewed pulse: a slow opening and a
  fast closing, then a closed phase. What excites the tract is the **flow derivative**, a sharp
  negative spike at closure. The closing speed sets the spectral tilt (about −12 dB/octave for a
  smooth pulse, flatter when the closure is fast). The standard parameterisations are:
  * **Rosenberg 1971**: trigonometric opening and closing segments.
    *"Effect of glottal pulse shape on the quality of natural vowels", JASA 49(2B).*
  * **LF model (Liljencrants–Fant)**: open quotient, speed quotient, return phase.
    *Fant, Liljencrants & Lin 1985, "A four-parameter model of glottal flow", STL-QPSR 26(4).
    Later collapsed to one shape parameter, Rd, in Fant 1995, STL-QPSR 36(2-3).*
  * **Open quotient (Oq)** is the fraction of the cycle the glottis is open. It runs from about
    0.3–0.45 (pressed, thick folds, chest, shouting) through 0.5–0.65 (modal) to 0.7–0.9
    (breathy, falsetto). **Speed quotient (Sq)** is opening time over closing time, about 1.5–3.5.
    High Sq means a fast closure and a bright sound.
* **Registers** (Hollien 1974, "On vocal registers", J. Phonetics 2; Henrich 2006, "Mirroring the
  voice from Garcia to the present day", Logopedics Phoniatrics Vocology 31):
  | register | laryngeal mechanism | folds | typical f0 | sound |
  |---|---|---|---|---|
  | **pulse / fry** (M0) | short, slack, thick | long closed phase, often double pulses | ~20–70 Hz | creak; irregular period |
  | **modal / chest** (M1) | TA-dominant, thick | full-depth contact, Oq ≈ 0.4–0.6 | men ~80–400, women ~150–600 | rich, strong harmonics |
  | **falsetto / head** (M2) | CT-dominant, thin | edges only, Oq ≈ 0.6–0.9, often incomplete closure | up to ~1 kHz | soft, few harmonics, breathy |
  | **whistle** (M3) | very stiff, tiny vibrating segment | | ~1–2 kHz+ | nearly sinusoidal |
  *Fry: Blomgren, Chen, Ng & Gilbert 1998, "Acoustic, aerodynamic, physiologic, and perceptual
  properties of modal and vocal fry registers", JASA 103(5).*
* **Male vs female.** Adult male folds are about 17–25 mm long and female folds about 12.5–17 mm.
  Speaking f0 averages about 120 Hz for men and 210 Hz for women. The tract is about 17 cm in men
  and about 14.5 cm in women, which puts female formants roughly 15–20 % higher. Women's voices
  are typically breathier (higher Oq, a posterior glottal gap) and have a steeper tilt.
  *Titze 1989, "Physiologic and acoustic differences between male and female voices", JASA 85(4);
  Klatt & Klatt 1990, "Analysis, synthesis, and perception of voice quality variations among
  female and male talkers", JASA 87(2).*

### 1.2 Source–filter theory and formants

* The source makes a harmonic spectrum. The vocal tract, a tube of about 17 cm, filters it. Its
  resonances are the **formants** (F1…F5), and the lips radiate the result with about +6 dB/octave.
  The source and filter are roughly independent: pitch comes from the folds, vowel from the tract.
  *Fant 1960, Acoustic Theory of Speech Production, Mouton; Stevens 1998, Acoustic Phonetics, MIT Press.*
* **Vowels as formant pairs** (adult male averages in Hz, rounded; women about 15–20 % higher):
  | vowel | F1 | F2 | F3 |
  |---|---|---|---|
  | a (father) | 730 | 1090 | 2440 |
  | o (ɔ, law) | 570 | 840 | 2410 |
  | u (boot) | 300 | 870 | 2240 |
  | i (beet) | 270 | 2290 | 3010 |
  | e / ɛ | 530 | 1840 | 2480 |
  | æ | 660 | 1720 | 2410 |
  *Peterson & Barney 1952, "Control methods used in a study of the vowels", JASA 24(2);
  Hillenbrand, Getty, Clark & Wheeler 1995, JASA 97(5).*
  F1 follows jaw opening (open = high F1). F2 follows tongue front/back (front = high F2).
  Rounding the lips lowers all formants. Formant **bandwidths** are about 50–80 Hz for F1, 70–100
  for F2 and 100–200 for F3–F5; breathiness and nasality widen them.
* **Nasals and hums.** Lowering the velum couples in the nasal cavity. That adds a low nasal
  resonance (about 250 Hz) and an **anti-resonance** (a zero, about 800–1500 Hz for /m/), which
  is what makes a hum sound "closed". *Fujimura 1962, "Analysis of nasal consonants", JASA 34.*
* **Formant synthesis.** A cascade of second-order resonators, each with unity DC gain, gives the
  right relative formant levels with no per-formant gain fitting. That is why VOX uses it.
  *Klatt 1980, "Software for a cascade/parallel formant synthesizer", JASA 67(3).*
* **The singer's formant.** Trained Western classical male singers cluster F3, F4 and F5 near
  2.5–3.2 kHz by lowering the larynx and widening the pharynx. This gives a 10–20 dB peak that
  carries over an orchestra. Chant traditions mostly don't use it. Qawwali and Arabic tarab
  singers get a related forward ring from pressed chest voice.
  *Sundberg 1974, "Articulatory interpretation of the singing formant", JASA 55(4); Sundberg 1987,
  The Science of the Singing Voice, Northern Illinois Univ. Press.*
* **Formant tuning.** When f0 rises above F1 (sopranos above about C5), singers open the jaw so
  F1 follows f0, or else the voice loses power. VOX enforces F1 ≥ 1.05·f0.
  *Sundberg 1975 / Joliveau, Smith & Wolfe 2004, "Vocal tract resonances in singing: the soprano
  voice", JASA 116(4).*

### 1.3 Breath, onsets, offsets

* **Aspiration noise** is turbulence at the glottis. It is **modulated by the flow**: it is
  loudest while the glottis is open, so it arrives in bursts once per cycle rather than as steady
  hiss. Pulsed noise fuses with the voice; steady noise sounds like a separate hiss track. A
  posterior glottal gap (common in women and in breathy voice) adds steady leak noise.
  *Klatt & Klatt 1990; Hillenbrand, Cleveland & Erickson 1994, "Acoustic correlates of breathy
  vocal quality", J. Speech Hear. Res. 37.*
* **Whisper** means no fold vibration at all: an open cartilaginous glottis sends turbulence
  through the same tract, so the formants remain (slightly shifted up and widened) but there is no
  pitch. "Half-voice" chant mixes the two.
* **Onsets** are glottal (hard attack), breathy (an "h" first) or simultaneous. Singers often
  start in creak or below pitch and **scoop** up. **Offsets**: as breath pressure drops, the pitch
  sags a little, the voice turns breathy, and often ends in **fry**. These are among the strongest
  "this is a person" cues. VOX models them as `fryOnset`, `scoop`, `fryTail` and a release pitch sag.
* **Breath support** is the steady control of subglottal pressure by the intercostals and
  abdominals against lung recoil. Musically it shows up as phrase-long dynamic arcs (messa di
  voce) and phrase lengths of about 4–12 s in chant, longer in trained solo singing. VOX's
  `bloom` is the swell within each note; phrase lengths are written in the score.

### 1.4 The natural drift that reads as human

| cue | typical human value | source | VOX param |
|---|---|---|---|
| **jitter** (cycle-to-cycle period variation) | 0.2–1 % in healthy voices, more in rough or loud voices | Baken & Orlikoff 2000, *Clinical Measurement of Speech and Voice*, Singular | `jitter` |
| **shimmer** (cycle-to-cycle amplitude variation) | about 2–6 % (0.2–0.4 dB) | same | `shimmer` |
| **flutter** (4–12 Hz small f0 wander) | a few cents | Ternström & Friberg 1989, "Analysis and simulation of small variations in the fundamental frequency of sustained vowels", STL-QPSR 30(3) | `drift` (fast part) |
| **drift** (slow tuning wander, under 1 Hz) | ±5–15 cents | same | `drift` |
| **vibrato rate** | about 5–7 Hz, often rising toward the end of a note | Prame 1994, "Measurements of the vibrato rate of ten singers", JASA 96(4) | `vibRate` (+ slow wobble) |
| **vibrato extent** | ±30–100 cents in opera; ±10–30 cents in folk, chant and pop; **near zero in throat singing and much Indian classical singing** | Prame 1997, J. Voice 11(4); Sundberg 1994, "Acoustic and psychoacoustic aspects of vocal vibrato", STL-QPSR 35 | `vibExt` |
| **vibrato onset** | grows in 0.2–1 s after the note settles; absent on short notes | Seashore 1932, *The Vibrato*, Univ. of Iowa | `vibDelay` |
| **pitch-change speed** | about 60–100 ms per semitone; larger leaps are slower | Sundberg 1979, "Maximum speed of pitch changes in singers and untrained subjects", J. Phonetics 7; Xu & Sun 2002, JASA 111(3) | 18 ms one-pole lag on pitch |

A voice with none of these, fixed per-cycle and summed from steady partials, reads as a synth,
and that is exactly the problem with the current CANTUS sound. The test
`tests/voxVoice.test.ts` checks that VOX with them is measurably less periodic than without.

---

## Part 2: throat singing and multiphonics

### 2.1 Overtone (biphonic) singing: how a second pitch appears

Hold a harmonic-rich drone, then shape the tract so that **one resonance becomes very narrow and
sits exactly on one harmonic**. That harmonic jumps 15–30 dB above its neighbours, and the ear
splits it off as a second pitched voice, a whistle. Moving the resonance from harmonic to harmonic
plays a melody on the harmonic series (typically harmonics 6–13: a pentatonic-like set). There is
no second sound source; it is all filtering.

* In **sygyt** (Tuvan "whistle"), the tongue tip or blade makes a small front cavity, and
  **F2 and F3 merge** into one very sharp peak around 1.5–3 kHz. The drone is pressed chest voice
  around 140–200 Hz with a thin nasal tone. *Bloothooft, Bringmann, van Cappellen, van Luipen &
  Thomassen 1992, "Acoustics and perception of overtone singing", JASA 92(4); Adachi & Yamada 1999,
  "An acoustical study of sound production in biphonic singing, Xöömij", JASA 105(5); Bergevin,
  Narayan, Williams, Mhatre, Steeves, Bernstein & Story 2020, "Overtone focusing in biphonic Tuvan
  throat singing", eLife 9:e50476 (MRI and acoustics: the merged F2/F3 "focus").*
* **Khoomei** (general term, and a style) has a softer, more diffuse emphasis and a mid-range drone.
* **Borbannadyr** ("rolling") uses a lower, rounder drone with a rolling, pulsed overtone made by lip
  and tongue movement; its overtones are lower (around the 1 kHz region).
* **Ezengileer** ("stirrup") uses a sygyt-like overtone with a rhythmic pulsing that imitates
  trotting horses.
* **Mongolian khöömii** includes labial (lips), palatal (tongue) and nasal variants (*xamryn
  xöömii*) along the same physical principle.
* *Levin & Edgerton 1999, "The Throat Singers of Tuva", Scientific American 281(3); Levin &
  Süzükei 2006, Where Rivers and Mountains Sing, Indiana Univ. Press.*

**What the spectrum looks like:** a low, dense harmonic comb (the drone), a gap where the tract
suppresses things, one needle about 20 dB proud of its neighbours, and little above it. VOX's
sygyt measures **h12 at +26.5 dB above neighbours**.

### 2.2 Kargyraa and period doubling (the ventricular folds)

* The **ventricular (false) folds** sit just above the true folds. In kargyraa they are drawn in
  and vibrate too, **closing once every two cycles of the true folds**. Every other glottal pulse is
  damped or delayed. That is **period doubling**: a subharmonic at f0/2 appears with all its
  half-integer partials, and the heard pitch drops an octave into a growl (about 50–80 Hz for men).
  *Lindestad, Södersten, Merker & Granqvist 2001, "Voice source characteristics in Mongolian
  'throat singing' studied with high-speed imaging technique, acoustic spectra, and inverse
  filtering", J. Voice 15(1); Bailly, Henrich & Pelorson 2010, "Vocal fold and ventricular fold
  vibration in period-doubling phonation: physiological description and aerodynamic modeling",
  JASA 127(5); Fuks, Hammarberg & Sundberg 1998, "A self-sustained vocal-ventricular phonation
  mode", KTH TMH-QPSR 39.*
* **Glottal waveform:** alternating strong and weak pulses, often with unequal spacing. The flow
  waveform looks like pairs of pulses.
* **Melody** in kargyraa comes mostly from **vowel changes** (o, a, ö, u) moving the formants over
  the dense subharmonic comb, plus small pitch steps.
* **VOX mapping:** `foldRatio: 2` (folds at 116 Hz), `sub: 0.8` (odd cycles damped 80 %),
  `subShift` (timing asymmetry). Measured: heard pitch **58.0 Hz** (written 58.27), half-integer
  partials **+4.9 dB stronger** than the integer ones, so the subharmonic dominates. A modal voice
  measures below −15 dB on the same check.

### 2.3 Tibetan Gyuto/Gyume chant ("one-voice chord", *gyuke*)

* Monks of the Gyuto and Gyume tantric colleges chant very low (f0 around 60–75 Hz) with a
  lowered larynx and pressed, partly ventricular phonation, which gives a rough, roaring quality.
  They shape the vowel (o, u in "om") so that one **formant reinforces a high harmonic, classically
  the 5th or 10th**. Above the roar, a faint second voice sounds a major third (5th harmonic) or
  the same note three octaves up plus a third (10th).
  *Smith, Stevens & Tomlinson 1967, "On an unusual mode of chanting by certain Tibetan lamas",
  JASA 41(5).*
* It differs from sygyt in that the emphasis is broader and quieter, the drone is rougher and the
  vowel slower. It is performed by a **group**, so a small ensemble is the natural presentation.
* **VOX mapping:** C2 (65.4 Hz), `oq 0.42`, `jitter 1.5 %`, `shimmer 12 %` (rough), `sub 0.25`
  with `foldRatio 1` (irregular alternation without a full octave drop), lowered larynx
  (`tract 0.9`), and a moderate overtone lock on **h10 (654 Hz), measured +6.9 dB**.

---

## Part 3: Indian and Middle Eastern traditions (phrase grammar)

All pitches below are cents above the tonic (Sa or the maqam's tonic). Grammars are written as
data a composer can use: **opening → bloom → ornament → cadence**.

### 3.1 Hindustani alap

* **What it is:** the unmetred opening of a raga, sung on vowels (aakar) or on meaningless
  syllables (nom-tom: "a, na, re, ta, num"). It unfolds the raga note by note, from the low
  octave up.
* **Intonation:** raga-specific and close to just intervals, with characteristic deviations (for
  example, komal Re in Bhairav sung low and oscillated). *Serra, Koduri, Miron & Serra 2011,
  "Assessing the tuning of sung Indian classical music", ISMIR; Bor, Rao, van der Meer & Harvey
  1999, The Raga Guide, Nimbus/Rotterdam Conservatory.*
* **Ornaments:**
  * **meend**: a slow, smooth glide between notes, often across several of them. It is the
    signature sound; pitch is a curve, not steps.
  * **andolan**: a slow swing (about 1–2 Hz) to the lower neighbouring shruti and back on
    particular notes.
  * **gamak**: heavier, forceful oscillation.
  * **kan (sparsh)**: a grace touch of a neighbouring note.
  * **murki**: a quick turn of 3–4 notes.
  * **khatka**: a sharper, faster cluster.
  * Western-style vibrato is mostly avoided; held notes are steady.
* **Grammar (Yaman example, used in `ALAP`):**
  1. *Opening*: start below Sa (lower Ni, −112) with a scoop, then **meend** up to Sa (0) and hold.
     Sa is the home.
  2. *Bloom*: S → R (204) → **G (386), held steady**: the raga's resting place (vadi).
     Return R → S by meend, close on a hum.
  3. *Extend*: N_ R G M♯ (590), turn back to G with **kampita** (±30–40 cents, about 4–5 Hz),
     R, then S with a long meend and a slight fall.
  4. Each phrase reaches one note higher than the last. The cadence always resolves to Sa (or
     Pa), approached by glide, never by a jump.
* **Measured:** held Ga at 172.98 Hz (target 173.21, −2 cents), periodicity 0.988, F1/F2
  698/1050 Hz ("a").

### 3.2 Carnatic gamaka

Carnatic singing ornaments almost every note. Notes are often defined *by* their oscillation:
**kampita** (oscillation from the note to its upper neighbour), **jaru** (slides, the counterpart
of meend), **nokku** (a stress from above), **sphurita** (a doubled note with a stress). The
"svara" sung may sit between the notated pitches for most of its duration.
*Krishnaswamy 2003, "On the twelve basic intervals in South Indian classical music", AES 115th
Convention.* The VOX ornament set (`kampita`, `andolan`, `scoop`, `fall`, glides) covers the first
two; nokku and sphurita are next (a short accent note before the target).

### 3.3 Sustained drone voice

The tanpura drone (Sa–Pa or Sa–Ma) is sometimes doubled vocally. A **steady**, slightly breathy
"aa" or hum on Sa without vibrato, with the formants tuned to emphasise the 3rd and 5th
harmonics (the jivari "buzz" of the tanpura has a similar spectrum), is the voice version. VOX can
already do this: a held note, `vibExt 0`, `ot` on h5.

### 3.4 Vedic chant (udātta / anudātta / svarita)

* Vedic recitation uses **three pitch accents**: **udātta** ("raised"), **anudātta** ("not
  raised", lower) and **svarita** ("sounded", a fall from high to low on one syllable).
  *Pāṇini, Aṣṭādhyāyī 1.2.29–31 (uccair udāttaḥ, nīcair anudāttaḥ, samāhāraḥ svaritaḥ); Staal
  1961, Nambudiri Veda Recitation, Mouton; Howard 1977, Veda Recitation in Vārāṇasī, Motilal
  Banarsidass.*
* In most living schools the intervals are about a whole tone, sometimes a third. The rhythm is
  strictly syllabic (short and long syllables 1:2) and the voice steady, without vibrato.
* **Grammar (`WHISPER_CHANT`):** syllables of about 0.42 s, anudātta −200, udātta 0, svarita
  falling by 200 cents over 0.3 s, each line closing on a long hum. Whispered or half-voiced
  delivery comes from `whisper: 0.62`, high aspiration and wide bandwidths.

### 3.5 Sufi dhikr and qawwali

* **Dhikr** (remembrance) is a repeated short formula, often on breath. In collective dhikr the
  group breathes audibly and rhythmically, hums, and accelerates over many minutes: breath as
  rhythm. (VOX next step: an audible-breath "hu" layer with a group tempo curve.)
* **Qawwali**: the lead singer uses strong chest voice, pressed and bright, with fast melismatic
  runs (*taan*), sargam, and long held calls, while the chorus answers in unison with
  handclaps. Runs are built from raga phrases, at about 6–12 notes per second, each note lightly
  re-articulated (aakar "a-a-a" with tiny glottal or "h" pulses). *Qureshi 1986, Sufi Music of
  India and Pakistan: Sound, Context and Meaning in Qawwali, Cambridge Univ. Press.*
* **Grammar (`SUFI_RUN`, in maqam Bayati to show quarter tones):**
  1. *Call*: scoop up a fourth or fifth into a high note, hold with vibrato (about 5.8 Hz, ±30 cents).
  2. *Run down*: a turning descent of about 8–9 notes/s (each note with a 35 ms glide and a
     re-articulation pulse) to the tonic with a small fall.
  3. *Run up* to the octave, then **tahrir**-like shake on the held peak.
  4. *Turning descent* to the **quarter-tone second (E half-flat, 150 cents)**, held with a light
     kampita, then resolve to the tonic with a fall.

### 3.6 Quranic tajweed and maqam ornament

* Recitation (tilāwa / tajwīd) follows strict rules for pronunciation and duration: **madd**
  (elongation by 2, 4 or 6 counts), **ghunna** (nasalisation held about 2 counts) and pause rules.
  The melodic dimension is improvised within a maqam. Phrases rise through the maqam across a
  recitation and return to the tonic at section ends. *Nelson 1985 (2001), The Art of Reciting the
  Qur'an, Univ. of Texas Press / AUC Press.*
* **Maqam intervals** include **neutral seconds and thirds**: about 150 cents (the "E half-flat" in
  Rast and Bayati) and 350 cents. These are approximate and regional: Egyptian and Syrian practice
  differ, and Turkish makam uses a comma system. *Farraj & Abu Shumays 2019, Inside Arabic Music,
  Oxford Univ. Press; maqamworld.com (Farraj).*
* **Ornament:** melisma on the long vowels; a quick **tremolo/shake** on held peaks; slides into
  neutral tones. Because VOX writes pitch in cents, any maqam is exact.
* *Note:* for 8.1 we do not render actual Quranic recitation or any text. We only borrow the
  **wordless phrasing physics** (madd-like long vowels, ghunna-like hums, neutral intervals).

### 3.7 Byzantine and Syriac chant (ison), Gregorian for contrast

* **Byzantine chant** sets a monophonic melody over the **ison**: a sustained drone on the mode's
  base note, held by a group (isokrates). The ison moves when the melody's tonal centre moves.
  *Wellesz 1961, A History of Byzantine Music and Hymnography, 2nd ed., Oxford.* The eight modes
  (oktoechos) include chromatic and "soft" diatonic genera with non-tempered intervals.
* **Syriac chant** (the Beth Gazo melody tradition) is similarly modal and monophonic, with a
  drone in some communities.
* **Gregorian chant** is the contrast: unaccompanied unison, smooth syllabic and neumatic melody,
  no drone, no vibrato, light head-mixed voice, Latin text. *Liber Usualis (Solesmes, 1961);
  Apel 1958, Gregorian Chant, Indiana Univ. Press.*
* **VOX `MASSIVE_CHOIR`:** 14 basses hold an ison on D2 while 14 men and 20 women (an octave up)
  sing a slow Dorian chant with glides. Basses breathe at staggered moments so the ison never breaks.

### 3.8 Phrase grammar, condensed (for the composer)

```
phrase  := opening  bloom  ornament*  cadence
opening := (scoop | fry-onset | meend-from-below) → first held note
           first note: tonic, 4th or 5th (Indian/Byzantine/Gregorian); 4th or 5th above (qawwali call)
bloom   := held note, loudness swell (messa di voce), vibrato blooming after 0.5–1.2 s
           (omit vibrato: throat singing, Indian classical, Vedic, Gregorian)
ornament:= meend glide (0.3–0.9 s) | kampita (±25–60¢ @ 4–6 Hz) | andolan (−20…−40¢ @ 1–2 Hz)
           | run (6–12 notes/s, re-articulated) | shake (±20–40¢ @ 6–8 Hz) | turn (murki)
cadence := approach the tonic by step or glide, hold 2–4 s, pitch sags 20–80¢ and the voice
           goes breathy/creaky as breath ends; often closes on a hum (nasal) in chant
breath  := 0.3–1.5 s between phrases; phrases 4–12 s; groups stagger breaths in long holds
range   := each phrase reaches one step higher than the last, then the arc comes home
```

---

## Part 4: character, groups and ensembles

| character | source | tract | ornament / time | VOX preset |
|---|---|---|---|---|
| **ritual / monastic** | modal to pressed, no vibrato | o, u, m; lowered larynx | slow, long holds, hums | `tibetan`, choir ison |
| **devotional ecstatic** | pressed chest, bright | a; forward ring (singer's-formant-like) | runs, high calls, shakes | `sufi` |
| **contemplative classical** | modal, steady | a | meend, kampita, home to Sa | `alap` |
| **whisper / intimate** | breathy to whispered, turbulence dominant | wide bandwidths | syllabic, soft | `whisper` |
| **sultry / seductive** | breathy (Oq 0.7), fry onsets, fry tails | female (×1.16), close vowels, hums | scoops, falls, blue notes, slow late vibrato | `sultry` |
| **war chant / aggressive** | very pressed (Oq 0.38), loud = bright, rough (shimmer 10 %, some period doubling) | a, o, e; high F1 | short shouted syllables with scoop-up and fall-off, rising cry with a shake | `war` (18 voices) |
| **throat (Tuvan)** | pressed, period-doubled | vowel melody / merged F2–F3 | almost none | `kargyraa`, `sygyt` |

**Ensembles.** Sources: *Ternström 1991, "Physical and acoustic factors that interact with the
singer to produce the choral sound", J. Voice 5(2); Ternström 2003, "Choir acoustics: an overview
of scientific research published to date", Int. J. Research in Choral Singing 1(1); Sundberg 1987.*
* **Unison spread:** pitch scatter between singers of about 10–25 cents sd (good choirs about
  10–15). VOX: `detune`.
* **Chorus effect:** the beating and decorrelation come from *independent* jitter, vibrato rate
  (±8 %), drift and formants in each singer. VOX renders every singer as a full voice; it is not a
  detuned copy.
* **Timing scatter:** onsets spread by about 20–60 ms. VOX: `scatter`, which keeps legato chains
  joined.
* **Bodies:** each singer has a different tract length (±3–5 %). VOX: `tractSpread`.
* **Breath staggering** in long holds (chant ison, drones). VOX: `breathStagger`.
* **Octave doubling** (men and women, or a growl section an octave down for war chant).
  VOX: `octave`.
* **Scale:** solo = 1; small group 3–8 (`group-monks` = 5); chorus 12–24 (`war` = 18); massive
  40–100+ (`choir-massive` = 48). Above about 30 singers, more voices mostly add smoothness and
  width, not loudness (√N mixing).

---

## Part 5: the design (VOX)

### 5.1 Extend CANTUS/VELA, or build new? **New engine.**

VELA (CANTUS) is a **bank of sustained partials** with a formant gain curve and an "overtone
spotlight". That is a good model of a bell or bowl. It cannot produce the things Parts 1–2 say make
a voice human:

1. **No glottal pulse.** Partials summed with fixed phases have no closure event, so there is no
   per-cycle excitation to carry jitter, shimmer or flow-modulated breath noise. Those are
   *per-cycle* phenomena.
2. **Period doubling is a time-domain event** (every other pulse damped). Adding half-integer
   partials at fixed levels (VELA's "period doubling" param) gives the spectrum but not the
   pulse-pair roughness that makes kargyraa growl.
3. **Formants must move** continuously with vowels and track harmonics (overtone singing, F1
   tuning). A resonator cascade does this naturally; a partial bank has to recompute every gain.
4. **Loudness must brighten** the source (closure speed). That is one parameter in a glottal
   model and a whole spectral re-weighting in a partial bank.

CANTUS stays as the bowl-like "voice pad". VOX is the human.

### 5.2 Architecture (as built, `services/melos/instruments/voice/`)

```
score (VNote: t, d, cents, vowel, loudness, glide, ornaments, overtone harmonic, re-articulation)
  └─ control curves @ 1378 Hz (32-sample frames)
       pitch  = target (glides, ornaments) → 18 ms laryngeal lag → + drift + flutter + vibrato
       loud   = per-note swell, asymmetric attack/release, articulation pulses
       vowel  = 70 ms coarticulation lag → F1..F5, bandwidths, nasal amount
       fry    = onset creak, dying-tail creak
       overtone centre = h × f0 (smoothed), F2/F3 pulled onto it
  └─ source (per sample, per glottal cycle)
       Rosenberg flow-derivative pulse with Oq/Sq; per-cycle jitter, shimmer
       period doubling: odd cycles damped (sub), retimed (subShift), more open
       fry: cycle rate pulled toward ~42 Hz with heavy jitter
       tilt low-pass whose cutoff rises with loudness (pressure → brightness)
       aspiration = high-passed noise × glottal flow (pulsed) + leak + whisper
  └─ tract: 5 Klatt resonators in cascade (+ nasal antiresonance for hums)
  └─ overtone: constant-peak band-pass on harmonic h, added (Q 25–90)
  └─ DC block; radiation is the flow derivative already taken
ensemble: N full voices, each with its own detune, tract length, vibrato rate and extent, Oq,
          timing scatter, staggered breaths, equal-power pan; √N gain
```

* **Cost:** about 0.04 s of CPU per voice-second in Node (the 48-voice, 27 s choir renders in
  about 15 s). It runs on CPU in a single thread, with no GPU or model.
* **Determinism:** seeded, so the same score and seed give a bit-identical result, like the rest
  of the Endless Hour renderer.

### 5.3 Measured check (dry render, `D:/plajah-tmp/endless-hour-listen/vox-checks.json`)

Pitch is measured by subharmonic summation (Hermes 1988, JASA 83(1)); formants are LPC envelope
peaks; "sub" is the energy at half-integer multiples of the fold rate relative to integer
multiples; "OT" is the locked harmonic's level above the loudest of its four neighbours. Every file
peaks at −1.0 dBFS with **zero clipped samples**.

| file | voices | heard pitch (target) | periodicity | sub / overtone | F1/F2/F3 (Hz) | RMS dBFS |
|---|---|---|---|---|---|---|
| vox-kargyraa | 1 | 58.0 Hz (58.27), −8¢ | 0.94 | **sub +4.9 dB** (subharmonic dominant) | 524/758/2246 (o) | −15.6 |
| vox-sygyt | 1 | drone 146.8 Hz written; SHS reads 292 (h2 is the loudest low partial) | 0.91 | **h12 @ 1762 Hz +26.5 dB** | 312/1758/3066 (merged) | −13.3 |
| vox-tibetan | 1 | 65.3 Hz (65.41), −3¢ | 0.80 (rough, as intended) | h10 @ 654 Hz +6.9 dB | 670/3022 (o) | −19.4 |
| vox-alap | 1 | 173.0 Hz (173.2, Ga), −2¢ | 0.99 | none | 698/1050/2434 (a) | −15.0 |
| vox-sufi | 1 | 291.4 Hz (293.7, held octave + vibrato/shake), −13¢ | 0.98 | none | 732/1106/2458 (a) | −14.2 |
| vox-whisper | 1 | 109.3 Hz (110), −10¢ | 0.98 on the hum | none | 222/2322 (m) | −18.9 |
| vox-war | 18 | 104.5 Hz (growl section 103.8), +12¢ | 0.55 (rough crowd) | none | 592/830/2464 (o) | −19.9 |
| vox-sultry | 1 | 206.4 Hz (207.7), −10¢ | 0.84 (breathy) | none | 828/1254/2814 (a, female) | −13.8 |
| vox-group-monks | 5 | 65.8 Hz (65.41), +10¢ | 0.76 | h10 +6.2 dB | 666/3024 | −20.6 |
| vox-choir-massive | 48 | 221.2 Hz (220), +9¢ | 0.84 | none | 878/1316/2640 (a, mixed) | −17.3 |

Notes: the sygyt drone's low partials are dominated by h2, because F1 of the "ü" sits near
290 Hz, so a spectral pitch tracker reads the drone an octave up. The ear should still hear D3
(the periodicity is 146.8 Hz). If it sounds an octave high, the fix is to raise Oq or move F1.
Measured offsets of ±15 cents are within the voices' own drift and vibrato.

### 5.4 Tests

`npx tsx --test tests/voxVoice.test.ts` (8 tests, about 2 s): determinism; modal pitch and no
subharmonic; kargyraa subharmonic present and gone when `sub = 0`; sygyt harmonic more than 12 dB
above its neighbours; formants of /a/ vs /i/; jitter, shimmer and noise make the voice less
periodic than a "robot" setting; every preset renders finite and non-silent; ensemble channels are
decorrelated.

### 5.5 Next (after Kenne listens)

1. Tune by ear: sygyt drone octave, Tibetan roar weight, whisper level, war-chant aggression.
2. Port the per-sample core to Rust in `plajah-fx` / `plajah_audio.wasm` (the loop is small:
   about 6 biquads and a pulse per sample) and add it as engine `'vox'` in
   `channelInstruments.ts` next to `'vela'`, keeping the score-composer interface (VNote ≈ the
   renderer's note events plus vowel, ornament and harmonic fields).
3. Composer hooks: the phrase grammar in §3.8 as a generator (opening/bloom/ornament/cadence by
   tradition), a dhikr breath layer, nokku/sphurita accents, and Byzantine ison that follows the
   melody's tonal centre.
4. Optional upgrade: a two-mass or body-cover oscillator (Story & Titze 1995) for register breaks
   and onsets that emerge from physics instead of being scripted, and a Kelly-Lochbaum waveguide
   tract (Kelly & Lochbaum 1962; Cook 1991, SPASM) for consonant-free vowel transitions with
   real tube acoustics.

Listening files: `D:/plajah-tmp/endless-hour-listen/vox-*.wav` (44.1 kHz, 16-bit stereo, light
room added for listening only; checks are on the dry signal). Render again with
`npx tsx scripts/voice/renderVoxListen.ts [--ids kargyraa,sygyt]`.

---

## Part 6: set 2, sacred voices across cultures (added 2026-12-09)

The goal is sacred and ritual voices from many cultures, for women and men alike, from solo to
crowd. This set adds runs beyond throat singing (Indian and Arab), Africa, Native North America,
and Latin monastic hymnody. Presets are in `presetsWorld.ts`.

### 6.1 Engine additions (all physical, all per note)

| field | physics | used by |
|---|---|---|
| `reg` 0..1 | **Register flip** between M1 (chest: TA, thick folds) and M2 (head/falsetto: CT, thin folds). Oq rises to 0.8, the pulse becomes nearly symmetric (Sq 1.3), and closure is incomplete, modelled as a long LF return phase (Ta ≈ 0.1 T: an extra low-pass with its corner near 1.6·f0). The flip happens in about 9 ms, which is the audible "break" of a yodel. *Henrich 2006; Fant 1995 (LF return phase).* Measured: head register puts H1 at the top and H4–H8 about 7–10 dB lower than chest (test). | yodel, tahrir, isicathamiya lead |
| `rough` 0..1 | Extra jitter and shimmer plus period doubling on this note (ventricular or aryepiglottic involvement) | katajjaq gruff sounds, powwow edge |
| `breath` 0..1 | Extra glottal turbulence | katajjaq, Latin unvoiced consonants |
| `trem` | Loudness pulsation from breath-pressure pumping | powwow pulsations |
| `FEMALE` | Female base: formants +17 %, Oq 0.62, more aspiration and posterior leak, vibrato 5.6 Hz | every woman's voice |
| `latin.ts` | Latin syllable to vowel notes: nasal m/n onsets and codas as hums, unvoiced onsets as breath bursts, voiced onsets as re-articulation, neumes as several notes per syllable | hymns |

### 6.2 India: taan (fast runs), women and men

* **Taan** is the fast melismatic passage of khayal singing, sung on "aa" (aakar). Common types:
  * **sapat** (straight up and down the scale)
  * **alankar** (patterned, e.g. in groups of three)
  * **gamak taan** (each note shaken by a heavy oscillation)
  * **bol taan** (on text; we don't use it)
  Speeds run about 8–16 notes/s. Each note gets a light glottal re-articulation, so the run sounds
  like beads, not a glissando. Gharanas differ in how open or forceful the aakar is.
  *Deshpande 1973, Indian Musical Traditions: An Aesthetic Study of the Gharanas in Hindustani
  Music, Popular Prakashan; van der Meer 1980, Hindustani Music in the 20th Century, Nijhoff.*
* **Grammar:** a short alap establishes Sa, then a sapat run up and down that lands on Sa, an
  alankar run in threes to upper Sa, the descent, a gamak taan from upper Sa, and the cadence with
  a hum.
* `taan-female`: Yaman, Sa = A3, about 11 notes/s.
* `taan-male`: Bhairav (dawn raga), Sa = C3. Komal Re (98¢) and komal Dha (786¢) are sung low
  and swung with **andolan**, the raga's signature.

### 6.3 Arab world: mawwal and tahrir, women and men

* **Mawwal** is a free-rhythm vocal improvisation in a maqam, the high point of tarab
  ("enchantment") singing. A phrase opens with a long call, moves through the maqam's
  characteristic intervals, climbs to a climax, and descends to a slow cadence (*qafla*).
  *Racy 2003, Making Music in the Arab World: The Culture and Artistry of Tarab, Cambridge Univ.
  Press; Danielson 1997, The Voice of Egypt: Umm Kulthum, Arabic Song, and Egyptian Society,
  Univ. of Chicago Press.*
* **Tahrir** is a rapid ornamental alternation between a note and its upper neighbour, with a
  small glottal or register break on each flip: a "sob" or yodel-like catch. VOX builds it as
  fast note pairs with `reg` flipping 0 / 0.65.
* `mawwal-female`: Hijaz on C4 (alto, the classic female tarab range), with the augmented second
  (110→390¢) at the cadence.
* `mawwal-male`: Rast on C3 with neutral intervals (E half-flat 350¢, B half-flat 1050¢). The
  sikah note is held with a shake.
* Measured: a quarter tone written at 350¢ is sung within 15¢ (test).

### 6.4 Central Africa: BaAka (Aka) yodel polyphony

* Aka and other Central African forest peoples sing **contrapuntal polyphony**: several voices
  each repeat a short ostinato with variations, interlocking (hocket) over a regular pulse on an
  anhemitonic pentatonic scale. Women's parts are built on **yodel**: leaps across the register
  break, low notes in chest and high notes in head voice. No single part is "the melody"; the
  song exists only in the interlocking.
  *Arom 1991, African Polyphony and Polyrhythm: Musical Structure and Methodology, Cambridge Univ.
  Press; Kisliuk 1998, Seize the Dance! BaAka Musical Life and the Ethnography of Performance,
  Oxford Univ. Press.*
* `aka-yodel`: five women, five ostinatos on a 12-pulse cycle (0.2 s pulse). Each leap is a chest
  to head flip. Parts enter one by one, and notes are randomly omitted as singers vary. The
  patterns are written for Plajah.

### 6.5 Southern Africa: Xhosa umngqokolo and Zulu isicathamiya

* **Umngqokolo** is Xhosa women's overtone singing, documented by Dave Dargie in the
  Lady Frere district from the 1980s. It grew from **bow music** (umrhubhe, uhadi): the mouth bow
  plays **two fundamentals a whole tone apart**, and the mouth selects harmonics. The singers make
  a low, gritty fundamental and select harmonics with the mouth cavity. *Dargie 1988, Xhosa
  Music: Its Techniques and Instruments, with a Collection of Songs, David Philip; Dargie 1991,
  "Umngqokolo: Xhosa overtone singing and the song Nondel'ekhaya", African Music 7(1).*
  * `umngqokolo`: female drone on D3 (low for a woman), slightly rough, alternating with E3 every
    3.2 s. A resonance picks harmonics 5–9 in rhythm (0.4 s).
  * Measured: **h8 +24.6 dB** above its neighbours inside the real phrase.
* **Isicathamiya** is Zulu male a cappella from the migrant hostels of Natal and Johannesburg,
  famously Ladysmith Black Mambazo. A high **lead** calls (with falsetto touches) and the choir
  answers in close four-part harmony over deep basses, with soft, controlled dynamics ("to walk
  on tiptoe"). *Erlmann 1996, Nightsong: Performance, Power, and Practice in South Africa, Univ.
  of Chicago Press.*
  * `isicathamiya`: lead plus 10 men, basses on F2, progressions I–IV–I⁶₄–V–I on vocables with
    swells (`bloom` 0.55), ending on a hum.

### 6.6 Native North America: Northern Plains powwow style and Inuit katajjaq

* **Northern Plains singing** (powwow): a lead singer starts very high, tense and nasal (the
  **push-up**), the group repeats the line (the "second"), and the melody falls in a **terraced
  descent** of pentatonic steps to the low tonic. The singing is strongly pulsed against the drum,
  with women singing an octave above the men in later parts of the song. Texts are often wholly or
  partly **vocables** (non-lexical syllables). *Nettl 1954, North American Indian Musical Styles,
  American Folklore Society; Nettl 1989, Blackfoot Musical Thought: Comparative Perspectives,
  Kent State Univ. Press; Browner 2002, Heartbeat of the People: Music and Dance of the Northern
  Pow-wow, Univ. of Illinois Press.*
  * `powwow`: lead plus 8 men plus 5 women, A2 tonic, push-up from E4. Held notes pulse at the
    beat (0.45 s), each vocable re-articulated with a scoop. There is no drum yet; the beat is
    carried by the voices.
* **Katajjaq** (Inuit throat game, Nunavik and Baffin Island): two women face to face exchange a
  short rhythmic motif in canon, alternating voiced and unvoiced, inhaled and exhaled, low gruff
  and higher voiced sounds. The game ends when one runs out of breath or laughs. *Beaudry 1978,
  "Toward transcription and analysis of Inuit throat-games", Ethnomusicology 22(2); Nattiez 1983,
  "Some aspects of Inuit vocal games", Ethnomusicology 27(3).*
  * `katajjaq`: two women one pulse apart (0.12 s), gruff period-doubled low sounds (heard about
    an octave down: measured 93 Hz) against voiced tones, accelerating.
  * Not modelled yet: true **inhaled** phonation (reverse airflow makes a different glottal
    pulse). This is the main thing that will make it sound real.

### 6.7 Latin monastic hymnody (monks and nuns)

* **Office hymns** are strophic, mostly in Ambrosian long metre (four lines of eight syllables),
  sung in unison and largely syllabic, with occasional two-note neumes on accented syllables. A
  **cantor** intones the first line and the schola continues. The voice is light, with pure
  Italianate vowels (Ecclesiastical pronunciation), no vibrato, phrases on one breath per line,
  and an Amen on the final. *Liber Usualis (Solesmes 1961, including its rules for the
  pronunciation of Latin); Liber Hymnarius (Solesmes 1983); Apel 1958, Gregorian Chant.*
* Text: **Veni Creator Spiritus** (attributed to Rabanus Maurus, 9th c.; public domain).
* Melody: **written for Plajah** in mode 1 (D Dorian), with lines ending on A, G, E, D and a
  melismatic Amen. It is not the traditional chant tune.
* `hymn-monks` (cantor plus 10, D3) and `hymn-nuns` (cantor plus 8, A3); the rooms are larger.
* **Any public-domain Latin hymn** can now be set with `hymnLine(t, syllables, pitches, dur, last)`.
* Consonant limits: m and n are real; s, t, p, c, qu and f are breath bursts; the others are
  re-articulations. Words sound "sung through a veil", vowel-true but soft-edged. Real plosive
  closures and fricative noise spectra are the next step for clear diction.

### 6.8 Respect and review

Powwow songs, katajjaq and BaAka songs belong to living communities, and some are ceremonial.
VOX copies **no songs**: it uses each tradition's vocal technique (registers, pulsation, scales,
texture) with melodies written for Plajah, on vocables. Before any of these go on air, the
listening set should be reviewed by singers from those communities, credited, and if wanted, made
with them. The same applies to the Islamic and Hindu devotional styles; no sacred text other than
the public-domain Latin hymn is sung.

### 6.9 Measured check, set 2 (dry render; peaks −1 dBFS, **0 clipped samples** in every file)

| file | voices | heard pitch (target) | notes |
|---|---|---|---|
| vox-taan-female | 1 | 438.8 Hz (440, upper Sa), −5¢ | F1/F2 878/1324 (female "a"), periodicity 0.90 |
| vox-taan-male | 1 | 195.6 Hz (196.2, Pa), −6¢ | periodicity 0.99 |
| vox-mawwal-female | 1 | 530.0 Hz (523.3, octave, with vibrato), +22¢ | F1 1050 (female "a" tuned to f0) |
| vox-mawwal-male | 1 | 260.4 Hz (261.6), −8¢ | |
| vox-aka-yodel | 5 | 256.9 Hz (261.6), −31¢ (several parts at once) | periodicity 0.78 (polyphony) |
| vox-umngqokolo | 1 | 146.5 Hz (146.8), −4¢ | **h8 @ 1175 Hz +24.6 dB** |
| vox-isicathamiya | 11 | 87.5 Hz (87.3), +3¢ | basses on F2 |
| vox-powwow | 14 | 263.6 Hz (261.6), +13¢ | lead push-up |
| vox-katajjaq | 2 | 93.4 Hz (gruff low sounds period-doubled from 174.6) | periodicity 0.42 (rough by design) |
| vox-hymn-monks | 11 | 221.8 Hz (220, cantor's line-end "tus"), +14¢ | periodicity 0.995 (steady, no vibrato) |
| vox-hymn-nuns | 9 | 332.5 Hz (329.6), +15¢ | periodicity 0.999 |

Tests: `npx tsx --test tests/voxVoice.test.ts` has **14 tests** (the 8 above plus Latin
syllables, head vs chest register spectrum, quarter-tone accuracy, powwow pulsation depth,
umngqokolo overtone in the real phrase, and world-set timing).

## Part 7: set 3, clean source, real women, dynamics, consonants (added 2026-12-09)

Kenne's notes on set 2: noticeable artifacts; the women sounded like men pitched up; the men were
good but needed more variety and dynamics; the layered choirs were the strongest part; and the
big step needed is consonants. Set 3 answers each one.

### 7.1 Artifacts: it was aliasing

The glottal pulse closes with a step in the flow derivative. Set 1–2 wrote that step on the
sample grid. That has two faults: the step aliases, and its timing is rounded to the nearest
sample, which at 700 Hz is a 1.5 % period jitter on every cycle. Both are grit, and both are
worst on high voices. Measured on a noise-free pulse (energy between harmonics vs at harmonics,
100 Hz–16 kHz):

| f0 | old pulse | new pulse |
|---|---|---|
| 131 Hz | 36.9 dB | 57–62 dB |
| 440 Hz | 27.0 dB | 44–80 dB |
| 523 Hz | 26.3 dB | 43 dB+ |
| 698 Hz | 29.3 dB | 55–80 dB |

The fix: the closure step is placed at its exact sub-sample time and band-limited with a polyBLEP
correction (Välimäki & Huovilainen 2007); head-register folds close along an exponential LF
return phase (Fant, Liljencrants & Lin 1985) instead. Also: formant coefficients are now
interpolated every sample (the 0.7 ms control steps could zipper on fast vowel moves), controls
run at 0.36 ms, and the listening room is now an 8-line feedback delay network (Jot 1991)
instead of a comb bank, which had its own metallic ring.

### 7.2 Women are not pitched-up men

A woman's vocal tract is not a scaled-down man's. Her pharynx is proportionally shorter than her
mouth, so formants scale **non-uniformly**: F1 rises 15–20 %, F2 of front vowels about 20 %, F3
about 15 %, F4/F5 less (Fant 1966; Peterson & Barney 1952 women's means). Set 2 scaled the male
table by 1.17 for everything, and that is exactly the pitched-up-man sound. VOX now has a female
vowel table, morphed by `sex` (0..1), wider bandwidths (more loss through a longer open phase),
a longer open quotient, more posterior-gap breath, a higher singer's-formant cluster, and F1
tuned above f0 on high notes (as sopranos do; Sundberg 1975).

Women also do not all sing one way. `voiceTypes.ts` holds singer types by tradition:

| type | what it is |
|---|---|
| SOPRANO_SACRED | Western sacred / nuns: head mix, pure vowels, almost no vibrato, no ring |
| ALTO_CHEST | Southern African choirs, spirituals: full chest, warm, moderate vibrato |
| BALKAN_BRIGHT | Balkan / Georgian women: pressed chest belt, nasal edge, straight tone, ring |
| TARAB | Arab / Persian / Turkish: chest mix, nasal resonance, quick wide vibrato |
| HINDUSTANI_F | bright, forward, light head mix on top, almost no Western vibrato |
| BREATHY_INTIMATE | lullaby / night voice: long open phase, lots of breath |
| HIGH_TENSE_F | Plains women's octave, Inuit games: pressed, nasal, no vibrato |
| YOUNG_F | a girl or young woman: smaller tract, light |

Men got the same treatment: CHANT_BARITONE, ORTHODOX_BASS (oktavist, huge tract, creak at the
bottom), TENOR_BRIGHT, MAQAM_NASAL (Arab, Byzantine psaltis, hazzan), AFRICAN_CHEST, HINDUSTANI_M
and HIGH_TENSE_M. The world presets now use these types instead of one generic woman.

### 7.3 Dynamics and breath

Real singers almost never repeat a loudness. Three habits are modelled, all per breath group:
a **phrase arc** (about +3 dB into the phrase, −3 dB at its end), **louder high notes** (about
6 dB per octave at full setting; the voice needs more pressure to go up), and a small **accent**
on each note. Soft singing is now also **breathier** (open quotient and aspiration rise as
pressure falls), loud singing brighter and with a slightly higher F1 (the jaw opens). Breath
pressure wobbles a little. Before a phrase with room for it, the singer **inhales audibly**.
Pulsations (powwow) now ride on top of the breath envelope, as quick pushes. In an ensemble,
every singer gets their own brightness, breathiness, nasal colour, steadiness, phrasing and
breathing, and a section can mix singer types (`mix`), which is what made the layered choirs
sound real.

### 7.4 Consonants

`consonants.ts` models each consonant as what the mouth does to the airflow (Stevens 1998):

* **stops** p t k b d g q, glottal stop: a closure (voicing off, or a low voice bar for b d g),
  a release **burst** whose spectrum depends on place (p low and diffuse, t high, k locked near
  the next vowel's F2), and a short aspiration for unvoiced stops (short, as in Italianate Latin).
* **fricatives** f v s z sh zh th dh kh gh h ḥ: noise from a parallel branch at the constriction,
  band-shaped by place (s ~6.3 kHz, sh ~3 kHz, f flat and weak, kh near F2), voiced ones
  keeping some voice; h and ḥ are breath through the whole tract.
* **nasals** m n ng ny: murmur through the nasal antiresonance at each place's zero frequency.
* **liquids**: l with a lateral zero; Latin r as a single 25 ms **tap**, rr as a trill.
* **glides** j w: fast formant moves from i and u.
* **formant transitions**: every consonant pulls F1–F3 toward its place's locus (Delattre et al.
  1955) for 30–60 ms each side. This is what makes "da" and "ba" different words even with the
  burst removed, and it is the biggest single cue to intelligibility.

Singers put onset consonants **before** the beat so the vowel lands on it. VOX does the same: a
note's `pre` consonants are sung just before `t`, its `post` consonants are taken from its end,
and a held final nasal is hummed longer (chant line endings). Levels are calibrated against a
sung "a": s −8 dB, sh −11, f −18, h −18, t burst peak −10.

`latin.ts` now converts Ecclesiastical Latin spelling to these phonemes (soft c and g, sc, gn, qu,
ti + vowel, rr, ae/oe, au). `chantLine` takes any simple romanization (sh, kh, ng, ' …), used for
Greek and Church Slavonic below.

### 7.5 New pieces (texts are liturgical and public domain; all melodies written for Plajah)

* **women-types / men-types**: the same "Alleluia" sung by six women, then six men, one after
  another, to judge the voice types side by side.
* **kyrie-byzantine**: "Kyrie eleison" twice by a nasal, ornamented psaltis in a soft-chromatic
  mode on D, over the ison of four basses breathing at different times.
* **gospodi-pomiluj**: "Gospodi pomiluj" (Lord, have mercy) three times, p, f, pp, in Russian
  Orthodox style: 8 sopranos, 7 altos, 6 tenors, 7 basses and 3 oktavists an octave below the
  basses (31 voices), each section mixing singer types.
* The Veni Creator hymns (monks and nuns) now sing their consonants, and both choirs mix singer
  types.

### 7.6 Measured check, set 3 (dry render; peaks −1 dBFS, **0 clipped samples** in all 31 files)

| file | voices | heard pitch (target) | notes |
|---|---|---|---|
| vox-women-types | 6 | 219.9 Hz (220, chest alto), −1¢ | female "a" F1 ~ 850 Hz region |
| vox-men-types | 6 | 82.6 Hz (82.4, Orthodox bass), +4¢ | |
| vox-kyrie-byzantine | 5 | 73.9 Hz (73.4, the ison), +12¢ | psaltis over drone |
| vox-gospodi-pomiluj | 31 | 87.7 Hz (87.3, basses), +8¢ | 3 oktavists below |
| vox-hymn-monks | 11 | 220.9 Hz (220), +7¢ | periodicity 0.995 |
| vox-hymn-nuns | 9 | 331.0 Hz (329.6), +7¢ | periodicity 0.999 |
| set 1 + set 2 re-rendered | | all within 15¢ of before | sygyt drone still reads at the octave (known) |

Tests: `npx tsx --test tests/voxVoice.test.ts` has **21 tests**. New: no aliasing grain on a
noise-free 698 Hz female voice (HNR > 45 dB), women's F1/F2 above men's, s is hiss above 4 kHz,
t closure is silent, m is a quieter hum, "da" starts brighter than "ba" (F2 locus), phrase arcs
and audible inhales, romanized text parsing, set 3 timing.

### 7.7 Next (after Kenne listens)

* Consonant tuning by ear: burst levels, s length in big choirs (choirs shorten their s), r tap.
* More texts: Salve Regina / Ave Maria (Latin), Hebrew and Ge'ez psalmody, Sanskrit shloka,
  each with a native-speaker check of the pronunciation.
* Voiced fricatives modulated by the glottal flow; inhaled phonation for katajjaq.
* Rust/wasm port and the `vox` engine id in channelInstruments for 8.1 / 8.3 / Chora.

### 7.8 Round 2 on set 3 (Kenne: "weird compressed air burst", women "not distinctively female yet")

**The bursts were consonants.** A scan of the dry renders for sudden high-band noise found them
only at s, k and t (e.g. the cantor's "Spiritus", "Creator", "Kyrie"); the inhales measured
−34 dB under the vowel and were not the cause. Fixes:
* frication now goes through two band-pass stages (4th order), so an s is a hiss up high rather
  than a broad rush of air down into the voice range; s now sits −14 dB under a sung "a"
  (sung diction is softer than speech), and is 20 % shorter;
* bursts decay in 2.5 ms instead of 4 ms and are quieter (t burst peak −21 dB re vowel peak);
* the breath after an unvoiced release is less than half as loud and shorter;
* choirs (more than 2 voices per section) sing their consonants at 75 %, as choirs are taught to.

**What makes a woman sound like a woman, beyond the vowel table.** The clearest acoustic
difference in the source is **H1–H2**: how much stronger the fundamental is than the second
harmonic. Women's folds close more gently and often incompletely (a posterior gap), so the
pulse is rounder and the fundamental dominates: H1–H2 is typically several dB higher in women
than in men (Hanson 1997; Klatt & Klatt 1990). Measured on the voice types before this round,
most "female" types had H1–H2 of −1 to −6 dB, the same as the men. That was the male sound. VOX
now has `closure`, a return phase as a fraction of the period (0 = snaps shut, men's chest;
0.05–0.12 = soft closure, most women), and the female types have more posterior-gap leak.
Measured now, at C4 on "a": women +8 (sacred soprano), +1 (alto chest), 0 (tarab), +3
(Hindustani), +7 (young), +20 (breathy); belters stay near −4 to −5 (Balkan, Plains), as real
belters do; men −5 to −9. A test holds women ≥ 6 dB above men on average.

**Realism.** Two small physical effects were added to every voice: **glottis–tract interaction**
(F1 is damped and raised slightly while the folds are open, because energy leaks into the
trachea; this is what gives real vowels their soft "bloom" in each cycle; Fant 1982) and **formant
micro-motion** (F1–F3 wander about 1 %, because the tongue and jaw are never perfectly still).
The women's lineup is now pitched where women sing (Bb3–F4 tonics instead of G3–D4).

**A dropout bug, found by the probe.** In pulse register (fry), the next period came from the log
of a random factor that could, rarely, go negative. The glottal clock became NaN and the voice
went silent until the next phrase (e.g. the whole high run of taan-female at 10.4–13.3 s in one
render). It was random, so it could hit any preset in any set, and it may be some of what sounded
"wrong" before. Fixed (the factor is floored and the clock is guarded), with a regression test
(23 tests now).

## Part 8: set 4, singers as bodies (added 2026-12-09)

User note after set 3: individual voices still sound synthetic "in their origin": the biology is missing. Real singers
differ because their bodies differ (voice type, age, height, lungs, support, training), and they articulate
(legato, staccato, onsets, portamento). Set 4 adds a body layer (`singer.ts`) and the physiology it drives in the engine.

### 8.1 What the body sets (singer.ts)
| Body input | Drives | Source |
|---|---|---|
| fach (soprano, mezzo, contralto, treble, countertenor, tenor, baritone, bass) | range, two passaggi, fold mass (oq, closure, brightness), how far the voice thins into head | Miller, *Training Soprano Voices* / *Training Tenor Voices*; Titze, *Principles of Voice Production* |
| height | vocal-tract length (VTL) → every formant; adults VTL ∝ h^0.7, children ∝ h | Fitch & Giedd 1999 |
| age < 13 | short tract with female-like proportions, breathy posterior gap, mostly head voice, small vibrato, no singer's formant | Vorperian et al. 2005 |
| age > 55 | jitter/shimmer up, 4–6 Hz irregular tremor, wider and slower vibrato, bowed folds (air leak), women lower (oedema), men higher (atrophy), top range shrinks, larynx descends | Linville, *Vocal Aging* 2001 |
| lungs | vital capacity from height/age/sex (ERS 1993 reference equations), usable fraction rises with training | Quanjer et al. 1993 |
| support | steadiness of breath pressure; how well pressure holds when air runs low | Sundberg 1987 |
| training | intonation (±16 → ±4 cents per note), blended vs. breaking registers, pitch overshoot, vibrato extent and onset, airflow efficiency, the singer's formant (classical men most) | Sundberg; Saitou et al. 2005 |
| school (classical, folk, chant, pop) | vibrato amount, singer's formant, how much head voice women use (folk/pop belt more) | |

### 8.2 New physiology in the engine (all off by default, so sets 1–3 are unchanged)
- **Lungs as a reservoir.** Each breath group starts with the air the singer could take in the gap before it (a full breath needs ~0.6 s).
  - Airflow is spent according to loudness, leak and breathiness.
  - In the last fifth of the breath, pressure drops, the pitch goes flat (up to 30 c), vibrato widens, and the voice turns breathy and rough. Good support limits all of this.
- **Registers follow pitch.** Between pass1 and pass2 the folds thin from chest toward mix.
  - A trained voice blends across the whole zone. An untrained one flips abruptly mid-zone, with a wobble at the break (a yodel-like crack).
  - Trained men darken ("cover") their top notes: F1 and F2 drop above pass2.
- **Range edges.** Near the top of the range the folds press: lower open quotient, brighter, slightly louder, rougher. Below the bottom, the voice weakens and turns breathy and gravelly.
- **Pitch as a damped spring** (Saitou et al. 2005). A leap overshoots and settles. Untrained singers overshoot more; ornaments still ride on top unfiltered.
- **Per-note intonation error, and pitch rising with pressure** (about 10 cents across the dynamic range).
- **Aged tremor:** an irregular 4–6 Hz modulation of pitch and loudness.
- **Piriform-sinus dip near 4.5–5 kHz.** The two side pockets of the lower pharynx carve this dip in every real voice spectrum (Dang & Honda 1997). A plain formant cascade lacks it, and that is one source of the "synth" sheen.
- **Articulation per note:**
  - `style`: legato, staccato (air stops early, fast release), marcato (accented, hard attack), tenuto (no swell), accent.
  - `onset`: soft, breathy (air before tone), or hard (glottal attack).

### 8.3 Measured (tests/voxVoice.test.ts, 31 pass)
- Tract length: child 12.6 cm < woman 14.7 < man 17.0. A 196 cm baritone has F2 more than 3% lower than a 163 cm one at the same pitch.
- Vital capacity: child 2.4 L < woman 3.5 < man 5.3. Centres are ordered bass < baritone < tenor and contralto < mezzo < soprano.
- With too little air, a phrase ends 5–9 dB quieter from about 7 s in, while the trained singer stays within 0.1 dB.
- A leap overshoots by more than 12 c and settles within 12 c. Staccato is silent in its slot tail; a hard onset is more than 3 dB louder in its first 40 ms than a breathy one.
- An 85-year-old's pitch wobble is more than 1.5× a 25-year-old's. Above her passaggio, a soprano's upper harmonics drop by more than 3 dB on their own.

### 8.4 Still not modelled
- A true two-mass or body-cover fold simulation; this engine uses physiologically driven LF parameters instead.
- An articulatory (area-function) tract. The formant cascade remains, but its size, proportions and anti-resonances now come from the body.
- Voice change in teenage boys, smoker's voice, emotional state.

## Part 9: set 5, the physical core (added 2026-12-09)

The user's verdict on set 4: the performance (articulation, breath, registers) now sounds real, but
the voice itself still sounds like "a computer imitating a human voice", missing character and
resolution. That points at the core, not the control layer. The formant core makes a pulse shape
and paints five resonances on it. Every human cue that comes from air moving through a body is then
an approximation, and the ear hears the approximation.

### 9.1 What physCore.ts does instead (`phys: 1`)

- **Kinematic folds (Titze 1984; Story & Titze 1995).** The lower and upper edges of the folds swing
  with a phase lag, which is the mucosal wave. The glottis is the narrower of the two, and the folds
  produce an *area*, not a sound:
  - Open quotient sets the adduction.
  - Speed quotient and register set the phase lag: big in thick chest folds, small in thin head folds.
  - Closure, register, leak and breathiness open a posterior gap that never closes (most women, children).
  - The pitch clock is unchanged, so written pitch, jitter, shimmer and period doubling all carry over.
- **Aerodynamics.** Flow through that area comes from Bernoulli against the pressure the tract
  pushes back at the glottis (Ishizaka & Flanagan 1972; Titze 2008). These now emerge instead of
  being drawn:
  - flow skew
  - F1 ripple in the flow
  - formant damping while the glottis is open
  - harder closure when loud

  The back-pressure loading is scaled by 0.5. At full strength, a low F1 near 2·f0 (a woman's /i/)
  locks into subharmonic chaos.
- **Turbulence.** Noise grows with the square of the flow (Reynolds), so it pulses with each cycle.
  It is injected at the glottis, where the singer's own throat filters it like real aspiration.
- **The tube.** A Kelly–Lochbaum waveguide runs at 88.2 kHz in 0.40 cm sections: 43 for a man and
  37 for a woman, from VTL = lerp(17, 14.7, sex) / tract. It has:
  - wall loss (~32 Hz, scaled by bw)
  - extra viscous loss in narrow passages, so there are no high-Q cavities
  - a lip end that reflects lows and radiates highs (one-pole at 4.2 kHz)
- **Each person's throat.** On top of a neutral 3.2 cm² (men) or 2.4 cm² (women) tube sit:
  - an epilarynx, narrowed by the singer's-ring setting (Titze & Story 1997)
  - six smooth anatomical bumps drawn from the seed

  So every chorister has their own upper resonances while singing the same vowel.
- **Articulation by listening.** Every 8 control frames (2.9 ms), the controller does these steps:
  1. It measures the tube's own resonances (zeros of the chain-matrix A element).
  2. It reshapes the tube with a cosine log-area perturbation (Schroeder 1967; Mermelstein 1967) until
     F1–F3 sit on the targets the performance layer asks for. The solver is damped Gauss–Newton with
     a numerical Jacobian.
  3. The shape follows through a 10 ms lag.
  4. Once the shape is as close as this body allows, it stops adjusting. A plain integrator hunted
     at ~48 Hz and made the vowel flutter.

### 9.2 Kept from the formant core

The whole control layer is shared, and the post stages are the same as before:
- the frication branch (still parallel, at the output)
- the nasal antiresonator
- the overtone resonator
- the piriform dip

Levels are calibrated to the formant core within ±5 dB (tested), so consonants and ensembles stay
balanced. `renderVoxListen.ts --phys` renders any set through the physical core, writing `-phys` files.

### 9.3 Measured (tests/voxVoice.test.ts, 36 pass)

- A uniform tube rings at the odd quarter-waves (within 1 %).
- /a/, /i/ and /u/ land within 15 % on F1 and F2 at the written pitch.
- Levels match the formant core.
- Two seeds give two throats.
- phys: 0 renders bit-identically to before.

### 9.4 Not yet

- The nose is still an antiresonator, not a coupled nasal tube.
- Consonant constrictions are not made in the tube; their formant loci steer it instead.
- No subglottal tract (trachea resonances near 600 and 1400 Hz).
- No self-oscillating fold mass model; kinematic folds keep the pitch exact.

# Letter names and sounds: voice prompts for all three characters

Made by `scripts/kidsLetterPrompts.ts` from `services/kids/letterSounds.ts`; change those, not this file.
Model: Seed Audio (`seed_audio_1_0`), one character per generation, with that character's voice reference.
Nothing here has been generated yet. No reading or speech-language specialist has reviewed it.

## How a single letter is asked for

Never on its own. First the name, in quotes, with its spelling in the direction. Then the sound, tied to a word.
The stretched sound-outs in `at-family-voice-script.md` sounded fairly good on the first listen and stay as they are.

## Table

| On screen | Name | Sound | Word | Must not be |
|---|---|---|---|---|
| A | ay | aaaa | apple | ay |
| B | bee | b | ball | buh |
| C | see | k | cat | kuh |
| D | dee | d | dog | duh |
| E | ee | eh | egg | ee |
| F | eff | ffff | fish | fuh |
| G | jee | g | goat | guh |
| H | aitch | hhhh | hat | huh |
| I | eye | ih | itch | eye |
| J | jay | j | jam | juh |
| K | kay | k | kite | kuh |
| L | el | llll | leaf | luh |
| M | em | mmmm | moon | muh |
| N | en | nnnn | nest | nuh |
| O | oh | ah | octopus | oh |
| P | pee | p | pan | puh |
| Q | cue | kw | queen | kwuh |
| R | ar | rrrr | red | ruh |
| S | ess | ssss | sun | suh |
| T | tee | t | top | tuh |
| U | you | uh | up | you |
| V | vee | vvvv | van | vuh |
| W | double you | wuh | web | double you |
| X | ex | ks | box | ex |
| Y | why | yuh | yes | why |
| Z | zee | zzzz | zip | zuh |
| SH | ess aitch | shhhh | ship | shuh |
| CH | see aitch | ch | chip | chuh |
| TH | tee aitch | thhhh | thumb | tuh |
| TH (voiced) | tee aitch | thhhh | this | duh |
| WH | double you aitch | wuh | whale | huh |
| NG | en jee | nggg | ring | nuh |
| A (long) | ay | ayyy | cake | aaa |
| E (long) | ee | eeee | tree | eh |
| I (long) | eye | eye | bike | ih |
| O (long) | oh | ohhh | boat | ah |
| U (long) | you | oooo | blue | uh |

## Test first: M, A, B, C in Chora's voice

Reference `xSm2961jfW`, 28 s, about 252 credits.

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says the letter name, "em", and says: "The letter 'M'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "moon", never "muh", and says: "mmmm... moon."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "apple", never "ay", and says: "aaaa... apple."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "bee", and says: "The letter 'B'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "ball", never "buh", and says: "b, b, ball."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "see", and says: "The letter 'C'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "cat", never "kuh", and says: "k, k, cat."
[Silence, one second.]
```

## Chora

Reference `xSm2961jfW`. 5 generations, 259 s, about 2331 credits.

### Chora 1: A, B, C, D, E, F, G, H (56 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "apple", never "ay", and says: "aaaa... apple."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "bee", and says: "The letter 'B'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "ball", never "buh", and says: "b, b, ball."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "see", and says: "The letter 'C'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "cat", never "kuh", and says: "k, k, cat."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "dee", and says: "The letter 'D'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "dog", never "duh", and says: "d, d, dog."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ee", and says: "The letter 'E'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "egg", never "ee", and says: "eh... egg."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "eff", and says: "The letter 'F'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "fish", never "fuh", and says: "ffff... fish."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "jee", and says: "The letter 'G'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "goat", never "guh", and says: "g, g, goat."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "aitch", and says: "The letter 'H'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "hat", never "huh", and says: "hhhh... hat."
[Silence, one second.]
```

### Chora 2: I, J, K, L, M, N, O, P (56 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says the letter name, "eye", and says: "The letter 'I'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "itch", never "eye", and says: "ih... itch."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "jay", and says: "The letter 'J'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "jam", never "juh", and says: "j, j, jam."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "kay", and says: "The letter 'K'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "kite", never "kuh", and says: "k, k, kite."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "el", and says: "The letter 'L'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "leaf", never "luh", and says: "llll... leaf."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "em", and says: "The letter 'M'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "moon", never "muh", and says: "mmmm... moon."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "en", and says: "The letter 'N'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "nest", never "nuh", and says: "nnnn... nest."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "oh", and says: "The letter 'O'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "octopus", never "oh", and says: "ah... octopus."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "pee", and says: "The letter 'P'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "pan", never "puh", and says: "p, p, pan."
[Silence, one second.]
```

### Chora 3: Q, R, S, T, U, V, W (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says the letter name, "cue", and says: "The letter 'Q'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "queen", never "kwuh", and says: "kw, kw, queen."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ar", and says: "The letter 'R'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "red", never "ruh", and says: "rrrr... red."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ess", and says: "The letter 'S'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "sun", never "suh", and says: "ssss... sun."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "tee", and says: "The letter 'T'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "top", never "tuh", and says: "t, t, top."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "you", and says: "The letter 'U'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "up", never "you", and says: "uh... up."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "vee", and says: "The letter 'V'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "van", never "vuh", and says: "vvvv... van."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "double you", and says: "The letter 'W'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "web", never "double you", and says: "wuh, wuh, web."
[Silence, one second.]
```

### Chora 4: X, Y, Z, S H, C H, T H, T H (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says the letter name, "ex", and says: "The letter 'X'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "box", never "ex", and says: "box... ks."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "why", and says: "The letter 'Y'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "yes", never "why", and says: "yuh, yuh, yes."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "zee", and says: "The letter 'Z'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "zip", never "zuh", and says: "zzzz... zip."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ess aitch", and says: "The letter 'S H'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "ship", never "shuh", and says: "shhhh... ship."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "see aitch", and says: "The letter 'C H'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "chip", never "chuh", and says: "ch, ch, chip."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "tee aitch", and says: "The letter 'T H'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "thumb", never "tuh", and says: "thhhh... thumb."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "tee aitch", and says: "The letter 'T H'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "this", never "duh", and says: "thhhh... this."
[Silence, one second.]
```

### Chora 5: W H, N G, A, E, I, O, U (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Chora (voiced by @Audio1, same girl, soft, whimsical, unhurried) says the letter name, "double you aitch", and says: "The letter 'W H'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "whale", never "huh", and says: "wuh, wuh, whale."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "en jee", and says: "The letter 'N G'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "ring", never "nuh", and says: "ring... nggg."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "cake", never "aaa", and says: "cake... ayyy."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "ee", and says: "The letter 'E'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "tree", never "eh", and says: "tree... eeee."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "eye", and says: "The letter 'I'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "bike", never "ih", and says: "bike... eye."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "oh", and says: "The letter 'O'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "boat", never "ah", and says: "boat... ohhh."
[Silence, one second.]
Chora (voiced by @Audio1) says the letter name, "you", and says: "The letter 'U'."
[Silence, one second.]
Chora (voiced by @Audio1) makes the sound in "blue", never "uh", and says: "blue... oooo."
[Silence, one second.]
```

## Tutto

Reference `gOCYRZgSXO`. 6 generations, 259 s, about 2331 credits.

### Tutto 1: A, B, C, D, E, F, G, H (56 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "apple", never "ay", and says: "aaaa... apple."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "bee", and says: "The letter 'B'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "ball", never "buh", and says: "b, b, ball."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "see", and says: "The letter 'C'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "cat", never "kuh", and says: "k, k, cat."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "dee", and says: "The letter 'D'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "dog", never "duh", and says: "d, d, dog."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ee", and says: "The letter 'E'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "egg", never "ee", and says: "eh... egg."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "eff", and says: "The letter 'F'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "fish", never "fuh", and says: "ffff... fish."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "jee", and says: "The letter 'G'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "goat", never "guh", and says: "g, g, goat."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "aitch", and says: "The letter 'H'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "hat", never "huh", and says: "hhhh... hat."
[Silence, one second.]
```

### Tutto 2: I, J, K, L, M, N, O (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says the letter name, "eye", and says: "The letter 'I'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "itch", never "eye", and says: "ih... itch."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "jay", and says: "The letter 'J'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "jam", never "juh", and says: "j, j, jam."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "kay", and says: "The letter 'K'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "kite", never "kuh", and says: "k, k, kite."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "el", and says: "The letter 'L'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "leaf", never "luh", and says: "llll... leaf."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "em", and says: "The letter 'M'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "moon", never "muh", and says: "mmmm... moon."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "en", and says: "The letter 'N'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "nest", never "nuh", and says: "nnnn... nest."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "oh", and says: "The letter 'O'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "octopus", never "oh", and says: "ah... octopus."
[Silence, one second.]
```

### Tutto 3: P, Q, R, S, T, U, V (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says the letter name, "pee", and says: "The letter 'P'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "pan", never "puh", and says: "p, p, pan."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "cue", and says: "The letter 'Q'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "queen", never "kwuh", and says: "kw, kw, queen."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ar", and says: "The letter 'R'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "red", never "ruh", and says: "rrrr... red."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ess", and says: "The letter 'S'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "sun", never "suh", and says: "ssss... sun."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "tee", and says: "The letter 'T'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "top", never "tuh", and says: "t, t, top."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "you", and says: "The letter 'U'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "up", never "you", and says: "uh... up."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "vee", and says: "The letter 'V'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "van", never "vuh", and says: "vvvv... van."
[Silence, one second.]
```

### Tutto 4: W, X, Y, Z, S H, C H, T H (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says the letter name, "double you", and says: "The letter 'W'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "web", never "double you", and says: "wuh, wuh, web."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ex", and says: "The letter 'X'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "box", never "ex", and says: "box... ks."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "why", and says: "The letter 'Y'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "yes", never "why", and says: "yuh, yuh, yes."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "zee", and says: "The letter 'Z'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "zip", never "zuh", and says: "zzzz... zip."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ess aitch", and says: "The letter 'S H'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "ship", never "shuh", and says: "shhhh... ship."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "see aitch", and says: "The letter 'C H'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "chip", never "chuh", and says: "ch, ch, chip."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "tee aitch", and says: "The letter 'T H'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "thumb", never "tuh", and says: "thhhh... thumb."
[Silence, one second.]
```

### Tutto 5: T H, W H, N G, A, E, I, O (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says the letter name, "tee aitch", and says: "The letter 'T H'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "this", never "duh", and says: "thhhh... this."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "double you aitch", and says: "The letter 'W H'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "whale", never "huh", and says: "wuh, wuh, whale."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "en jee", and says: "The letter 'N G'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "ring", never "nuh", and says: "ring... nggg."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "cake", never "aaa", and says: "cake... ayyy."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "ee", and says: "The letter 'E'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "tree", never "eh", and says: "tree... eeee."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "eye", and says: "The letter 'I'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "bike", never "ih", and says: "bike... eye."
[Silence, one second.]
Tutto (voiced by @Audio1) says the letter name, "oh", and says: "The letter 'O'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "boat", never "ah", and says: "boat... ohhh."
[Silence, one second.]
```

### Tutto 6: U (7 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Tutto (voiced by @Audio1, same girl, confident, cheerful, unhurried) says the letter name, "you", and says: "The letter 'U'."
[Silence, one second.]
Tutto (voiced by @Audio1) makes the sound in "blue", never "uh", and says: "blue... oooo."
[Silence, one second.]
```

## Reello

Reference `8aAjF0rIrU`. 6 generations, 259 s, about 2331 credits.

### Reello 1: A, B, C, D, E, F, G (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "apple", never "ay", and says: "aaaa... apple."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "bee", and says: "The letter 'B'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "ball", never "buh", and says: "b, b, ball."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "see", and says: "The letter 'C'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "cat", never "kuh", and says: "k, k, cat."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "dee", and says: "The letter 'D'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "dog", never "duh", and says: "d, d, dog."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ee", and says: "The letter 'E'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "egg", never "ee", and says: "eh... egg."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "eff", and says: "The letter 'F'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "fish", never "fuh", and says: "ffff... fish."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "jee", and says: "The letter 'G'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "goat", never "guh", and says: "g, g, goat."
[Silence, one second.]
```

### Reello 2: H, I, J, K, L, M, N (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says the letter name, "aitch", and says: "The letter 'H'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "hat", never "huh", and says: "hhhh... hat."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "eye", and says: "The letter 'I'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "itch", never "eye", and says: "ih... itch."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "jay", and says: "The letter 'J'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "jam", never "juh", and says: "j, j, jam."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "kay", and says: "The letter 'K'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "kite", never "kuh", and says: "k, k, kite."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "el", and says: "The letter 'L'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "leaf", never "luh", and says: "llll... leaf."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "em", and says: "The letter 'M'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "moon", never "muh", and says: "mmmm... moon."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "en", and says: "The letter 'N'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "nest", never "nuh", and says: "nnnn... nest."
[Silence, one second.]
```

### Reello 3: O, P, Q, R, S, T, U (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says the letter name, "oh", and says: "The letter 'O'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "octopus", never "oh", and says: "ah... octopus."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "pee", and says: "The letter 'P'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "pan", never "puh", and says: "p, p, pan."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "cue", and says: "The letter 'Q'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "queen", never "kwuh", and says: "kw, kw, queen."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ar", and says: "The letter 'R'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "red", never "ruh", and says: "rrrr... red."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ess", and says: "The letter 'S'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "sun", never "suh", and says: "ssss... sun."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "tee", and says: "The letter 'T'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "top", never "tuh", and says: "t, t, top."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "you", and says: "The letter 'U'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "up", never "you", and says: "uh... up."
[Silence, one second.]
```

### Reello 4: V, W, X, Y, Z, S H, C H (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says the letter name, "vee", and says: "The letter 'V'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "van", never "vuh", and says: "vvvv... van."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "double you", and says: "The letter 'W'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "web", never "double you", and says: "wuh, wuh, web."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ex", and says: "The letter 'X'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "box", never "ex", and says: "box... ks."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "why", and says: "The letter 'Y'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "yes", never "why", and says: "yuh, yuh, yes."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "zee", and says: "The letter 'Z'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "zip", never "zuh", and says: "zzzz... zip."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ess aitch", and says: "The letter 'S H'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "ship", never "shuh", and says: "shhhh... ship."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "see aitch", and says: "The letter 'C H'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "chip", never "chuh", and says: "ch, ch, chip."
[Silence, one second.]
```

### Reello 5: T H, T H, W H, N G, A, E, I (49 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says the letter name, "tee aitch", and says: "The letter 'T H'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "thumb", never "tuh", and says: "thhhh... thumb."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "tee aitch", and says: "The letter 'T H'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "this", never "duh", and says: "thhhh... this."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "double you aitch", and says: "The letter 'W H'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "whale", never "huh", and says: "wuh, wuh, whale."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "en jee", and says: "The letter 'N G'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "ring", never "nuh", and says: "ring... nggg."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ay", and says: "The letter 'A'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "cake", never "aaa", and says: "cake... ayyy."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "ee", and says: "The letter 'E'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "tree", never "eh", and says: "tree... eeee."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "eye", and says: "The letter 'I'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "bike", never "ih", and says: "bike... eye."
[Silence, one second.]
```

### Reello 6: O, U (14 s)

```text
[Dry, close, natural voice recording. No music, no sound effects, no echo. A full second of silence after every line.]
[Reading lesson. Speak only the words after "says". Never read these brackets aloud.]
Reello (voiced by @Audio1, same boy, slightly raspy, mischievous, unhurried) says the letter name, "oh", and says: "The letter 'O'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "boat", never "ah", and says: "boat... ohhh."
[Silence, one second.]
Reello (voiced by @Audio1) says the letter name, "you", and says: "The letter 'U'."
[Silence, one second.]
Reello (voiced by @Audio1) makes the sound in "blue", never "uh", and says: "blue... oooo."
[Silence, one second.]
```

All three: 777 s, about 6993 credits before retakes (estimated at 9 credits a second).

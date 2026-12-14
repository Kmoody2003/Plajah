// Vesper's dance-floor songs for Pulse 8.3 (seed set 2026-12-13), gated by scripts/singer/gatePulseSeeds.ts.
// Each section is sung once; the Pulse arranger places verse/chorus/bridge stems over a new band each airing.
import type { SongLyrics } from './lyricGates';

export interface PulseSongDoc {
  id: string; title: string; singer: 'vesper'; lyrics: SongLyrics; form: 'dance-vcvb';
  /** The genre it was written for (any 4/4 style can carry it). */
  genre: string; gateScore: number; approved: boolean; createdAt: string;
}

export const PULSE_SONGS: PulseSongDoc[] = [
  {
    "id": "ps-hold-the-light",
    "title": "Hold the Light",
    "singer": "vesper",
    "lyrics": {
      "title": "Hold the Light",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "The train is late on Fulton Line",
            "the platform hums below",
            "a stranger hands me half her song",
            "and both of us know"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Hold the light a little longer",
            "the city's waking slow",
            "hold the light and I will find you",
            "wherever lights still glow"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "We count the windows going gold",
            "we lose the names of streets",
            "the bass is shaking through the floor",
            "in time with both our beats"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "And if the morning takes the room",
            "and the music fades to gray",
            "I'll keep a little fire here",
            "to show you on the way"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "deep-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.587Z"
  },
  {
    "id": "ps-sunrise-on-the-water",
    "title": "Sunrise on the Water",
    "singer": "vesper",
    "lyrics": {
      "title": "Sunrise on the Water",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "We drove all night along the coast",
            "the radio was low",
            "you said the sea is made of time",
            "and time is moving slow"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Sunrise on the water",
            "a fire on the sea",
            "sunrise on the water",
            "come running back to me"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The gulls are calling out our names",
            "the sand is cold and pale",
            "I'd trade a thousand city nights",
            "to watch your morning sail"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Every wave is a promise",
            "every promise finds the shore",
            "every shore becomes a story",
            "and I want to tell you more"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "trance",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.589Z"
  },
  {
    "id": "ps-neon-prayer",
    "title": "Neon Prayer",
    "singer": "vesper",
    "lyrics": {
      "title": "Neon Prayer",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "Under the bridge the engines hum",
            "the river keeps its pace",
            "a thousand faces in the dark",
            "and every one a grace"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "This is my neon prayer",
            "sung to the midnight air",
            "I lift my hands in neon prayer",
            "and find you standing there"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The signal lights go red to green",
            "the rain begins to fall",
            "we're strangers moving as one crowd",
            "inside the concrete hall"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Turn it up and let it rise",
            "let it carry us away",
            "turn it up until the night",
            "becomes another day"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "melodic-techno",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.589Z"
  },
  {
    "id": "ps-gold-dust",
    "title": "Gold Dust",
    "singer": "vesper",
    "lyrics": {
      "title": "Gold Dust",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "My mother danced in market rows",
            "with baskets on her head",
            "she sang the songs her mother sang",
            "to keep the children fed"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Gold dust on our feet",
            "the drums are calling loud",
            "gold dust in the heat",
            "we're dancing through the crowd"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "Now I live in a northern town",
            "the winters long and gray",
            "but when the drummer finds the one",
            "her voice comes back to play"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Clap your hands for those before us",
            "clap your hands for those to come",
            "every step a thread of story",
            "every heart a beating drum"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "afro-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.590Z"
  },
  {
    "id": "ps-afterglow-avenue",
    "title": "Afterglow Avenue",
    "singer": "vesper",
    "lyrics": {
      "title": "Afterglow Avenue",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "The diner sign is blinking pink",
            "the jukebox wants a dime",
            "you spin me underneath the lights",
            "we're dancing out of time"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Down on Afterglow Avenue",
            "the night is never through",
            "meet me on Afterglow Avenue",
            "I'm saving one for you"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The traffic hums a rhythm low",
            "the moon is chrome and blue",
            "the boys are leaning on their cars",
            "the girls are dancing too"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Turn the radio to the station",
            "where the summer never ends",
            "every song a little story",
            "every stranger turns to friends"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "french-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.590Z"
  },
  {
    "id": "ps-satellite-heart",
    "title": "Satellite Heart",
    "singer": "vesper",
    "lyrics": {
      "title": "Satellite Heart",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "I sent a signal into space",
            "a little blinking light",
            "I didn't know if you were there",
            "to answer me tonight"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Satellite heart",
            "spinning in the dark",
            "satellite heart",
            "you found me with a spark"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "Ten thousand miles of empty sky",
            "a call across the blue",
            "and every turn around the world",
            "is bringing me to you"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "If you hear me, sing it back",
            "if you feel it, let it show",
            "we are orbits in the night",
            "and we're never letting go"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "future-bass",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.591Z"
  },
  {
    "id": "ps-runaway-morning",
    "title": "Runaway Morning",
    "singer": "vesper",
    "lyrics": {
      "title": "Runaway Morning",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "Your text came through at half past four",
            "the street was blue and still",
            "I grabbed my coat and caught the bus",
            "up over Tower Hill"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "It's a runaway morning",
            "and nothing's holding me",
            "a runaway morning",
            "the sky's an open sea"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The bakery is lifting doors",
            "the pigeons own the square",
            "you're waiting by the fountain steps",
            "with sunlight in your hair"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Don't look back at yesterday",
            "it's a story told and done",
            "all we've got is this right here",
            "and the rising of the sun"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "uk-garage",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.591Z"
  },
  {
    "id": "ps-paper-planes",
    "title": "Paper Planes",
    "singer": "vesper",
    "lyrics": {
      "title": "Paper Planes",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "We folded letters into wings",
            "on summer roofs at eight",
            "and threw our wishes at the sky",
            "too young to want to wait"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Paper planes over the city",
            "carry what we couldn't say",
            "paper planes over the city",
            "drifting slowly far away"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "Now you live beside the ocean",
            "I'm still beside the track",
            "but every time I see the roofs",
            "I fold a letter back"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Every wish we ever made",
            "is flying somewhere still",
            "every word I never said",
            "is landing on your sill"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "melodic-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.591Z"
  },
  {
    "id": "ps-fever-tide",
    "title": "Fever Tide",
    "singer": "vesper",
    "lyrics": {
      "title": "Fever Tide",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "The room is moving like the sea",
            "the lights are spinning red",
            "the drummer and the bass agree",
            "on every word unsaid"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Ride the fever tide",
            "nowhere left to hide",
            "ride the fever tide",
            "we're moving side by side"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "Your hands are up, your eyes are closed",
            "the floor is warm and bright",
            "the night has handed us a key",
            "and we will use it right"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Higher, higher, feel it climbing",
            "higher, higher, here it comes",
            "every heartbeat, every hand",
            "joining in the sound of drums"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "tech-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.592Z"
  },
  {
    "id": "ps-lighthouse",
    "title": "Lighthouse",
    "singer": "vesper",
    "lyrics": {
      "title": "Lighthouse",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "The storm came in across the bay",
            "the boats were running blind",
            "and on the rocks a single beam",
            "kept turning, true and kind"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Be my lighthouse",
            "when the night is long",
            "be my lighthouse",
            "I will be your song"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "I've sailed through every kind of dark",
            "I've lost my way before",
            "but when I see you on the hill",
            "I know I'll reach the shore"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Turn around and turn around",
            "sweep the water with your flame",
            "every circle that you make",
            "is a light that calls my name"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "trance",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.596Z"
  },
  {
    "id": "ps-midnight-market",
    "title": "Midnight Market",
    "singer": "vesper",
    "lyrics": {
      "title": "Midnight Market",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "The lanterns string across the lane",
            "the mangoes piled up high",
            "an old man plays a worn guitar",
            "beneath a purple sky"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Meet me at the midnight market",
            "where the music never sleeps",
            "meet me at the midnight market",
            "every secret that it keeps"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "A girl is selling paper stars",
            "a boy sells bottled rain",
            "and every stall has got a song",
            "it hums along the chain"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Trade a story for a story",
            "trade a dance for one more dance",
            "when the lanterns start to flicker",
            "take your partner, take your chance"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "organic-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.596Z"
  },
  {
    "id": "ps-echoes-in-blue",
    "title": "Echoes in Blue",
    "singer": "vesper",
    "lyrics": {
      "title": "Echoes in Blue",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "I hear you in the empty halls",
            "a voice inside the stone",
            "the rhythm keeps on turning round",
            "I'm never quite alone"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Echoes in blue",
            "coming back to you",
            "echoes in blue",
            "every word is true"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The subway sings beneath the street",
            "a low and steady sound",
            "and every step I take tonight",
            "is echoing around"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Call me once and I will answer",
            "call me twice and I will run",
            "call me in the deep of winter",
            "I'll be coming with the sun"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "dub-techno",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.597Z"
  },
  {
    "id": "ps-rooftop-summer",
    "title": "Rooftop Summer",
    "singer": "vesper",
    "lyrics": {
      "title": "Rooftop Summer",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "We carried chairs up seven floors",
            "a speaker and a fan",
            "the city opened like a book",
            "we didn't need a plan"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Rooftop summer",
            "never let it end",
            "rooftop summer",
            "my city, my friend"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The water tower caught the sun",
            "the pigeons danced in rows",
            "we wrote our names in chalk and paint",
            "where only summer goes"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "When the winter comes to find us",
            "when the windows freeze to white",
            "I will close my eyes and listen",
            "for the speaker in the night"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "future-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.597Z"
  },
  {
    "id": "ps-signal-fire",
    "title": "Signal Fire",
    "singer": "vesper",
    "lyrics": {
      "title": "Signal Fire",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "From every hill a light goes up",
            "from every town a call",
            "we're coming home from far away",
            "to gather one and all"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Light the signal fire",
            "lift it high and higher",
            "light the signal fire",
            "sing it like a choir"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The roads are long, the night is cold",
            "the wind is at our back",
            "but every voice we pass is singing",
            "along the winding track"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "One by one and then together",
            "hand by hand across the land",
            "we are many, we are rising",
            "we are more than we had planned"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "progressive",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.597Z"
  },
  {
    "id": "ps-slow-motion-city",
    "title": "Slow Motion City",
    "singer": "vesper",
    "lyrics": {
      "title": "Slow Motion City",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "The rain is falling soft as sand",
            "the taxis glide like boats",
            "a saxophone across the way",
            "is holding all its notes"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Slow motion city",
            "let the hours go by",
            "slow motion city",
            "the moon is in your eye"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The baker's lights are coming on",
            "the bridges turning pale",
            "we're walking home in borrowed coats",
            "like heroes in a tale"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Nobody's racing tonight",
            "nobody's late for the train",
            "all of the hours are ours",
            "all of the streets in the rain"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "chill-house",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.598Z"
  },
  {
    "id": "ps-aurora-line",
    "title": "Aurora Line",
    "singer": "vesper",
    "lyrics": {
      "title": "Aurora Line",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "We drove beyond the final town",
            "where all the roads were white",
            "and stopped the car to watch the sky",
            "turn green and gold and bright"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Ride the Aurora Line",
            "across the frozen sky",
            "ride the Aurora Line",
            "and never wonder why"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "Your breath was clouding on the glass",
            "your hand was warm and kind",
            "you said that we were standing still",
            "and left the world behind"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "If the world forgets our names",
            "if the summer never comes",
            "I will find you in the colors",
            "I will hear you in the drums"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "melodic-trance",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.598Z"
  },
  {
    "id": "ps-weightless",
    "title": "Weightless",
    "singer": "vesper",
    "lyrics": {
      "title": "Weightless",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "I left my worries on the stairs",
            "I left my phone at home",
            "the bass came rolling through the dark",
            "and I was not alone"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "I'm weightless, I'm weightless",
            "the floor is falling away",
            "I'm weightless, I'm weightless",
            "and I'm not coming down today"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The drums are running like a stream",
            "the lights are running too",
            "I close my eyes and let it go",
            "and all of it comes through"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Lift me up and let me drift",
            "catch me just before the ground",
            "I can feel the music lift",
            "everything I've ever found"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "liquid-dnb",
    "gateScore": 95,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.598Z"
  },
  {
    "id": "ps-kingdom-of-strangers",
    "title": "Kingdom of Strangers",
    "singer": "vesper",
    "lyrics": {
      "title": "Kingdom of Strangers",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "We met beneath the railway arch",
            "nobody knew a name",
            "we passed a water bottle round",
            "and nobody to blame"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Kingdom of strangers",
            "dancing in the dark",
            "kingdom of strangers",
            "every one a spark"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The woman at the decks was shy",
            "she hid behind her hair",
            "but every record that she played",
            "was answering a prayer"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "When the morning finds the doorway",
            "we'll go home a different way",
            "nobody will know our stories",
            "but we'll keep them every day"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "melodic-techno",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.599Z"
  },
  {
    "id": "ps-daylight-saving",
    "title": "Daylight Saving",
    "singer": "vesper",
    "lyrics": {
      "title": "Daylight Saving",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "You moved the clocks an hour back",
            "and gave the night to me",
            "we spent it dancing in the hall",
            "as quiet as could be"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Daylight saving",
            "an hour that we stole",
            "daylight saving",
            "it's living in my soul"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "The neighbors never heard a thing",
            "the radio was low",
            "you taught me how to turn and dip",
            "and how to let it go"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Every year I wait for autumn",
            "every year I set the clock",
            "back one hour, back to you",
            "and the whole world has to stop"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "uk-garage",
    "gateScore": 95,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.599Z"
  },
  {
    "id": "ps-open-road-hymn",
    "title": "Open Road Hymn",
    "singer": "vesper",
    "lyrics": {
      "title": "Open Road Hymn",
      "sections": [
        {
          "label": "verse",
          "lines": [
            "We packed the car before the dawn",
            "the coffee and the maps",
            "my brother's elbow out the glass",
            "the music on our laps"
          ]
        },
        {
          "label": "chorus",
          "lines": [
            "Sing the open road hymn",
            "let the engine hum",
            "sing the open road hymn",
            "for the miles to come"
          ]
        },
        {
          "label": "verse",
          "lines": [
            "We crossed a river wide as sky",
            "we slept beneath a pine",
            "we stopped in every little town",
            "that didn't have a sign"
          ]
        },
        {
          "label": "bridge",
          "lines": [
            "Every mile a little verse",
            "every town a little rhyme",
            "when the journey's at its end",
            "we will sing it one more time"
          ]
        }
      ]
    },
    "form": "dance-vcvb",
    "genre": "progressive",
    "gateScore": 100,
    "approved": true,
    "createdAt": "2026-12-13T22:47:36.600Z"
  }
];

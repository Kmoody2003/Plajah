// Applause between tunes on 8.9: real recorded audiences, not synthesized noise (the procedural
// applause in opus/broadcastHost.ts read as running water against the physical band).
//
// Takes are cut from public-domain / CC0 recordings on Wikimedia Commons (no credit required):
//   "Applause i.ogg", "Applause ii.ogg" (thore, public domain), "277021 sandermotions
//   applause-2.wav" (CC0, De Doelen, Rotterdam), "619016 mrrap4food clapping-then-leaving.mp3" (CC0).
// Each take is 4.5-6 s with its own natural swell and a cosine fade, levelled to -20 dBFS RMS over
// its loudest second. Stored at Storage jazz/applause/v1/{id}.mp3.

const BUCKET = 'gen-lang-client-0665118474.firebasestorage.app';
const TOKEN = '1eb7ebf5-ffb6-4b56-8d39-a8a231ffcfea';

export const APPLAUSE_TAKES = {
  /** a full club room, swelling then settling */
  club: ['club-a', 'club-b', 'club-c'],
  /** a bigger house (theatre, ballroom) */
  hall: ['hall-a', 'club-a', 'club-b'],
  /** a late-night cellar: a few tables, warm but quiet */
  polite: ['polite-a', 'polite-b', 'club-c'],
} as const;

type Pool = keyof typeof APPLAUSE_TAKES;

/** How each room applauds: which takes, and how loud against the broadcast-levelled band. */
const ROOM: Record<string, { pool: Pool; level: number }> = {
  'blue-cellar': { pool: 'polite', level: 0.62 },
  'crescent-dance-hall': { pool: 'club', level: 0.72 },
  'marquee-theatre': { pool: 'hall', level: 0.76 },
  'starlight-ballroom': { pool: 'hall', level: 0.78 },
};
const DEFAULT_ROOM = { pool: 'club' as Pool, level: 0.70 };

export function applauseUrl(id: string): string {
  return `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(`jazz/applause/v1/${id}.mp3`)}?alt=media&token=${TOKEN}`;
}

/** The take and level for a room; `pick` (0..1) chooses among the room's takes. */
export function applauseFor(venue: string | undefined, pick: number): { id: string; level: number } {
  const room = (venue && ROOM[venue]) || DEFAULT_ROOM;
  const takes = APPLAUSE_TAKES[room.pool];
  return { id: takes[Math.min(takes.length - 1, Math.floor(pick * takes.length))], level: room.level };
}

const decoded = new Map<string, Promise<AudioBuffer | null>>();

function load(ctx: BaseAudioContext, id: string): Promise<AudioBuffer | null> {
  let p = decoded.get(id);
  if (!p) {
    p = fetch(applauseUrl(id))
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`applause ${r.status}`))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => {
        decoded.delete(id); // try again next time
        return null;
      });
    decoded.set(id, p);
  }
  return p;
}

/** Fetch a room's takes ahead of time (call when a tune starts, so they're ready at its end). */
export function prefetchApplause(ctx: BaseAudioContext, venue: string | undefined): void {
  const room = (venue && ROOM[venue]) || DEFAULT_ROOM;
  for (const id of APPLAUSE_TAKES[room.pool]) void load(ctx, id);
}

/**
 * Play a recorded take for the room. Resolves false when no take could be loaded (the caller
 * can fall back). A slight random pitch and level keep repeats of the same take from matching.
 */
export async function playJazzApplause(ctx: AudioContext, venue: string | undefined, dest: AudioNode = ctx.destination): Promise<boolean> {
  const { id, level } = applauseFor(venue, Math.random());
  const buf = await load(ctx, id);
  if (!buf) return false;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = 0.96 + Math.random() * 0.08;
  const gain = ctx.createGain();
  gain.gain.value = level * (0.85 + Math.random() * 0.3);
  src.connect(gain);
  gain.connect(dest);
  src.start();
  return true;
}

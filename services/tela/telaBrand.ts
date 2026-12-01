// telaBrand — the user-facing names for the Tela canvas and engine.
//
//   Plajah Create  → the hub where every creative tool lives
//   Tutto          → the canvas people create on (CANVAS_BRAND)
//   Telaio         → the engine underneath it (ENGINE_BRAND)
//
// "Tela" is the internal code name (TelaDoc, TelaFrame, telaStore…) and stays
// that way in code, stored data, IDs and logs. Everything a person can SEE
// reads its name from here, so either brand can change in one line without
// touching engine code or saved documents.
//
// Rules:
// - CANVAS_BRAND for anything a person opens, makes, saves or shares:
//   "Open in Tutto", "Tutto document", "your Tutto library".
// - ENGINE_BRAND only for engine credits and capabilities:
//   "Powered by Telaio", "Telaio Document Intelligence", print/PDF producer.
// - Neither in IDs, keys, persisted values, category/filter values,
//   analytics event names or console/log prefixes.
// - Say "document", never "Doc" after a brand ("TelaDoc" sounds like
//   Teladoc, the telehealth company), and don't add "Studio" after the
//   canvas name: Plajah already has dozens of "X Studio" surfaces.

/** The canvas: Italian for "everything" — one canvas that becomes whatever you are making. */
export const CANVAS_BRAND = 'Tutto';

/** The engine: Italian for "loom" — the thing that weaves the canvas. */
export const ENGINE_BRAND = 'Telaio';

/** One line that says what the canvas is. */
export const CANVAS_TAGLINE = 'One canvas, every shape.';

/** The engine credit shown on canvas-powered surfaces. */
export const ENGINE_CREDIT = `Powered by the ${ENGINE_BRAND} Engine`;

// ── Other Plajah brands that sit on the Telaio Engine ──────────────────────
// (Kept here so every user-facing product name lives in one file.)

/** The music engine — Melos, part of the Telaio Engine. */
export const MUSIC_ENGINE_BRAND = `${ENGINE_BRAND} Melos`;

/** The precision suite (CAD, fashion, electronics, BIM) — Italian for "exact". */
export const BUILD_BRAND = 'Esatto';

// telaBrand — the user-facing name (Telaio, Italian for "loom") of the Tela
// document & creative engine.
//
// "Tela" is the engine's internal code name (TelaDoc, TelaFrame, telaStore…)
// and stays that way in code, stored data, IDs and logs. Everything a person
// can SEE should read the product name from here, so the public brand can be
// changed in this one line without touching engine code or saved documents.
//
// Rules:
// - Use TELA_BRAND in UI text, buttons, tooltips, aria labels, prompts,
//   toasts and user-facing error messages.
// - Do NOT use it in IDs, keys, persisted values, category/filter values,
//   analytics event names or console/log prefixes.
// - In UI copy, say "document", never "TelaDoc"/"Tela Doc" — spoken aloud it
//   sounds like Teladoc, the telehealth company.
export const TELA_BRAND = 'Telaio';

// How the cast's names are said aloud. Use this on anything sent to a voice (device speech or a recording script), never on captions.
const SAID: [RegExp, string][] = [
  [/\bTutto\b/g, 'Two Toe'], // "too toe"
  [/\bChora\b/g, 'Kora'], // hard K, as in chorus
  [/\bReello\b/g, 'Ree Low'], // "ree lo"
];

export const spoken = (text: string) => SAID.reduce((t, [name, sound]) => t.replace(name, sound), text);

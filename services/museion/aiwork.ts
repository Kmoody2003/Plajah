// What AI did in a piece of research, and which person checked it. Said plainly, so a paper can carry it and a reader can ask.
export const AI_DID = { EDIT: ['Edited the wording', 'edit the wording'], DRAFT: ['Drafted text', 'draft text'], TRANSLATE: ['Translated', 'translate'], SEARCH: ['Found or summed up papers', 'find or sum up papers'], IDEAS: ['Suggested ideas', 'suggest ideas'], CODE: ['Wrote or fixed code', 'write or fix code'], ANALYSIS: ['Analysed data', 'analyse data'], FIGURE: ['Made a picture', 'make a picture'], OTHER: ['Something else', 'help in another way'] } as const;
export type AiDid = keyof typeof AI_DID;
export const AI_END = { KEPT: ['Right as it was', 'kept it as it was'], FIXED: ['Needed fixing', 'corrected it'], DROPPED: ['Wrong, not used', 'did not use it'] } as const;
export type AiEnd = keyof typeof AI_END;
export interface AiWork { id: string; tool: string; did: AiDid[]; /** where in the work: a section, a file, a figure */ where?: string; by: string; at: number; check?: { by: string; at: number; how: string; end: AiEnd } }

const list = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`), stop = (s: string) => (/[.!?]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);
export const aiLine = (w: Pick<AiWork, 'tool' | 'did' | 'where'>) => `${w.tool} was used to ${list(w.did.map(d => AI_DID[d][1]))}${w.where ? ` (${w.where})` : ''}`;
/** Ready to paste under "Use of AI". It never says something was checked when it was not. */
export function aiStatement(work: AiWork[]): string {
  const used = work.filter(w => w.check?.end !== 'DROPPED'), dropped = work.length - used.length; if (!work.length) return 'No AI tools were used in this work.';
  const lines = used.map(w => `${aiLine(w)}. ${w.check ? `${w.check.by} checked this and ${AI_END[w.check.end][1]}. How: ${stop(w.check.how)}` : 'A person has not checked this yet.'}`);
  if (dropped) lines.push(`${dropped === 1 ? 'One other result' : `${dropped} other results`} from AI tools ${dropped === 1 ? 'was' : 'were'} found to be wrong and left out.`); return `${lines.join(' ')} The authors are responsible for all of the content.`;
}
export const unchecked = (work: AiWork[]) => work.filter(w => !w.check);

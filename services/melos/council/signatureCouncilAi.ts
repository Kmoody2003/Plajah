// Signature Councils — the model path. Asks the Composer or Producer Council a question about a song
// (optionally grounded in a Chora Direct brief) and parses a structured deliberation. Falls back to the
// deterministic review (signatureCouncils.ts) whenever the model is unavailable or answers badly.
//
// The prompt describes each seat by its own name and aesthetic. Real artist names are not sent: the
// seats must speak as themselves, not imitate anyone.
import { callGemini } from '../../geminiService';
import { briefGrounding, type ReviewNote, type SongBrief } from '../direct/songBrief';
import { SIGNATURE_COUNCILS, reviewWithCouncil, type SignatureCouncilId, type SignatureTension } from './signatureCouncils';

export interface SignatureProposal { seatId: string; headline: string; moves: string[] }
export interface SignatureDeliberation {
  council: SignatureCouncilId;
  proposals: SignatureProposal[];
  tensions: string[];
  plan: string[];
  summary: string;
  source: 'ai' | 'local';
}

export function buildSignaturePrompt(council: SignatureCouncilId, ask: string, brief?: SongBrief): string {
  const c = SIGNATURE_COUNCILS[council];
  const seats = c.seats.map((s) => `- ${s.name}, ${s.title} (id ${s.id}): ${s.aesthetic} Signature moves: ${s.signatures.join(' ')} Harmony: ${s.harmony} Rhythm: ${s.rhythm} Avoids: ${s.avoids.join('; ')}. Voice: ${s.voice}`).join('\n');
  return `You are the ${c.name}: eight original personas who each hold a distinct musical philosophy. They propose, disagree out loud, then agree a plan. Each speaks only as themselves; never name or imitate a real artist.
The seats:
${seats}
${brief ? `The song brief:\n${briefGrounding(brief, { maxChars: 2400 })}\n` : ''}Question: ${ask}
Answer ONLY as JSON:
{"proposals":[{"seatId":"<id>","headline":"short","moves":["specific, actionable: bars, BPM, instruments, chords"]}],"tensions":["a real disagreement between two named seats"],"plan":["ranked moves the whole room agrees to"],"summary":"two sentences, no averaging"}
Every seat gives one proposal with 1–3 moves.`;
}

function localDeliberation(council: SignatureCouncilId, ask: string, brief?: SongBrief): SignatureDeliberation {
  const c = SIGNATURE_COUNCILS[council];
  if (!brief) {
    return {
      council,
      proposals: c.seats.map((s) => ({ seatId: s.id, headline: s.title, moves: [s.signatures[0], s.questions[0]] })),
      tensions: [], plan: [],
      summary: `Write a brief in Chora Direct and the ${c.name} will read it bar by bar.`,
      source: 'local',
    };
  }
  const r = reviewWithCouncil(council, brief);
  const by = new Map<string, ReviewNote[]>();
  for (const n of r.notes) by.set(n.from, [...(by.get(n.from) ?? []), n]);
  const proposals = c.seats.map((s) => ({ seatId: s.id, headline: s.title, moves: (by.get(s.id) ?? []).map((n) => n.message) }));
  const plan = r.notes.filter((n) => n.level === 'problem').concat(r.notes.filter((n) => n.level === 'suggest')).slice(0, 5).map((n) => `${n.role.split(' · ')[0]}: ${n.message}`);
  return {
    council, proposals,
    tensions: r.tensions.map((t: SignatureTension) => t.text),
    plan,
    summary: plan.length ? `Read against ${brief.pack.label} at ${brief.bpm} BPM in ${brief.keyName}. Fix the problems first, then pick one signature move to commit to.` : `The brief holds up for this room. Pick one signature move and commit to it.`,
    source: 'local',
  };
}

export async function deliberateSignature(council: SignatureCouncilId, ask: string, brief?: SongBrief): Promise<SignatureDeliberation> {
  try {
    const text = await callGemini(buildSignaturePrompt(council, ask, brief), { temperature: 0.75 });
    const s = String(typeof text === 'string' ? text : ((text as { text?: string })?.text ?? ''));
    const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const o = JSON.parse(fence ? fence[1] : s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
    const ids = new Set(SIGNATURE_COUNCILS[council].seats.map((x) => x.id));
    const proposals: SignatureProposal[] = (Array.isArray(o.proposals) ? o.proposals : [])
      .filter((p: SignatureProposal) => p && ids.has(p.seatId) && Array.isArray(p.moves))
      .map((p: SignatureProposal) => ({ seatId: p.seatId, headline: String(p.headline || ''), moves: p.moves.map(String).slice(0, 3) }));
    if (proposals.length < 4) throw new Error('thin');
    return {
      council, proposals,
      tensions: Array.isArray(o.tensions) ? o.tensions.map(String) : [],
      plan: Array.isArray(o.plan) ? o.plan.map(String) : [],
      summary: String(o.summary || ''),
      source: 'ai',
    };
  } catch {
    return localDeliberation(council, ask, brief);
  }
}

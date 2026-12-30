// Says what AI did and who checked it, in words a journal accepts.
import React, { useMemo, useState } from 'react';
import { AI_DID, AI_END, aiStatement, type AiDid, type AiEnd, type AiWork } from '../../../services/museion/aiwork';

export const AiPanel: React.FC<{ me: string; /** already written down in the project */ known: AiWork[]; onPut: (text: string) => boolean }> = ({ me, known, onPut }) => {
  const [mine, setMine] = useState<AiWork[]>([]), [tool, setTool] = useState(''), [did, setDid] = useState<AiDid[]>([]), [where, setWhere] = useState(''), [how, setHow] = useState(''), [end, setEnd] = useState<AiEnd>('KEPT'), [say, setSay] = useState(''), all = useMemo(() => [...known, ...mine], [known, mine]), text = aiStatement(all);
  const add = () => { setMine(x => [...x, { id: `${Date.now()}`, tool: tool.trim(), did, where: where.trim() || undefined, by: me, at: Date.now(), check: how.trim() ? { by: me || 'An author', at: Date.now(), how: how.trim(), end } : undefined }]); setTool(''); setDid([]); setWhere(''); setHow(''); setEnd('KEPT'); };
  return <>
    <p>Most journals now ask this. Add each AI tool you used and how a person checked its work.</p>{!!known.length && <p>{known.length} came from your project’s record.</p>}
    <label className="tt-label" htmlFor="ai-tool">Tool</label><input data-first id="ai-tool" className="tt-field" value={tool} onChange={e => setTool(e.target.value)} placeholder="For example: ChatGPT, Claude, Copilot" />
    <span className="tt-label" id="ai-did">What it did</span><div className="tt-chips" role="group" aria-labelledby="ai-did">{(Object.keys(AI_DID) as AiDid[]).map(d => <button type="button" key={d} aria-pressed={did.includes(d)} onClick={() => setDid(x => (x.includes(d) ? x.filter(y => y !== d) : [...x, d]))}>{AI_DID[d][0]}</button>)}</div>
    <label className="tt-label" htmlFor="ai-where">Where (if it helps)</label><input id="ai-where" className="tt-field" value={where} onChange={e => setWhere(e.target.value)} placeholder="Introduction, Figure 2" />
    <label className="tt-label" htmlFor="ai-how">How a person checked it</label><input id="ai-how" className="tt-field" value={how} onChange={e => setHow(e.target.value)} placeholder="Leave empty if nobody has yet" />
    {!!how.trim() && <><label className="tt-label" htmlFor="ai-end">What they found</label><select id="ai-end" className="tt-field" value={end} onChange={e => setEnd(e.target.value as AiEnd)}>{(Object.keys(AI_END) as AiEnd[]).map(k => <option key={k} value={k}>{AI_END[k][0]}</option>)}</select></>}
    <div className="tt-line" style={{ marginTop: 12 }}><button type="button" className="tt-act" disabled={!tool.trim() || !did.length} onClick={add}>Add this tool</button></div>
    <h3>Your statement</h3><p style={{ userSelect: 'text' }}>{text}</p><div className="tt-line"><button type="button" className="tt-act main" onClick={() => setSay(onPut(text) ? 'Placed.' : 'Click in your text where it goes, then try again.')}>Put in the text</button>{!!mine.length && <button type="button" className="tt-act" onClick={() => setMine([])}>Start again</button>}</div><p role="status">{say}</p>
  </>;
};

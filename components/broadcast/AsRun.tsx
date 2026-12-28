// What really went out on a day, to look at and to keep.
import React, { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Input } from '../ui';
import { Sheet } from './Sheet';
import { saveFile } from './ListSheet';
import './weekPlanner.css';
import { airedCsv, dayHere, showings, type Showing } from '../../services/fast/aired';
import { clock, span, type Desk } from '../../services/playout/controlRoom';

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`; const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const AsRun: React.FC<{ desk: Pick<Desk, 'asrun'>; name: string; onClose: () => void }> = ({ desk, name, onClose }) => {
  const [day, setDay] = useState(today); const [got, setGot] = useState<{ day: string; l: Showing[] } | null>(null); const [e, setE] = useState(''); const [all, setAll] = useState(false);
  useEffect(() => { let on = true; setE(''); setAll(false); const { since, until, logs } = dayHere(day); Promise.all(logs.map((d) => desk.asrun(d))).then((x) => on && setGot({ day, l: showings(x, since, until) })).catch((x) => on && setE(x?.message || 'The log did not come.')); return () => { on = false; }; }, [day, desk]);
  const l = got?.day === day ? got.l : null; const sum = useMemo(() => { if (!l) return null; const n = (k: Showing['kind']) => l.filter((r) => r.kind === k); return { shows: n('programme').length, ads: n('advert').length, empty: n('nothing').reduce((a, r) => a + r.to - r.from, 0) }; }, [l]);
  return <Sheet title="What aired" sub={sum ? l!.length ? `${plural(sum.shows, 'piece')} of film, ${plural(sum.ads, 'advert')}${sum.empty >= 1000 ? `, ${span(sum.empty)} with nothing planned` : ''}` : 'Nothing aired that day' : 'From the server’s own log'} onClose={onClose} foot={<Button variant="primary" icon={<Download />} disabled={!l?.length} onClick={() => saveFile(`${name.replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} aired ${day}.csv`, airedCsv(l!), 'text/csv')}>Save as a spreadsheet</Button>}>
    <Input label="Day" type="date" max={today()} value={day} onChange={(x) => x.target.value && setDay(x.target.value)} />{e && <p className="cr-warn" role="alert">{e}</p>}
    {l && <ul className="ls-rows as-rows">{(all ? l : l.slice(0, 100)).map((r) => <li key={r.from} data-k={r.kind}><time className="cr-num cr-soft">{clock(r.from)}</time><span>{r.title}{r.kind === 'advert' && <small className="cr-soft"> Advert</small>}</span><span className="cr-num cr-soft">{r.still ? 'On air' : span(r.to - r.from)}</span></li>)}</ul>}{l && l.length > 100 && !all && <Button size="sm" variant="ghost" onClick={() => setAll(true)}>Show all {l.length}</Button>}</Sheet>;
};
export default AsRun;

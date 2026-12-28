// The page an alert or an invitation opens: ?view=oncall&c=<channel>[&join=<code>]. No app around it: it must open fast.
import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth } from '../../services/firebase';
import { watchOf } from '../../services/playout/watchClient';
import { Button } from '../ui';
import OnCall from './OnCall';

const OnCallPage: React.FC = () => {
  const [q] = useState(() => new URLSearchParams(location.search)); const api = useMemo(() => watchOf(q.get('c') ?? ''), [q]); const [u, setU] = useState<User | null | undefined>(undefined); const [name, setName] = useState(''); useEffect(() => onAuthStateChanged(auth, setU), []);
  return <main className="cr oc-page"><div className="cr-in"><header><span className="cr-eyebrow">Alerts</span><h1>{name || 'Your channel'}</h1></header>{u === undefined ? <p className="cr-soft">Opening…</p> : u && !u.isAnonymous ? <OnCall key={u.uid} api={api} code={q.get('join') ?? undefined} onName={setName} /> : <section className="oc-join"><h2>Sign in to Plajah first</h2><p className="cr-soft">Sign in with your own account, then come back to this page.</p><Button variant="primary" onClick={() => window.open('/', '_blank', 'noopener')}>Open Plajah</Button><Button variant="ghost" onClick={() => location.reload()}>I’ve signed in</Button></section>}</div></main>;
};
export default OnCallPage;

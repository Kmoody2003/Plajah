// On-air lab: ?age=toddler|prek|k2 joins the channel; ?book=moon-blanket (&page=3) plays one Living Book.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import AlphaFeedback from '../../components/tv/AlphaFeedback';
import KidsChannelPlayer from '../../components/tv/KidsChannelPlayer';
import StoryTime from '../../components/tv/kids/StoryTime';
import { onAir } from '../../services/kids/channel';
import type { StoryBookId } from '../../services/kids/storyTime';
import type { Age } from '../../services/kids/types';

const q = new URLSearchParams(location.search);
const age = (q.get('age') ?? 'toddler') as Age;
const book = q.get('book') as StoryBookId | null;

const Lab: React.FC = () => {
  const [on, setOn] = useState(false);
  const [note, setNote] = useState('');
  const [ended, setEnded] = useState(false);
  // browsers only allow sound after a press, which on a TV is the press that tunes in
  if (!on) {
    const now = onAir(age, Date.now());
    return <button style={{ position: 'absolute', inset: 0, border: 0, background: '#140f26', color: '#fff', font: '800 28px Outfit', cursor: 'pointer' }} onClick={() => setOn(true)}>
      {book ? `Read ${book}` : `Tune in: ${age} · now ${now.programme.title}`}
    </button>;
  }
  if (!book) return <><KidsChannelPlayer age={age} /><AlphaFeedback channelNumber={{ toddler: '8.5', prek: '8.6', k2: '8.7' }[age]} channelName={age} forGrownups /></>;
  return <>
    <StoryTime book={book} startPage={Number(q.get('page') ?? 0)} onPage={(p, of) => setNote(`page ${p} of ${of}`)} onDone={() => { setNote('finished'); setEnded(true); }} />
    {ended && <button style={{ position: 'fixed', inset: 0, border: 0, background: '#140f26', color: '#fff', font: '800 28px Outfit', cursor: 'pointer' }} onClick={() => location.assign(`?book=${book}`)}>The end. Read again</button>}
    <span id="note" style={{ position: 'fixed', left: 8, bottom: 8, color: '#cfc6dd' }}>{note}</span>
  </>;
};
createRoot(document.getElementById('root')!).render(<Lab />);

// The real Plajah Pixels studio, on its own page. ?player=1 opens it the way the Plajah player does, with a two-song list.
import React, { useMemo, useState } from 'react'; import { createRoot } from 'react-dom/client';
import '../../index.css';
import Studio from '../../components/plajahPixels/PlajahPixelsStudio';
const LIST = [{ id: 'a', title: 'First Light', artist: 'Lab' }, { id: 'b', title: 'Second Wind', artist: 'Lab' }];
function Player() {
  const [n, setN] = useState(0), [on, setOn] = useState(false), [open, setOpen] = useState(true), analyser = useMemo(() => new AudioContext().createAnalyser(), []), t = LIST[n];
  const platform: any = { analyser, isPlaying: on, currentTime: 12, duration: 200, volume: .7, currentTrackTitle: t.title, currentCaption: '', lrcLyrics: '', mediaImages: [], tracklist: LIST, currentTrackId: t.id, togglePlay: () => setOn(v => !v), seek() {}, setVolume() {}, next: () => setN(1), prev: () => setN(0), onSelectTrack: (id: string) => setN(LIST.findIndex(x => x.id === id)), onClose: () => setOpen(false) };
  return open ? <Studio platform={platform} /> : <p id="closed">Closed</p>;
}
createRoot(document.getElementById('root')!).render(<div style={{ height: '100vh' }}>{location.search.includes('player') ? <Player /> : <Studio {...({} as any)} />}</div>); (window as any).ready = true;

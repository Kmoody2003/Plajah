/**
 * Kith Party online room panel (setup screen, in place of "Let's play"): Quick Match, Create Room (6-letter code), Join Room,
 * then the room itself: who's in, which Kith each picked, their ping, and for the host the Start button for the game and course
 * chosen on the setup screen. Everyone else sees the host's choice.
 */
import React, { useEffect, useState } from 'react';
import { Play, Users, Wifi, X } from 'lucide-react';
import { characterById, portrait } from '../catalog';
import { kithOnline, KithOnline, type KithLobby } from './kithOnline';
import type { KithMatchConfig } from './kithGames';

const GAME_NAMES: Record<string, string> = { circuit: 'Kith Racing', crystals: 'Crystal Scramble', rhythm: "Chora's Beat Garden", kombat: 'Kart Kombat', tennis: 'Kith Tennis' };

export function OnlinePanel({ character, settings, gameName }: { character: string; settings: Partial<KithMatchConfig> & { game: KithMatchConfig['game'] }; gameName: string }) {
  const [lobby, setLobby] = useState<KithLobby>(kithOnline.lobby);
  const [code, setCode] = useState('');
  useEffect(() => kithOnline.subscribe(setLobby), []);
  useEffect(() => { kithOnline.myCharacter = character; if (lobby.mySeat >= 0) kithOnline.pick(character); }, [character, lobby.mySeat]);
  const inRoom = lobby.status === 'lobby' || lobby.status === 'playing';
  const host = inRoom && lobby.mySeat === lobby.hostSeat;
  /* the host's setup choices are what the room will play */
  useEffect(() => { if (host) kithOnline.setSettings(settings); }, [host, settings.game, settings.course, settings.rhythmSong, settings.rhythmDiff, settings.tennisFormat]);
  const here = lobby.players.filter(p => p.connected);
  const shown = host ? settings : lobby.settings;
  const shownName = host ? gameName : shown.game ? GAME_NAMES[shown.game] ?? shown.game : 'the host’s pick';
  const tooMany = (shown.game === 'tennis' && here.length > 2);

  if (!KithOnline.signedIn()) return <div className="kp-online"><p className="kp-fair-play"><Wifi size={15} /> Sign in to Plajah to race friends online. Local play needs no account.</p></div>;

  if (!inRoom) return <div className="kp-online">
    <div className="kp-online-row">
      <button className="kp-button kp-primary" disabled={lobby.status === 'searching'} onClick={() => void kithOnline.quick()}><Users size={16} /> Quick Match</button>
      <button className="kp-button" disabled={lobby.status === 'searching'} onClick={() => void kithOnline.create()}>Create Room</button>
    </div>
    <div className="kp-online-row">
      <input className="kp-online-code" aria-label="Room code" maxLength={6} placeholder="ROOM CODE" value={code} onChange={e => setCode(e.target.value.toUpperCase())} onKeyDown={e => { if (e.key === 'Enter') void kithOnline.join(code); }} />
      <button className="kp-button" disabled={lobby.status === 'searching'} onClick={() => void kithOnline.join(code)}>Join Room</button>
    </div>
    {lobby.message && <p className="kp-fair-play" role="status">{lobby.message}{lobby.status === 'searching' && <button className="kp-text-link" onClick={() => kithOnline.leave()}> Cancel</button>}</p>}
    <p className="kp-no-account">Quick Match pairs you with one other player and counts toward your Gamer Network rating. Rooms hold up to four friends.</p>
  </div>;

  return <div className="kp-online">
    <div className="kp-online-head">
      <span className="kp-eyebrow">{lobby.rated ? 'QUICK MATCH · RATED' : 'ROOM'}</span>
      {lobby.code && <b className="kp-online-roomcode" aria-label={'Room code ' + lobby.code}>{lobby.code}</b>}
      <button className="kp-icon" aria-label="Leave the room" onClick={() => kithOnline.leave()}><X size={16} /></button>
    </div>
    <ul className="kp-online-players">
      {lobby.players.map(p => <li key={p.seat} className={p.connected ? '' : 'away'}>
        <img src={portrait(characterById(p.character))} alt="" />
        <span><b>{p.name}{p.me ? ' (you)' : ''}</b><small>{characterById(p.character).name}{p.seat === lobby.hostSeat ? ' · host' : ''}{!p.connected ? ' · reconnecting' : ''}</small></span>
        {!p.me && p.ping != null && <em>{p.ping} ms</em>}
      </li>)}
      {Array.from({ length: Math.max(0, (lobby.rated ? 2 : 4) - lobby.players.length) }, (_, i) => <li key={'open' + i} className="open"><span><small>Open seat{lobby.code ? ' · share the code' : ''}</small></span></li>)}
    </ul>
    <p className="kp-fair-play">Next up: <b>{shownName}</b>{shown.game === 'circuit' && shown.course ? ' · ' + shown.course.replace(/-/g, ' ') : ''}. Pick your Kith on the left. {here.length < 4 && shown.game !== 'tennis' ? 'Bots fill the open spots.' : ''}</p>
    {tooMany && <p className="kp-fair-play" role="alert">Tennis online is one against one. Pick another game for {here.length} players.</p>}
    {host
      ? <button className="kp-button kp-primary" disabled={here.length < 2 || tooMany} onClick={() => kithOnline.start(settings)}>{here.length < 2 ? 'Waiting for players…' : <>Start for everyone <Play size={17} fill="currentColor" /></>}</button>
      : <p className="kp-no-account">The host starts the round.</p>}
    {lobby.message && <p className="kp-fair-play" role="status">{lobby.message}</p>}
  </div>;
}

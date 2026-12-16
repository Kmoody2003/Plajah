import { voiceVesperSession } from './vesperVoicing';
import { accompanySinger, type VocalTone } from './accompanySinger';
import { VESPER } from './voices';
import { PULSE_SONGS } from './pulseSongs';
import { GENRE_TO_STYLES, PULSE_SONG_MUSIC, stemLayout } from './pulseSongMusic';
import { generatePulseTrack, makeStandalonePlan } from '../pulse/trackGenerator';
import { toCamelot } from '../pulse/harmony';
import type { PulseStyleId } from '../pulse/styles';

export function arrangeVesperSong(songId: string, seed: number, style?: PulseStyleId, score: readonly VocalTone[] = []) {
  const song = PULSE_SONGS.find(s => s.id === songId && s.approved && s.singer === VESPER.id);
  const music = PULSE_SONG_MUSIC[songId];
  if (!song || !music) throw new Error('Missing approved Vesper chart for ' + songId);
  const styleId = style ?? GENRE_TO_STYLES[song.genre]?.[0] as PulseStyleId;
  if (!styleId) throw new Error('No session style for ' + song.genre);
  const plan = makeStandalonePlan({ seed, styleId, bpm: music.bpm, keyPc: music.keyPc });
  const track = generatePulseTrack({
    ...plan, scaleId: music.mode, camelot: toCamelot(music.keyPc, music.mode),
  }, { vocalSong: {
    charts: music.charts, stem: stemLayout(music),
    vocalist: { id: VESPER.id, name: VESPER.name, voice: VESPER.voices[music.voice].id, songId },
  } });
  if (score.length) accompanySinger(track, score);
  voiceVesperSession(track);
  track.title = song.title;
  return track;
}

// Kids channel lab: plays the pilot segments. ?seg=shapes picks one, ?seed=3 its numbers and order; ?beat=12&t=1.5 opens a still.
import { SEGMENTS } from '../../services/kids/segments';
import { DIALOGUE_SEED } from '../../services/kids/voice';
import { beatSeconds } from '../../services/kids/types';
import { remoteAction } from '../../services/kids/remote';
import { SegmentPlayer } from '../../components/tv/kids/segmentPlayer';
import { ViewerPicker } from '../../components/tv/kids/viewerPicker';
import { newSession, record, summarize, type Session, type Viewer } from '../../services/kids/sessionStats';

// stand-ins: on a signed-in TV these are the guardian's child accounts
const SAMPLE_VIEWERS: Viewer[] = [
  { id: 'sample-ava', name: 'Ava', kind: 'child' }, { id: 'sample-ben', name: 'Ben', kind: 'child' },
  { id: 'together', name: 'All of us', kind: 'together' }, { id: 'guest', name: 'Just watch', kind: 'guest' },
];
const STORE = 'kids-lab.session';

const q = new URLSearchParams(location.search);
const seed = Number(q.get('seed') ?? DIALOGUE_SEED);
const stage = document.getElementById('stage') as HTMLCanvasElement;
const info = document.getElementById('info')!;
const $ = (id: string) => document.getElementById(id) as HTMLButtonElement;

async function start() {
  await Promise.race([document.fonts.load('800 48px Outfit'), new Promise((r) => setTimeout(r, 1500))]);
  const id = q.get('seg') && SEGMENTS[q.get('seg')!] ? q.get('seg')! : 'counting';
  const segment = SEGMENTS[id](seed);
  const pick = document.getElementById('seg') as HTMLSelectElement;
  for (const [key, make] of Object.entries(SEGMENTS)) {
    if ([...pick.options].some((o) => o.value === key)) continue;
    const s = make(seed);
    pick.add(new Option(`${{ toddler: 'Toddler', prek: 'Pre-K', k2: 'K–2' }[s.age]} visit · ${s.title}`, key));
  }
  pick.value = id;
  pick.onchange = () => { location.search = `?seg=${pick.value}&seed=${seed}`; };
  // the sitting carries across segments in this tab until a new viewer is picked
  let session: Session | null = JSON.parse(sessionStorage.getItem(STORE) ?? 'null');
  let player!: SegmentPlayer;
  let picker: ViewerPicker | null = null;
  const begin = () => {
    player = new SegmentPlayer(stage, segment);
    player.onEvent = (e) => {
      if (!session || session.viewer.kind === 'guest') return;   // "Just watch" keeps nothing
      session = record(session, e);
      sessionStorage.setItem(STORE, JSON.stringify(session));
    };
  };
  const choose = () => {
    picker = new ViewerPicker(stage, SAMPLE_VIEWERS, (v) => { picker = null; session = newSession(v, Date.now()); sessionStorage.setItem(STORE, JSON.stringify(session)); begin(); label(); });
  };
  const report = () => {
    const box = document.getElementById('report')!;
    if (!box.hidden) { box.hidden = true; return; }
    if (!session) box.textContent = 'Nobody picked yet.';
    else if (session.viewer.kind === 'guest') box.textContent = '"Just watch": nothing is recorded.';
    else {
      const s = summarize(session);
      box.textContent = [`${session.viewer.name}${s.creditable ? '' : ' (shared: not credited to one child)'}`,
        `${s.minutes} minutes watched, ${s.finished} segments finished`,
        `${s.answered} of ${s.asked} questions answered, ${s.firstTry} right first time`,
        ...s.goals.map((g) => `Practised: ${g}`)].join('\n');
    }
    box.hidden = false;
  };
  const mins = (s: number) => { const n = Math.round(s); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
  const label = () => {
    if (!player) { info.textContent = "Who's watching?"; return; }
    const before = segment.beats.slice(0, player.index).reduce((s, b) => s + beatSeconds(b), 0);
    info.textContent = `seed ${seed} · beat ${player.index + 1}/${segment.beats.length} · ${mins(before)} of ${mins(player.duration)}`;
  };
  setInterval(label, 500);

  let running = false, voice = true;
  const toggle = () => { if (!player) return; running = !running; running ? player.play() : player.pause(); $('play').textContent = running ? 'Pause' : 'Play'; };
  $('play').onclick = toggle;
  // keyboard stands in for the TV remote: arrows and Enter answer, Enter or play/pause starts and stops the show
  window.addEventListener('keydown', (e) => {
    const action = remoteAction(e.key);
    if (!action || (e.target as HTMLElement).tagName === 'SELECT') return;
    e.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur();
    if (e.repeat) return;
    if (picker) { picker.handleKey(e.key); return; }
    if (!player.handleKey(e.key) && (action === 'playpause' || action === 'ok')) toggle();
  });
  $('prev').onclick = () => { player?.seek(player.index - 1); label(); };
  $('next').onclick = () => { player?.seek(player.index + 1); label(); };
  $('who').onclick = () => { sessionStorage.removeItem(STORE); location.reload(); };
  $('stats').onclick = report;
  $('voice').onclick = () => { voice = !voice; player?.setVoice(voice); $('voice').textContent = voice ? 'Voices on' : 'Voices off'; };
  $('cast').onclick = () => { const s = SegmentPlayer.castSheet(); stage.width = s.width; stage.height = s.height; stage.getContext('2d')!.drawImage(s, 0, 0); };
  $('again').onclick = () => { location.search = `?seg=${id}&seed=${seed + 1}`; };

  if (session || q.has('beat')) begin(); else choose();
  if (q.has('beat')) player.seek(Number(q.get('beat')), Number(q.get('t') ?? 1), q.has('answered'));
  label();
  (window as unknown as Record<string, unknown>).kids = {
    get player() { return player; }, get session() { return session; }, segment,
    cast: () => $('cast').click(),
    still: (i: number, t = 1, answered = false) => { if (stage.height !== 1080) { stage.width = 1920; stage.height = 1080; location.reload(); } player.seek(i, t, answered); label(); },
  };
}
void start();

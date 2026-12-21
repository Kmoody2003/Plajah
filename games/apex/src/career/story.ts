// "The Long Road": the story campaign that ties the two halves of Apex together. Each chapter has one career goal (the championships)
// and one festival goal (Chora Fest disciplines, shows, the Finale); a chapter closes only when both are met, and its reward crosses over
// (festival chapters bring team offers into the career, career chapters bring Fest Points and credits). Pure logic over the garage save.
// Every person here is invented; Ruth Whitaker and Odessa Vane are new, the drivers come from series.ts.
import { ME, type CareerSave, type Contract, type SeasonSummary } from './career';
import { SERIES_BY_ID, TEAM_BY_ID } from './series';
import { DISCIPLINES, levelFor, type Discipline, type TourEvent, type TourSave } from '../garage/festTour';

export interface StorySave {
  v: 1;
  /** chapters closed (count; the next chapter is CHAPTERS[done]) */
  done: number;
  /** career rounds finished ahead of each rival */
  beat: Record<string, number>;
  /** best career finish per series (1 = a win) */
  best: Record<string, number>;
  /** best championship position per series */
  champ: Record<string, number>;
  /** live shows watched per channel */
  shows: Record<string, number>;
  /** a short log of what happened, newest last */
  log: string[];
}
export const emptyStory = (): StorySave => ({ v: 1, done: 0, beat: {}, best: {}, champ: {}, shows: {}, log: [] });

export interface Snap { career: CareerSave; tour: TourSave; story: StorySave }
export type Side = 'career' | 'festival';
export interface Goal { side: Side; text: string; /** [have, need] */ at: (s: Snap) => [number, number] }
export interface StoryReward { credits?: number; fp?: number; offer?: { team: string; series: string } }
export interface Chapter { id: string; title: string; place: string; who: string; open: string; close: string; goals: [Goal, Goal]; reward: StoryReward }

const lv = (s: Snap, d: Discipline): number => levelFor(s.tour.xp[d] ?? 0);
const total = (s: Snap): number => DISCIPLINES.reduce((n, d) => n + lv(s, d.id), 0);
const yes = (b: boolean): [number, number] => [b ? 1 : 0, 1];
/** a finish of `pos` or better in a series: progress shows as reached or not */
const bestIn = (s: Snap, series: string, pos: number): [number, number] => yes((s.story.best[series] ?? 99) <= pos);
const champIn = (s: Snap, series: string, pos: number): [number, number] => yes((s.story.champ[series] ?? 99) <= pos);
/** two discipline levels at once: progress is the weaker of the two */
const both = (s: Snap, a: Discipline, na: number, b: Discipline, nb: number): [number, number] => [Math.min(lv(s, a) / na, lv(s, b) / nb, 1) >= 1 ? 1 : 0, 1];

export const CHAPTERS: Chapter[] = [
  {
    id: 'garage', title: 'Whitaker\'s Garage', place: 'Downtown Ironport', who: 'Ruth Whitaker',
    open: 'Ruth Whitaker runs the body shop behind the Ironport Grand Circuit. "The car\'s yours if you can keep it off the wall. Get your club licence, and go see what that festival is all about. Racing is half of it. The other half is the people."',
    close: '"Licence in your pocket and festival dust on the tyres. Now somebody is going to notice you."',
    goals: [
      { side: 'career', text: 'Earn the Club Cup licence', at: (s) => yes(!!s.career.licences.club) },
      { side: 'festival', text: 'Reach level 1 in any festival discipline', at: (s) => [Math.min(1, total(s)), 1] },
    ],
    reward: { credits: 5000, fp: 300 },
  },
  {
    id: 'rhys', title: 'The Mouth of Ironport', place: 'Ironport club racing', who: 'Callum Rhys',
    open: 'Callum Rhys came up through the same club races. "Whitaker\'s new project? Cute. See you in turn one." Mariana Costa from Blue Lantern Racing watches the club rounds from the Blue Cellar most nights. Beat Rhys on track, then go and be seen at a live set.',
    close: 'Costa found you after the last set. "Rhys talks. You drove. Blue Lantern has a seat if you want it."',
    goals: [
      { side: 'career', text: 'Finish ahead of Callum Rhys in a Club Cup round', at: (s) => [Math.min(1, s.story.beat.rhys ?? 0), 1] },
      { side: 'festival', text: 'Watch a live Blue Lantern set in a jazz club', at: (s) => [Math.min(1, s.story.shows['blue-lantern'] ?? 0), 1] },
    ],
    reward: { credits: 8000, fp: 400, offer: { team: 'bluelantern', series: 'club' } },
  },
  {
    id: 'odessa', title: 'Odessa\'s Invitation', place: 'Chora Fest, Halcyon Shores', who: 'Odessa Vane',
    open: 'Odessa Vane runs Chora Fest and its race team. "I don\'t sign drivers. I sign people the crowd will drive across the state to see. Show me both: a top-three Club Cup season, and a festival that knows your name."',
    close: '"The crowd chants your number now. Chora Fest Racing would like you in the Touring Championship. Every podium gets played on Plajah FM."',
    goals: [
      { side: 'career', text: 'Finish a Club Cup season in the top 3', at: (s) => champIn(s, 'club', 3) },
      { side: 'festival', text: 'Reach a total discipline level of 8', at: (s) => [Math.min(8, total(s)), 8] },
    ],
    reward: { credits: 12000, fp: 500, offer: { team: 'chora', series: 'touring' } },
  },
  {
    id: 'touring', title: 'Touring Hard', place: 'Harbor District', who: 'Callum Rhys',
    open: 'Rhys moved up too, with Ironport\'s money behind him. Touring cars lean on each other through the harbour chicanes; the festival\'s street events teach the same thing. "Door to door," Ruth says. "Learn it in the streets, use it on Sunday."',
    close: 'Lumina Bay Motorsport sent a car to the harbour to watch your podium. Their GT team is hiring.',
    goals: [
      { side: 'career', text: 'Take a podium in the Touring Championship', at: (s) => bestIn(s, 'touring', 3) },
      { side: 'festival', text: 'Reach Street level 4', at: (s) => [Math.min(4, lv(s, 'street')), 4] },
    ],
    reward: { credits: 20000, fp: 600, offer: { team: 'lumina', series: 'gt' } },
  },
  {
    id: 'glass', title: 'Glass and Speed', place: 'Lumina Bay', who: 'Amara Okafor',
    open: 'Amara Okafor has not taken a penalty in four seasons. "GT is about being tidy for an hour. Lumina\'s showcase crowd is the same: they notice everything." Finish the GT season in the top five and make the festival\'s showcases yours.',
    close: 'Okafor shook your hand on the quay. "Superior Peak asked me about you. I told them the truth: you are tidy now."',
    goals: [
      { side: 'career', text: 'Finish a GT Championship season in the top 5', at: (s) => champIn(s, 'gt', 5) },
      { side: 'festival', text: 'Reach Showcase level 5', at: (s) => [Math.min(5, lv(s, 'showcase')), 5] },
    ],
    reward: { credits: 30000, fp: 800, offer: { team: 'superior', series: 'endurance' } },
  },
  {
    id: 'mountain', title: 'The Mountain', place: 'Superior Range', who: 'Kenji Morioka',
    open: 'Kenji Morioka owns the Escarpment in the rain. "The mountain does not care about your licence. Drive its dirt roads and its long roads until you know where the grip is, then come and win."',
    close: 'Halcyon Works called the night of your win. Ines Halloran\'s team wants you as her team-mate in the Apex Championship.',
    goals: [
      { side: 'career', text: 'Win an Endurance Championship round', at: (s) => bestIn(s, 'endurance', 1) },
      { side: 'festival', text: 'Reach Dirt level 4 and Road level 5', at: (s) => both(s, 'dirt', 4, 'road', 5) },
    ],
    reward: { credits: 45000, fp: 1000, offer: { team: 'halcyon', series: 'apex' } },
  },
  {
    id: 'apex', title: 'Apex', place: 'Superior Range Circuit', who: 'Ines Halloran',
    open: 'Three-time champion Ines Halloran, your team-mate now. "Beat me once in a championship round and I\'ll believe it." Odessa Vane has the Festival Finale ready on the same mountain: the whole field, the whole festival watching.',
    close: 'Halloran was the first to the podium to lift you. Ruth Whitaker watched from the body shop TV with the door open so the street could hear. The long road ends where it started: with people.',
    goals: [
      { side: 'career', text: 'Finish ahead of Ines Halloran in an Apex Championship round', at: (s) => [Math.min(1, s.story.beat.halloran_apex ?? 0), 1] },
      { side: 'festival', text: 'Win the Chora Fest Finale', at: (s) => yes(!!s.tour.finaleWon) },
    ],
    reward: { credits: 150000, fp: 2000 },
  },
];

export interface ChapterOutcome { chapter: Chapter; reward: StoryReward }
export type StoryEvent =
  | { kind: 'round'; series: string; order: string[] }
  | { kind: 'season'; summary: SeasonSummary }
  | { kind: 'tour'; e: TourEvent };

export class Story {
  constructor(private s: StorySave, private persist: () => void) {}
  get save(): StorySave { return this.s; }
  get chapter(): Chapter | null { return CHAPTERS[this.s.done] ?? null; }
  get finished(): boolean { return this.s.done >= CHAPTERS.length; }
  goals(snap: Omit<Snap, 'story'>): { goal: Goal; have: number; need: number; met: boolean }[] {
    const ch = this.chapter; if (!ch) return [];
    const s = { ...snap, story: this.s };
    return ch.goals.map((goal) => { const [have, need] = goal.at(s); return { goal, have, need, met: have >= need }; });
  }

  /** record what happened in either half; returns any chapters it closed (several can close at once if earlier work already met them) */
  note(e: StoryEvent, snap: Omit<Snap, 'story'>): ChapterOutcome[] {
    if (e.kind === 'round') {
      const me = e.order.indexOf(ME);
      if (me >= 0) {
        this.s.best[e.series] = Math.min(this.s.best[e.series] ?? 99, me + 1);
        for (const id of e.order.slice(me + 1)) {
          this.s.beat[id] = (this.s.beat[id] ?? 0) + 1;
          if (e.series === 'apex') this.s.beat[`${id}_apex`] = (this.s.beat[`${id}_apex`] ?? 0) + 1;
        }
      }
    } else if (e.kind === 'season') {
      this.s.champ[e.summary.series] = Math.min(this.s.champ[e.summary.series] ?? 99, e.summary.pos);
    } else if (e.e.kind === 'show') {
      this.s.shows[e.e.channel] = (this.s.shows[e.e.channel] ?? 0) + 1;
    }
    return this.check(snap);
  }

  /** close every chapter whose two goals are met */
  check(snap: Omit<Snap, 'story'>): ChapterOutcome[] {
    const out: ChapterOutcome[] = [];
    while (this.chapter && this.goals(snap).every((g) => g.met)) {
      const ch = this.chapter;
      this.s.done++;
      this.s.log = [...this.s.log, `Chapter ${this.s.done}: ${ch.title}`].slice(-12);
      out.push({ chapter: ch, reward: ch.reward });
    }
    this.persist();
    return out;
  }
}

/** a story offer as a career contract (paid like the series' own offers: a team racing above its tier pays more) */
export function storyContract(o: { team: string; series: string }): Contract | null {
  const t = TEAM_BY_ID[o.team], se = SERIES_BY_ID[o.series];
  if (!t || !se) return null;
  return { team: t.id, series: se.id, salary: Math.round(t.salary * (1 + 0.15 * Math.max(0, se.tier - t.tier))), target: 5, story: true };
}

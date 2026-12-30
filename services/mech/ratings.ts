// What standard parts can carry. Sizes in mm, forces in newtons, strengths in MPa. Anything we could not find a
// published figure for is left out, and the check says so.

/** ISO 261 coarse pitches. */
export const PITCH: Record<string, number> = { M2: 0.4, 'M2.5': 0.45, M3: 0.5, M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75 };
/** The area a thread pulls on, ISO 898-1: the circle half way between pitch and root diameters. */
export const stressArea = (size: string) => { const d = Number(size.slice(1)); return Math.PI / 4 * (d - 0.9382 * PITCH[size]) ** 2; };
/** Proof strength: ISO 898-1 (to M16) for steel. For A2-70, ISO 3506-1 gives a 0.2% proof stress of 450. */
export const GRADES: Array<{ id: string; name: string; proof: number; E: number }> = [
  { id: '8.8', name: 'Steel 8.8', proof: 580, E: 205e3 }, { id: '10.9', name: 'Steel 10.9', proof: 830, E: 205e3 }, { id: '12.9', name: 'Steel 12.9', proof: 970, E: 205e3 }, { id: 'a2-70', name: 'Stainless A2-70', proof: 450, E: 193e3 }];
export const gradeOf = (id?: string) => GRADES.find(g => g.id === id) ?? GRADES[0];
/** [turning, standing] load ratings in N for the stainless series (W 604 to W 6206), from SKF's stainless deep groove tables.
 *  Bearings in ordinary bearing steel carry more, so these are on the safe side. No figure was found for the 605. */
export const BALL_LOAD: Record<string, [number, number]> = { '604': [540, 176], '625': [1430, 630], '606': [1950, 830], '607': [1530, 585], '608': [1990, 780], '609': [2030, 815], '6000': [3900, 1900], '6001': [4230, 2280], '6002': [4680, 2750], '6003': [5070, 3150], '6004': [7930, 4900], '6005': [8520, 5700], '6006': [11100, 8000], '6200': [4230, 2280], '6201': [5720, 2900], '6202': [6370, 3600], '6203': [8060, 4650], '6204': [10800, 6400], '6205': [11900, 7650], '6206': [16300, 10800] };
/** [moving, standing] ratings in N for LM-UU bushes, from sellers' tables; LM20UU from MISUMI. Makers differ by a few per cent. */
export const LM_LOAD: Record<string, [number, number]> = { LM6UU: [200, 260], LM8UU: [260, 400], LM10UU: [370, 540], LM12UU: [410, 590], LM16UU: [770, 1170], LM20UU: [882, 1370] };

/** Life of a ball bearing in millions of turns, ISO 281: (C/P)³. Side load is counted with the largest factors, Y = 2.3. */
export function ballLoad(C: number, C0: number, Fr: number, Fa: number) { const P = Fa > 0.19 * Fr ? Math.max(Fr, 0.56 * Fr + 2.3 * Fa) : Fr, P0 = Math.max(Fr, 0.6 * Fr + 0.5 * Fa); return { still: P0 ? C0 / P0 : Infinity, life: P ? (C / P) ** 3 : Infinity }; }

/** Torque to turn a screw against a load, N·mm. Shigley 8-5 for square threads; the trapezoidal flank adds 1/cos 15°. */
export const screwTorque = (F: number, dm: number, lead: number, f: number) => { const g = f / Math.cos(15 * Math.PI / 180); return F * dm / 2 * (lead + Math.PI * g * dm) / (Math.PI * dm - g * lead); };

/** Stiffness of the parts squeezed under a bolt: the 30° cone of Shigley 8-22. One material, washer 1.5 d. N/mm. */
export const gripStiffness = (E: number, d: number, l: number) => 0.5774 * Math.PI * E * d / (2 * Math.log(5 * (0.5774 * l + 0.5 * d) / (0.5774 * l + 2.5 * d)));

export interface BoltAsk { size: string; grade?: string; /** thickness gripped, mm */ grip: number; /** thinnest part the bolt bears on, mm */ sheet: number; /** softest part: stiffness and strength, MPa */ E: number; limit?: number; /** pull and sideways force on this bolt, N */ pull: number; side: number }
export interface BoltAnswer { preload: number; /** N·m */ torque: number; /** share of a pull the bolt feels */ share: number; /** how many times the load could grow before … */ stretch: number; opens: number; shear: number; bearing: number; slips: number; gentle: boolean; least: number; why: string }
/** One bolt. Shigley chapter 8: preload 75% of proof for joints that come apart, load factor 8-29, separation 8-30, torque 8-27 with K = 0.2. */
export function checkBolt(q: BoltAsk): BoltAnswer {
  const g = gradeOf(q.grade), d = Number(q.size.slice(1)), A = stressArea(q.size), full = 0.75 * g.proof * A, under = Math.PI / 4 * ((1.5 * d) ** 2 - (1.1 * d) ** 2), most = q.limit ? 0.9 * q.limit * under : Infinity, preload = Math.min(full, most);
  const kb = A * g.E / q.grip, km = gripStiffness(q.E, d, q.grip), share = kb / (kb + km), pull = Math.max(0, q.pull);
  const stretch = pull ? (g.proof * A - preload) / (share * pull) : Infinity, opens = pull ? preload / ((1 - share) * pull) : Infinity, s = Math.hypot(pull / A, Math.sqrt(3) * q.side / A), shear = s ? g.proof / s : Infinity, bearing = q.side && q.limit ? q.limit * d * q.sheet / q.side : Infinity;
  const slips = q.side ? 0.15 * Math.max(0, preload - (1 - share) * pull) / q.side : Infinity, least = Math.min(stretch, opens, shear, bearing), why = least === Infinity ? '' : least === stretch ? 'The bolt would stretch first.' : least === opens ? 'The joint would open first.' : least === bearing ? 'The hole would crush first.' : pull > q.side ? 'The bolt would snap first.' : 'The bolt would shear first.';
  return { preload, torque: 0.2 * preload * d / 1000, share, stretch, opens, shear, bearing, slips, gentle: preload < full * 0.999, least, why };
}

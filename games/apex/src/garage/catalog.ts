import { seriesCars, seriesPhysics } from '../raceSeries';
// The 24-car roster: who they are, what they cost, how they are unlocked, and the physics spec each one drives with.
// The Kestrel Sovereign and Aurelia Zephyr use their hand-built specs. The rest are generated from their published numbers (power, weight, drivetrain) on top of an
// archetype (GT, muscle, rally, truck, ...), so all of them handle differently. Until a car has its own 3D body it drives with the Sovereign's (see `body`).
import { CARS, type CarSpec, type RideIdentity, type TyreCompound } from '../manufacturers';
import { designDyn } from '../vehicleDynamics';
import { stockSoundBankFor } from '../engineAudio';
import type { Powertrain, Unlock } from './parts';
import { GENERAL_CAR_DEFS } from './generalFleet';
import { defaultTune, type Tune } from './tuning';

export type Archetype = 'gt' | 'track' | 'muscle' | 'touring' | 'classic' | 'rally' | 'buggy' | 'truck' | 'suv' | 'ev' | 'sedan' | 'compact' | 'van' | 'commercial';
export type Aspiration = CarSpec['engine']['aspiration'];
export type Body = 'sovereign' | 'scan' | 'procedural' | 'pending';

export interface CarDef {
  id: string;
  make: string;
  name: string;
  pi: number;                       // stock performance index, sets the class
  drivetrain: 'RWD' | 'AWD' | 'FWD';
  powertrain: Powertrain;
  aspiration: Aspiration;
  engineText: string;
  hp: number;
  nm?: number;
  kg: number;
  archetype: Archetype;
  price: number;                    // credits; 0 = a starter
  unlock: Unlock;
  starter?: boolean;                // the car every new player begins with (the Kestrel Sovereign GT-R)
  body: Body;
  summary: string;
  sheetUrl: string;
  videoUrl?: string;
  glbUrl?: string;
  /** Optional explicit stock engine-stand audio bank ID (from 24 real engine videos) */
  soundBank?: string;
  /** True when this vehicle also spawns in everyday Ironport street traffic */
  traffic?: boolean;
}

const CA = '/ironport-assets/concept-art/';
const RR = '/racer-refs/';

export const CAR_DEFS: CarDef[] = [
  // cheap classics
  { id: 'continental', make: 'Meridian', name: 'Continental 67', pi: 510, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: 'Classic V8', hp: 390, kg: 1640, archetype: 'classic', price: 18000, unlock: { kind: 'start' }, body: 'scan', summary: '1967 Motor City heritage fastback cruiser. Forgiving, heavy, and a lot of fun sideways.', sheetUrl: CA + 'media-generation-meridian-continental-67-v2-0-4c444522-57e5-45b3-a36f-f3d01c5e6a3d.webp' },
  { id: 'legacy_gtr', make: 'Legacy', name: 'GT-R 1975', pi: 610, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '3.0L I6', hp: 340, kg: 1120, archetype: 'classic', price: 32000, unlock: { kind: 'start' }, body: 'scan', summary: '1975 vintage touring racer. Light and honest, with a great engine note.', sheetUrl: RR + 'Vintage_racecar_design_sheet_52244cfd.jpg' },
  { id: 'overland_suv', make: 'Kestrel', name: 'Overland 4x4', pi: 600, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '4.4L V8', hp: 460, kg: 2410, archetype: 'suv', price: 34000, unlock: { kind: 'start' }, body: 'scan', summary: 'Dakar-spec overland 4x4. Heavy, tough and happy on any surface.', sheetUrl: RR + 'Dakar_SUV_design_sheet_4d47548a.jpg' },
  // B
  { id: 'kodiak', make: 'Meridian', name: 'Kodiak 1500', pi: 620, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '6.6L V8', hp: 490, kg: 2350, archetype: 'truck', price: 38000, unlock: { kind: 'level', level: 2 }, body: 'scan', summary: 'Full-size Dune Sea and Baja off-road desert truck.', sheetUrl: CA + 'media-generation-meridian-kodiak-1500-0-aab12f49-d1b3-4259-8661-a7b4a16370d1.webp' },
  { id: 'titan_fx4', make: 'Titan Ridge', name: 'FX4', pi: 640, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '6.8L V8', hp: 580, kg: 2280, archetype: 'truck', price: 42000, unlock: { kind: 'level', level: 3 }, body: 'scan', summary: 'Long-travel Dune Sea trophy truck.', sheetUrl: RR + 'Titan_Ridge_FX4_trophy_truck_dde1c24e.jpg' },
  // A
  { id: 'dunerunner', make: 'DuneRunner', name: 'V8 Buggy', pi: 710, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '6.2L V8', hp: 610, kg: 1390, archetype: 'buggy', price: 76000, unlock: { kind: 'level', level: 4 }, body: 'scan', summary: 'Tubular desert and Silver Lake dune buggy.', sheetUrl: RR + 'DuneRunner_V8_Buggy_design_turna…_29e94c61.jpg' },
  { id: 'badlands', make: 'Kestrel', name: 'Badlands XT', pi: 720, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '3.5L Twin-Turbo V6', hp: 540, kg: 2040, archetype: 'rally', price: 80000, unlock: { kind: 'level', level: 5 }, body: 'scan', summary: 'Long-travel dune and forest rally-raid runner.', sheetUrl: CA + 'media-generation-kestrel-badlands-xt-0-3b3a5216-2957-4519-8eae-7ee0ab0d3aa5.webp' },
  { id: 'ironhide', make: 'Meridian', name: 'Ironhide 440', pi: 740, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '7.0L V8', hp: 560, kg: 1720, archetype: 'muscle', price: 88000, unlock: { kind: 'level', level: 5 }, body: 'scan', summary: 'Retro-modern Detroit brawler on a heavy steel unibody.', sheetUrl: CA + 'media-generation-meridian-ironhide-440-v2-0-c0626eaf-04fb-47a7-bd4c-fa42eaa4eb2a.webp' },
  { id: 'apex_tcr', make: 'Apex', name: 'TCR Spec-2', pi: 750, drivetrain: 'FWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '2.0L Turbo I4', hp: 380, kg: 1210, archetype: 'touring', price: 82000, unlock: { kind: 'level', level: 6 }, body: 'scan', summary: 'Homologated touring car for the Ironport Grand Circuit.', sheetUrl: RR + 'Apex_TCR_Spec-2_touring_car_57cda8b3.jpg' },
  { id: 'corsair', make: 'Ironport', name: 'Corsair RS', pi: 760, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Supercharged', engineText: '6.4L V8', hp: 640, kg: 1620, archetype: 'muscle', price: 96000, unlock: { kind: 'level', level: 6 }, body: 'scan', summary: 'Widebody Detroit muscle coupe.', sheetUrl: RR + 'Ironport_Corsair_RS_muscle_car_1eef7ba7.jpg' },
  { id: 'zephyr_emotion', make: 'Zephyr', name: 'E-Motion', pi: 770, drivetrain: 'AWD', powertrain: 'ev', aspiration: 'Electric', engineText: 'Dual-Motor EV', hp: 690, kg: 1860, archetype: 'ev', price: 100000, unlock: { kind: 'level', level: 7 }, body: 'scan', summary: 'Aerodynamic electric fastback sedan.', sheetUrl: RR + 'Zephyr_E-Motion_design_turnaroun…_3d23caa3.jpg' },
  { id: 'sidewinder', make: 'Kestrel', name: 'Sidewinder', pi: 780, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '5.0L V8', hp: 610, kg: 1420, archetype: 'gt', price: 104000, unlock: { kind: 'level', level: 7 }, body: 'scan', summary: 'Lightweight drift and street-circuit coupe.', sheetUrl: CA + 'media-generation-kestrel-sidewinder-v2-0-4fdafafd-313a-4c7d-95a5-cdac76c13ddd.webp' },
  { id: 'terracorsa', make: 'Aurelia', name: 'Terra Corsa', pi: 790, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '4.0L Flat-6', hp: 520, kg: 1340, archetype: 'rally', price: 110000, unlock: { kind: 'level', level: 8 }, body: 'scan', summary: 'Lifted gravel and Pinewood Forest rally supercar.', sheetUrl: CA + 'media-generation-aurelia-terra-corsa-0-fa3d02cf-8594-4669-b613-bd4eb9ae125e.webp' },
  { id: 'stratos_wrc', make: 'Veloce', name: 'Stratos WRC', pi: 790, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '1.6L Turbo I4', hp: 420, kg: 1190, archetype: 'rally', price: 112000, unlock: { kind: 'level', level: 8 }, body: 'scan', summary: 'Pinewood Forest and gravel rally hatch.', sheetUrl: RR + 'Veloce_Stratos_WRC_rally_car_853f35e3.jpg' },
  // S1
  { id: 'kuronuma', make: 'Kuronuma', name: 'GT-6', pi: 830, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '3.6L Twin-Turbo', hp: 680, kg: 1360, archetype: 'gt', price: 190000, unlock: { kind: 'level', level: 10 }, body: 'scan', summary: 'Drift-tuned twin-turbo coupe built for Ironport night streets.', sheetUrl: RR + 'Kuronuma_GT-6_coupe_design_sheet_80915908.jpg' },
  { id: 'kestrel', make: 'Kestrel', name: 'Sovereign GT-R', pi: 840, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Supercharged', engineText: '6.2L SC V8', hp: 760, nm: 890, kg: 1480, archetype: 'gt', price: 0, unlock: { kind: 'start' }, starter: true, body: 'sovereign', summary: 'The hero American muscle-GT supercar forged in Ironport. Front-mid V8, widebody carbon aero.', sheetUrl: CA + 'media-generation-kestrel-sovereign-gtr-0-840ec063-92dd-482b-94c0-b7fba02e715a.webp', videoUrl: RR + 'Kestrel_Sovereign_GT-R_turntable…_c2e6795d.mp4' },
  { id: 'voltstrike', make: 'Halcyon', name: 'Voltstrike S', pi: 860, drivetrain: 'AWD', powertrain: 'ev', aspiration: 'Electric', engineText: 'Tri-Motor EV', hp: 920, kg: 1820, archetype: 'ev', price: 250000, unlock: { kind: 'level', level: 12 }, body: 'scan', summary: 'Instant-torque electric performance sedan for the Lakeshore sweepers.', sheetUrl: CA + 'media-generation-halcyon-voltstrike-s-v2-0-8e97db1d-15a2-4c57-b3a0-782ed19051f8.webp' },
  { id: 'veloce', make: 'Aurelia', name: 'Veloce Spyder', pi: 870, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '4.5L V8', hp: 710, kg: 1310, archetype: 'gt', price: 260000, unlock: { kind: 'level', level: 12 }, body: 'scan', summary: 'Open-top coastal GT built for the Lakeshore Bluffs.', sheetUrl: CA + 'media-generation-aurelia-veloce-spyder-0-085cdb7b-af49-41e2-b36a-75ff2d04a8f1.webp' },
  // S2
  { id: 'aurelia', make: 'Aurelia', name: 'Zephyr Apex', pi: 920, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '5.2L V10', hp: 820, nm: 690, kg: 1260, archetype: 'track', price: 400000, unlock: { kind: 'level', level: 15 }, body: 'scan', summary: 'Carbon-monocoque track weapon with a teardrop canopy and swan-neck rear wing.', sheetUrl: CA + 'media-generation-aurelia-zephyr-apex-0-40b6062a-8596-4f21-bcab-7b1fd984df89.webp' },
  { id: 'vanguard', make: 'Vanguard', name: 'Apex GT', pi: 930, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '4.2L V8', hp: 840, kg: 1240, archetype: 'track', price: 420000, unlock: { kind: 'level', level: 16 }, body: 'scan', summary: 'Flagship circuit GT with an active diffuser and glowing twin-exit exhaust.', sheetUrl: RR + 'Vanguard_Apex_GT_rear_view_ffe2fcfd.jpg' },
  { id: 'solstice', make: 'Halcyon', name: 'Solstice GT', pi: 940, drivetrain: 'AWD', powertrain: 'ev', aspiration: 'Electric', engineText: 'Quad-Motor EV', hp: 1180, kg: 1690, archetype: 'ev', price: 450000, unlock: { kind: 'level', level: 17 }, body: 'scan', summary: 'Active-aero electric grand tourer.', sheetUrl: CA + 'media-generation-halcyon-solstice-gt-v2-0-5ede5a8e-34af-4199-aebc-171f7faceca5.webp' },
  { id: 'solstice_r', make: 'Solstice', name: 'Aero R', pi: 950, drivetrain: 'AWD', powertrain: 'ev', aspiration: 'Electric', engineText: 'Track EV', hp: 1240, kg: 1580, archetype: 'ev', price: 480000, unlock: { kind: 'level', level: 18 }, body: 'scan', summary: 'Track-spec aero evolution of the Solstice GT.', sheetUrl: RR + 'Solstice_Aero_R_rear_view_572ac645.jpg' },
  // X
  { id: 'helios', make: 'Halcyon', name: 'Helios X1', pi: 999, drivetrain: 'AWD', powertrain: 'ev', aspiration: 'Electric', engineText: 'Axial-Flux EV', hp: 1450, kg: 1410, archetype: 'ev', price: 900000, unlock: { kind: 'wins', count: 20 }, body: 'scan', summary: 'The hyper-experimental flagship from the Legend of Elohim future division.', sheetUrl: CA + 'media-generation-halcyon-helios-x1-0-22e19dd0-6992-416a-813d-0154264e4df7.webp' },
  // New Multi-View Championship Race Fleet (7 new cars + vesper_51 via seriesCars)
  { id: 'vortex_f27', make: 'Vortex', name: 'F1-27 Grand Prix', pi: 998, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '1.6L Hybrid V6', hp: 990, kg: 798, archetype: 'track', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'supercar_v12', summary: 'Open-wheel Grand Prix chassis with full ground-effect floor, halo and high-downforce wing package.', sheetUrl: '/games/apex/car/vortex_f27_hy/card.jpg' },
  { id: 'apex_sw08', make: 'Apex', name: '08 Speedway', pi: 964, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '2.2L Twin-Turbo V6', hp: 740, kg: 825, archetype: 'track', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'v6_suv_sport', summary: 'Aeroscreen oval and speedway single-seater trimmed for 230 mph superspeedway drafts.', sheetUrl: '/games/apex/car/apex_sw08_hy/card.jpg' },
  { id: 'kinetix_r33', make: 'Kinetix', name: 'Spec-33 Road Racer', pi: 972, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '2.2L Twin-Turbo V6', hp: 755, kg: 830, archetype: 'track', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'supercar_v10', summary: 'High-downforce open-wheel road-course racer with sculpted aeroscreen and brushed-gold aero.', sheetUrl: '/games/apex/car/kinetix_r33_hy/card.jpg' },
  { id: 'vortex_gt42', make: 'Vortex', name: '42 Trans-Am GT', pi: 888, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '5.2L Race V8', hp: 710, kg: 1310, archetype: 'track', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'muscle_v8', summary: 'Widebody Trans-Am V8 GT silhouette racer with swan-neck wing, carbon splitter and side-exit pipes.', sheetUrl: '/games/apex/car/vortex_gt42_hy/card.jpg' },
  { id: 'transam_19', make: 'Meridian', name: '19 Classic Trans-Am', pi: 735, drivetrain: 'RWD', powertrain: 'ice', aspiration: 'Naturally Aspirated', engineText: '5.0L Pushrod V8', hp: 465, kg: 1320, archetype: 'classic', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'muscle_v8', summary: 'Vintage 1969 Trans-Am road-course fastback with riveted flares, deep-dish rims and side exhausts.', sheetUrl: '/games/apex/car/transam_19_hy/card.jpg' },
  { id: 'kronos_88', make: 'Kronos', name: '88 Group-B Coupe', pi: 835, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '2.1L Turbo I5', hp: 560, kg: 1090, archetype: 'rally', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'turbo_i5', summary: 'Homologated Group-B AWD rally monster with quad lamp pods, box flares and violent five-cylinder boost.', sheetUrl: '/games/apex/car/kronos_88_hy/card.jpg' },
  { id: 'vortex_wrc05', make: 'Vortex', name: 'AWD-05 Rally Hatch', pi: 815, drivetrain: 'AWD', powertrain: 'ice', aspiration: 'Twin-Turbo', engineText: '1.6L WRC Turbo I4', hp: 435, kg: 1185, archetype: 'rally', price: 0, unlock: { kind: 'start' }, body: 'scan', soundBank: 'turbo_i5', summary: 'Widebody WRC tarmac-and-gravel rally hatch with active diffs, roof scoop and big rear aero.', sheetUrl: '/games/apex/car/vortex_wrc05_hy/card.jpg' },
  // 58 General Street & Commercial Vehicles (3D Vehicle Asset Library — buyable, tunable, and active in live traffic)
  ...GENERAL_CAR_DEFS,
  ...seriesCars,
];

export const CAR_BY_ID: Record<string, CarDef> = Object.fromEntries(CAR_DEFS.map((c) => [c.id, c]));

export type ClassLetter = 'D' | 'C' | 'B' | 'A' | 'S1' | 'S2' | 'X';
export const CLASS_COLORS: Record<ClassLetter, string> = { D: '#7bd88f', C: '#4cc9f0', B: '#ffd166', A: '#ff9f1c', S1: '#ff5d73', S2: '#c77dff', X: '#00f5d4' };
export function classFor(pi: number): ClassLetter {
  return pi < 500 ? 'D' : pi < 600 ? 'C' : pi < 700 ? 'B' : pi < 800 ? 'A' : pi < 900 ? 'S1' : pi < 990 ? 'S2' : 'X';
}
export const classLabel = (pi: number): string => `${classFor(pi)} · ${Math.round(pi)}`;

// Race signatures (2026-12-13): the performance and racing cars each get the hardware of what they ARE, on top of their kind's numbers, so no two
// drive alike. A touring car runs a close-ratio sequential and a stiff, nose-heavy chassis; a WRC hatch a short dog box, a locked diff and long
// travel; a drift coupe a big-angle steering kit and a welded-feel diff; a circuit GT semi-slicks, real downforce and a race damper; a vintage
// racer a five-speed dogleg on period rubber. `tune` is the factory setup the car leaves the showroom with (it seeds a new car's Tune).
export interface RaceSignature {
  /** one line on how it drives, for the garage card */
  character: string;
  tyre?: TyreCompound; fw?: number; ratios?: number[]; steer?: number; lsd?: number;
  ride?: Partial<{ hz: number; rear: number; zeta: number; rebound: number; roll: number; front: number }>;
  /** multipliers on the kind's grip and downforce; offroad replaces the kind's loose-surface bonus */
  grip?: number; aero?: number; offroad?: number;
  redline?: number; cg?: number;
  tune?: Partial<Tune>;
}
const SEQ6_CLOSE = [2.92, 2.12, 1.68, 1.39, 1.18, 1.02];
export const RACE_SIGNATURES: Record<string, RaceSignature> = {
  ...seriesPhysics,
  vortex_f27: { character: 'Grand Prix single-seater: eight-speed seamless shift, extreme ground-effect grip and instant steering.',
    tyre: 'semiSlick', fw: 0.45, ratios: [3.1, 2.51, 2.1, 1.78, 1.53, 1.33, 1.17, 1.04], steer: 0.44, lsd: 0.65, grip: 1.16, aero: 2.6, cg: 0.28, redline: 13800,
    ride: { hz: 3.1, zeta: 0.62, roll: 0.9, front: 0.56 }, tune: { camber: -3.2, rideMm: -20, downforce: 100, brakeBias: 57, diffLock: 64 } },
  apex_sw08: { character: 'Speedway open-wheeler: trimmed aero, razor-steady at top speed, six-speed sequential.',
    tyre: 'semiSlick', fw: 0.44, ratios: [3.1, 2.3, 1.83, 1.49, 1.24, 1.04], steer: 0.43, lsd: 0.62, grip: 1.12, aero: 1.9, cg: 0.30, redline: 12000,
    ride: { hz: 2.95, zeta: 0.60, roll: 1.0, front: 0.55 }, tune: { camber: -2.8, rideMm: -18, downforce: 75, brakeBias: 58, diffLock: 60 } },
  kinetix_r33: { character: 'Road-course open-wheeler: high downforce, aggressive turn-in and late-braking stability.',
    tyre: 'semiSlick', fw: 0.44, ratios: [3.15, 2.38, 1.9, 1.56, 1.31, 1.10], steer: 0.45, lsd: 0.64, grip: 1.14, aero: 2.25, cg: 0.29, redline: 12200,
    ride: { hz: 3.0, zeta: 0.60, roll: 0.95, front: 0.56 }, tune: { camber: -3.0, rideMm: -18, downforce: 92, brakeBias: 58, diffLock: 62 } },
  vortex_gt42: { character: 'Trans-Am V8 GT silhouette: broad torque, real wing downforce and crisp six-speed sequential.',
    tyre: 'semiSlick', fw: 0.49, ratios: [2.95, 2.15, 1.68, 1.36, 1.14, 0.96], steer: 0.48, lsd: 0.72, grip: 1.06, aero: 1.45, cg: 0.39, redline: 8400,
    ride: { hz: 2.65, zeta: 0.56, roll: 1.35, front: 0.58 }, tune: { camber: -2.7, rideMm: -14, downforce: 82, brakeBias: 59, diffLock: 66 } },
  transam_19: { character: 'Classic 1969 Trans-Am fastback: close four-speed, period rubber, balanced throttle-steer drift.',
    tyre: 'sport', fw: 0.53, ratios: [2.58, 1.88, 1.42, 1.05], steer: 0.52, lsd: 0.58, grip: 0.99, aero: 1.05, cg: 0.46, redline: 7600,
    ride: { hz: 1.85, zeta: 0.42, roll: 2.6, front: 0.61 }, tune: { camber: -2.0, rideMm: -10, brakeBias: 61, diffLock: 56 } },
  kronos_88: { character: 'Group-B AWD rally coupe: brutal five-cylinder boost, short dog box and unstoppable gravel traction.',
    tyre: 'allTerrain', fw: 0.55, ratios: [3.45, 2.48, 1.92, 1.54, 1.26, 1.04], steer: 0.62, lsd: 0.84, grip: 1.05, aero: 1.25, offroad: 0.10, redline: 8200,
    ride: { hz: 1.7, zeta: 0.44, roll: 2.5, front: 0.56 }, tune: { rideMm: 22, spring: 0.92, damper: 0.96, camber: -1.1, brakeBias: 57, diffLock: 78 } },
  vortex_wrc05: { character: 'Modern WRC rally hatch: razor turn-in, locked centre diff and long-travel dampers for tarmac or dirt.',
    tyre: 'allTerrain', fw: 0.57, ratios: [3.42, 2.46, 1.94, 1.58, 1.33, 1.15], steer: 0.64, lsd: 0.82, grip: 1.06, aero: 1.35, offroad: 0.09, redline: 7800,
    ride: { hz: 1.75, zeta: 0.45, roll: 2.4, front: 0.56 }, tune: { rideMm: 20, spring: 0.94, damper: 0.98, camber: -1.2, brakeBias: 58, diffLock: 76 } },
  apex_tcr: { character: 'Touring-car racer: close-ratio sequential, nose-heavy and pointy, brakes late and carries speed through the apex.',
    tyre: 'semiSlick', fw: 0.63, ratios: SEQ6_CLOSE, steer: 0.47, lsd: 0.35, grip: 1.04, aero: 1.25, redline: 7200,
    ride: { hz: 2.55, zeta: 0.55, roll: 1.5, front: 0.64 }, tune: { camber: -2.8, rideMm: -12, brakeBias: 64, diffLock: 40, spring: 1.1, damper: 1.1 } },
  vanguard: { character: 'Flagship circuit GT: semi-slicks, active diffuser downforce and a race damper. Stable at 150 mph, needs heat and commitment.',
    tyre: 'semiSlick', fw: 0.45, ratios: [3.05, 2.25, 1.76, 1.44, 1.2, 1.03, 0.89], steer: 0.45, lsd: 0.72, grip: 1.03, aero: 1.12, cg: 0.42,
    ride: { hz: 2.8, zeta: 0.58, roll: 1.25, front: 0.56 }, tune: { camber: -2.6, rideMm: -15, downforce: 85, brakeBias: 58, diffLock: 62 } },
  aurelia: { character: 'Carbon-tub track weapon: mid V10, swan-neck wing. The sharpest turn-in in the garage; lift mid-corner and the rear comes round.',
    tune: { camber: -2.8, rideMm: -18, downforce: 90, brakeBias: 57, diffLock: 58 } },
  solstice_r: { character: 'Track-spec EV: torque-vectored all-wheel drive and full aero. Brutal out of slow corners, heavy on its tyres.',
    tyre: 'semiSlick', fw: 0.47, steer: 0.46, lsd: 0.6, aero: 1.25, ride: { hz: 2.45, zeta: 0.55, roll: 1.5, front: 0.58 },
    tune: { camber: -2.4, rideMm: -10, downforce: 85, brakeBias: 60 } },
  helios: { character: 'Experimental hyper EV: axial-flux motors, ground-effect floor. Absurd traction, very little drag; it will out-brake you before it breaks away.',
    tyre: 'semiSlick', fw: 0.46, steer: 0.45, lsd: 0.65, aero: 1.6, grip: 1.03, ride: { hz: 2.6, zeta: 0.56, roll: 1.3, front: 0.57 },
    tune: { camber: -2.5, rideMm: -12, downforce: 80, brakeBias: 59 } },
  solstice: { character: 'Active-aero electric grand tourer: planted and quick, softer than the Aero R, best on fast sweepers.',
    fw: 0.49, lsd: 0.5, aero: 1.1, ride: { hz: 1.75, roll: 2.6 } },
  voltstrike: { character: 'Tri-motor performance sedan: rear-biased torque, instant shove. Heavy, so trail the brakes in.',
    fw: 0.49, lsd: 0.55, ride: { hz: 1.7, roll: 2.9 }, tune: { brakeBias: 60 } },
  zephyr_emotion: { character: 'Slippery electric fastback: low drag, gentle limit, the efficient long-distance pick.',
    tyre: 'touring', fw: 0.5, aero: 0.6, ride: { hz: 1.45, roll: 3.4 } },
  stratos_wrc: { character: 'WRC hatch: short sequential dog box, locked diffs and long travel. Flick it, lean on the handbrake, it lands anything.',
    tyre: 'allTerrain', fw: 0.58, ratios: [3.42, 2.46, 1.94, 1.58, 1.33, 1.15], steer: 0.64, lsd: 0.82, offroad: 0.09, redline: 7500,
    ride: { hz: 1.65, zeta: 0.42, roll: 2.7, front: 0.55 }, tune: { rideMm: 25, spring: 0.9, damper: 0.95, antiRoll: 0.8, camber: -0.8, brakeBias: 58, diffLock: 75 } },
  terracorsa: { character: 'Rally supercar: flat-six behind the rear axle, rear-biased AWD. Pendulum turn-in on gravel, tail-happy on tarmac.',
    tyre: 'allTerrain', fw: 0.41, ratios: [3.3, 2.32, 1.8, 1.47, 1.22, 1.04], steer: 0.6, lsd: 0.72, offroad: 0.08,
    ride: { hz: 1.6, roll: 2.9, front: 0.6 }, tune: { rideMm: 20, spring: 0.92, antiRoll: 0.85, brakeBias: 56, diffLock: 70 } },
  badlands: { character: 'Rally-raid runner: long-travel dampers soak up jumps and ruts. Heavy and calm; flat out where others lift.',
    fw: 0.55, lsd: 0.75, offroad: 0.09, ride: { hz: 1.3, zeta: 0.42, roll: 3.8 }, tune: { rideMm: 35, spring: 0.85, damper: 0.95, diffLock: 70 } },
  dunerunner: { character: 'Tube-frame dune buggy: rear V8, huge travel, light nose. Floats over whoops, nervous on tarmac.',
    lsd: 0.85, offroad: 0.1, tune: { rideMm: 40, spring: 0.8, damper: 0.9, antiRoll: 0.6 } },
  kuronuma: { character: 'Drift-built twin-turbo coupe: angle kit, near-locked diff and a turbo that hits hard mid-range. Lives sideways.',
    tyre: 'sport', fw: 0.53, ratios: [3.0, 2.06, 1.55, 1.24, 1.0, 0.84], steer: 0.68, lsd: 0.9, grip: 0.97,
    ride: { hz: 1.9, zeta: 0.44, roll: 2.2, front: 0.64 }, tune: { camber: -3.0, antiRoll: 0.85, brakeBias: 56, diffLock: 90, tirePsi: 34 } },
  sidewinder: { character: 'Lightweight V8 coupe for drift and street circuits: big lock, tight diff, rewards a smooth right foot.',
    tyre: 'sport', fw: 0.51, steer: 0.62, lsd: 0.8, ride: { hz: 1.85, roll: 2.4, front: 0.63 }, tune: { camber: -2.4, brakeBias: 57, diffLock: 75 } },
  corsair: { character: 'Supercharged widebody muscle: tall gears, endless torque. Squeeze the throttle or it lights the rears.',
    fw: 0.56, ratios: [2.97, 2.07, 1.43, 1.0, 0.84, 0.56], lsd: 0.6, ride: { hz: 1.55, roll: 3.2 }, tune: { brakeBias: 63, diffLock: 55 } },
  ironhide: { character: 'Heavy retro brawler: big-block V8, soft springs, body roll. Point it, wait, then hammer it down the straight.',
    fw: 0.57, ratios: [2.66, 1.78, 1.3, 1.0, 0.8, 0.63], lsd: 0.45, grip: 0.98, ride: { hz: 1.4, roll: 3.9 }, tune: { brakeBias: 64 } },
  veloce: { character: 'Open-top mid-engined V8 spyder: light, balanced, and a scream to 8,500 rpm. Neutral until it isn\'t.',
    tyre: 'sport', fw: 0.42, steer: 0.5, lsd: 0.6, redline: 8500, ride: { hz: 1.95, roll: 2.3, front: 0.58 }, tune: { camber: -2.0, brakeBias: 58 } },
  legacy_gtr: { character: '1975 touring racer: five-speed dogleg, period rubber and no aero. Light, honest, slides early and catches easy.',
    tyre: 'touring', fw: 0.53, ratios: [2.92, 1.98, 1.47, 1.17, 0.96], steer: 0.52, lsd: 0.55, aero: 1.5, redline: 7800,
    ride: { hz: 1.75, zeta: 0.38, roll: 3.0, front: 0.6 }, tune: { camber: -2.2, rideMm: -10, brakeBias: 60, diffLock: 55 } },
  continental: { character: '1967 fastback cruiser: open diff, soft springs, slow steering. Forgiving and happiest sideways at low speed.',
    lsd: 0.12 },
};
export const raceSignature = (id: string): RaceSignature | undefined => RACE_SIGNATURES[id];

/** the setup a car leaves the showroom with: the balanced base plus its factory race setup */
export function factoryTune(carId: string, massKg: number, drivetrain: CarSpec['drivetrain']): Tune {
  return { ...defaultTune(massKg, drivetrain), ...(RACE_SIGNATURES[carId]?.tune ?? {}) };
}

interface Arche { grip: number; aero: number; wheelbase: number; trackWidth: number; wheelRadius: number; length: number; width: number; height: number; topScale: number; vehicleClass: NonNullable<CarSpec['vehicleClass']>;
  susp?: { springRateNm: number; damperNsM: number; antiRollFactor: number; travelM: number; rideHeightM: number }; steer?: number; offroadGrip?: number; cg?: number }
const ARCHE: Record<Archetype, Arche> = {
  gt: { grip: 1.11, aero: 3.6, wheelbase: 2.74, trackWidth: 1.66, wheelRadius: 0.35, length: 4.68, width: 1.96, height: 1.28, topScale: 1.03, vehicleClass: 'gt' },
  track: { grip: 1.28, aero: 5.8, wheelbase: 2.68, trackWidth: 1.7, wheelRadius: 0.34, length: 4.54, width: 1.98, height: 1.18, topScale: 1.12, vehicleClass: 'track' },
  muscle: { grip: 1.02, aero: 2.1, wheelbase: 2.78, trackWidth: 1.64, wheelRadius: 0.35, length: 4.8, width: 1.96, height: 1.34, topScale: 0.99, vehicleClass: 'muscle' },
  touring: { grip: 1.08, aero: 2.6, wheelbase: 2.62, trackWidth: 1.6, wheelRadius: 0.33, length: 4.5, width: 1.86, height: 1.3, topScale: 0.96, vehicleClass: 'gt' },
  classic: { grip: 0.91, aero: 0.6, wheelbase: 2.6, trackWidth: 1.54, wheelRadius: 0.34, length: 4.5, width: 1.76, height: 1.32, topScale: 0.90, vehicleClass: 'muscle', steer: 0.5, susp: { springRateNm: 42000, damperNsM: 5400, antiRollFactor: 0.5, travelM: 0.16, rideHeightM: 0.13 } },
  rally: { grip: 1.03, aero: 1.1, wheelbase: 2.6, trackWidth: 1.64, wheelRadius: 0.36, length: 4.4, width: 1.88, height: 1.4, topScale: 0.93, vehicleClass: 'rally', offroadGrip: 0.06, susp: { springRateNm: 40000, damperNsM: 5800, antiRollFactor: 0.5, travelM: 0.24, rideHeightM: 0.2 } },
  buggy: { grip: 0.98, aero: 0.6, wheelbase: 2.55, trackWidth: 1.72, wheelRadius: 0.4, length: 4.1, width: 2.0, height: 1.5, topScale: 0.91, vehicleClass: 'buggy', offroadGrip: 0.08, susp: { springRateNm: 36000, damperNsM: 5200, antiRollFactor: 0.45, travelM: 0.28, rideHeightM: 0.24 } },
  truck: { grip: 0.89, aero: 0.5, wheelbase: 3.1, trackWidth: 1.8, wheelRadius: 0.42, length: 5.5, width: 2.1, height: 1.9, topScale: 0.84, vehicleClass: 'truck', offroadGrip: 0.07, cg: 0.78, susp: { springRateNm: 52000, damperNsM: 7200, antiRollFactor: 0.7, travelM: 0.24, rideHeightM: 0.22 } },
  suv: { grip: 0.92, aero: 0.7, wheelbase: 2.95, trackWidth: 1.7, wheelRadius: 0.39, length: 4.9, width: 1.95, height: 1.8, topScale: 0.85, vehicleClass: 'truck', offroadGrip: 0.04, cg: 0.72, susp: { springRateNm: 54000, damperNsM: 7000, antiRollFactor: 0.7, travelM: 0.22, rideHeightM: 0.2 } },
  ev: { grip: 1.12, aero: 3.4, wheelbase: 2.84, trackWidth: 1.66, wheelRadius: 0.35, length: 4.8, width: 1.96, height: 1.36, topScale: 1.04, vehicleClass: 'ev' },
  sedan: { grip: 0.91, aero: 0.7, wheelbase: 2.82, trackWidth: 1.60, wheelRadius: 0.34, length: 4.85, width: 1.86, height: 1.46, topScale: 0.84, vehicleClass: 'gt', susp: { springRateNm: 44000, damperNsM: 5600, antiRollFactor: 0.60, travelM: 0.16, rideHeightM: 0.15 } },
  compact: { grip: 0.89, aero: 0.5, wheelbase: 2.56, trackWidth: 1.54, wheelRadius: 0.31, length: 4.05, width: 1.78, height: 1.48, topScale: 0.79, vehicleClass: 'gt', susp: { springRateNm: 40000, damperNsM: 5200, antiRollFactor: 0.56, travelM: 0.15, rideHeightM: 0.14 } },
  van: { grip: 0.83, aero: 0.3, wheelbase: 3.25, trackWidth: 1.74, wheelRadius: 0.37, length: 5.45, width: 2.04, height: 2.32, topScale: 0.74, vehicleClass: 'truck', cg: 0.84, susp: { springRateNm: 58000, damperNsM: 7600, antiRollFactor: 0.72, travelM: 0.20, rideHeightM: 0.19 } },
  commercial: { grip: 0.78, aero: 0.2, wheelbase: 4.10, trackWidth: 1.95, wheelRadius: 0.48, length: 6.90, width: 2.38, height: 2.95, topScale: 0.68, vehicleClass: 'truck', cg: 1.05, susp: { springRateNm: 76000, damperNsM: 9400, antiRollFactor: 0.78, travelM: 0.22, rideHeightM: 0.26 } },
};

/** peak torque when the maker does not give it */
export function estimateNm(c: CarDef): number {
  if (c.nm) return c.nm;
  return Math.round(c.hp * (c.powertrain === 'ev' ? 1.75 : c.aspiration === 'Naturally Aspirated' ? 0.95 : 1.2));
}

const ICE_CURVES: Record<string, CarSpec['engine']['torqueCurve']> = {
  'Naturally Aspirated': [0.56, 0.74, 0.88, 0.97, 1.0, 0.93],
  Supercharged: [0.68, 0.88, 0.98, 1.0, 0.94, 0.82],
  'Twin-Turbo': [0.5, 0.82, 1.0, 0.99, 0.92, 0.8],
  Electric: [1.0, 1.0, 0.98, 0.92, 0.84, 0.74],
};

// What each kind of car is made of, for the tyre model (Classic handling never reads it): tyres, weight on the front axle, its own gearbox,
// full steering lock and how strongly its differential locks. A car's own data (drivetrain, power, weight, motor) moves it within its kind.
const SIX_AUTO = [3.6, 2.1, 1.4, 1.1, 0.89, 0.74];
const EIGHT_AUTO = [4.7, 3.1, 2.1, 1.67, 1.29, 1.0, 0.84, 0.67];
const IDENTITY: Record<Archetype, { tyre: TyreCompound; fw: number; ratios: number[]; steer: number; lsd: number }> = {
  gt: { tyre: 'sport', fw: 0.52, ratios: [3.1, 2.2, 1.65, 1.3, 1.06, 0.88, 0.74], steer: 0.52, lsd: 0.55 },
  track: { tyre: 'semiSlick', fw: 0.44, ratios: [3.0, 2.2, 1.72, 1.4, 1.17, 1.0, 0.86], steer: 0.46, lsd: 0.7 },
  muscle: { tyre: 'sport', fw: 0.55, ratios: [2.66, 1.78, 1.3, 1.0, 0.8, 0.63], steer: 0.5, lsd: 0.5 },
  touring: { tyre: 'semiSlick', fw: 0.62, ratios: [3.2, 2.3, 1.8, 1.45, 1.2, 1.0], steer: 0.5, lsd: 0.6 },
  classic: { tyre: 'touring', fw: 0.54, ratios: [2.52, 1.88, 1.46, 1.0], steer: 0.5, lsd: 0.2 },
  rally: { tyre: 'allTerrain', fw: 0.57, ratios: [3.3, 2.4, 1.85, 1.5, 1.25, 1.07], steer: 0.6, lsd: 0.75 },
  buggy: { tyre: 'allTerrain', fw: 0.42, ratios: [3.2, 2.1, 1.5, 1.15, 0.9], steer: 0.55, lsd: 0.8 },
  truck: { tyre: 'allTerrain', fw: 0.57, ratios: EIGHT_AUTO, steer: 0.55, lsd: 0.3 },
  suv: { tyre: 'touring', fw: 0.55, ratios: EIGHT_AUTO, steer: 0.56, lsd: 0.3 },
  ev: { tyre: 'sport', fw: 0.48, ratios: [1], steer: 0.52, lsd: 0.4 },
  sedan: { tyre: 'touring', fw: 0.55, ratios: SIX_AUTO, steer: 0.6, lsd: 0.1 },
  compact: { tyre: 'eco', fw: 0.62, ratios: [3.7, 2.1, 1.36, 1.03, 0.83, 0.69], steer: 0.62, lsd: 0.05 },
  van: { tyre: 'eco', fw: 0.56, ratios: EIGHT_AUTO, steer: 0.58, lsd: 0.1 },
  commercial: { tyre: 'eco', fw: 0.5, ratios: EIGHT_AUTO, steer: 0.6, lsd: 0.15 },
};

/** tyre widths from the car's weight and power (a 1,060 kg 112 hp compact rides on ~190 mm, a 1,480 kg 760 hp GT on 270 front / 315 rear);
 *  rear-drive and mid-engined cars with a lot of power per tonne run a wider rear; heavy commercial vehicles have dual rears (the rear width counts both) */
export function tyreWidths(def: CarDef): { f: number; r: number } {
  const f = Math.min(345, Math.max(175, 120 + 0.055 * def.kg + 0.09 * def.hp));
  const pw = (def.hp / def.kg) * 1000;
  const stagger = def.drivetrain === 'FWD' ? 0 : Math.min(0.18, Math.max(0, (pw - 150) / 1500)) * (def.drivetrain === 'AWD' ? 0.6 : 1);
  // trucks, buses and big vans over 3.5 t run dual rear wheels: twice the rubber carrying the rear axle
  const duals = def.archetype === 'commercial' && def.kg > 3500 ? 2 : 1;
  return { f: Math.round(f / 5) * 5, r: Math.round((Math.min(355, f * (1 + stagger)) * duals) / 5) * 5 };
}

// How each kind of car rides, for the tyre model: bounce frequency front (rear runs a little higher so the car pitches less over bumps),
// damping ratio, rebound vs bump, roll per g and the front's share of roll stiffness. Real-world ballparks: a luxury saloon ~1.1 Hz and ~5°/g,
// a sports car ~1.8 Hz and ~2.5°/g, a race car without big aero ~2.6 Hz and ~1.4°/g.
const RIDE: Record<Archetype, { hz: number; rear: number; zeta: number; rebound: number; roll: number; front: number }> = {
  gt: { hz: 1.75, rear: 1.08, zeta: 0.38, rebound: 1.5, roll: 2.6, front: 0.6 },
  track: { hz: 2.6, rear: 1.04, zeta: 0.55, rebound: 1.4, roll: 1.4, front: 0.56 },
  muscle: { hz: 1.45, rear: 1.1, zeta: 0.32, rebound: 1.6, roll: 3.6, front: 0.62 },
  touring: { hz: 2.3, rear: 1.05, zeta: 0.5, rebound: 1.4, roll: 1.8, front: 0.62 },
  classic: { hz: 1.15, rear: 1.1, zeta: 0.24, rebound: 1.7, roll: 5.5, front: 0.6 },
  rally: { hz: 1.5, rear: 1.05, zeta: 0.38, rebound: 1.4, roll: 3.2, front: 0.56 },
  buggy: { hz: 1.15, rear: 1.05, zeta: 0.34, rebound: 1.3, roll: 4.5, front: 0.55 },
  truck: { hz: 1.4, rear: 1.2, zeta: 0.3, rebound: 1.6, roll: 5.5, front: 0.6 },
  suv: { hz: 1.3, rear: 1.12, zeta: 0.3, rebound: 1.6, roll: 5.2, front: 0.62 },
  ev: { hz: 1.6, rear: 1.08, zeta: 0.35, rebound: 1.5, roll: 3.0, front: 0.6 },
  sedan: { hz: 1.25, rear: 1.1, zeta: 0.28, rebound: 1.6, roll: 4.6, front: 0.62 },
  compact: { hz: 1.4, rear: 1.12, zeta: 0.3, rebound: 1.6, roll: 4.4, front: 0.66 },
  van: { hz: 1.45, rear: 1.25, zeta: 0.28, rebound: 1.6, roll: 5.4, front: 0.6 },
  commercial: { hz: 1.6, rear: 1.25, zeta: 0.26, rebound: 1.6, roll: 4.8, front: 0.58 },
};

/** a car's own ride: its kind's numbers, moved by how hard it is built (performance index and power per tonne stiffen it, drivetrain sets the roll split) */
export function rideFor(def: Pick<CarDef, 'archetype' | 'pi' | 'hp' | 'kg' | 'drivetrain'> & { id?: string }, spec: CarSpec): RideIdentity {
  const sgr = def.id ? RACE_SIGNATURES[def.id]?.ride : undefined;
  const k = { ...RIDE[def.archetype], ...(sgr ?? {}) };
  const pw = (def.hp / def.kg) * 1000;
  const stiff = Math.min(1.14, Math.max(0.9, 1 + (def.pi - 700) / 2200 + (pw - 300) / 4000));
  let front = k.front;
  if (sgr?.front != null) front = sgr.front;                                   // the car's own roll split
  else if (def.drivetrain === 'FWD') front = Math.max(front, 0.66);                 // nose-heavy: more front roll stiffness keeps it from tucking in
  else if (def.drivetrain === 'RWD' && pw > 350) front = Math.min(front + 0.03, 0.66); // a lot of power at the rear: a stiffer front settles the rear on exit
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    hzF: r2(k.hz * stiff), hzR: r2(k.hz * k.rear * stiff), zeta: r2(k.zeta * Math.sqrt(stiff)), rebound: k.rebound,
    rollGrad: r2(k.roll / stiff), rollFront: r2(front),
    springRef: spec.suspension.springRateNm, damperRef: spec.suspension.damperNsM, arbRef: spec.suspension.antiRollFactor,
  };
}

function identityFor(def: CarDef, spec: CarSpec): CarSpec['dyn'] {
  const w = tyreWidths(def);
  const refs = { springRef: spec.suspension.springRateNm, damperRef: spec.suspension.damperNsM, arbRef: spec.suspension.antiRollFactor };
  if (def.id === 'kestrel') return designDyn(spec, { tyre: 'sport', frontWeight: 0.52, ratios: spec.gearRatios, steerMax: spec.steerMaxRad, lsd: 0.55, widthF: 275, widthR: 315, keepFinal: true,
    ride: { hzF: 1.8, hzR: 1.95, zeta: 0.4, rebound: 1.5, rollGrad: 2.4, rollFront: 0.62, ...refs } });
  if (def.id === 'aurelia') return designDyn(spec, { tyre: 'semiSlick', frontWeight: 0.43, ratios: spec.gearRatios, steerMax: 0.46, lsd: 0.7, widthF: 265, widthR: 325, keepFinal: true,
    ride: { hzF: 2.7, hzR: 2.8, zeta: 0.58, rebound: 1.4, rollGrad: 1.3, rollFront: 0.56, ...refs } });
  const k = IDENTITY[def.archetype], ev = def.powertrain === 'ev', sg = RACE_SIGNATURES[def.id];
  // front-drive cars carry their engine over the front wheels; a big engine in a heavy body adds a little more nose weight
  let fw = def.drivetrain === 'FWD' ? Math.max(0.6, k.fw) : def.drivetrain === 'AWD' && k.fw < 0.5 ? k.fw + 0.03 : k.fw;
  if (!ev) fw += Math.max(-0.02, Math.min(0.03, (def.hp / def.kg * 1000 - 220) * 0.00012));
  if (ev) fw = Math.min(fw, 0.5);                                            // battery in the floor
  if (sg?.fw != null) fw = sg.fw;
  const lsd = sg?.lsd ?? k.lsd;
  return designDyn(spec, { tyre: sg?.tyre ?? k.tyre, frontWeight: Math.round(fw * 1000) / 1000, ratios: ev ? [1] : sg?.ratios ?? k.ratios, steerMax: sg?.steer ?? k.steer,
    lsd: def.drivetrain === 'FWD' ? Math.min(lsd, 0.35) : lsd, widthF: w.f, widthR: w.r, ride: rideFor(def, spec) });
}

/** the stock physics spec of a car */
export function stockSpec(def: CarDef): CarSpec {
  const s = stockSpecBase(def);
  s.dyn = identityFor(def, s);
  return s;
}

function stockSpecBase(def: CarDef): CarSpec {
  // The physics was tuned on the Sovereign with the "sport" suspension (68 kN/m springs, 8.6 kN·s/m dampers: a damping ratio that settles the body without ringing).
  // Every car keeps that ratio, so a new car can never be badly underdamped.
  const SPORT = { springRateNm: 68000, damperNsM: 8600, antiRollFactor: 0.85, travelM: 0.13, rideHeightM: 0.12 };
  const bank = stockSoundBankFor(def.id, def.archetype, def.powertrain, def.soundBank);
  if (def.id === 'kestrel') { const k = structuredClone(CARS.kestrel); k.suspension = { ...k.suspension, ...SPORT }; k.engine.soundBank = bank; k.engine.soundUpgradeLevel = 0; return k; }
  if (def.id === 'aurelia') { const k = structuredClone(CARS.aurelia); k.suspension = { ...k.suspension, damperNsM: Math.round(k.suspension.springRateNm * 0.1265) }; k.engine.soundBank = bank; k.engine.soundUpgradeLevel = 0; return k; }
  const a = ARCHE[def.archetype], base = { ...CARS.kestrel, suspension: { ...CARS.kestrel.suspension, ...SPORT } };
  const pw = def.hp / def.kg;
  const top = Math.min(94.5, Math.max(50.5, (81.5 + 30 * Math.log(Math.max(0.06, pw) / 0.513)) * a.topScale));
  const brakeTierMult = def.pi >= 900 ? 1.42 : def.pi >= 800 ? 1.24 : def.pi >= 700 ? 1.10 : def.pi >= 600 ? 0.96 : 0.84;
  const ev = def.powertrain === 'ev';
  const sg = RACE_SIGNATURES[def.id];
  const redline = sg?.redline ?? (ev ? 8000 : def.aspiration === 'Twin-Turbo' ? 7000 : def.hp / def.kg > 0.55 ? 8200 : 7000);
  const awdBonus = def.drivetrain === 'AWD' ? 0.03 : 0;
  return {
    ...structuredClone(base),
    id: def.id,
    manufacturer: def.make, model: def.name, origin: 'Forth America', tagline: def.summary,
    classLabel: classLabel(def.pi),
    length: a.length, width: a.width, height: a.height, wheelbase: a.wheelbase, trackWidth: a.trackWidth, wheelRadius: a.wheelRadius,
    massKg: def.kg, cgHeightM: sg?.cg ?? a.cg, vehicleClass: a.vehicleClass, drivetrain: def.drivetrain,
    topSpeedMps: top, corneringGrip: Math.round((a.grip + awdBonus) * (sg?.grip ?? 1) * 1000) / 1000, aeroDownforce: Math.round(a.aero * (sg?.aero ?? 1) * 100) / 100, steerMaxRad: a.steer ? base.steerMaxRad : base.steerMaxRad,
    offroadGrip: sg?.offroad ?? a.offroadGrip ?? 0, wetSensitivity: 1,
    engine: {
      code: def.id.toUpperCase().slice(0, 8), name: def.engineText, layout: def.engineText, displacementL: 0, aspiration: def.aspiration,
      peakHp: def.hp, peakTorqueNm: estimateNm(def), idleRpm: ev ? 1000 : 900, redlineRpm: redline,
      torqueCurve: [...ICE_CURVES[def.aspiration]] as CarSpec['engine']['torqueCurve'], pitchBaseHz: ev ? 60 : 40 + Math.min(20, def.hp / 60),
      soundBank: bank,
      soundUpgradeLevel: 0,
    },
    suspension: { ...base.suspension, ...(a.susp ?? {}), architecture: 'Stock' },
    brakes: { ...base.brakes, systemName: def.pi >= 900 ? 'Carbon-Ceramic' : def.pi >= 800 ? '6-Piston Sport' : 'Stock', maxTorqueNm: Math.round((2400 + def.kg * 1.75) * brakeTierMult), rotorDiameterMm: 340 + Math.round(def.kg / 40) },
  };
}

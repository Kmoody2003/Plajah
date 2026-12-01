/**
 * Decor visualisation grounded in the real plan.
 *
 * AI "decorate my venue" apps make pretty pictures that don't match what gets set up. Here every render prompt is
 * built from the plan's actual counts, sizes, linen sizes/colours, chair model, dance floor and lighting, and the
 * 3D view's snapshot of the to-scale layout is sent as the reference image with an instruction to keep geometry
 * and furniture positions. Follow-up turns ("make the florals taller", "candlelight only") edit the previous
 * render conversationally — on Gemini's image model in the cloud, or the Plajah GPU sidecar / Tela Diffusion
 * runtime locally (img2img from the snapshot at moderate strength keeps the layout).
 */
import { fixture } from './fixtures';
import { fabric, linenFor } from './fabrics';
import { seatsAt } from './layout';
import { DESIGN_PRINCIPLES } from './knowledge';
import { COLOR_WORDS } from './agent';
import type { FloorPlan } from './model';

export type DecorLane = 'CLOUD' | 'LOCAL';
export interface DecorTurn { role: 'user' | 'model'; text: string; image?: { mimeType: string; data: string } }

export const DECOR_PRESETS: { key: string; label: string; prompt: string }[] = [
  { key: 'garden', label: 'Garden romance', prompt: 'lush garden romance: blush and ivory garden roses, trailing greenery, low compotes, taper candles in brass, soft warm string lights overhead' },
  { key: 'black_tie', label: 'Black-tie gold', prompt: 'black-tie glamour: black and gold, tall gold candelabra with white orchids, mirrored chargers, pin-spot lighting on centerpieces, deep amber uplighting' },
  { key: 'modern', label: 'Modern minimal', prompt: 'modern minimal: crisp white, sculptural single-stem arrangements, clear glass, linear LED accents, cool neutral uplighting' },
  { key: 'boho', label: 'Boho desert', prompt: 'boho desert: terracotta, pampas grass, dried palm, rattan accents, macramé, warm 2700K glow, low lounge rugs' },
  { key: 'winter', label: 'Winter wonderland', prompt: 'winter wonderland: white and silver, frosted branches, crystal garlands, cool blue uplighting, candle clusters' },
  { key: 'tropical', label: 'Tropical', prompt: 'tropical: monstera and palm leaves, orchids, bird of paradise, bamboo accents, sunset-toned uplighting' },
  { key: 'rustic', label: 'Rustic barn', prompt: 'rustic: bare wood, burlap runners, mason jars, wildflowers, Edison bulbs, warm amber light' },
  { key: 'corporate', label: 'Corporate brand', prompt: 'corporate gala: brand colors as accents, clean centerpieces, stage with LED wall, cool white key light, step-and-repeat' },
];

const colorName = (hex: string) => {
  const e = Object.entries(COLOR_WORDS).find(([, v]) => v.toLowerCase() === hex.toLowerCase());
  return e ? e[0] : hex;
};

/** The facts of the plan, in words an image model follows. */
export function planFacts(plan: FloorPlan): string {
  const b = plan.brief;
  const room = plan.rooms.find(r => r.id === plan.primaryRoomId) || plan.rooms[0];
  const counts = new Map<string, number>();
  for (const i of plan.items) counts.set(i.fixtureId, (counts.get(i.fixtureId) || 0) + 1);
  const tables = plan.items.filter(i => fixture(i.fixtureId).category === 'TABLE' && seatsAt(i) > 2);
  const t0 = tables[0] ? fixture(tables[0].fixtureId) : null;
  const linen = t0 ? linenFor(t0, b.linenDrop, b.linenFabric) : null;
  const df = plan.items.find(i => i.fixtureId === 'dance_floor');
  const parts = [
    `${room.name}: about ${Math.round(Math.abs(room.polygon.reduce((s, p, i, a) => s + p.x * a[(i + 1) % a.length].y - a[(i + 1) % a.length].x * p.y, 0)) / 2)} sq ft, ${room.ceilingFt} ft ceiling, ${room.floor.toLowerCase().replace('_', ' ')} floor.`,
    t0 ? `${tables.length} ${t0.name} tables seating ${tables.reduce((n, t) => n + seatsAt(t), 0)}, dressed in ${linen?.kind === 'NONE' ? 'bare wood with runners' : `${b.linenDrop.toLowerCase()}-length ${colorName(b.linenColor)} ${fabric(b.linenFabric).name.toLowerCase()} linens`}` : '',
    b.chairFixtureId ? `${fixture(b.chairFixtureId).name.replace(/\s*\(.*\)/, '').toLowerCase()}s` : '',
    `accent color ${colorName(b.accentColor)} (napkins, sashes, runners)`,
    df ? `a ${df.w}×${df.d} ft dance floor` : '',
    counts.get('stage_deck') ? 'a skirted stage' : '',
    counts.get('sweetheart') ? 'a sweetheart table on the focal wall' : '',
    counts.get('bar_8') ? `${counts.get('bar_8')} bars` : '',
    counts.get('uplight') ? `${counts.get('uplight')} LED uplights washing the walls` : '',
    counts.get('photo_booth') ? 'a photo booth backdrop' : '',
    counts.get('sofa') ? 'a lounge vignette' : '',
  ];
  return parts.filter(Boolean).join('; ');
}

export function decorPrompt(plan: FloorPlan, ask: string, opts: { view?: 'WIDE' | 'TABLESCAPE' | 'FOCAL' | 'ENTRANCE'; withReference?: boolean } = {}): string {
  const view = opts.view || 'WIDE';
  const shot = { WIDE: 'wide-angle establishing photo from the entrance, eye level', TABLESCAPE: 'close tablescape photo of one guest table, 35mm, shallow depth of field', FOCAL: 'photo of the focal wall (stage / sweetheart table) and dance floor', ENTRANCE: 'photo of the entrance moment and escort-card display' }[view];
  return [
    `Photorealistic event design rendering, ${shot}.`,
    `Event: ${plan.brief.title} (${plan.brief.type.toLowerCase().replace('_', ' ')}, ${plan.brief.guestCount} guests). Theme: ${plan.brief.theme}.`,
    `Exact setup (do not change counts, sizes or arrangement): ${planFacts(plan)}.`,
    opts.withReference ? 'The reference image is the to-scale 3D layout of this exact room: keep the room geometry, camera, table positions and furniture counts EXACTLY; only replace materials, florals, lighting and styling.' : '',
    `Design direction: ${ask || plan.brief.notes || plan.brief.theme}.`,
    `Follow pro design rules: ${DESIGN_PRINCIPLES.slice(4, 7).join(' ')}`,
    'Real, rentable items only. No text, logos, watermarks or people in the foreground.',
  ].filter(Boolean).join('\n');
}

/** Turn a follow-up ("taller florals") into an edit instruction on the previous render. */
export function decorEditPrompt(plan: FloorPlan, ask: string): string {
  return `Edit the previous image: ${ask}. Keep everything else identical — same room, camera, table count and positions, linens (${colorName(plan.brief.linenColor)}), chairs and lighting unless asked. Setup facts: ${planFacts(plan)}.`;
}

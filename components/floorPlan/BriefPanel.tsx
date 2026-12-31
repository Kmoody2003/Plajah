import { RefreshCw, Plus, Trash2 } from 'lucide-react';
import { EVENT_GUIDES, REGIONS, SQFT_PER_GUEST, occupantLoadFactor } from '../../services/floorPlan/knowledge';
import { FIXTURES } from '../../services/floorPlan/fixtures';
import { FABRICS } from '../../services/floorPlan/fabrics';
import { COLOR_WORDS } from '../../services/floorPlan/agent';
import { ROOM_TEMPLATES, rectRoom } from '../../services/floorPlan/model';
import { polygonArea } from '../../services/floorPlan/geometry';
import type { EventBrief, EventStyle, EventType, FloorPlan, OpeningKind, Room } from '../../services/floorPlan/model';
import { Btn, Field, Section, Toggle, inputCls } from './ui';

const STYLES: EventStyle[] = ['RECEPTION', 'BANQUET', 'BANQUET_LONG', 'CABARET', 'THEATER', 'CEREMONY', 'CLASSROOM', 'CONFERENCE_U', 'BOARDROOM', 'HOLLOW_SQUARE', 'COCKTAIL'];
const nice = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
const SWATCHES = ['ivory', 'white', 'champagne', 'blush', 'dusty rose', 'sage', 'emerald', 'dusty blue', 'navy', 'burgundy', 'terracotta', 'gold', 'black', 'lavender'];

export default function BriefPanel({ plan, onChange, onRelayout }: { plan: FloorPlan; onChange: (p: FloorPlan, label?: string) => void; onRelayout: () => void }) {
  const b = plan.brief;
  const set = (patch: Partial<EventBrief>, label = 'Edit brief') => onChange({ ...plan, brief: { ...b, ...patch } }, label);
  const feat = (patch: Partial<EventBrief['features']>) => set({ features: { ...b.features, ...patch } }, 'Toggle feature');
  const room = plan.rooms.find(r => r.id === plan.primaryRoomId) || plan.rooms[0];
  const setRoom = (r: Room) => onChange({ ...plan, rooms: plan.rooms.map(x => (x.id === r.id ? r : x)) }, 'Edit room');
  const isRect = room.polygon.length === 4 && room.polygon[0].y === room.polygon[1].y && room.polygon[1].x === room.polygon[2].x;
  const W = isRect ? room.polygon[1].x - room.polygon[0].x : 0, D = isRect ? room.polygon[2].y - room.polygon[1].y : 0;
  const area = polygonArea(room.polygon);
  // Comfort and code: never suggest more than the occupant-load estimate for this style.
  const cap = Math.floor(area / Math.max(SQFT_PER_GUEST[b.style].ideal, occupantLoadFactor(b.style)));
  const tables = FIXTURES.filter(f => f.category === 'TABLE');
  const chairs = FIXTURES.filter(f => f.category === 'CHAIR');

  return (
    <div className="space-y-5">
      <Section title="Event">
        <Field label="Name"><input className={inputCls} value={b.title} onChange={e => onChange({ ...plan, name: e.target.value, brief: { ...b, title: e.target.value } }, 'Rename')} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Type">
            <select className={inputCls} value={b.type} onChange={e => { const t = e.target.value as EventType; const g = EVENT_GUIDES[t]; set({ type: t, style: g.defaultStyle, service: g.defaultService }, 'Event type'); }}>
              {Object.entries(EVENT_GUIDES).map(([k, g]) => <option key={k} value={k}>{g.label}</option>)}
            </select>
          </Field>
          <Field label="Guests"><input type="number" min={1} max={5000} className={inputCls} value={b.guestCount} onChange={e => set({ guestCount: Math.max(1, Math.min(5000, Number(e.target.value) || 1)) }, 'Guest count')} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Layout style" hint={SQFT_PER_GUEST[b.style].note}>
            <select className={inputCls} value={b.style} onChange={e => set({ style: e.target.value as EventStyle }, 'Style')}>{STYLES.map(s => <option key={s} value={s}>{nice(s)}</option>)}</select>
          </Field>
          <Field label="Service">
            <select className={inputCls} value={b.service} onChange={e => set({ service: e.target.value as EventBrief['service'] }, 'Service')}>{['PLATED', 'BUFFET', 'FAMILY_STYLE', 'STATIONS', 'HEAVY_APPS', 'NONE'].map(s => <option key={s} value={s}>{nice(s)}</option>)}</select>
          </Field>
        </div>
        <p className={`text-[11px] ${b.guestCount > cap ? 'text-amber-300' : 'text-white/45'}`}>{room.name}: {Math.round(area).toLocaleString()} sq ft comfortably fits ~{cap} guests in this style.</p>
      </Section>

      <Section title="Tables, chairs & linens">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Guest tables"><select className={inputCls} value={b.tableFixtureId} onChange={e => set({ tableFixtureId: e.target.value }, 'Tables')}>{tables.map(f => <option key={f.id} value={f.id}>{f.name} · {f.seats}{f.maxSeats && f.maxSeats > (f.seats ?? 0) ? `-${f.maxSeats}` : ''}</option>)}</select></Field>
          <Field label="Chairs"><select className={inputCls} value={b.chairFixtureId} onChange={e => onChange({ ...plan, brief: { ...b, chairFixtureId: e.target.value }, items: plan.items.map(i => (i.chairFixtureId ? { ...i, chairFixtureId: e.target.value } : i)) }, 'Chairs')}>{chairs.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Fabric"><select className={inputCls} value={b.linenFabric} onChange={e => set({ linenFabric: e.target.value as EventBrief['linenFabric'] }, 'Fabric')}>{FABRICS.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
          <Field label="Drop"><select className={inputCls} value={b.linenDrop} onChange={e => set({ linenDrop: e.target.value as EventBrief['linenDrop'] }, 'Linen drop')}><option value="LAP">Lap (~12")</option><option value="HALF">Half (~15")</option><option value="FLOOR">Floor-length</option></select></Field>
        </div>
        <Field label="Linen colour">
          <div className="flex flex-wrap gap-1.5">
            {SWATCHES.map(n => <button key={n} type="button" title={n} aria-label={`Linen ${n}`} onClick={() => set({ linenColor: COLOR_WORDS[n] }, 'Linen colour')} className={`h-6 w-6 rounded-full border ${b.linenColor === COLOR_WORDS[n] ? 'ring-2 ring-[#FF8C00] border-white' : 'border-white/20'}`} style={{ background: COLOR_WORDS[n] }} />)}
            <input type="color" aria-label="Custom linen colour" value={b.linenColor} onChange={e => set({ linenColor: e.target.value }, 'Linen colour')} className="h-6 w-8 rounded bg-transparent" />
          </div>
        </Field>
        <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
          <Field label="Theme / design direction"><input className={inputCls} value={b.theme} onChange={e => set({ theme: e.target.value }, 'Theme')} /></Field>
          <Field label="Accent"><input type="color" value={b.accentColor} onChange={e => set({ accentColor: e.target.value }, 'Accent')} className="h-8 w-10 rounded bg-transparent" /></Field>
        </div>
      </Section>

      <Section title="Features">
        <div className="grid grid-cols-2 gap-1.5">
          {([['danceFloor', 'Dance floor'], ['dj', 'DJ'], ['band', 'Band'], ['stage', 'Stage'], ['cakeTable', 'Cake table'], ['giftTable', 'Gift table'], ['registration', 'Registration'], ['photoBooth', 'Photo booth'], ['lounge', 'Lounge'], ['podium', 'Podium'], ['ceremonyArch', 'Ceremony arch']] as [keyof EventBrief['features'], string][]).map(([k, l]) => <Toggle key={k} label={l} on={!!b.features[k]} onChange={v => feat({ [k]: v })} />)}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Head table"><select className={inputCls} value={b.features.headTable || 'NONE'} onChange={e => feat({ headTable: e.target.value as any })}><option value="NONE">None</option><option value="SWEETHEART">Sweetheart</option><option value="HEAD_TABLE">Head table</option><option value="KING">King table</option></select></Field>
          <Field label="Bars"><input type="number" min={0} max={20} placeholder="auto" className={inputCls} value={b.features.bars ?? ''} onChange={e => feat({ bars: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
          <Field label="Screens"><input type="number" min={0} max={8} className={inputCls} value={b.features.screens ?? 0} onChange={e => feat({ screens: Number(e.target.value) || 0 })} /></Field>
        </div>
        <Btn kind="primary" className="w-full" onClick={onRelayout}><RefreshCw size={12} /> Re-layout with pro rules</Btn>
        <p className="text-[10px] text-white/35">Hand-placed and locked items stay put. Everything else is rebuilt.</p>
      </Section>

      <Section title="Budget">
        <div className="grid grid-cols-2 gap-2">
          <Field label="Total event budget" hint="Optional — compares rentals & décor to the 19% benchmark"><input type="number" min={0} className={inputCls} value={b.budgetUsd || ''} placeholder="$" onChange={e => set({ budgetUsd: Number(e.target.value) || 0 }, 'Budget')} /></Field>
          <Field label="Décor tier"><select className={inputCls} value={b.budgetTier} onChange={e => set({ budgetTier: e.target.value as EventBrief['budgetTier'] }, 'Tier')}>{['ECONOMY', 'STANDARD', 'PREMIUM', 'LUXURY'].map(t => <option key={t} value={t}>{nice(t)}</option>)}</select></Field>
        </div>
        <Field label="Region (price index)"><select className={inputCls} value={b.regionKey} onChange={e => set({ regionKey: e.target.value as EventBrief['regionKey'] }, 'Region')}>{Object.entries(REGIONS).map(([k, r]) => <option key={k} value={k}>{r.label} ×{r.mult}</option>)}</select></Field>
      </Section>

      <Section title="Room">
        <Field label="Start from a venue template">
          <select className={inputCls} value="" onChange={e => { const t = ROOM_TEMPLATES.find(x => x.key === e.target.value); if (t) { const r = rectRoom(t.label, t.w, t.d, { id: room.id, ceilingFt: t.ceiling }); onChange({ ...plan, rooms: plan.rooms.map(x => (x.id === room.id ? r : x)), items: plan.items.filter(i => i.roomId !== room.id) }, 'Template'); setTimeout(onRelayout, 0); } }}>
            <option value="">Choose…</option>{ROOM_TEMPLATES.map(t => <option key={t.key} value={t.key}>{t.label} — {t.w}×{t.d} ft ({t.note})</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Name"><input className={inputCls} value={room.name} onChange={e => setRoom({ ...room, name: e.target.value })} /></Field>
          <Field label="Ceiling ft"><input type="number" className={inputCls} value={room.ceilingFt} onChange={e => setRoom({ ...room, ceilingFt: Number(e.target.value) || 10 })} /></Field>
          <Field label="Posted occ."><input type="number" placeholder="—" className={inputCls} value={room.postedOccupancy ?? ''} onChange={e => setRoom({ ...room, postedOccupancy: e.target.value ? Number(e.target.value) : undefined })} /></Field>
        </div>
        {isRect && <div className="grid grid-cols-2 gap-2">
          <Field label="Width ft"><input type="number" className={inputCls} value={W} onChange={e => { const w = Math.max(8, Number(e.target.value) || W); setRoom({ ...room, polygon: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: D }, { x: 0, y: D }], openings: room.openings.map(o => ({ ...o, offset: o.wall % 2 === 0 ? Math.min(o.offset * (w / W), w - o.width / 2) : o.offset })) }); }} /></Field>
          <Field label="Depth ft"><input type="number" className={inputCls} value={D} onChange={e => { const d = Math.max(8, Number(e.target.value) || D); setRoom({ ...room, polygon: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: d }, { x: 0, y: d }], openings: room.openings.map(o => ({ ...o, offset: o.wall % 2 === 1 ? Math.min(o.offset * (d / D), d - o.width / 2) : o.offset })) }); }} /></Field>
        </div>}
        <div className="space-y-1.5">
          {room.openings.map(o => (
            <div key={o.id} className="grid grid-cols-[1fr_52px_52px_52px_auto] gap-1 items-center">
              <select className={inputCls} value={o.kind} onChange={e => setRoom({ ...room, openings: room.openings.map(x => (x.id === o.id ? { ...x, kind: e.target.value as OpeningKind } : x)) })}>{['DOOR', 'DOUBLE_DOOR', 'EXIT', 'SERVICE_DOOR', 'WINDOW', 'OPENING'].map(k => <option key={k} value={k}>{nice(k)}{o.mainEntry ? ' (main)' : ''}</option>)}</select>
              <input title="Wall #" type="number" min={0} max={room.polygon.length - 1} className={inputCls} value={o.wall} onChange={e => setRoom({ ...room, openings: room.openings.map(x => (x.id === o.id ? { ...x, wall: Number(e.target.value) } : x)) })} />
              <input title="Offset ft" type="number" className={inputCls} value={Math.round(o.offset * 10) / 10} onChange={e => setRoom({ ...room, openings: room.openings.map(x => (x.id === o.id ? { ...x, offset: Number(e.target.value) } : x)) })} />
              <input title="Width ft" type="number" className={inputCls} value={o.width} onChange={e => setRoom({ ...room, openings: room.openings.map(x => (x.id === o.id ? { ...x, width: Number(e.target.value) || 3 } : x)) })} />
              <button type="button" aria-label="Remove opening" className="text-white/40 hover:text-red-300 p-1" onClick={() => setRoom({ ...room, openings: room.openings.filter(x => x.id !== o.id) })}><Trash2 size={12} /></button>
            </div>
          ))}
          <Btn onClick={() => setRoom({ ...room, openings: [...room.openings, { id: `op_${Date.now().toString(36)}`, kind: 'EXIT', wall: 1, offset: 6, width: 3 }] })}><Plus size={12} /> Door / exit</Btn>
          <p className="text-[10px] text-white/35">Wall 0 = top, then clockwise. Mark every usable exit — the egress check counts them.</p>
        </div>
      </Section>
    </div>
  );
}


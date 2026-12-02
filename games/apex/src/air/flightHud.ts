import type { AirTelemetry } from './index';

// The flight HUD: while flying or skydiving it takes the corner where the car's speedometer cluster sits (that cluster is put away in the air). It shows the
// aircraft, its engine, airspeed, height, heading and climb, a throttle bar, and the controls, laid out as the car's are (W / RT throttle, S / LT back off
// and brake, A / D / the left stick steer, Space / A the brake), in keyboard or controller labels, whichever the player used last. The row for what to do
// next (start the engine, roll, lift off, get out) is lit.

type Row = { keys: string[]; label: string; on?: boolean };

const CSS = `
.air-hud{position:absolute;right:max(20px,env(safe-area-inset-right));bottom:max(15px,env(safe-area-inset-bottom));width:330px;padding:12px 14px 10px;border-radius:16px;
  background:linear-gradient(160deg,rgba(8,17,27,.86),rgba(8,17,27,.62));border:1px solid rgba(112,220,230,.28);backdrop-filter:blur(10px);font:600 11px 'JetBrains Mono',monospace;color:#e8f2f6;display:none}
.air-hud .ah-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
.air-hud .ah-name{font:800 12px Outfit,system-ui,sans-serif;letter-spacing:.14em;text-transform:uppercase;color:#70dce6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.air-hud .ah-eng{font:800 9px Outfit,system-ui,sans-serif;letter-spacing:.16em;padding:3px 8px;border-radius:999px;white-space:nowrap}
.air-hud .ah-eng[data-s=off]{background:rgba(255,92,92,.18);color:#ff9a9a;border:1px solid rgba(255,92,92,.45)}
.air-hud .ah-eng[data-s=starting]{background:rgba(255,191,119,.18);color:#ffcf8a;border:1px solid rgba(255,191,119,.5)}
.air-hud .ah-eng[data-s=on]{background:rgba(110,231,160,.16);color:#8ff0b6;border:1px solid rgba(110,231,160,.45)}
.air-hud .ah-mid{display:flex;gap:10px;align-items:stretch;margin-bottom:8px}
.air-hud .ah-gauges{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:4px 10px}
.air-hud .ah-g b{display:block;font:800 18px 'JetBrains Mono',monospace;color:#fff;line-height:1.05}
.air-hud .ah-g span{font-size:8px;letter-spacing:.18em;color:#9fb4c0}
.air-hud .ah-thr{width:16px;border-radius:6px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.16);position:relative;overflow:hidden}
.air-hud .ah-thr i{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(#ff8c00,#70dce6)}
.air-hud .ah-thr em{position:absolute;left:0;right:0;bottom:-14px;font:700 7px 'JetBrains Mono',monospace;color:#9fb4c0;text-align:center;font-style:normal}
.air-hud .ah-msg{min-height:14px;font:800 10px Outfit,system-ui,sans-serif;letter-spacing:.12em;color:#ffcf8a;margin:2px 0 7px;text-transform:uppercase}
.air-hud .ah-msg[data-warn="1"]{color:#ff8f8f}
.air-hud .ah-rows{display:grid;grid-template-columns:auto 1fr;gap:4px 8px;align-items:center}
.air-hud .ah-k{display:flex;gap:3px;justify-content:flex-end}
.air-hud kbd{font:800 9px 'JetBrains Mono',monospace;min-width:18px;padding:2px 5px;border-radius:5px;text-align:center;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.26);border-bottom-width:2px;color:#fff;white-space:nowrap}
.air-hud .ah-l{color:#c3d3db;font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.air-hud .ah-on kbd{background:rgba(255,140,0,.28);border-color:#ff8c00}
.air-hud .ah-on.ah-l{color:#ffd9a8;font-weight:800}
@media(max-width:800px){.air-hud{width:250px;padding:9px 10px 8px;right:max(6px,env(safe-area-inset-right));bottom:max(8px,env(safe-area-inset-bottom))}.air-hud .ah-g b{font-size:14px}.air-hud .ah-l{font-size:9px}}
.race-touch .air-hud{bottom:calc(max(14px,env(safe-area-inset-bottom)) + 158px)}
`;

export class FlightHud {
  private el: HTMLElement;
  private shown = false;
  private last = '';
  constructor(parent: HTMLElement) {
    if (!document.getElementById('air-hud-css')) { const st = document.createElement('style'); st.id = 'air-hud-css'; st.textContent = CSS; document.head.appendChild(st); }
    this.el = document.createElement('section');
    this.el.className = 'air-hud';
    this.el.setAttribute('aria-label', 'Flight instruments and controls');
    parent.appendChild(this.el);
  }

  /** t: null hides the panel; pad: label the controls for a controller */
  update(t: AirTelemetry | null, pad: boolean): void {
    if (!t) { if (this.shown) { this.el.style.display = 'none'; this.shown = false; this.last = ''; } return; }
    if (!this.shown) { this.el.style.display = 'block'; this.shown = true; }
    const html = this.render(t, pad);
    if (html !== this.last) { this.el.innerHTML = html; this.last = html; }
  }

  private render(t: AirTelemetry, pad: boolean): string {
    const hdg = ((Math.round(t.heading * 180 / Math.PI) % 360) + 360) % 360;
    const eng = t.kind === 'diver' ? (t.canopy ? 'CANOPY OPEN' : 'FREEFALL') : t.engine === 'off' ? 'ENGINE OFF' : t.engine === 'starting' ? 'STARTING' : 'ENGINE ON';
    const engS = t.kind === 'diver' ? (t.canopy ? 'on' : 'starting') : t.engine;
    const vs = Math.round(t.vsi);
    const gauges = t.kind === 'diver'
      ? [[`${Math.round(t.agl)}`, 'HEIGHT M'], [`${Math.round(-t.vsi * 3.6)}`, 'FALL KM/H'], [`${String(hdg).padStart(3, '0')}`, 'HEADING'], [`${Math.round(t.airspeedKt)}`, 'DRIFT KT']]
      : [[`${Math.round(t.airspeedKt)}`, 'AIRSPEED KT'], [`${Math.round(t.agl)}`, 'HEIGHT M'], [`${String(hdg).padStart(3, '0')}`, 'HEADING'], [`${vs > 0 ? '+' : ''}${vs}`, 'CLIMB M/S']];
    const { msg, warn } = this.next(t, pad);
    const rows = this.rows(t, pad);
    const thr = t.kind === 'diver' ? '' : `<div class="ah-thr" title="Throttle"><i style="height:${Math.round(t.throttle * 100)}%"></i><em>${t.kind === 'heli' ? 'COL' : 'THR'}</em></div>`;
    return `<div class="ah-top"><div class="ah-name">${esc(t.name)}</div><div class="ah-eng" data-s="${engS}">${eng}</div></div>`
      + `<div class="ah-mid"><div class="ah-gauges">${gauges.map(([v, l]) => `<div class="ah-g"><b>${v}</b><span>${l}</span></div>`).join('')}</div>${thr}</div>`
      + `<div class="ah-msg" data-warn="${warn ? 1 : 0}">${esc(msg)}</div>`
      + `<div class="ah-rows">${rows.map((r) => `<div class="ah-k${r.on ? ' ah-on' : ''}">${r.keys.map((k) => `<kbd>${esc(k)}</kbd>`).join('')}</div><div class="ah-l${r.on ? ' ah-on' : ''}">${esc(r.label)}</div>`).join('')}</div>`;
  }

  /** what to do next, in a few words */
  private next(t: AirTelemetry, pad: boolean): { msg: string; warn: boolean } {
    const W = pad ? 'RT' : 'W', BACK = pad ? 'pull the stick back' : 'hold ↓';
    if (t.message) return { msg: t.message, warn: true };
    if (t.kind === 'diver') return t.canopy ? { msg: 'Steer to a clear field · flare just before the ground', warn: false } : { msg: `${pad ? 'A' : 'Space'} opens the canopy`, warn: t.agl < 400 };
    if (t.stalled) return { msg: 'Stall · nose down, throttle up', warn: true };
    if (t.engine === 'off') return { msg: t.kind === 'heli' ? `Hold ${W} to start the rotor` : `Hold ${W} to start the engine`, warn: false };
    if (t.engine === 'starting') return { msg: 'Engine starting…', warn: false };
    if (t.kind === 'heli') return t.onGround ? { msg: `Hold ${W} to lift off`, warn: false } : { msg: `Let go to hover · ${pad ? 'LT' : 'S'} to come down`, warn: false };
    if (t.onGround) {
      if (t.throttle < 0.5 && t.airspeedKt < 10) return { msg: `${W} throttle up to roll`, warn: false };
      if (t.airspeedKt >= t.rotateKt) return { msg: `${BACK} to lift off`, warn: false };
      if (t.airspeedKt > 4) return { msg: `Rolling · lift off at ${t.rotateKt} kt`, warn: false };
      return { msg: t.canExit ? `Stopped · ${pad ? 'D-pad ←' : 'F'} to get out` : '', warn: false };
    }
    if (t.agl < 60 && t.vsi < -4) return { msg: 'Sinking fast · ease back, add power', warn: true };
    return { msg: '', warn: false };
  }

  private rows(t: AirTelemetry, pad: boolean): Row[] {
    const off = t.engine === 'off';
    if (t.kind === 'diver') return pad
      ? [{ keys: ['A'], label: 'Open the canopy', on: !t.canopy }, { keys: ['L-stick ↔'], label: 'Turn' }, { keys: ['RT', '↑'], label: t.canopy ? 'Fly on' : 'Track forward' }, { keys: ['LT', '↓'], label: 'Flare (canopy)' }]
      : [{ keys: ['Space'], label: 'Open the canopy', on: !t.canopy }, { keys: ['A', 'D'], label: 'Turn' }, { keys: ['W'], label: t.canopy ? 'Fly on' : 'Track forward' }, { keys: ['S'], label: 'Flare (canopy)' }];
    if (t.kind === 'heli') return pad
      ? [{ keys: ['RT'], label: off ? 'Start rotor · lift' : 'Climb', on: off || t.onGround }, { keys: ['LT'], label: 'Descend · let go to hover' }, { keys: ['L-stick ↔'], label: 'Turn (pedals)' },
         { keys: ['L-stick ↕'], label: 'Fly forward / back' }, { keys: ['R-stick'], label: 'Look around' }, { keys: ['D-pad ←'], label: 'Get out (landed)', on: t.canExit && !off }]
      : [{ keys: ['W'], label: off ? 'Start rotor · lift' : 'Climb', on: off || t.onGround }, { keys: ['S'], label: 'Descend · let go to hover' }, { keys: ['A', 'D'], label: 'Turn (pedals)' },
         { keys: ['↑', '↓'], label: 'Fly forward / back' }, { keys: ['←', '→'], label: 'Slide sideways' }, { keys: ['F'], label: 'Get out (landed)', on: t.canExit && !off }];
    const lift = !off && t.onGround && t.airspeedKt >= t.rotateKt;
    const roll = !off && t.onGround && t.throttle < 0.5 && t.airspeedKt < 10;
    const jump = t.canJump ? [{ keys: [pad ? 'D-pad →' : 'J'], label: 'Jump (above 400 m)', on: !t.onGround && t.agl > 400 }] : [];
    return pad
      ? [{ keys: ['RT'], label: off ? 'Start engine · throttle up' : 'Throttle up', on: off || roll }, { keys: ['LT'], label: 'Throttle down · brake' }, { keys: ['L-stick ↔'], label: t.onGround ? 'Steer' : 'Bank to turn' },
         { keys: ['L-stick ↕'], label: 'Pitch (back = nose up)', on: lift }, { keys: ['A'], label: 'Wheel brakes' }, ...jump, { keys: ['D-pad ←'], label: 'Get out (stopped)', on: t.canExit && !off && t.throttle < 0.05 }]
      : [{ keys: ['W'], label: off ? 'Start engine · throttle up' : 'Throttle up', on: off || roll }, { keys: ['S'], label: 'Throttle down · brake' }, { keys: ['A', 'D'], label: t.onGround ? 'Steer' : 'Bank to turn' },
         { keys: ['↑', '↓'], label: 'Pitch (↓ = nose up)', on: lift }, { keys: ['Q', 'E'], label: 'Rudder' }, { keys: ['Space'], label: 'Wheel brakes' }, ...jump, { keys: ['F'], label: 'Get out (stopped)', on: t.canExit && !off && t.throttle < 0.05 }];
  }
}

function esc(s: string): string { return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)); }

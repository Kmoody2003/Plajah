// SPICE netlist export: the open, decades-old text format every circuit simulator reads
// (ngspice, LTspice, Qucs-S, KiCad). Behavioural parts (555, 7805) are written as subcircuit calls
// with a note, since their models live in the user's simulator library.

import { compByKind, ledColor, parseSi } from './components';
import { type Circuit, netlist } from './circuit';
import { JFETS, OPAMPS, PENTODES, SPEAKERS, TRIODES, speakerElements } from './audioModels';

export function spiceNetlist(c: Circuit): string {
  const nl = netlist(c); const lines = [`* ${c.name} — exported from Plajah Electronics Lab`];
  const N = (id: string, pin: string) => String(nl.pinNet[id]?.[pin] ?? 0);
  const P = (p: Circuit['parts'][number], k: string) => parseSi(p.params[k] ?? compByKind(p.kind)?.params.find(x => x.key === k)?.default ?? 0);
  const models = new Set<string>();
  for (const p of c.parts) {
    const r = p.ref.replace(/[^A-Za-z0-9_]/g, '');
    switch (p.kind) {
      case 'resistor': lines.push(`R${r} ${N(p.id, '1')} ${N(p.id, '2')} ${P(p, 'R')}`); break;
      case 'potentiometer': { const R = P(p, 'R'), pos = Number(p.params.pos ?? 0.5); lines.push(`R${r}a ${N(p.id, '1')} ${N(p.id, 'W')} ${Math.max(0.1, R * pos)}`, `R${r}b ${N(p.id, 'W')} ${N(p.id, '2')} ${Math.max(0.1, R * (1 - pos))}`); break; }
      case 'capacitor': lines.push(`C${r} ${N(p.id, '1')} ${N(p.id, '2')} ${P(p, 'C')}`); break;
      case 'electrolytic': lines.push(`C${r} ${N(p.id, '+')} ${N(p.id, '-')} ${P(p, 'C')}`); break;
      case 'inductor': lines.push(`L${r} ${N(p.id, '1')} ${N(p.id, '2')} ${P(p, 'L')}`); break;
      case 'speaker': lines.push(`R${r} ${N(p.id, '+')} ${r}_vc ${P(p, 'R')}`, `L${r} ${r}_vc ${N(p.id, '-')} 0.1m`); break;
      case 'led': { const col = String(p.params.color ?? 'red'); const vf = ledColor(col).vf; const m = `LED_${col}`; if (!models.has(m)) { models.add(m); lines.push(`.model ${m} D(IS=${(0.02 / (Math.exp(vf / (2 * 0.025852)) - 1)).toExponential(3)} N=2 BV=5)`); } lines.push(`D${r} ${N(p.id, 'A')} ${N(p.id, 'K')} ${m}`); break; }
      case 'diode': { const m = p.params.type === 'rectifier' ? 'D1N4007' : 'D1N4148'; if (!models.has(m)) { models.add(m); lines.push(m === 'D1N4007' ? '.model D1N4007 D(IS=1n N=1.8 BV=1000)' : '.model D1N4148 D(IS=2.5n N=1.75 BV=75)'); } lines.push(`D${r} ${N(p.id, 'A')} ${N(p.id, 'K')} ${m}`); break; }
      case 'npn': if (!models.has('QNPN')) { models.add('QNPN'); lines.push(`.model QNPN NPN(IS=1e-14 BF=${p.params.beta ?? 100})`); } lines.push(`Q${r} ${N(p.id, 'C')} ${N(p.id, 'B')} ${N(p.id, 'E')} QNPN`); break;
      case 'nmos': if (!models.has('MN')) { models.add('MN'); lines.push(`.model MN NMOS(VTO=${p.params.vth ?? 2} KP=0.5 LAMBDA=0.01)`); } lines.push(`M${r} ${N(p.id, 'D')} ${N(p.id, 'G')} ${N(p.id, 'S')} ${N(p.id, 'S')} MN`); break;
      case 'battery': case 'coincell': case 'liion': lines.push(`V${r} ${r}_int ${N(p.id, '-')} DC ${P(p, 'V')}`, `R${r}int ${r}_int ${N(p.id, '+')} ${P(p, 'Rint')}`); break;
      case 'usb5v': lines.push(`V${r} ${N(p.id, 'VBUS')} ${N(p.id, 'GND')} DC ${P(p, 'V')}`); break;
      case 'dcsupply': lines.push(`V${r} ${N(p.id, '+')} ${N(p.id, '-')} DC ${P(p, 'V')}`); break;
      case 'mains': lines.push(`V${r} ${N(p.id, 'L')} ${N(p.id, 'N')} SIN(0 ${+(P(p, 'Vrms') * Math.SQRT2).toFixed(1)} ${P(p, 'f')})`); break;
      case 'switch': lines.push(`R${r} ${N(p.id, '1')} ${N(p.id, '2')} ${p.params.state === 'open' ? '1G' : '0.05'}`); break;
      case 'fuse': lines.push(`R${r} ${N(p.id, '1')} ${N(p.id, '2')} 0.01`); break;
      case 'ne555': lines.push(`* ${p.ref}: 555 timer — needs a 555 subcircuit model in your simulator library`, `X${r} ${['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THR', 'DIS', 'VCC'].map(k => N(p.id, k)).join(' ')} NE555`); break;
      case 'triode': {
        const t = String(p.params.tube ?? '12AX7'); const m = TRIODES[t] ?? TRIODES['12AX7']; const sub = `TRIODE_${t.replace(/\W/g, '')}`;
        if (!models.has(sub)) { models.add(sub); lines.push(`* Koren triode ${t}`, `.subckt ${sub} P G K`, `Bp P K I=V(P,K)>0 ? pwr(max(0,V(P,K)/${m.kp}*ln(1+exp(${m.kp}*(1/${m.mu}+V(G,K)/sqrt(${m.kvb}+V(P,K)*V(P,K)))))),${m.ex})/${m.kg1} : 0`, `Bg G K I=${m.gridK}*pwr(0.05*ln(1+exp(V(G,K)/0.05)),1.5)`, `Cgk G K ${m.cgk}`, `Cgp G P ${m.cgp}`, `Cpk P K ${m.cpk}`, '.ends'); }
        lines.push(`X${r} ${N(p.id, 'P')} ${N(p.id, 'G')} ${N(p.id, 'K')} ${sub}`); break;
      }
      case 'pentode': {
        const t = String(p.params.tube ?? 'EL34'); const m = PENTODES[t] ?? PENTODES.EL34; const sub = `PENTODE_${t.replace(/\W/g, '')}`;
        if (!models.has(sub)) { models.add(sub); lines.push(`* Koren pentode ${t}`, `.subckt ${sub} P G1 G2 K`, `Bp P K I=V(G2,K)>0 ? pwr(max(0,V(G2,K)/${m.kp}*ln(1+exp(${m.kp}*(1/${m.mu}+V(G1,K)/V(G2,K))))),${m.ex})/${m.kg1}*atan(max(0,V(P,K))/${m.kvb}) : 0`, `Bs G2 K I=pwr(max(0,V(G2,K)/${m.mu}+V(G1,K)),1.5)/${m.kg2}`, `Bg G1 K I=${m.gridK}*pwr(0.05*ln(1+exp(V(G1,K)/0.05)),1.5)`, '.ends'); }
        lines.push(`X${r} ${N(p.id, 'P')} ${N(p.id, 'G1')} ${N(p.id, 'G2')} ${N(p.id, 'K')} ${sub}`); break;
      }
      case 'njfet': { const t = String(p.params.type ?? 'J201'); const m = JFETS[t] ?? JFETS.J201; const mn = `NJ_${t.replace(/\W/g, '')}`; if (!models.has(mn)) { models.add(mn); lines.push(`.model ${mn} NJF(VTO=${m.vp} BETA=${(m.idss / (m.vp * m.vp)).toExponential(3)} LAMBDA=${m.lambda})`); } lines.push(`J${r} ${N(p.id, 'D')} ${N(p.id, 'G')} ${N(p.id, 'S')} ${mn}`); break; }
      case 'pnp': { const ge = p.params.material === 'germanium'; const mn = ge ? 'QPNP_GE' : 'QPNP'; if (!models.has(mn)) { models.add(mn); lines.push(ge ? `.model QPNP_GE PNP(IS=5e-8 BF=${p.params.beta ?? 100} BR=2 NF=1.15 ISC=2e-6)` : `.model QPNP PNP(IS=1e-14 BF=${p.params.beta ?? 100})`); } lines.push(`Q${r} ${N(p.id, 'C')} ${N(p.id, 'B')} ${N(p.id, 'E')} ${mn}`); break; }
      case 'opamp': {
        const m = OPAMPS[String(p.params.type ?? 'TL072')] ?? OPAMPS.TL072;
        lines.push(`* ${p.ref}: op-amp macro (gain ${m.a0}, GBW ${m.gbw} Hz)`, `R${r}in ${N(p.id, '+')} ${N(p.id, '-')} ${m.rin}`, `G${r} 0 ${r}_x ${N(p.id, '+')} ${N(p.id, '-')} ${m.a0 / 1e3}`, `R${r}x ${r}_x 0 1k`, `C${r}x ${r}_x 0 ${(m.a0 / (2 * Math.PI * m.gbw * 1e3)).toExponential(3)}`,
          `B${r}o ${r}_o 0 V=(V(${N(p.id, 'V+')})+V(${N(p.id, 'V-')}))/2+max(0.05,(V(${N(p.id, 'V+')})-V(${N(p.id, 'V-')}))/2-${m.headroom})*tanh((V(${r}_x)-(V(${N(p.id, 'V+')})+V(${N(p.id, 'V-')}))/2)/max(0.05,(V(${N(p.id, 'V+')})-V(${N(p.id, 'V-')}))/2-${m.headroom}))`, `R${r}o ${r}_o ${N(p.id, 'OUT')} ${m.rout}`); break;
      }
      case 'transformer': {
        const ct = p.params.ct !== 'no'; const Lp = P(p, 'Lp'), ratio = P(p, 'ratio'), k = P(p, 'k'), Rp = P(p, 'Rp'), Rs = P(p, 'Rs');
        if (ct) lines.push(`R${r}p1 ${N(p.id, 'P1')} ${r}_a ${Rp / 2}`, `L${r}a ${r}_a ${N(p.id, 'CT')} ${Lp / 4}`, `L${r}b ${N(p.id, 'CT')} ${r}_b ${Lp / 4}`, `R${r}p2 ${r}_b ${N(p.id, 'P2')} ${Rp / 2}`, `R${r}s ${N(p.id, 'S1')} ${r}_s ${Rs}`, `L${r}s ${r}_s ${N(p.id, 'S2')} ${Lp / (ratio * ratio)}`, `K${r} L${r}a L${r}b L${r}s ${k}`);
        else lines.push(`R${r}p ${N(p.id, 'P1')} ${r}_a ${Rp}`, `L${r}a ${r}_a ${N(p.id, 'P2')} ${Lp}`, `R${r}s ${N(p.id, 'S1')} ${r}_s ${Rs}`, `L${r}s ${r}_s ${N(p.id, 'S2')} ${Lp / (ratio * ratio)}`, `K${r} L${r}a L${r}s ${k}`);
        break;
      }
      case 'gspeaker': { const e = speakerElements(SPEAKERS[String(p.params.model)] ?? Object.values(SPEAKERS)[0], P(p, 'R')); lines.push(`R${r}e ${N(p.id, '+')} ${r}_1 ${e.re}`, `L${r}e ${r}_1 ${r}_2 ${e.le}`, `R${r}m ${r}_2 ${N(p.id, '-')} ${e.res.toPrecision(4)}`, `L${r}m ${r}_2 ${N(p.id, '-')} ${e.lces.toPrecision(4)}`, `C${r}m ${r}_2 ${N(p.id, '-')} ${e.cmes.toPrecision(4)}`); break; }
      case 'reg7805': lines.push(`* ${p.ref}: 7805 regulator — needs a 7805 subcircuit model`, `X${r} ${N(p.id, 'IN')} ${N(p.id, 'GND')} ${N(p.id, 'OUT')} LM7805`); break;
    }
  }
  lines.push('.op', '.end');
  return lines.join('\n') + '\n';
}

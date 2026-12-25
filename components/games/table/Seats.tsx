// Who is sitting where: the name plate used by every Parlor table and board.
import React from 'react';
import { Cpu } from 'lucide-react';

/** "Dana (you)" when you play under your own name; plain "You" when that is already the name. */
export const seatName = (names: [string, string], seat: number, you: number) => (seat === you && names[seat] !== 'You' ? `${names[seat]} (you)` : names[seat]);

/** Log lines are stored about "{seat}". Swapping in "You" needs the verb to agree: "You go first", not "You goes". */
export function logText(line: string, name: (p: number) => string): string {
  return line.replace(/ (with|had) (pair|straight|flush|full house|straight flush)\b/g, ' $1 a $2').replace(/\{(\d)\}( (has|goes|was|gets))?/g, (_, d, tail, verb) => {
    const n = name(Number(d));
    if (!tail) return n;
    return `${n} ${n === 'You' ? ({ has: 'have', goes: 'go', was: 'were', gets: 'get' } as Record<string, string>)[verb] : verb}`;
  });
}

export function SeatDisc({ name, kind }: { name: string; kind?: 'cpu' | 'mate' }) {
  return <span className={`ps-disc${kind ? ` ps-${kind}` : ''}`} aria-hidden="true">{kind === 'cpu' ? <Cpu size={17} /> : name.trim().charAt(0).toUpperCase() || '?'}</span>;
}

export function SeatBar({ name, sub, active, chip, alert, tray }: { name: string; sub?: string; active: boolean; chip?: React.ReactNode; alert?: boolean; tray?: React.ReactNode }) {
  return (
    <div className={`ps${active ? ' ps-on' : ''}`}>
      <SeatDisc name={name} kind={name === 'CPU' ? 'cpu' : undefined} />
      <span className="min-w-0">
        <span className="ps-name block">{name}</span>
        {sub && <span className="ps-sub block">{sub}</span>}
      </span>
      {tray ?? <span className="ps-tray" />}
      {chip && <span className={`ps-chip${alert ? ' ps-alert' : ''}`}>{chip}</span>}
    </div>
  );
}

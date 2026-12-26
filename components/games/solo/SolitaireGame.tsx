// Klondike Solitaire — solo play area. Tap a card to send it to its best spot; if it has none, it is
// selected and the next tap picks where it goes. Drag works on desktop too (optional). The parent page
// supplies the header, back button and background; this renders only the felt and its controls.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { cue } from '../table/TableFx';
import { playSfxSeq, playSfx } from '../../../services/gamerNet/sfx/parlorSfx';
import { blackjackSfx, solitaireSfx } from '../../../services/gamerNet/sfx/tableSfx';
import * as K from '../../../services/gamerNet/games/solo/klondike';
import { newSeed } from '../../../services/gamerNet/games/rng';
import { SUIT_GLYPH } from '../../../services/gamerNet/games/cards';
import PlayingCard, { type CardSize } from '../cards/PlayingCard';
import { FeltTable } from '../cards/VenueBackdrop';
import { useParlorLook } from '../../../services/gamerNet/cosmetics/store';
import '../table/parlor.css';

export interface SolitaireGameProps { coach?: boolean; onResult?(r: 'win' | 'loss' | 'draw'): void }

type Sel = { from: string; count: number } | null;

const fmtTime = (ms: number) => { const t = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

/** Cards fill their column (every column is a size container), so 7 piles always fit — even a 375px phone. */
const FILL_COLUMN = '[&_.pc]:[--pc-w:100cqw]!';

function useSmUp(): boolean {
  const q = '(min-width: 640px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const mq = window.matchMedia?.(q);
    if (!mq) return;
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

/** A face-up card that can be dragged (desktop) and tapped. */
function DragCard({ c, size, selected, glow, onClick, drag }: {
  c: string; size: CardSize; selected?: boolean; glow?: boolean; onClick?(): void;
  drag?: { from: string; count: number };
}) {
  return (
    <div
      draggable={!!drag}
      onDragStart={drag ? e => { e.dataTransfer.setData('text/plain', JSON.stringify(drag)); e.dataTransfer.effectAllowed = 'move'; } : undefined}
    >
      <PlayingCard c={c} size={size} raised={selected} glow={glow} onClick={onClick} className="isolate" />
    </div>
  );
}

const Slot = ({ children, label, outline, onClick, testid, onDrop }: {
  children?: React.ReactNode; label?: string; outline?: boolean; onClick?(): void; testid: string; onDrop?(e: React.DragEvent): void;
}) => (
  <div
    data-testid={testid}
    onClick={onClick}
    onDragOver={onDrop ? e => e.preventDefault() : undefined}
    onDrop={onDrop}
    className={`@container relative aspect-[5/7] w-full rounded-md border sm:rounded-lg ${outline ? 'border-2 border-dashed border-emerald-300' : 'border-amber-200/25'} bg-black/15`}
  >
    {label && <span className="absolute inset-0 flex items-center justify-center text-base text-amber-100/30 sm:text-3xl">{label}</span>}
    {children}
  </div>
);

const btn = 'rounded-full px-3 py-1.5 min-h-[36px] text-xs font-bold transition shadow-sm disabled:opacity-40 sm:text-sm';
const ghost = `${btn} border border-white/15 bg-white/10 text-white hover:bg-white/20`;
const gold = `${btn} bg-gradient-to-r from-amber-400 to-amber-500 text-slate-950 hover:brightness-105`;

export default function SolitaireGame({ coach = false, onResult }: SolitaireGameProps) {
  const look = useParlorLook();
  const size: CardSize = useSmUp() ? 'md' : 'sm';
  const [prefDraw, setPrefDraw] = useState<1 | 3>(1);
  const [s, setS] = useState<K.KlondikeState>(() => K.deal(newSeed(), 1));
  const [hist, setHist] = useState<K.KlondikeState[]>([]);
  const prevS = useRef<K.KlondikeState | null>(null);
  useEffect(() => { const was = prevS.current, names = solitaireSfx(was, s); prevS.current = s;
    // A card home on its foundation rings a note higher with every rank.
    const home = was && names.includes('tick') ? s.foundations.findIndex((f, i) => f.length > was.foundations[i].length) : -1;
    if (home >= 0) { playSfx('card'); cue('home', `[data-testid="sol-foundation-${home}"]`, { delay: 60, pitch: 2 ** ((s.foundations[home].length - 1) / 12) }); }
    else if (names.length) playSfxSeq(names, 0.08); }, [s]);
  const [sel, setSel] = useState<Sel>(null);
  const [shownHint, setShownHint] = useState<K.Hint | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [endAt, setEndAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [auto, setAuto] = useState(false);
  const reported = useRef(false);

  const won = K.isWon(s);
  const coachHint = useMemo(() => (coach && !won ? K.hint(s) : null), [coach, won, s]);
  const hl = shownHint ?? coachHint;

  // Timer
  useEffect(() => {
    if (!startAt || endAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startAt, endAt]);

  // Win
  useEffect(() => {
    if (won && !reported.current) {
      reported.current = true;
      setEndAt(Date.now());
      setAuto(false);
      onResult?.('win');
    }
  }, [won, onResult]);

  // Short-lived message
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), 2200);
    return () => clearTimeout(id);
  }, [msg]);

  const commit = useCallback((next: K.KlondikeState) => {
    setHist(h => [...h, s]);
    setS(next);
    setSel(null);
    setShownHint(null);
    if (!startAt) { setStartAt(Date.now()); setNow(Date.now()); }
  }, [s, startAt]);

  const tryMove = (m: K.KMove): boolean => {
    const n = K.applyMove(s, m);
    if (!n) return false;
    commit(n);
    return true;
  };

  // Auto-finish: one card every ~90 ms
  useEffect(() => {
    if (!auto) return;
    const id = setTimeout(() => {
      const m = K.autoFinishMove(s);
      const n = m && K.applyMove(s, m);
      if (n) commit(n); else setAuto(false);
    }, 90);
    return () => clearTimeout(id);
  }, [auto, s, commit]);

  const newGame = (draw: 1 | 3 = prefDraw) => {
    setS(K.deal(newSeed(), draw));
    setHist([]); setSel(null); setShownHint(null); setMsg(null);
    setStartAt(null); setEndAt(null); setAuto(false);
    reported.current = false;
  };

  const toggleDraw = () => {
    const d: 1 | 3 = prefDraw === 1 ? 3 : 1;
    setPrefDraw(d);
    if (s.moves === 0 && !won) setS(K.deal(s.seed, d));
    else setMsg(`Draw ${d} starts with your next new game.`);
  };

  const undo = () => {
    if (!hist.length || auto) return;
    setS(hist[hist.length - 1]);
    setHist(h => h.slice(0, -1));
    setSel(null); setShownHint(null);
  };

  const showHint = () => {
    const h = K.hint(s);
    if (!h) { setMsg('No moves left — try Undo or a new game.'); return; }
    setShownHint(h);
    setMsg(h.why);
  };

  // ── taps
  const tapFresh = (from: string, count: number) => {
    const m = K.autoTarget(s, from, count);
    if (m && tryMove(m)) return;
    setSel({ from, count });
  };
  const moveSelTo = (to: string): boolean => {
    if (!sel) return false;
    const ok = tryMove({ kind: 'move', from: sel.from, to, count: sel.count });
    if (!ok) setMsg("That card can't go there.");
    return ok;
  };

  const onStock = () => {
    if (won || auto) return;
    setSel(null);
    if (!tryMove({ kind: 'draw' })) setMsg('The stock and waste are empty.');
  };
  const onWaste = () => {
    if (won || auto || !s.waste.length) return;
    if (sel) { const was = sel.from === 'W'; setSel(null); if (was) return; }
    tapFresh('W', 1);
  };
  const onFoundation = (f: number) => {
    if (won || auto) return;
    if (sel) {
      if (sel.from === `F${f}`) { setSel(null); return; }
      if (!moveSelTo(`F${f}`)) setSel(null);
      return;
    }
    if (s.foundations[f].length) setSel({ from: `F${f}`, count: 1 });
  };
  const onPileCard = (i: number, upIdx: number) => {
    if (won || auto) return;
    const from = `T${i}`, count = s.tableau[i].up.length - upIdx;
    if (sel) {
      if (sel.from === from) { setSel(null); return; }
      const m: K.KMove = { kind: 'move', from: sel.from, to: from, count: sel.count };
      if (tryMove(m)) return;
      setSel({ from, count }); // pick the newly tapped card instead
      return;
    }
    tapFresh(from, count);
  };
  const onPileEmptyOrDown = (i: number) => {
    if (won || auto || !sel) return;
    if (!moveSelTo(`T${i}`)) setSel(null);
  };
  const dropOn = (to: string) => (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const d = JSON.parse(e.dataTransfer.getData('text/plain')) as { from: string; count: number };
      if (d && d.from !== to && !tryMove({ kind: 'move', from: d.from, to, count: d.count })) setMsg("That card can't go there.");
    } catch { /* not ours */ }
  };

  // ── highlight helpers
  const hlMove = hl?.move.kind === 'move' ? hl.move : null;
  const hlDraw = hl?.move.kind === 'draw';
  const isSel = (from: string, count: number) => !!sel && sel.from === from && sel.count === count;
  const isHl = (from: string, count: number) => !!hlMove && hlMove.from === from && hlMove.count === count;
  const isDest = (to: string) => !!hlMove && hlMove.to === to;

  const elapsed = startAt ? (endAt ?? now) - startAt : 0;
  const wasteShown = s.drawCount === 3 ? s.waste.slice(-3) : s.waste.slice(-1);

  return (
    <div className="mx-auto w-full select-none" style={{ maxWidth: 'max(40rem, min(88dvh, 56rem))' }} data-testid="solitaire">
      {/* Status + controls */}
      <div className="pt-bar max-sm:justify-center">
        <div className="flex items-center gap-4">
          <span className="pt-score" data-testid="sol-moves">Moves <b>{s.moves}</b></span>
          <span className="pt-score" data-testid="sol-timer">Time <b>{fmtTime(elapsed)}</b></span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={ghost} onClick={() => newGame()} data-testid="sol-new">New game</button>
          <button type="button" className={ghost} onClick={toggleDraw} data-testid="sol-draw-toggle" title="Cards turned from the stock at a time">
            {prefDraw === 1 ? 'Draw 1' : 'Draw 3'}
          </button>
          <button type="button" className={ghost} onClick={undo} disabled={!hist.length || auto || won} data-testid="sol-undo">Undo</button>
          <button type="button" className={ghost} onClick={showHint} disabled={won || auto} data-testid="sol-hint">Hint</button>
          {K.canAutoFinish(s) && !auto && (
            <button type="button" className={gold} onClick={() => { setSel(null); setAuto(true); }} data-testid="sol-autofinish">Auto-finish</button>
          )}
        </div>
      </div>

      {/* Felt */}
      <FeltTable venue={look.venue} shape="rect" fit>
        <div className={`sol-felt relative p-2 sm:p-4 ${FILL_COLUMN}`}>
          {/* Stock, waste, foundations */}
          <div className="relative grid grid-cols-7 gap-1 sm:gap-2">
            <Slot testid="sol-stock" onClick={onStock} label={s.stock.length ? undefined : s.waste.length ? '↻' : ''} outline={hlDraw}>
              {s.stock.length > 0 && (
                <div className="absolute inset-0"><PlayingCard c="AS" faceDown size={size} glow={hlDraw} /></div>
              )}
              {s.stock.length > 0 && <span className="absolute -bottom-1 right-0.5 z-10 rounded bg-black/60 px-1 text-[9px] font-bold text-amber-100 sm:text-[11px]">{s.stock.length}</span>}
            </Slot>
            <div className="@container relative" data-testid="sol-waste">
              <Slot testid="sol-waste-slot" />
              {wasteShown.map((c, i) => {
                const isTop = i === wasteShown.length - 1;
                return (
                  <div key={c} className="absolute top-0 w-full" style={{ left: `${i * 36}%`, zIndex: i + 1 }}>
                    <DragCard
                      c={c}
                      size={size}
                      onClick={isTop ? onWaste : undefined}
                      selected={isTop && isSel('W', 1)}
                      glow={isTop && isHl('W', 1)}
                      drag={isTop ? { from: 'W', count: 1 } : undefined}
                    />
                  </div>
                );
              })}
            </div>
            <div />
            {s.foundations.map((f, i) => (
              <Slot key={i} testid={`sol-foundation-${i}`} label={f.length ? undefined : SUIT_GLYPH[K.FOUNDATION_SUITS[i]]} outline={isDest(`F${i}`)} onClick={() => onFoundation(i)} onDrop={dropOn(`F${i}`)}>
                {f.length > 0 && (
                  <div className="absolute inset-0">
                    <DragCard c={f[f.length - 1]} size={size} selected={isSel(`F${i}`, 1)} glow={isHl(`F${i}`, 1)} drag={{ from: `F${i}`, count: 1 }} />
                  </div>
                )}
              </Slot>
            ))}
          </div>

          {/* Tableau */}
          <div className="relative mt-3 grid min-h-[48vw] grid-cols-7 gap-1 sm:mt-4 sm:min-h-[340px] sm:gap-2">
            {s.tableau.map((p, i) => {
              const empty = !p.down.length && !p.up.length;
              return (
                <div
                  key={i}
                  data-testid={`sol-pile-${i}`}
                  className="@container relative flex flex-col pb-6"
                  onDragOver={e => e.preventDefault()}
                  onDrop={dropOn(`T${i}`)}
                >
                  {empty ? (
                    <Slot testid={`sol-pile-${i}-empty`} label="K" outline={isDest(`T${i}`)} onClick={() => onPileEmptyOrDown(i)} />
                  ) : (
                    <>
                      {p.down.map((c, j) => (
                        <div key={c} style={j ? { marginTop: '-118%' } : undefined} onClick={() => onPileEmptyOrDown(i)}>
                          <PlayingCard c={c} faceDown size={size} className="isolate" />
                        </div>
                      ))}
                      {p.up.map((c, j) => {
                        const count = p.up.length - j;
                        const inSel = !!sel && sel.from === `T${i}` && count <= sel.count;
                        const first = !p.down.length && j === 0;
                        return (
                          <div key={c} className="relative" style={first ? undefined : { marginTop: p.down.length && j === 0 ? '-118%' : '-100%' }}>
                            <DragCard
                              c={c}
                              size={size}
                              selected={inSel}
                              glow={isHl(`T${i}`, count)}
                              onClick={() => onPileCard(i, j)}
                              drag={{ from: `T${i}`, count }}
                            />
                          </div>
                        );
                      })}
                      {isDest(`T${i}`) && <span className="pointer-events-none absolute inset-x-0 -bottom-0 h-5 rounded-b-md border-2 border-dashed border-emerald-300/80" />}
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Win */}
          {won && (
            <div className="absolute inset-0 z-50 flex flex-col items-center justify-center gap-3 rounded-[20px] bg-black/55 backdrop-blur-[2px]" data-testid="sol-win">
              <div className="flex gap-2 text-4xl sm:text-6xl">
                {(['S', 'H', 'D', 'C'] as const).map((su, i) => (
                  <span key={su} className={`animate-bounce ${su === 'H' || su === 'D' ? 'text-rose-400' : 'text-amber-100'}`} style={{ animationDelay: `${i * 120}ms` }}>{SUIT_GLYPH[su]}</span>
                ))}
              </div>
              <p className="text-2xl font-black text-amber-300 drop-shadow sm:text-3xl">You won!</p>
              <p className="text-sm font-semibold text-white/85">{s.moves} moves · {fmtTime(elapsed)}</p>
              <button type="button" className={gold} onClick={() => newGame()} data-testid="sol-win-new">Play again</button>
            </div>
          )}
        </div>
      </FeltTable>

      {/* Coach + messages */}
      {coach && !won && (
        <p className="pt-coach mt-2.5" data-testid="sol-coach">
          {coachHint ? <span><b className="text-emerald-200">Coach: </b>{coachHint.why}</span> : 'No moves left. Undo a few moves or start a new game.'}
        </p>
      )}
      <div className="mt-2 min-h-[22px] text-center text-xs font-medium text-amber-100/80 sm:text-sm" data-testid="sol-msg" aria-live="polite">
        {msg ?? (sel ? 'Tap where the selected card should go, or tap it again to cancel.' : '')}
      </div>
    </div>
  );
}

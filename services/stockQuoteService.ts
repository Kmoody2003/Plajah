// stockQuoteService.ts — live quotes & OHLCV candles for Paper Trading and Market Replay.
// Hits the same-origin server proxy (server.ts → GET /api/markets/stocks & /api/markets/candles),
// which keeps any provider key server-side and dodges browser CORS. The proxy prefers a
// keyless Yahoo Finance source and falls back to Finnhub when FINNHUB_API_KEY is set.
// Degrades to [] on any failure so callers can fall back gracefully.

export interface StockQuote {
  symbol: string;
  price: number;
  changePct: number;
  currency?: string;
}

export interface StockCandle {
  time: number;
  label: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Fetch live quotes for the given stock symbols. Returns [] on empty input or any
 * failure — never throws.
 */
export async function fetchStockQuotes(symbols: string[]): Promise<StockQuote[]> {
  try {
    const clean = (symbols || [])
      .map(s => String(s || '').trim().toUpperCase())
      .filter(Boolean);
    if (clean.length === 0) return [];
    const res = await fetch(`/api/markets/stocks?symbols=${encodeURIComponent(clean.join(','))}`);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .filter((q: any) => q && typeof q.symbol === 'string' && typeof q.price === 'number' && typeof q.changePct === 'number')
      .map((q: any) => ({
        symbol: q.symbol,
        price: q.price,
        changePct: q.changePct,
        currency: typeof q.currency === 'string' ? q.currency : undefined,
      }));
  } catch {
    return [];
  }
}

/**
 * Fetch historical OHLCV candles for a symbol. Returns [] on any failure — never throws.
 */
export async function fetchStockCandles(
  symbol: string,
  range: '5d' | '1mo' | '3mo' | '6mo' | '1y' = '3mo',
  interval: '5m' | '15m' | '1h' | '1d' = '1d',
): Promise<StockCandle[]> {
  try {
    const clean = String(symbol || '').trim().toUpperCase();
    if (!clean) return [];
    const res = await fetch(
      `/api/markets/candles?symbol=${encodeURIComponent(clean)}&range=${range}&interval=${interval}`,
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .filter((c: any) => c && typeof c.open === 'number' && typeof c.close === 'number' && c.close > 0)
      .map((c: any) => ({
        time: Number(c.time) || 0,
        label: String(c.label || ''),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Math.max(0, Number(c.volume) || 0),
      }));
  } catch {
    return [];
  }
}

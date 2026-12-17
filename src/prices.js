import BigNumber from 'bignumber.js';

const dayOf = (iso) => iso.slice(0, 10);

/** rows: Kraken daily candles, [unix day start, open, high, low, close, ...] */
export function makePrices(rows) {
  const close = new Map(rows.map((r) => [new Date(r[0] * 1000).toISOString().slice(0, 10), r[4]]));
  return {
    usd(asset, amount, date) {
      if (asset === 'RLUSD' || asset === 'USDC') return new BigNumber(amount);
      const rate = asset === 'XRP' ? close.get(dayOf(date)) : null;
      return rate ? new BigNumber(amount).times(rate) : null;
    },
  };
}

let cached = { at: 0, prices: null };
/** Daily XRP/USD closes. When the feed is down, XRP is listed without a dollar value rather than guessed. */
export async function loadPrices(fetchFn = fetch) {
  if (Date.now() - cached.at < 10 * 60_000) return cached.prices;
  try {
    const res = await fetchFn('https://api.kraken.com/0/public/OHLC?pair=XRPUSD&interval=1440', { signal: AbortSignal.timeout(10_000) });
    const rows = Object.values((await res.json()).result).find(Array.isArray);
    cached = { at: Date.now(), prices: makePrices(rows) };
    return cached.prices;
  } catch {
    return cached.prices ?? makePrices([]);
  }
}

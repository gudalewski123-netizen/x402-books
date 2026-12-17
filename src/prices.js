import { readFileSync } from 'node:fs';
import BigNumber from 'bignumber.js';

const dayOf = (iso) => iso.slice(0, 10);

const closes = (rows, old) => new Map([...old, ...rows.map((r) => [new Date(r[0] * 1000).toISOString().slice(0, 10), r[4]])]);

/** rows: Kraken daily candles, [unix day start, open, high, low, close, ...]. `old` adds earlier days: { day: [dollars, pounds] }. */
export function makePrices(rows, poundRows = [], old = {}) {
  const before = (i) => Object.entries(old).filter(([, v]) => v[i] !== null).map(([day, v]) => [day, v[i]]);
  const close = closes(rows, before(0)), pounds = closes(poundRows, before(1));
  return {
    /** What one XRP closed at in pounds, by day, oldest first. */
    pounds: () => Object.fromEntries([...pounds].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, v]) => [day, Number(v)])),
    /** The same in dollars. */
    dollars: () => Object.fromEntries([...close].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, v]) => [day, Number(v)])),
    usd(asset, amount, date) {
      if (asset === 'RLUSD' || asset === 'USDC') return new BigNumber(amount);
      const rate = asset === 'XRP' ? close.get(dayOf(date)) : null;
      return rate ? new BigNumber(amount).times(rate) : null;
    },
    /** Sterling. An official dollar token is turned into pounds at that day's XRP prices in both. */
    gbp(asset, amount, date) {
      const gbp = pounds.get(dayOf(date)), usd = close.get(dayOf(date));
      if (asset === 'XRP') return gbp ? new BigNumber(amount).times(gbp) : null;
      return (asset === 'RLUSD' || asset === 'USDC') && gbp && usd ? new BigNumber(amount).times(gbp).div(usd) : null;
    },
  };
}

// Daily closes saved from before the live feed's 720 days run out: { day: [dollars, pounds] }. From Kraken since March 2024. Before that they are
// Bitstamp's, in dollars only. On the 1,006 days checked in both, the two were 0.02% apart at the middle and 0.18% at most.
const OLD = JSON.parse(readFileSync(new URL('./old-prices.json', import.meta.url)));
/** Prices from the saved file alone, for figures that have to be ready before the live feed answers. */
export const savedPrices = makePrices([], [], OLD);
const feeds = {};
async function daily(pair, fetchFn) {
  const last = feeds[pair] ?? { at: 0, rows: [] };
  if (Date.now() - last.at < 10 * 60_000) return last.rows;
  try {
    const res = await fetchFn(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=1440`, { signal: AbortSignal.timeout(10_000) });
    const rows = Object.values((await res.json()).result).find(Array.isArray);
    feeds[pair] = { at: Date.now(), rows };
    return rows;
  } catch { return last.rows; }
}
/** Daily XRP closes in dollars and pounds. When a feed is down, XRP is listed without a value rather than guessed. */
export async function loadPrices(fetchFn = fetch) {
  return makePrices(await daily('XRPUSD', fetchFn), await daily('XRPGBP', fetchFn), OLD);
}

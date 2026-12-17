import { readFileSync } from 'node:fs';
import { between, point, worth } from '../public/pool-math.js';
import { cents, coinName, readPool, several } from './pools.js';
import { savedPrices } from './prices.js';

const BIG = 10_000, PERIODS = [4, 13, 26, 52, 104], DAY = 86_400_000, AT_ONCE = 6, QUARTER = 13, ENOUGH = 20, BADLY = -0.1;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const four = (v) => Math.round(v * 1e4) / 1e4 + 0; // + 0 turns -0 into 0
const median = (v) => { const s = [...v].sort((a, b) => a - b), m = s.length / 2; return s.length ? (s[Math.ceil(m) - 1] + s[Math.floor(m)]) / 2 : null; };
// A pool that has closed, for an address known to have been one: either answer means it isn't there any more.
const GONE = new Set(['actNotFound', 'actMalformed']);

/** One pool's coins and shares at one ledger as [XRP, tokens, shares], or null if it wasn't there or was empty. */
export async function stateAt(call, amm, ledger) {
  const r = await call('amm_info', { amm_account: amm, ledger_index: ledger, api_version: 2 });
  if (GONE.has(r.error)) return null;
  if (r.error) throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
  const { coins, held, shares } = readPool(r.amm), x = coins.findIndex((c) => c.currency === 'XRP' && !c.issuer);
  return held[0] > 0 && held[1] > 0 && shares > 0 ? [held[x], held[1 - x], shares] : null;
}

/** The ledger that had just closed as a day began, UTC. */
export async function ledgerAt(call, date) {
  const r = await call('ledger_index', { date: `${date}T00:00:00Z` });
  if (!r.ledger_index) throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
  return r.ledger_index;
}

/**
 * The scoreboard. `saved` is { dates, pools: [{ amm, coin, points }] }: each pool's coins and shares as every Monday began. `refresh`
 * adds any Mondays since and a reading of every pool now, all at one ledger. If any part of that fails, nothing changes.
 */
export function makeBoard(saved, prices) {
  let { dates, pools } = saved, now = null, rates = prices, shown;
  // A reading as a Monday begins goes with the close of the day before, which is the same moment.
  const usd = (date) => Number(rates.usd('XRP', 1, day(Date.parse(date) - DAY)));
  const last = () => now ?? { at: `${dates.at(-1)}T00:00:00Z`, usd: usd(dates.at(-1)), states: pools.map((p) => p.points.at(-1)) };

  function period(weeks) {
    const i = dates.length - 1 - weeks, end = last(), from = dates[i];
    const rows = pools.flatMap(({ amm, coin, points }, n) => {
      const a = points[i], b = end.states[n];
      if (!(a?.[0] >= BIG)) return [];
      const row = { amm, name: coinName(coin), issuer: coin.issuer, size: Math.round(2 * a[0] * usd(from)), closed: !b };
      if (!b) return [{ ...row, fees: null, moves: null, versus: null, pool: null, held: null, xrp: null }];
      const p = point(...a), q = point(...b), w = worth(1000, p, usd(from), q, end.usd), c = between(p, q);
      return [{ ...row, fees: four(c.fees), moves: four(c.moves), versus: four(c.versus), pool: cents(w.pool), held: cents(w.held), xrp: cents(w.xrp) }];
    }).sort((a, b) => b.size - a.size);
    const open = rows.filter((r) => !r.closed).map((r) => r.versus);
    return { weeks, from, rows, counted: open.length, closed: rows.length - open.length, ahead: open.filter((v) => v > 0).length, middle: open.length ? four(median(open)) : null };
  }
  /** Puts the pools that were big at `b` into four equal groups by what they earned since `a`, lowest first. */
  const quarters = (a, b) => pools.flatMap((p, n) => (a(p, n) && b(p, n)?.[0] >= BIG ? [{ p, n, fees: between(point(...a(p, n)), point(...b(p, n))).fees }] : [])).sort((x, y) => x.fees - y.fees).map((r, i, all) => ({ ...r, quarter: Math.floor(i * 4 / all.length) }));
  /** Did past fees say anything about the next three months? Asked on every Monday that has three months either side. */
  function past() {
    const groups = [[], [], [], []]; let tests = 0, won = 0, closed = 0;
    for (let i = QUARTER; i + QUARTER < dates.length; i++) {
      const rows = quarters((p) => p.points[i - QUARTER], (p) => p.points[i]), share = [0, 0, 0, 0].map(() => [0, 0]);
      if (rows.length < ENOUGH) continue;
      tests++;
      for (const { p, fees, quarter } of rows) {
        const end = p.points[i + QUARTER]; if (!end) { closed++; continue; }
        const next = between(point(...p.points[i]), point(...end)); groups[quarter].push({ before: fees, after: next.fees, versus: next.versus }); share[quarter][0] += four(next.versus) > 0; share[quarter][1]++;
      }
      if (share[3][0] * share[0][1] > share[0][0] * share[3][1]) won++;
    }
    if (!tests) return null;
    const end = last().states;
    return { weeks: QUARTER, from: dates[0], tests, won, closed, quarters: groups.map((g) => ({ count: g.length, ahead: g.filter((r) => four(r.versus) > 0).length, behind: g.filter((r) => r.versus < BADLY).length, middle: four(median(g.map((r) => r.versus))), before: four(median(g.map((r) => r.before))), after: four(median(g.map((r) => r.after))) })),
      now: quarters((p) => p.points[dates.length - 1 - QUARTER], (_p, n) => end[n]).map(({ p, fees, quarter }) => ({ amm: p.amm, fees: four(fees), quarter })) };
  }
  // Every pool with at least two readings, biggest now first and closed ones last.
  const list = () => pools.map(({ amm, coin, points }, n) => ({ amm, name: coinName(coin), issuer: coin.issuer, closed: !last().states[n], held: last().states[n]?.[0] ?? -1, readings: points.filter(Boolean).length + (now?.states[n] ? 1 : 0) }))
    .filter((p) => p.readings > 1).sort((a, b) => b.held - a.held).map(({ held, readings, ...p }) => ({ ...p, holds: p.closed ? null : Math.round(held) }));
  const draw = () => { shown = { at: last().at, periods: PERIODS.filter((w) => w < dates.length).map(period), past: past(), list: list() }; };
  draw();

  return {
    table: () => shown,
    /** Everything needed to draw one pool's chart, or null if it isn't listed. */
    pool(amm) {
      const n = pools.findIndex((p) => p.amm === amm);
      if (n < 0) return null;
      const { coin, points } = pools[n], all = points.map((s, i) => [dates[i], s, usd(dates[i])]);
      if (now) all.push([now.at.slice(0, 10), now.states[n], now.usd]);
      return { amm, name: coinName(coin), issuer: coin.issuer, at: last().at, closed: !last().states[n], points: all.filter(([, s]) => s).map(([date, s, u]) => ({ date, ...point(...s), usd: u })) };
    },
    async refresh(call, load) {
      const r = await call('ledger', { ledger_index: 'validated', api_version: 2 }), at = r.ledger?.close_time_iso;
      if (!at) throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
      const fresh = await load(), price = fresh.usd('XRP', 1, at);
      if (!price) throw new Error('No XRP price for today yet');
      const every = (ledger) => several(pools, AT_ONCE, (p) => stateAt(call, p.amm, ledger)), weeks = [];
      for (let t = Date.parse(dates.at(-1)) + 7 * DAY; t <= Date.parse(at); t += 7 * DAY) weeks.push([day(t), await every(await ledgerAt(call, day(t)))]);
      const states = await every(r.ledger_index);
      pools = pools.map((p, n) => ({ ...p, points: [...p.points, ...weeks.map(([, s]) => s[n])] }));
      dates = [...dates, ...weeks.map(([d]) => d)]; rates = fresh; now = { at, usd: Number(price), states }; draw();
    },
  };
}

/** The board from the saved history, ready before the first reading of the ledger. */
export const savedBoard = () => makeBoard(JSON.parse(readFileSync(new URL('./pool-history.json', import.meta.url))), savedPrices);

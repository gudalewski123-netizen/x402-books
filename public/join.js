// Puts several wallets and exchange files together as one record. HMRC averages what a coin cost across everywhere someone holds it, and
// moving coins between their own wallets isn't a sale. Runs in the page, so which wallets belong together is never sent anywhere.
import { coinKey } from './gains.js';

const ROUNDING = 1e-9, FEE = 'the token\'s issuer, as a transfer fee';
const pounds = (c, v) => c.issuer === null || /^(RLUSD|USDC)$/.test(c.name) ? 0 : v === null ? 2 : 1; // whose price to go by: XRP or dollars, then any

/**
 * @param reports what `/api/swaps` gave for each wallet
 * @param files what `readTrades` gave for each exchange file
 * @returns one report of the same shape. Each event also says `where` it was. `own` is how many transfers between these wallets were left out.
 */
export function joinReports(reports, files = []) {
  const wallets = [...new Map(reports.map((r) => [r.address, r])).values()], mine = new Set(wallets.map((r) => r.address));
  const coins = [], index = new Map(), byHash = new Map(); let events = [], own = 0;
  const add = (c) => {
    const k = coinKey(c), i = index.get(k);
    if (i === undefined) { index.set(k, coins.length); return coins.push({ ...c }) - 1; }
    coins[i].ties &&= c.ties; if (coins[i].name === 'Pool shares') coins[i].name = c.name;
    return i;
  };
  for (const r of wallets) {
    const at = r.coins.map(add);
    for (const e of r.events) { const here = { ...e, where: r.address, moves: e.moves.map(([c, ...rest]) => [at[c], ...rest]) }; byHash.set(e.hash, [...byHash.get(e.hash) ?? [], here]); }
  }
  for (const seen of byHash.values()) {
    const e = seen.length > 1 ? net(seen, coins) : (seen[0].kind === 'in' || seen[0].kind === 'out') && mine.has(seen[0].who) ? null : seen[0];
    if (e) events.push(e); else own++;
  }
  const once = new Set();
  for (const f of files) for (const t of f.trades) {
    if (once.has(t.id)) continue;
    once.add(t.id); const xrp = add({ name: 'XRP', issuer: null, kind: 'coins', ties: true });
    events.push({ day: t.day, kind: t.units > 0 ? 'bought' : 'sold', who: null, hash: null, where: f.name, moves: [[xrp, t.units, t.gbp, t.fee]] });
  }
  return {
    ...wallets[0], addresses: [...mine], coins, own, events: events.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)),
    fees: Math.round(wallets.reduce((t, r) => t + r.fees, 0) * 1e6) / 1e6, notes: [...new Set(wallets.flatMap((r) => r.notes))],
  };
}

/** Arrivals with no price, of coins that one of the wallets has since let go of: [{ address, hashes }]. */
export function unpriced(reports) {
  const all = joinReports(reports), gone = new Set(all.events.flatMap((e) => e.moves.filter((m) => m[1] < 0).map((m) => coinKey(all.coins[m[0]]))));
  return reports.map((r) => ({ address: r.address, hashes: r.events.filter((e) => e.kind === 'in' && !e.tried && e.moves.some((m) => m[2] === null && gone.has(coinKey(r.coins[m[0]])))).map((e) => e.hash) })).filter((x) => x.hashes.length);
}
/** Puts prices from `/api/worth` into one wallet's report. Those asked for and not found are marked, so as not to ask again. */
export function fill(reports, address, hashes, worth) {
  for (const e of reports.find((r) => r.address === address)?.events ?? []) if (hashes.includes(e.hash)) { e.tried = true; e.moves.forEach((m, i) => { m[2] ??= worth[e.hash]?.[i] ?? null; }); }
}
/** Prices those arrivals. `ask` asks the server, and `tell` is called before each time. Any that can't be asked about stay without one. */
export async function priceArrivals(reports, ask, tell = () => {}) {
  for (const { address, hashes } of unpriced(reports)) for (let i = 0; i < hashes.length && i < 200; i += 20) {
    const some = hashes.slice(i, i + 20); tell();
    try { fill(reports, address, some, (await ask({ address, hashes: some.join(',') })).worth); } catch { return; }
  }
}

/** One transaction that several of the wallets took part in, as what it did to all of them together. Null when it only moved coins between them. */
function net(seen, coins) {
  const sums = new Map();
  for (const { moves } of seen) for (const [c, units, gbp] of moves) {
    const s = sums.get(c) ?? { units: 0, gbp: 0, size: 0 }; sums.set(c, s);
    s.units += units; s.size += Math.abs(units); s.gbp = s.gbp === null || gbp === null ? null : s.gbp + Math.sign(units) * gbp;
  }
  const moves = [...sums].filter(([, s]) => Math.abs(s.units) > s.size * ROUNDING).map(([c, s]) => [c, s.units, s.gbp === null ? null : Math.round(Math.abs(s.gbp) * 100) / 100]);
  if (!moves.length) return null;
  const up = moves.some((m) => m[1] > 0), down = moves.some((m) => m[1] < 0), e = seen[0], pool = seen.find((x) => x.kind === 'join' || x.kind === 'leave');
  const kind = pool ? pool.kind : up && down ? 'swap' : up ? 'in' : 'out';
  if (kind === 'swap' && moves.length === 2) { // one side was read as a payment, so the two prices can differ
    const best = moves.map((m) => [pounds(coins[m[0]], m[2]), m[2]]).sort((a, b) => a[0] - b[0])[0][1]; for (const m of moves) m[2] = best;
  }
  const outside = seen.find((x) => x.who && !seen.some((y) => y.where === x.who))?.who;
  return { ...e, kind, moves, who: kind === 'in' || kind === 'out' ? outside ?? (kind === 'out' ? FEE : 'an unknown account') : null };
}

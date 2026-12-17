// Gains on every coin a wallet swapped, the way US federal tax counts them: sale by sale, each using up the coins acquired first in that
// wallet (Treas. Reg. 1.1012-1(j)(1)). Runs in the page, so which wallets are yours and what you answer are never sent anywhere.
import { SMALL, coinKey } from './gains.js';

const ROUNDING = 1e-9, KEPT_BACK = 'the token\'s issuer, as a transfer fee';
const penny = (v) => Math.round(v * 100) / 100 + 0;
const plus = (a, b) => (a === null || b === null ? null : a + b); // one missing figure makes the total missing
const clock = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
export const usDay = (iso) => clock.format(new Date(iso));
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d ?? '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

/** Held for more than a year. The count starts the day after buying and includes the day of sale (Rev. Rul. 66-7). */
export function isLong(bought, sold) {
  const [y, m, d] = bought.split('-').map(Number), start = new Date(Date.UTC(y, m - 1, d + 1));
  return sold >= new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate())).toISOString().slice(0, 10);
}

/** What one wallet holds of one coin, as the purchases it came from, earliest first. Moving coins in doesn't change when they were acquired. */
class Lots {
  list = [];
  add(lot) { let i = this.list.length; while (i && (this.list[i - 1].day > lot.day || (this.list[i - 1].day === lot.day && this.list[i - 1].at > lot.at))) i--; this.list.splice(i, 0, lot); }
  /** The earliest `units`, taken out. `missing` is how many there weren't. */
  take(units) {
    const lots = []; let need = units;
    while (need > units * ROUNDING && this.list.length) {
      const lot = this.list[0];
      if (lot.units <= need * (1 + ROUNDING)) { lots.push(this.list.shift()); need -= lot.units; continue; }
      const cost = lot.cost === null ? null : lot.cost * (need / lot.units); lots.push({ ...lot, units: need, cost });
      lot.units -= need; lot.cost = lot.cost === null ? null : lot.cost - cost; need = 0;
    }
    return { lots, missing: need > units * ROUNDING ? need : 0 };
  }
}

/** Every transaction once, in order, with what each wallet gained or lost in it. */
function transactions(reports, mine) {
  const coins = [], index = new Map(), byHash = new Map();
  for (const r of reports) {
    const at = r.coins.map((c) => {
      const k = coinKey(c), i = index.get(k);
      if (i === undefined) { index.set(k, coins.length); return coins.push({ ...c }) - 1; }
      coins[i].ties &&= c.ties; if (coins[i].name === 'Pool shares') coins[i].name = c.name;
      return i;
    });
    for (const e of r.events) { const t = byHash.get(e.hash) ?? { at: e.at, n: e.n, hash: e.hash, seen: [] }; byHash.set(e.hash, t); t.seen.push({ wallet: r.address, kind: e.kind, who: e.who, moves: e.moves.map(([c, units, usd]) => ({ coin: at[c], units, usd })) }); }
  }
  const list = [...byHash.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  return { coins, list: list.map((t) => ({ ...t, day: usDay(t.at), ...(t.seen.length > 1 ? split(t.seen, coins, mine) : { own: [], rest: t.seen[0].moves.map((m) => ({ ...m, wallet: t.seen[0].wallet })), kind: t.seen[0].kind, who: t.seen[0].who }) })) };
}

/** A transaction several of the wallets took part in: what moved between them, and the rest, which is what it did to all of them together. */
function split(seen, coins, mine) {
  const byCoin = new Map(), own = [], rest = [];
  for (const { wallet, moves } of seen) for (const m of moves) byCoin.set(m.coin, [...byCoin.get(m.coin) ?? [], { wallet, ...m }]);
  for (const [coin, moves] of byCoin) {
    const priced = moves.filter((m) => m.usd !== null).sort((a, b) => Math.abs(b.units) - Math.abs(a.units))[0], rate = priced ? priced.usd / Math.abs(priced.units) : null;
    const size = moves.reduce((t, m) => t + Math.abs(m.units), 0), ups = moves.filter((m) => m.units > 0).map((m) => ({ ...m })), downs = moves.filter((m) => m.units < 0).map((m) => ({ ...m, units: -m.units }));
    while (ups.length && downs.length) {
      const units = Math.min(ups[0].units, downs[0].units); own.push({ coin, units, from: downs[0].wallet, to: ups[0].wallet });
      for (const side of [ups, downs]) { side[0].units -= units; if (side[0].units <= size * ROUNDING) side.shift(); }
    }
    for (const [side, sign] of [[ups, 1], [downs, -1]]) for (const m of side) rest.push({ coin, wallet: m.wallet, units: sign * m.units, usd: rate === null ? null : m.units * rate });
  }
  const up = rest.some((m) => m.units > 0), down = rest.some((m) => m.units < 0), pool = seen.find((x) => x.kind === 'join' || x.kind === 'leave');
  const kind = pool ? pool.kind : up && down ? 'swap' : up ? 'in' : 'out';
  if (kind === 'swap' && rest.length === 2) { // one side was read as a payment, so the two prices can differ: go by dollars, then XRP, then any
    const rank = (m) => (m.usd === null ? 3 : /^(RLUSD|USDC)$/.test(coins[m.coin].name) ? 0 : coins[m.coin].issuer === null ? 1 : 2), best = [...rest].sort((a, b) => rank(a) - rank(b))[0].usd; for (const m of rest) m.usd = best;
  }
  return { own, rest, kind, who: kind === 'in' || kind === 'out' ? seen.find((x) => x.who && !mine.has(x.who))?.who ?? (kind === 'out' ? KEPT_BACK : 'an unknown account') : null };
}

/** What an answer makes of one arrival or departure. `null` when it hasn't been answered, or not fully. */
function settle(dir, answer, item, total) {
  const is = answer?.is, typed = Number.isFinite(answer?.usd) && answer.usd >= 0 ? answer.usd * (item.units / total) : null;
  if (dir === 'out') return ['mine', 'gift'].includes(is) ? { is } : is === 'gone' ? { is: 'sold', usd: item.usd } : is === 'got' && typed !== null ? { is: 'sold', usd: typed } : null;
  if (is === 'back') return { is };
  if (is === 'day' || is === 'earned') return { is: 'lot', usd: item.usd, day: item.day, earned: is === 'earned' };
  return is === 'paid' && typed !== null && isDay(answer.on) && answer.on <= item.day ? { is: 'lot', usd: typed, day: answer.on, at: '' } : null;
}

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question: { is, usd, on }. Arrivals are 'day' (bought that day), 'earned' (income that day), 'paid' (bought earlier, for
 * `usd`, on the day `on`) or 'back' (from another account of yours). Departures are 'mine', 'gift', 'gone' (sold or spent that day) or
 * 'got' (sold for `usd`). 'each' means every one is answered by itself, under its own key.
 * @returns each coin's state, each sale (a line for each holding period, newest first), income, and the questions that matter
 */
export function usGains(reports, answers = {}) {
  const wallets = [...new Map(reports.map((r) => [r.address, r])).values()], mine = new Set(wallets.map((r) => r.address)), { coins: all, list } = transactions(wallets, mine), names = all.map(coinKey);
  const coins = all.map((c) => ({ ...c, sold: 0, missing: 0, open: false, unsaid: false, price: false })), asked = new Map(), small = { in: 0, out: 0 }, AWAY = 'away';

  const outside = (t) => (t.kind === 'in' || t.kind === 'out') && !mine.has(t.who) && t.who !== KEPT_BACK;
  for (const t of list) if (outside(t)) for (const m of t.rest) {
    const key = `${t.kind}|${t.who}|${names[m.coin]}`, q = asked.get(key) ?? { key, dir: t.kind, who: t.who, coin: m.coin, units: 0, usd: 0, times: 0, first: t.day, last: t.day, items: [] }; asked.set(key, q);
    m.item = { key: `${key}|${t.hash}`, hash: t.hash, day: t.day, units: Math.abs(m.units), usd: m.usd }; m.question = q; q.items.push(m.item);
    q.units += m.item.units; q.usd = plus(q.usd, m.usd); q.times++; q.last = t.day;
  }
  for (const q of asked.values()) {
    q.small = q.usd !== null && q.usd < SMALL;
    for (const i of q.items) i.now = q.small ? settle(q.dir, { is: q.dir === 'in' ? 'day' : 'gone' }, i, q.units) : answers[q.key]?.is === 'each' ? settle(q.dir, answers[i.key], i, i.units) : settle(q.dir, answers[q.key], i, q.units);
  }

  const held = new Map(), sales = [], income = [];
  const at = (wallet, coin) => { const k = `${wallet}|${coin}`; if (!held.has(k)) held.set(k, new Lots()); return held.get(k); };
  const take = (wallet, coin, units) => { const got = at(wallet, coin).take(units); coins[coin].missing += got.missing; return got.lots; };
  const move = (coin, units, from, to) => { for (const lot of take(from, coin, units)) at(to, coin).add(lot); };
  for (const t of list) {
    const bought = [];
    for (const o of t.own) move(o.coin, o.units, o.from, o.to);
    for (const m of t.rest) {
      const c = coins[m.coin], units = Math.abs(m.units), buy = (usd, day = t.day, when = t.at) => { if (usd === null) c.price = true; bought.push([m, { units, cost: usd, day, at: when }]); };
      const sell = (usd) => {
        c.sold += units; if (usd === null) c.price = true;
        sales.push({ day: t.day, year: t.day.slice(0, 4), coin: m.coin, name: c.name, issuer: c.issuer, kind: c.kind, wallet: m.wallet, hash: t.hash, units, proceeds: usd, lots: take(m.wallet, m.coin, units) });
      };
      if (!m.item) {
        if ((t.kind === 'in' || t.kind === 'out') && mine.has(t.who)) move(m.coin, units, ...(m.units > 0 ? [AWAY, m.wallet] : [m.wallet, AWAY])); // an escrow, say, from one of the wallets to another
        else if (m.units > 0) buy(m.usd); else sell(m.usd);
        continue;
      }
      const now = m.item.now;
      if (!now) { if (t.kind === 'out') { c.unsaid = true; take(m.wallet, m.coin, units); } else { c.open = true; buy(0); } continue; }
      if (now.is === 'back') move(m.coin, units, AWAY, m.wallet); else if (now.is === 'mine') move(m.coin, units, m.wallet, AWAY); else if (now.is === 'gift') take(m.wallet, m.coin, units);
      else if (now.is === 'sold') sell(now.usd); else buy(now.usd, now.day, now.at);
      if (now.earned) income.push({ day: t.day, year: t.day.slice(0, 4), coin: m.coin, name: c.name, issuer: c.issuer, units, usd: now.usd === null ? null : penny(now.usd), who: t.who, hash: t.hash });
    }
    for (const [m, lot] of bought) at(m.wallet, m.coin).add(lot); // after the sales, so that a swap can't sell what it's buying
  }

  coins.forEach((c, i) => {
    c.status = !c.sold && !c.unsaid ? 'kept' : !c.ties ? 'gap' : c.unsaid || c.open ? 'ask' : c.price ? 'price' : c.missing > c.sold * 1e-6 ? 'short' : 'ok';
    const lots = wallets.flatMap((r) => at(r.address, i).list); c.left = lots.reduce((t, l) => t + l.units, 0); c.leftCost = c.status === 'ok' ? penny(lots.reduce((t, l) => t + l.cost, 0)) : null;
  });
  const lines = sales.flatMap(({ lots, ...s }) => {
    const proceeds = s.proceeds === null ? null : penny(s.proceeds);
    if (coins[s.coin].status !== 'ok') return [{ ...s, proceeds, acquired: null, basis: null, gain: null, long: null }];
    const parts = [false, true].map((long) => ({ long, lots: lots.filter((l) => isLong(l.day, s.day) === long) })).filter((p) => p.lots.length); let left = proceeds;
    return parts.map((p, n) => {
      const part = p.lots.reduce((t, l) => t + l.units, 0), days = new Set(p.lots.map((l) => l.day)), last = n === parts.length - 1;
      const got = last ? penny(left) : penny(proceeds * (part / s.units)), basis = penny(p.lots.reduce((t, l) => t + l.cost, 0)); left -= got;
      return { ...s, units: parts.length === 1 ? s.units : part, proceeds: got, acquired: days.size > 1 ? 'VARIOUS' : p.lots[0].day, basis, gain: penny(got - basis), long: p.long };
    });
  });

  const questions = [];
  for (const { small: tiny, ...q } of asked.values()) {
    if (tiny) { small[q.dir] += q.times; continue; }
    const c = coins[q.coin]; // what a coin cost only matters once some of it has gone
    if (q.dir === 'out' || c.unsaid || c.sold) questions.push({ ...q, items: q.items.map(({ now, ...i }) => ({ ...i, answered: now !== null })), answered: q.items.every((i) => i.now !== null) });
  }
  return {
    small, income: income.reverse(), open: questions.filter((q) => !q.answered).length, questions: questions.sort((a, b) => (b.usd ?? Infinity) - (a.usd ?? Infinity)),
    coins: coins.map(({ sold, missing, open, unsaid, price, ...c }) => c), sales: lines.reverse(),
  };
}

/** One year's totals for the two parts of Form 8949. `missing` counts the sales that couldn't be worked out. */
export function form8949(sales, year) {
  const none = () => ({ count: 0, proceeds: 0, basis: 0, gain: 0 }), t = { short: none(), long: none(), missing: 0 };
  for (const s of sales) {
    if (s.year !== year) continue;
    if (s.gain === null) { t.missing++; continue; }
    const p = s.long ? t.long : t.short; p.count++; for (const k of ['proceeds', 'basis', 'gain']) p[k] = penny(p[k] + s[k]);
  }
  return t;
}

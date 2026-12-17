// What is still held, what it cost, what it is worth today, and the gain or loss if it were all sold now.
// The pages use it with each wallet's coins at today's prices from /api/held. Nothing here is a tax figure: nothing is taxed until it is sold.
import { coinKey } from './gains.js';
import { penny } from './us-gains.js';

const part = (lots, each, money) => {
  const units = lots.reduce((t, l) => t + l.units, 0), cost = penny(lots.reduce((t, l) => t + l.cost, 0)), value = each === null ? null : penny(money(units * each));
  return { units, cost, value, gain: value === null ? null : penny(value - cost) };
};

/**
 * g: what usGains or caGains gave. now: each wallet's coins today, as /api/held gives them. today: the day, for long-term or short-term.
 * long(bought, today): given on the US page, where a gain held over a year is taxed differently. money: turns dollars into the page's money.
 */
export function holdings(g, now, { today, long = null, money = (usd) => usd }) {
  const each = new Map();
  for (const w of now) for (const c of w.coins) if (c.usd !== null && !each.has(coinKey(c))) each.set(coinKey(c), c.usd);
  const rows = [];
  for (const c of g.coins) {
    const price = each.get(coinKey(c)) ?? null;
    if (!(c.left > 1e-9) || (price !== null && money(c.left * price) < 0.005)) continue;
    const why = !c.held ? 'cost' : price === null ? 'price' : null, all = c.held && part(c.held, price, money);
    const split = (yes) => { const lots = c.held.filter((l) => long(l.day, today) === yes); return lots.length ? part(lots, price, money) : null; };
    rows.push({ name: c.name, issuer: c.issuer, kind: c.kind, units: c.left, cost: all ? all.cost : null, value: all ? all.value : price === null ? null : penny(money(c.left * price)), gain: why ? null : all.gain,
      why, long: long && !why ? split(true) : null, short: long && !why ? split(false) : null });
  }
  const done = rows.filter((r) => !r.why), sum = (f) => penny(done.reduce((t, r) => t + (f(r) ?? 0), 0));
  return { rows, left: rows.length - done.length,
    total: { cost: sum((r) => r.cost), value: sum((r) => r.value), gain: sum((r) => r.gain), long: long ? sum((r) => r.long?.gain) : null, short: long ? sum((r) => r.short?.gain) : null } };
}

// Gains on every coin a wallet swapped, the way Spain counts them for IRPF: each disposal of a crypto-asset, for money or for another one, is a
// gain or loss in the savings base, using the coins acquired first wherever the person holds them (AEAT, Manual práctico de Renta 2025,
// "Compra y venta de monedas virtuales"), in euro at the ECB's reference rate on Madrid days. Runs in the page, so which wallets are yours and
// what you answer are never sent anywhere.
import { dayIn, fifo } from './fifo.js';
import { penny } from './us-gains.js';

export const esDay = dayIn('Europe/Madrid');

// The savings scale, the state's half (art. 66) and the regions' half (art. 76) added together: the top of each band and its rate.
export const SCALES = [
  ['2025', [[6000, 0.19], [50000, 0.21], [200000, 0.23], [300000, 0.27], [Infinity, 0.30]]], // Ley 7/2024
  ['2023', [[6000, 0.19], [50000, 0.21], [200000, 0.23], [300000, 0.27], [Infinity, 0.28]]], // Ley 31/2022
  ['2021', [[6000, 0.19], [50000, 0.21], [200000, 0.23], [Infinity, 0.26]]], // Ley 11/2020
  ['2016', [[6000, 0.19], [50000, 0.21], [Infinity, 0.23]]], // Ley 26/2014
];
/** Tax on a savings base of this size, if it were the person's only savings income, or null for a year before 2016. */
export function savingsTax(base, year) {
  const scale = SCALES.find(([from]) => year >= from)?.[1]; if (!scale) return null;
  let tax = 0, low = 0; for (const [top, rate] of scale) { if (base > low) tax += (Math.min(base, top) - low) * rate; low = top; }
  return penny(tax);
}

const nextYear = (day) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
/** What the coins were given for, as the return asks: another crypto-asset, money, a gift, or something else the person said. */
const given = (s) => (s.gift ? 'gift' : s.fee ? 'other' : s.place ? 'money' : s.answered ? 'other' : 'crypto');
/** The disposals, with a loss on coins given away not counted (art. 33.5.c). */
const lines = (g) => g.sales.map(({ answered, first, ...s }) => {
  const lost = s.gift && s.gain !== null && s.gain < 0;
  return { ...s, for: given({ ...s, answered }), gain: lost ? 0 : s.gain, notCounted: lost ? -s.gain : 0 };
});

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in euro
 * @param exchanges files read by `readUsMoves` in euro
 * @param rates the ECB's reference rate by day: US dollars for one euro
 * @returns each coin's state, each disposal (newest first), income, the questions that matter, and in `strict` the disposals again with
 *   the one-year rule applied: `deferred` is the part of a loss held until the coins bought back are sold, `open` that the year isn't over
 */
export function esGains(reports, answers = {}, exchanges = [], rates = {}) {
  const base = fifo(reports, answers, exchanges, rates, esDay), ok = (i) => base.coins[i].status === 'ok';
  // Art. 33.5.e: a loss isn't counted when the person acquires the same asset again within the year after, and counts when those are sold.
  // Each loss takes the first acquisitions of that coin after it, up to a year later, that no earlier loss has taken, in proportion to the
  // units bought back. The part held goes onto the cost of those coins, which brings it in when they are sold. Which acquisitions there are
  // doesn't depend on costs, and a loss only changes costs after it, so one run in order, adding as each loss happens, gives the answer.
  let left, by;
  const onSale = (extra) => (s) => {
    if (!ok(s.coin) || s.gift || s.proceeds === null || s.cost === null) return;
    const gain = penny(penny(s.proceeds) - penny(s.cost)); if (gain >= 0) return;
    const end = nextYear(s.day), used = []; let need = s.units, got = 0;
    for (const b of base.buys) {
      if (need <= s.units * 1e-9) break;
      if (b.coin !== s.coin || b.id < s.n || b.day > end) continue;
      const take = Math.min(need, left.get(b.id)); if (take <= 0) continue;
      left.set(b.id, left.get(b.id) - take); need -= take; got += take; used.push([b.id, take]);
    }
    const held = got ? penny(-gain * Math.min(1, got / s.units)) : 0;
    for (const [id, take] of used) extra.set(id, (extra.get(id) ?? 0) + held * (take / got));
    by.set(s.n, { deferred: held, open: base.today <= end });
  };
  const strict = fifo(reports, answers, exchanges, rates, esDay, () => {
    const extra = new Map(); left = new Map(base.buys.map((b) => [b.id, b.units])); by = new Map();
    return { extra, onSale: onSale(extra) };
  });
  const { buys, ...rest } = base;
  return { ...rest, sales: lines(base).map(({ n, ...s }) => s),
    strict: { sales: lines(strict).map(({ n, ...s }) => { const x = by.get(n) ?? { deferred: 0, open: false }; return { ...s, gain: s.gain === null ? null : penny(s.gain + x.deferred), ...x }; }) } };
}

/** One year's figures: gains, losses and the net in the savings base, the tax on it alone, and a net loss to carry for four years (art. 49). */
export function esTax(sales, year) {
  const done = sales.filter((s) => s.year === year && s.gain !== null), sum = (f) => penny(done.reduce((t, s) => t + f(s), 0));
  const gains = sum((s) => Math.max(0, s.gain)), losses = sum((s) => Math.max(0, -s.gain)), net = penny(gains - losses);
  return { count: done.length, missing: sales.filter((s) => s.year === year && s.gain === null).length, proceeds: sum((s) => s.proceeds), cost: sum((s) => s.cost),
    gains, losses, net, tax: savingsTax(Math.max(0, net), year), carried: net < 0 ? -net : 0, until: String(Number(year) + 4),
    deferred: sum((s) => s.deferred ?? 0), open: done.filter((s) => s.open).length, notCounted: sum((s) => s.notCounted ?? 0) };
}

const ORDER = ['crypto', 'money', 'gift', 'other'];
/** For the return's section on virtual currencies: one line for each coin and what it was given for, with its totals. */
export function esReturn(sales, year) {
  const by = new Map();
  for (const s of sales) {
    if (s.year !== year || s.gain === null) continue;
    const key = `${s.kind}|${s.name}|${s.issuer}|${s.for}`, x = by.get(key) ?? { name: s.name, issuer: s.issuer, kind: s.kind, for: s.for, count: 0, proceeds: 0, cost: 0, gain: 0 };
    by.set(key, { ...x, count: x.count + 1, proceeds: penny(x.proceeds + s.proceeds), cost: penny(x.cost + s.cost), gain: penny(x.gain + s.gain) });
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name) || ORDER.indexOf(a.for) - ORDER.indexOf(b.for));
}

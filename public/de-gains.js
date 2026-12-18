// Gains on every coin a wallet swapped, the way Germany taxes private sales of crypto-assets (§ 22 Nr. 2 and § 23 Abs. 1 Satz 1 Nr. 2 EStG):
// a sale or swap is taxed only if the coins were held for a year or less, a year's gains and losses are set against each other, and the
// total is tax free if it is under €1,000 (€600 up to 2023). Each wallet's coins go in the order that wallet got them, the first first, as the
// Federal Ministry of Finance's letter of 6 March 2025 says (Rz. 61 and 62), for the year and for the values. Euro are worked out from the
// ECB's reference rates, on German days. Runs in the page, so what you answer is never sent anywhere.
import { SMALL } from './gains.js';
import { dayIn, fifo } from './fifo.js';
import { penny } from './us-gains.js';

export const deDay = dayIn('Europe/Berlin');
/** The year's limit under § 23 Abs. 3 Satz 5 EStG: gains that come to less than this in all are tax free. */
export const limitOf = (year) => (year >= '2024' ? 1000 : 600);
export const INCOME_LIMIT = 256; // § 22 Nr. 3 Satz 2 EStG: income from services, staking among them, under this in a year is tax free

/** The last day of the year a coin got on `day` is held for: a sale on that day or before is within it (§ 108 AO, §§ 187(1) and 188(2) and (3) BGB). */
export const yearAfter = (day) => {
  const y = Number(day.slice(0, 4)) + 1, m = Number(day.slice(5, 7)), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${day.slice(5, 7)}-${String(Math.min(Number(day.slice(8, 10)), last)).padStart(2, '0')}`;
};

/** What the coins were given for: another crypto-asset, money, a gift, or something else the person said. */
const given = (s) => (s.gift ? 'gift' : s.fee ? 'other' : s.place ? 'money' : s.answered ? 'other' : 'crypto');

/** A sale's coins held for a year or less, and those held longer, each with its share of what the sale was for, by how many coins it has. */
function split(s, parts) {
  const group = (list) => (list.length ? { units: list.reduce((t, x) => t + x.units, 0), cost: list.reduce((t, x) => t + x.cost, 0), from: list[0].day, to: list.at(-1).day } : null);
  const taxable = group(parts.filter((x) => s.day <= yearAfter(x.day))), free = group(parts.filter((x) => s.day > yearAfter(x.day)));
  if (!taxable || !free) { const one = taxable ?? free; return { taxable: taxable && { ...one, proceeds: s.proceeds, cost: s.cost, gain: s.gain }, free: free && { ...one, proceeds: s.proceeds, cost: s.cost, gain: s.gain } }; }
  const proceeds = penny((s.proceeds * taxable.units) / (taxable.units + free.units)), cost = penny(taxable.cost);
  return { taxable: { ...taxable, proceeds, cost, gain: penny(proceeds - cost) }, free: { ...free, proceeds: penny(s.proceeds - proceeds), cost: penny(s.cost - cost), gain: penny(s.proceeds - proceeds - (s.cost - cost)) } };
}

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in euro
 * @param exchanges files read by `readUsMoves` in euro
 * @param rates the ECB's reference rate by day: US dollars for one euro
 * @returns each coin's state, each sale (newest first) with its calendar year and the part of it held for a year or less (`taxable`) and the
 *   part held longer (`free`), a gift being no sale at all, the questions that matter, and income received
 */
export function deGains(reports, answers = {}, exchanges = [], rates = {}) {
  const { buys, ...g } = fifo(reports, answers, exchanges, rates, deDay, undefined, SMALL, { byWallet: true });
  return { ...g, sales: g.sales.map(({ n, answered, first, parts, ...s }) => {
    const taxed = !s.gift, pieces = taxed && s.gain !== null ? split(s, parts) : { taxable: null, free: null }; // a gift is given for nothing, so it isn't sold (Rz. 54)
    return { ...s, for: given({ ...s, answered }), taxed, ...pieces };
  }) };
}

/** One year's private sales: the gains and losses of the coins held for a year or less set against each other, and whether the total is under the limit. */
export function deTax(sales, year) {
  const all = sales.filter((s) => s.year === year), done = all.filter((s) => s.gain !== null), sum = (list, f) => penny(list.reduce((t, x) => t + f(x), 0));
  const rows = done.filter((s) => s.taxed && s.taxable).map((s) => s.taxable), free = done.filter((s) => s.taxed && s.free).map((s) => s.free);
  const gains = sum(rows, (x) => Math.max(0, x.gain)), losses = sum(rows, (x) => Math.min(0, x.gain)), net = penny(gains + losses), limit = limitOf(year);
  const status = net < 0 ? 'loss' : net === 0 ? 'none' : net < limit ? 'under' : 'over';
  return { count: done.length, missing: all.length - done.length, rows: rows.length, proceeds: sum(rows, (x) => x.proceeds), cost: sum(rows, (x) => x.cost), gains, losses, net, limit, status,
    taxable: status === 'over' ? net : 0, loss: status === 'loss' ? -net : 0, free: { count: free.length, proceeds: sum(free, (x) => x.proceeds), gain: sum(free, (x) => x.gain) }, gifts: done.filter((s) => !s.taxed).length };
}

/** The separate statement for Anlage SO: one row for each part of a sale held for a year or less, oldest first, and their total. */
export function deReturn(sales, year) {
  const rows = [...sales].reverse().filter((s) => s.year === year && s.taxed && s.taxable).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .map((s, i) => ({ no: i + 1, name: s.name, issuer: s.issuer, kind: s.kind, wallet: s.wallet, hash: s.hash, day: s.day, ...s.taxable }));
  return { rows, net: penny(rows.reduce((t, x) => t + x.gain, 0)) };
}

/** A year's income from staking, airdrops and the like, which is tax free if it comes to less than €256 with any other such income. */
export function deIncome(income, year) {
  const list = income.filter((i) => i.year === year), total = penny(list.reduce((t, i) => t + (i.usd ?? 0), 0));
  return { count: list.length, missing: list.filter((i) => i.usd === null).length, total, limit: INCOME_LIMIT, free: total < INCOME_LIMIT };
}

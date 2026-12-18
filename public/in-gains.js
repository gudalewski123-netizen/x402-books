// Income from every coin a wallet swapped, the way India taxes virtual digital assets: each transfer, for money or for another crypto-asset,
// is taxed at 30% on what it was given for less its cost of acquisition, and a loss counts as nil, set off against nothing and carried nowhere
// (section 115BBH of the Income-tax Act, 1961, for transfers from April 1, 2022, and section 194(1), Table Sl. No. 4, of the Income-tax Act,
// 2025, from April 1, 2026). The law doesn't say which coins a transfer uses, so the ones acquired first go first, wherever the person holds
// them. Rupees are worked out from the ECB's reference rates, on Indian days. Runs in the page, so what you answer is never sent anywhere.
import { dayIn, fifo } from './fifo.js';
import { penny } from './us-gains.js';

export const inDay = dayIn('Asia/Kolkata');
/** The tax year a day falls in, April to March, as 2025-26. */
export const fy = (day) => { const y = Number(day.slice(0, 4)), start = Number(day.slice(5, 7)) >= 4 ? y : y - 1; return `${start}-${String((start + 1) % 100).padStart(2, '0')}`; };
/** Which law taxes a year's transfers at 30%: null before April 2022, when crypto-assets were taxed under the general rules. */
export const lawOf = (year) => (year < '2022-23' ? null : year < '2026-27' ? '115BBH' : '194');
export const RATE = 0.3, CESS = 0.04, SMALL = 100; // rupees: less than this from or to one account, in one coin, isn't asked about

/** US dollars for one rupee on each day the ECB has both rates: its dollars for a euro over its rupees for a euro. */
export function perRupee(eur, inr) {
  return Object.fromEntries(Object.keys(eur).filter((d) => inr[d] > 0).map((d) => [d, eur[d] / inr[d]]));
}

/** What the coins were given for: another crypto-asset, money, a gift, or something else the person said. */
const given = (s) => (s.gift ? 'gift' : s.fee ? 'other' : s.place ? 'money' : s.answered ? 'other' : 'crypto');

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in rupees
 * @param exchanges files read by `readUsMoves` in rupees
 * @param rates US dollars for one rupee, by day, from `perRupee`
 * @returns each coin's state, each transfer (newest first) with its tax year, its income (nil for a loss, and for a gift, which a person's
 *   gift isn't taxed as: 1961 Act s. 47(iii), 2025 Act s. 70(1)(b)), the questions that matter, and income received
 */
export function inGains(reports, answers = {}, exchanges = [], rates = {}) {
  const { buys, ...g } = fifo(reports, answers, exchanges, rates, inDay, undefined, SMALL);
  return { ...g, income: g.income.map((i) => ({ ...i, year: fy(i.day) })), sales: g.sales.map(({ n, answered, ...s }) => {
    const taxed = !s.gift;
    return { ...s, year: fy(s.day), for: given({ ...s, answered }), taxed, income: s.gain === null ? null : taxed ? Math.max(0, s.gain) : 0 };
  }) };
}

/** One year's figures: the income from transfers, the losses that count for nothing, and the tax at 30% with the 4% cess on it. */
export function inTax(sales, year) {
  const all = sales.filter((s) => s.year === year), done = all.filter((s) => s.gain !== null), sum = (f) => penny(done.reduce((t, s) => t + f(s), 0));
  const income = sum((s) => s.income), tax = lawOf(year) ? penny(income * RATE) : null, cess = tax === null ? null : penny(tax * CESS);
  return { count: done.length, missing: all.length - done.length, proceeds: sum((s) => (s.taxed ? s.proceeds : 0)), cost: sum((s) => (s.taxed ? s.cost : 0)), income,
    losses: sum((s) => (s.taxed ? Math.max(0, -s.gain) : 0)), gifts: done.filter((s) => !s.taxed).length, tax, cess, total: tax === null ? null : penny(tax + cess), law: lawOf(year) };
}

/** Schedule VDA: one row for each transfer that is taxed, oldest first, as the return asks, and the total of the positive incomes. */
export function inReturn(sales, year) {
  const rows = [...sales].reverse().filter((s) => s.year === year && s.taxed && s.gain !== null).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .map((s, i) => ({ ...s, no: i + 1 }));
  return { rows, total: penny(rows.reduce((t, s) => t + s.income, 0)) };
}

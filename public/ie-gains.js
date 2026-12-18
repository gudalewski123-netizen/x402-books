// Gains on every coin a wallet swapped, the way Ireland counts them: a disposal uses the coins acquired first, wherever the person holds
// them (s. 580 TCA 1997, which reaches assets that can be dealt in without identifying individual items), in euro at the ECB's reference rate
// for the day. The four-week rule in s. 581 is written for shares and securities, so it isn't applied. Runs in the page, so which wallets are
// yours and what you answer are never sent anywhere.
import { dayIn, fifo, inEur as eur } from './fifo.js';
import { penny } from './us-gains.js';

export const ieDay = dayIn('Europe/Dublin');
export const EXEMPT = 1270;
/** The rate for most gains: 33% for a disposal up to 6 October 2026, 31% from 7 October 2026 (Revenue, "How to calculate CGT"). */
export const rateFor = (day) => (day >= '2026-10-07' ? 0.31 : 0.33);
/** The wallets' records with every value turned from US dollars into euro, on Dublin days. */
export const inEur = (reports, rates) => eur(reports, rates, ieDay);

/**
 * @param reports what `/api/swaps?money=usd` gave for each wallet
 * @param answers by question, as on the US page, with amounts typed in euro
 * @param exchanges files read by `readUsMoves` in euro
 * @param rates the ECB's reference rate by day: US dollars for one euro
 * @returns each coin's state, each disposal (newest first) with its rate, income, and the questions that matter
 */
export function ieGains(reports, answers = {}, exchanges = [], rates = {}) {
  const { buys, ...g } = fifo(reports, answers, exchanges, rates, ieDay);
  return { ...g, sales: g.sales.map(({ n, first, ...s }) => ({ ...s, rate: rateFor(s.day) })) };
}

/**
 * Tax on some gains: what is left after losses and the exemption (s. 31; Revenue's crypto manual, 1.3), at the rate of each gain's day. When
 * the gains are at two rates, which of them the losses and the exemption come off isn't settled here, so both ways are given: low takes them
 * off the gains at the higher rate first, high off the gains at the lower rate first.
 */
function taxOn(list) {
  const gains = penny(list.reduce((t, s) => t + Math.max(0, s.gain), 0)), losses = penny(list.reduce((t, s) => t + Math.max(0, -s.gain), 0)), net = penny(gains - losses);
  const exempt = Math.min(EXEMPT, Math.max(0, net)), taxable = Math.max(0, penny(net - exempt)), by = new Map();
  for (const s of list) if (s.gain > 0) by.set(rateFor(s.day), penny((by.get(rateFor(s.day)) ?? 0) + s.gain));
  const way = (order) => { let off = losses + exempt, tax = 0; for (const [rate, g] of [...by].sort(order)) { const use = Math.min(off, g); off -= use; tax += (g - use) * rate; } return penny(tax); };
  return { gains, losses, net, exempt, taxable, tax: { low: way(([a], [b]) => b - a), high: way(([a], [b]) => a - b) } };
}

/** One year's figures: the gains and losses, and the tax, also split into what is due by 15 December (to 30 November) and the rest, due by 31 January. */
export function ieTax(sales, year) {
  const done = sales.filter((s) => s.year === year && s.gain !== null), all = taxOn(done), early = taxOn(done.filter((s) => s.day < `${year}-12-01`));
  return { count: done.length, missing: sales.filter((s) => s.year === year && s.gain === null).length, proceeds: penny(done.reduce((t, s) => t + s.proceeds, 0)), cost: penny(done.reduce((t, s) => t + s.cost, 0)),
    ...all, carried: all.net < 0 ? -all.net : 0, early, late: { tax: { low: penny(all.tax.low - early.tax.low), high: penny(all.tax.high - early.tax.high) } } };
}

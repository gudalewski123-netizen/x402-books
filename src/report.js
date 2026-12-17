import BigNumber from 'bignumber.js';
import { classify } from './classify.js';
import { buildJournal } from './journal.js';
import { CLAW_FUNDERS, CLAW_WALLETS } from './constants.js';

const ZERO = new BigNumber(0);
const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;

function totals(rows) {
  const byAsset = {};
  let usd = ZERO, unvalued = 0;
  for (const p of rows) {
    const a = (byAsset[p.asset] ??= { count: 0, amount: ZERO, usd: null });
    a.count++; a.amount = a.amount.plus(p.amount);
    if (p.value) { a.usd = (a.usd ?? ZERO).plus(p.value); usd = usd.plus(p.value); } else unvalued++;
  }
  for (const a of Object.values(byAsset)) { a.amount = a.amount.toFixed(); a.usd = a.usd?.toFixed() ?? null; }
  return { count: rows.length, usd: usd.toFixed(), unvalued, byAsset };
}

// true / false, or null when nobody looked up who funded this wallet
function isClaw(address, funders) {
  if (CLAW_WALLETS.has(address) || CLAW_FUNDERS.has(address)) return true;
  return funders.has(address) ? CLAW_FUNDERS.has(funders.get(address)) : null;
}

export function buyerCounts(entries, address) {
  const counts = new Map();
  for (const e of entries) { const r = classify(e, address); if (r?.kind === 'sale') counts.set(r.party, (counts.get(r.party) ?? 0) + 1); }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([a]) => a);
}

export function buildReport({ address, from, to, entries, prices, funders, complete, scannedTo = null }) {
  let skipped = 0, unreadable = 0;
  const payments = [];
  for (const e of entries) {
    if (e.close_time_iso < from || e.close_time_iso > to) continue;
    const r = classify(e, address);
    if (r?.skipped === 'unreadable-amount') unreadable++;
    else if (r?.skipped) skipped++;
    else if (r) payments.push({ ...r, value: prices.usd(r.asset, r.amount, r.date) });
  }
  const sales = payments.filter((p) => p.kind === 'sale');
  const purchases = payments.filter((p) => p.kind === 'purchase');

  const buyers = new Map();
  for (const p of sales) {
    const b = buyers.get(p.party) ?? { address: p.party, payments: 0, value: ZERO, first: p.date, last: p.date, clawCredit: isClaw(p.party, funders) };
    b.payments++; if (p.value) b.value = b.value.plus(p.value);
    if (p.date < b.first) b.first = p.date;
    if (p.date > b.last) b.last = p.date;
    buyers.set(p.party, b);
  }
  const ranked = [...buyers.values()].sort((a, b) => b.payments - a.payments || b.value.comparedTo(a.value));
  const salesValue = ranked.reduce((t, b) => t.plus(b.value), ZERO);
  const count = (test) => ranked.filter(test).reduce((t, b) => t + b.payments, 0);

  const feeDrops = payments.reduce((t, p) => t.plus(p.feeDrops), ZERO);
  const covered = complete ? from : scannedTo ?? from;
  const { lines, dropped, partMonths } = buildJournal(payments.flatMap((p) => [
    { type: p.kind, asset: p.asset, date: p.date, usd: p.value },
    ...(p.feeDrops === '0' ? [] : [{ type: 'fee', asset: 'XRP', date: p.date, usd: prices.usd('XRP', new BigNumber(p.feeDrops).shiftedBy(-6), p.date) }]),
  ]), covered, to);

  const summary = { sales: totals(sales), purchases: totals(purchases), networkFeesXrp: feeDrops.shiftedBy(-6).toFixed(), taggedWithoutInvoice: skipped, unreadable };
  const unvalued = summary.sales.unvalued + summary.purchases.unvalued;
  const notes = [];
  if (!complete) notes.push(`This is not the full period. The scan stopped at its limit, so it only goes back to ${scannedTo?.slice(0, 16).replace('T', ' ')} UTC.`);
  if (unvalued) notes.push(`${plural(unvalued, 'payment')} ${unvalued === 1 ? 'has' : 'have'} no dollar value because there was no price for that asset or day. They are listed but left out of dollar totals and the journal.`);
  if (skipped) notes.push(`${plural(skipped, 'payment')} carried the x402 tag but no invoice ID, so ${skipped === 1 ? 'it is' : 'they are'} left out.`);
  if (unreadable) notes.push(`${plural(unreadable, 'x402 payment')} used a type of token this report can't read, so ${unreadable === 1 ? 'it is' : 'they are'} left out.`);
  if (partMonths.length) notes.push(`The journal has part months (${partMonths.join('; ')}). Don't post those as full months.`);
  if (payments.some((p) => p.asset === 'XRP' && p.value && p.date.slice(0, 10) === to.slice(0, 10))) notes.push('Today\'s XRP price is still moving, so dollar values for today\'s XRP payments will change until midnight UTC.');
  if (dropped.gt(0)) notes.push(`Some monthly amounts came to below half a cent ($${dropped.toPrecision(2)} in total), so no journal line was made for them.`);
  if (sales.length) notes.push('Claw Credit is an estimate, based on which wallet first funded each buyer.');

  const share = (b) => ({ address: b.address, payments: b.payments, shareOfPayments: b.payments / sales.length, shareOfValue: salesValue.gt(0) ? b.value.div(salesValue).toNumber() : null });
  const byValue = ranked.reduce((best, b) => (!best || b.value.gt(best.value) ? b : best), null);
  const out = ({ value, ...rest }) => ({ ...rest, usd: value?.toFixed() ?? null });
  return {
    address, network: 'xrpl:0', from, to, complete, scannedTo, summary,
    flags: {
      distinctBuyers: ranked.length,
      topBuyer: ranked.length ? share(ranked[0]) : null,
      topBuyerByValue: salesValue.gt(0) ? share(byValue) : null,
      clawCredit: { payments: count((b) => b.clawCredit), uncheckedPayments: count((b) => b.clawCredit === null), shareOfPayments: sales.length ? count((b) => b.clawCredit) / sales.length : null },
    },
    buyers: ranked.map(out), payments: payments.map(out), journal: lines, notes,
  };
}

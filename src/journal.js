import BigNumber from 'bignumber.js';

const monthEnd = (month) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).toISOString().slice(0, 10);
const LINES = {
  sale: (asset) => [`Digital assets - ${asset}`, 'Service revenue - x402', `x402 receipts in ${asset}`],
  purchase: (asset) => ['Service costs - x402', `Digital assets - ${asset}`, `x402 purchases paid in ${asset}`],
  fee: () => ['Network fees', 'Digital assets - XRP', 'XRP Ledger fees on x402 transactions'],
};

// Says which days a month's entry covers when the report doesn't span the whole month, or null when it does.
function partMonth(month, from, to) {
  const start = `${month}-01T00:00:00Z`, end = `${monthEnd(month)}T23:59:59Z`;
  if (from <= start && to >= end) return null;
  const day = (iso) => Number(iso.slice(8, 10));
  const name = new Date(start).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  return `${day(from > start ? from : start)} to ${day(to < end ? to : end)} ${name} only`;
}

/** Monthly draft entries. Each entry is summed exactly, then rounded once, so debits always equal credits. */
export function buildJournal(items, from, to) {
  const groups = new Map();
  for (const { type, asset, date, usd } of items) {
    if (!usd || usd.isZero()) continue;
    const key = `${date.slice(0, 7)}|${type}|${asset}`;
    groups.set(key, (groups.get(key) ?? new BigNumber(0)).plus(usd));
  }
  const lines = [];
  const partMonths = new Set();
  let dropped = new BigNumber(0);
  for (const [key, total] of [...groups].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const [month, type, asset] = key.split('|');
    const amount = total.toFixed(2, BigNumber.ROUND_HALF_UP);
    if (amount === '0.00') { dropped = dropped.plus(total); continue; }
    const [debit, credit, note] = LINES[type](asset);
    const end = monthEnd(month);
    const part = partMonth(month, from, to);
    if (part) partMonths.add(part);
    const row = { date: end < to.slice(0, 10) ? end : to.slice(0, 10), ref: `X402-${month}-${lines.length / 2 + 1}${part ? '-PART' : ''}`, note: part ? `${note}, ${part}` : note };
    lines.push({ ...row, account: debit, debit: amount, credit: '' }, { ...row, account: credit, debit: '', credit: amount });
  }
  return { lines, dropped, partMonths: [...partMonths] };
}

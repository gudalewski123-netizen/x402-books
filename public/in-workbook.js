import { CESS, RATE, fy, inDay, inGains, inReturn, inTax } from './in-gains.js';
import { inEur } from './fifo.js';
import { book, head, num, serial, sheet, when } from './sheets.js';
import { STATES } from './us-workbook.js';

const KINDS = { swap: 'Swap', join: 'Joined a pool', leave: 'Left a pool', nft: 'NFT', in: 'Arrived', out: 'Left' };
const ANSWERS = { day: 'Bought that day', earned: 'Income that day', paid: 'Bought earlier', back: 'Came back from my own account', mine: 'Still mine', gone: 'Sold or spent that day', got: 'Sold or spent for this amount', gift: 'Given away' };
const MOVES = { buy: 'Bought', sell: 'Sold', out: 'Withdrawal', in: 'Deposit' }, TYPED = ['paid', 'got'];
const exact = (v) => v.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 });
const day = (d) => serial(`${d}T00:00:00Z`, 'date'), money = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')), shares = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const acquired = (d) => (d === 'VARIOUS' ? 'Various' : d ? day(d) : '');
const link = (hash) => `https://livenet.xrpl.org/transactions/${hash}`;
const described = (s) => (s.fee ? `${exact(s.units)} XRP, kept by ${s.fee} as a withdrawal fee, reference ${s.hash}` : s.place ? `${exact(s.units)} XRP, sold on ${s.place}, reference ${s.hash}` : `${exact(s.units)} ${shares(s)}${s.gift ? ', given away' : ''}, transaction ${s.hash}`);
const GIVEN = { crypto: 'Another crypto-asset', money: 'Money, on an exchange', gift: 'Given away', other: 'Sold or spent, as said' };
/** The law and the return a tax year's transfers go in. */
export const lawLine = (year) => {
  const [a] = year.split('-').map(Number);
  return year >= '2026-27' ? `Tax year ${year}, return filed in ${a + 1}: section 194(1) (Table: Sl. No. 4) of the Income-tax Act, 2025`
    : year >= '2022-23' ? `Previous year ${year}, assessment year ${a + 1}-${String((a + 2) % 100).padStart(2, '0')}: section 115BBH of the Income-tax Act, 1961`
      : `Previous year ${year}: before April 2022, when crypto-assets were taxed under the general rules, which aren't worked out here`;
};

/** One year's Schedule VDA, oldest first, with the income, its total and the tax in Excel formulas, then the transfers that aren't taxed. */
function schedule(g, year) {
  const t = inTax(g.sales, year), { rows } = inReturn(g.sales, year), list = [...g.sales].reverse().filter((s) => s.year === year), gifts = list.filter((s) => !s.taxed && s.gain !== null), left = list.filter((s) => s.gain === null);
  const COLUMNS = head('Sl. No.', 'Date of acquisition', 'Date of transfer', 'Head', 'Cost of acquisition ₹', 'Consideration received ₹', 'Income, nil for a loss ₹', 'Gain or loss ₹', 'What was transferred');
  const out = [[{ v: `Income from transfer of virtual digital assets, ${year}`, s: 'title' }], [lawLine(year)],
    [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and exchange files' : ''} did. The coins acquired first count as transferred first. When a transfer took coins acquired on different days, its date of acquisition is the first of them.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so transfers may be missing.`]] : []), [], COLUMNS];
  const first = out.length + 1;
  for (const x of rows) { const n = out.length + 1; out.push([num(x.no, 'int'), day(x.first), day(x.day), 'Capital gain', money(x.cost), money(x.proceeds), { f: `MAX(0,ROUND(F${n}-E${n},2))`, v: x.income, s: 'money' }, { f: `ROUND(F${n}-E${n},2)`, v: x.gain, s: 'money' }, described(x)]); }
  if (!rows.length) out.push(['No transfers worked out']);
  const end = out.length, at = {}, put = (key, label, f, v) => { at[key] = out.length + 1; out.push([{ v: label, s: 'head' }, '', '', '', '', '', { f, v, s: 'totalMoney' }]); };
  put('total', 'Total (sum of all positive incomes)', `SUM(G${first}:G${end})`, t.income);
  if (t.tax !== null) { put('tax', 'Tax at 30%', `ROUND(G${at.total}*${RATE},2)`, t.tax); put('cess', 'Health and Education Cess at 4% of the tax', `ROUND(G${at.tax}*${CESS},2)`, t.cess); put('all', 'Tax and cess', `G${at.tax}+G${at.cess}`, t.total); }
  out.push(['Surcharge is added when total income is over ₹50 lakh. It depends on your other income, so it isn\'t worked out here.'], []);
  out.push(['Losses, which count for nothing', '', '', '', '', '', { f: `SUMIF(H${first}:H${end},"<0")`, v: -t.losses, s: 'money' }], []);
  if (gifts.length) {
    out.push([{ v: 'Given away, which a person\'s gift isn\'t taxed as', s: 'head' }], head('Description', 'Date of acquisition', 'Date of transfer', 'Worth ₹', 'Cost ₹'));
    for (const x of gifts) out.push([described(x), acquired(x.acquired), day(x.day), money(x.proceeds), money(x.cost)]);
    out.push([]);
  }
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], head('Description', 'Date of acquisition', 'Date of transfer', 'Consideration ₹', 'Cost ₹')); for (const x of left) out.push([described(x), acquired(x.acquired), day(x.day), money(x.proceeds), money(x.cost)]); }
  return sheet(out, [10, 16, 14, 14, 20, 22, 20, 16, 100]);
}

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. Money is in rupees. */
export function toInWorkbook(reports, answers, zip, files = [], rates = {}) {
  const g = { ...inGains(reports, answers, files, rates), wallets: reports.length, exchanges: files.length }, years = [...new Set(g.sales.map((s) => s.year))].sort().reverse();
  const events = inEur(reports, rates, inDay).flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', money(i.usd)];
  return book({
    Summary: sheet([
      [{ v: 'India swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], [],
      head('Tax year', 'Transfers taxed', 'Consideration ₹', 'Cost of acquisition ₹', 'Income ₹', 'Losses, not set off ₹', 'Tax at 30% ₹', 'Cess ₹', 'Tax and cess ₹', 'Not worked out'),
      ...years.map((y) => { const t = inTax(g.sales, y); return [y, num(t.count - t.gifts, 'int'), num(t.proceeds, 'money'), num(t.cost, 'money'), num(t.income, 'money'), num(t.losses, 'money'), money(t.tax), money(t.cess), money(t.total), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Held, everywhere', 'Cost of it ₹', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((x) => [x]),
    ], [30, 16, 18, 20, 16, 20, 16, 14, 16, 16]),
    ...Object.fromEntries(years.map((y) => [`VDA ${y}`, schedule(g, y)])),
    Transfers: sheet([head('Date', 'Tax year', 'What was transferred', 'Issuer', 'State', 'Amount', 'Acquired', 'First acquired', 'Given for', 'Consideration ₹', 'Cost of acquisition ₹', 'Gain or loss ₹', 'Income ₹', 'Wallet or exchange', 'Transaction'),
      ...g.sales.map((s) => [day(s.day), s.year, `${shares(s)}${s.gift ? ', given away' : s.fee ? ', withdrawal fee' : ''}`, s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), acquired(s.acquired), s.first ? day(s.first) : '', GIVEN[s.for], money(s.proceeds), money(s.cost), money(s.gain), money(s.income), s.place ?? s.wallet ?? '', s.place ? s.hash : link(s.hash)])], [12, 10, 32, 38, 22, 20, 12, 14, 22, 16, 20, 16, 14, 38, 100], true),
    Movements: sheet([head('Date', 'Tax year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value ₹', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, inr]) => { const d = inDay(e.at), coin = e.r.coins[c]; return [day(d), fy(d), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), money(inr), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 10, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Tax year', 'Amount', 'Coin', 'Value ₹', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), money(i.usd), i.who ?? '', link(i.hash)])], [12, 10, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', '₹', 'Fee kept, XRP', 'Fee ₹', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(inDay(x.at)), MOVES[x.kind], num(x.units), money(x.usd), x.fee ? num(x.fee) : '', x.fee ? money(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed ₹', 'Bought on', 'Value that day ₹'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 18], true),
  }, zip);
}
const FILE_NOTE = 'XRP bought on an exchange joins the same first-in first-out order as the XRP in your wallets, and its sales there are transfers like any other. A withdrawal is matched to an arrival in your wallet by amount and time. XRP the exchange keeps as a withdrawal fee counts as transferred for its service.';
export const NOTES = [
  'Income from the transfer of a virtual digital asset is taxed at 30%: section 115BBH of the Income-tax Act, 1961, for transfers from April 1, 2022 to March 31, 2026, and section 194(1) (Table: Sl. No. 4) of the Income-tax Act, 2025, from April 1, 2026. Swapping one crypto-asset for another is a transfer, and so is selling or spending it.',
  'Only the cost of acquisition comes off. A loss counts as nil: it isn\'t set off against any other income, even another transfer\'s gain, and isn\'t carried forward. Schedule VDA of the return has one row for each transfer and totals the positive incomes.',
  'The law doesn\'t say which coins a transfer uses. Here the coins of one kind acquired first count as transferred first, wherever you hold them. Use the same way every year.',
  'A gift a person makes isn\'t a transfer that is taxed (1961 Act s. 47(iii), 2025 Act s. 70(1)(b)), so gifts are listed apart. Whoever receives it may be taxed on it.',
  'The tax is 30% of the income with the 4% Health and Education Cess on it. Surcharge is added when total income is over ₹50 lakh. Tax deducted at source on your transfers counts towards what you owe.',
  'Values are in rupees: US dollar values at the ECB\'s reference rates for the day, or the last day before it, its dollars for a euro over its rupees for a euro. Source: ECB statistics. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day.',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. The Income Tax Department hasn\'t said how pools are taxed, so ask a tax adviser.',
  'Dates are Indian dates, and each tax year runs from April 1 to March 31. Network fees are left out. Income such as staking rewards is listed apart.',
  'A record to check, not tax advice.',
];

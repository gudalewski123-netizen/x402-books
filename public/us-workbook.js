import { form8949, usDay, usGains } from './us-gains.js';
import { book, head, num, serial, sheet, when } from './sheets.js';

export const STATES = { ok: 'Worked out', ask: 'Needs an answer', price: 'No price', short: 'Sold more than it held', gap: 'Doesn\'t add up', kept: 'Nothing sold' };
/** Boxes for sales no broker reported. Letters I and L were new on the 2025 form. */
export const boxOf = (year) => (year >= '2025' ? { short: 'I', long: 'L' } : { short: 'C', long: 'F' });
const KINDS = { swap: 'Swap', join: 'Joined a pool', leave: 'Left a pool', nft: 'NFT', in: 'Arrived', out: 'Left' };
const ANSWERS = { day: 'Bought that day', earned: 'Income that day', paid: 'Bought earlier', back: 'Came back from my own account', mine: 'Still mine', gone: 'Sold or spent that day', got: 'Sold or spent for this amount', gift: 'Given away' };
const TYPED = ['paid', 'got'];
const exact = (v) => v.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 });
const day = (d) => (d === 'VARIOUS' ? d : serial(`${d}T00:00:00Z`, 'usDate')), money = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')), shares = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const link = (hash) => `https://livenet.xrpl.org/transactions/${hash}`;

/** One year as a list in the same columns as Form 8949, which its instructions accept as an attached statement (Exception 2). */
function statement(g, year) {
  const list = g.sales.filter((s) => s.year === year), done = list.filter((s) => s.gain !== null), left = list.filter((s) => s.gain === null), box = boxOf(year), t = form8949(g.sales, year);
  const COLUMNS = head('(a) Description of property', '(b) Date acquired', '(c) Date sold', '(d) Proceeds $', '(e) Cost or other basis $', '(f) Code', '(g) Adjustment $', '(h) Gain or loss $');
  const out = [[{ v: `Form 8949 statement, ${year}`, s: 'title' }], [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'} did. Sales your exchange or broker reports to you go in other boxes.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so sales may be missing.`]] : []), []];
  const line = (s) => { const n = out.length + 1; return [s.fee ? `${exact(s.units)} XRP, kept by ${s.fee} as a withdrawal fee, reference ${s.hash.slice(s.fee.length + 1)}` : `${exact(s.units)} ${shares(s)}, transaction ${s.hash}`, s.acquired ? day(s.acquired) : { v: '', s: 'text' }, day(s.day), money(s.proceeds), money(s.basis), { v: '', s: 'text' }, { v: '', s: 'money' }, { f: `IF(OR(D${n}="",E${n}=""),"",ROUND(D${n}-E${n}+G${n},2))`, v: s.gain, s: 'money' }]; };
  const part = (title, sales, none, sum) => {
    out.push([{ v: title, s: 'head' }], COLUMNS); const first = out.length + 1;
    if (sales.length) for (const s of sales) out.push(line(s)); else out.push([none]);
    const total = (c, v) => ({ f: `SUM(${c}${first}:${c}${out.length})`, v, s: 'totalMoney' }); out.push([{ v: 'Total', s: 'head' }, '', '', total('D', sum.proceeds), total('E', sum.basis), '', total('G', 0), total('H', sum.gain)], []);
  };
  part(`Part I, box ${box.short}: short-term, held one year or less. Totals go to Schedule D, line 3`, done.filter((s) => !s.long), 'No short-term sales', t.short);
  part(`Part II, box ${box.long}: long-term, held more than one year. Totals go to Schedule D, line 10`, done.filter((s) => s.long), 'No long-term sales', t.long);
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], COLUMNS); for (const s of left) out.push(line(s)); }
  return sheet(out, [108, 18, 16, 16, 26, 10, 18, 20]);
}

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. */
export function toUsWorkbook(reports, answers, zip, files = []) {
  const g = { ...usGains(reports, answers, files), wallets: reports.length }, years = [...new Set(g.sales.map((s) => s.year))].sort().reverse();
  const events = reports.flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', money(i.usd)];
  return book({
    Summary: sheet([
      [{ v: 'US swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], [],
      head('Tax year', 'Short-term gain or loss $', 'Long-term gain or loss $', 'Proceeds $', 'Cost $', 'Not worked out'),
      ...years.map((y) => { const t = form8949(g.sales, y); return [y, num(t.short.gain, 'money'), num(t.long.gain, 'money'), num(t.short.proceeds + t.long.proceeds, 'money'), num(t.short.basis + t.long.basis, 'money'), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Left', 'Cost of what is left $', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((n) => [n]),
    ], [30, 26, 26, 24, 38, 16]),
    ...Object.fromEntries(years.map((y) => [`Form 8949 ${y}`, statement(g, y)])),
    Sales: sheet([head('Date sold', 'Tax year', 'What was sold', 'Issuer', 'State', 'Amount', 'Proceeds $', 'Cost $', 'Gain or loss $', 'Acquired', 'Held', 'Wallet', 'Transaction'),
      ...g.sales.map((s) => [day(s.day), s.year, shares(s), s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), money(s.proceeds), money(s.basis), money(s.gain), s.acquired ? day(s.acquired) : '', s.long === null ? '' : s.long ? 'More than a year' : 'A year or less', s.fee ?? s.wallet ?? '', s.fee ? s.hash : link(s.hash)])], [12, 10, 28, 38, 22, 20, 14, 14, 16, 12, 18, 38, 100], true),
    Movements: sheet([head('Date', 'Tax year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value $', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, usd]) => { const d = usDay(e.at), coin = e.r.coins[c]; return [day(d), d.slice(0, 4), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), money(usd), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 10, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Tax year', 'Amount', 'Coin', 'Value $', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), money(i.usd), i.who ?? '', link(i.hash)])], [12, 10, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', '$', 'Fee kept, XRP', 'Fee $', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(usDay(x.at)), MOVES[x.kind], num(x.units), money(x.usd), x.fee ? num(x.fee) : '', x.fee ? money(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed $', 'Bought on', 'Value that day $'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 16], true),
  }, zip);
}
const MOVES = { buy: 'Bought', sell: 'Sold', out: 'Withdrawal', in: 'Deposit' };
const FILE_NOTE = 'XRP withdrawn from an exchange keeps what it cost there and when it was bought, earliest bought first unless you told the exchange to use others (Treasury Regulation 1.1012-1(j)(3)). A withdrawal is matched to an arrival in your wallet by amount and time. Sales on the exchange are left out, as they belong on the forms it sends you. XRP it keeps as a withdrawal fee is a sale of that XRP.';
export const NOTES = [
  'Swapping one coin for another sells the first and buys the second, at what they were worth.',
  'Each sale uses the coins acquired first in that wallet, unless you named others in your own records before the sale (Treasury Regulation 1.1012-1(j)). Coins moved between your wallets keep their cost and date.',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. The IRS hasn\'t said how pools are taxed, so ask a tax professional.',
  'A swap is worth its official RLUSD or USDC at $1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day. A swap between two other tokens is valued through the one with the deeper XRP pool. Prices before March 2024 are Bitstamp\'s, and go back to January 1, 2017.',
  'Dates are New York dates. "VARIOUS" means the coins sold were acquired on more than one day, all held for the same term.',
  'Coins that arrived or left in amounts under $1 in all, from or to one account, are treated as bought or sold that day. What an issuer keeps of a transfer between your wallets is treated as sold.',
  'Network fees are left out.',
  'A record to check, not tax advice.',
];

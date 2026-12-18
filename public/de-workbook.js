import { deDay, deGains, deIncome, deReturn, deTax, limitOf, yearAfter } from './de-gains.js';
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
const where = (s) => (s.fee ? `kept by ${s.fee} as a withdrawal fee, reference ${s.hash}` : s.place ? `sold on ${s.place}, reference ${s.hash}` : `transaction ${s.hash}`);
const described = (s) => `${exact(s.units)} ${shares(s)}${s.gift ? ', given away' : ''}, ${where(s)}`;
const GIVEN = { crypto: 'Another crypto-asset', money: 'Money, on an exchange', gift: 'Given away', other: 'Sold or spent, as said' };
/** The day from which coins got on `d` are held for more than a year. */
export const freeFrom = (d) => { const t = new Date(`${yearAfter(d)}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); };
/** Where a year's sales go in the return. */
export const lawLine = (year) => `Private sales of crypto-assets held for a year or less (§ 22 Nr. 2 and § 23 Abs. 1 Satz 1 Nr. 2 EStG), calendar year ${year}. ${year >= '2025'
  ? 'In Anlage SO for 2025, line 45 asks whether you sold crypto-assets, lines 46 to 51 take one sale, and line 59 takes further sales with a separate statement like this one.'
  : 'Anlage SO for this year had no lines of its own for crypto-assets: they went with other assets (andere Wirtschaftsgüter), with a separate statement like this one.'}`;

/** One year's statement: each part of a sale held for a year or less, oldest first, its gain or loss and the year's total as Excel formulas. */
function statement(g, year) {
  const t = deTax(g.sales, year), { rows } = deReturn(g.sales, year), list = [...g.sales].reverse().filter((s) => s.year === year), limit = limitOf(year);
  const free = list.filter((s) => s.free), gifts = list.filter((s) => !s.taxed && s.gain !== null), left = list.filter((s) => s.gain === null);
  const out = [[{ v: `Private sales of crypto-assets, ${year}`, s: 'title' }], [lawLine(year)],
    [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and exchange files' : ''} did. In each wallet the coins it got first count as sold first. A sale that took coins held over a year and coins held for less is split, by how many coins came from each.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so sales may be missing.`]] : []), [],
    head('No.', 'Crypto-asset (Bezeichnung)', 'Acquired (Anschaffung)', 'Acquired, last', 'Sold (Veräußerung)', 'Amount', 'Sold for (Veräußerungspreis) €', 'Cost (Anschaffungskosten) €', 'Costs of selling (Werbungskosten) €', 'Gain or loss €', 'Where')];
  const first = out.length + 1;
  for (const x of rows) { const n = out.length + 1; out.push([num(x.no, 'int'), shares(x), day(x.from), day(x.to), day(x.day), num(x.units), money(x.proceeds), money(x.cost), money(0), { f: `ROUND(G${n}-H${n}-I${n},2)`, v: x.gain, s: 'money' }, where(x)]); }
  if (!rows.length) out.push(['No sales of coins held for a year or less']);
  const end = out.length, at = {}, put = (key, label, f, v) => { at[key] = out.length + 1; out.push([{ v: label, s: 'head' }, '', '', '', '', '', '', '', '', { f, v, s: 'totalMoney' }]); };
  put('net', 'Gains and losses set against each other', `SUM(J${first}:J${end})`, t.net);
  out.push([`Limit for the year: the total is tax free if it is under €${limit.toLocaleString('en-US')} (§ 23 Abs. 3 Satz 5 EStG), counting any other private sales of yours`, '', '', '', '', '', '', '', '', num(limit, 'money')]);
  put('taxable', 'Taxable: nil if under the limit', `IF(AND(J${at.net}>0,J${at.net}<${limit}),0,MAX(J${at.net},0))`, t.taxable);
  put('loss', 'Loss to carry back a year or forward, against private sales only (§ 23 Abs. 3 Sätze 7 und 8 EStG)', `MAX(0,-J${at.net})`, t.loss);
  out.push([]);
  if (free.length) {
    out.push([{ v: 'Held for more than a year, so not taxed', s: 'head' }], head('Crypto-asset', 'Acquired', 'Acquired, last', 'Sold', 'Amount', 'Sold for €', 'Cost €', 'Gain or loss €', 'Where'));
    for (const x of free) out.push([shares(x), day(x.free.from), day(x.free.to), day(x.day), num(x.free.units), money(x.free.proceeds), money(x.free.cost), money(x.free.gain), where(x)]);
    out.push([]);
  }
  if (gifts.length) {
    out.push([{ v: 'Given away, which isn\'t a sale, since nothing came back for it', s: 'head' }], head('Description', 'Acquired', 'Given', 'Worth €', 'Cost €'));
    for (const x of gifts) out.push([described(x), acquired(x.acquired), day(x.day), money(x.proceeds), money(x.cost)]);
    out.push([]);
  }
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], head('Description', 'Acquired', 'Sold', 'Sold for €', 'Cost €')); for (const x of left) out.push([described(x), acquired(x.acquired), day(x.day), money(x.proceeds), money(x.cost)]); }
  return sheet(out, [44, 24, 14, 14, 14, 18, 18, 18, 18, 16, 100]);
}

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. Money is in euro. */
export function toDeWorkbook(reports, answers, zip, files = [], rates = {}) {
  const g = { ...deGains(reports, answers, files, rates), wallets: reports.length, exchanges: files.length }, years = [...new Set([...g.sales, ...g.income].map((s) => s.year))].sort().reverse();
  const events = inEur(reports, rates, deDay).flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', money(i.usd)];
  const piece = (s, p, taxed) => (p ? [taxed ? 'Taxed' : 'Not taxed, held over a year', day(p.from), day(p.to), num(p.units), money(p.proceeds), money(p.cost), money(p.gain)] : null);
  return book({
    Summary: sheet([
      [{ v: 'Germany swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], [],
      head('Year', 'Sales taxed', 'Sold for €', 'Cost €', 'Gains €', 'Losses €', 'Set against each other €', 'Limit €', 'Taxable €', 'Loss to carry €', 'Held over a year: gain €', 'Income, like staking €', 'Not worked out'),
      ...years.map((y) => { const t = deTax(g.sales, y), i = deIncome(g.income, y); return [y, num(t.rows, 'int'), num(t.proceeds, 'money'), num(t.cost, 'money'), num(t.gains, 'money'), num(t.losses, 'money'), num(t.net, 'money'), num(t.limit, 'money'), num(t.taxable, 'money'), num(t.loss, 'money'), num(t.free.gain, 'money'), num(i.total, 'money'), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Held, everywhere', 'Cost of it €', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((x) => [x]),
    ], [30, 14, 16, 16, 14, 14, 22, 12, 14, 16, 22, 22, 16]),
    ...Object.fromEntries(years.filter((y) => g.sales.some((s) => s.year === y)).map((y) => [`Anlage SO ${y}`, statement(g, y)])),
    Sales: sheet([head('Date', 'Year', 'What was sold', 'Issuer', 'State', 'Amount', 'Acquired', 'Given for', 'Sold for €', 'Cost €', 'Gain or loss €', 'Part', 'Acquired from', 'Acquired to', 'Amount of part', 'Sold for, part €', 'Cost, part €', 'Gain or loss, part €', 'Wallet or exchange', 'Transaction'),
      ...g.sales.flatMap((s) => { const base = [day(s.day), s.year, `${shares(s)}${s.gift ? ', given away' : s.fee ? ', withdrawal fee' : ''}`, s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), acquired(s.acquired), GIVEN[s.for], money(s.proceeds), money(s.cost), money(s.gain)], end = [s.place ?? s.wallet ?? '', s.place ? s.hash : link(s.hash)];
        const parts = [piece(s, s.free, false), piece(s, s.taxable, true)].filter(Boolean); return (parts.length ? parts : [['', '', '', '', '', '', '']]).map((p) => [...base, ...p, ...end]); })],
    [12, 8, 32, 38, 22, 20, 12, 22, 14, 14, 14, 24, 12, 12, 18, 14, 14, 16, 38, 100], true),
    'Held now': sheet([head('Coin', 'Held', 'Cost €', 'Acquired', 'Tax free from'), ...g.coins.flatMap((c) => (c.held ?? []).map((l) => [shares(c), num(l.units), money(l.cost === null ? null : Math.round(l.cost * 100) / 100), day(l.day), day(freeFrom(l.day))]))], [30, 20, 14, 12, 14], true),
    Movements: sheet([head('Date', 'Year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value €', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, eur]) => { const d = deDay(e.at), coin = e.r.coins[c]; return [day(d), d.slice(0, 4), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), money(eur), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 8, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Year', 'Amount', 'Coin', 'Value €', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), money(i.usd), i.who ?? '', link(i.hash)])], [12, 8, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', '€', 'Fee kept, XRP', 'Fee €', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(deDay(x.at)), MOVES[x.kind], num(x.units), money(x.usd), x.fee ? num(x.fee) : '', x.fee ? money(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed €', 'Bought on', 'Value that day €'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 18], true),
  }, zip);
}
const FILE_NOTE = 'An exchange is a wallet of its own: XRP bought there is sold there first in, first out, apart from your other wallets. A withdrawal is matched to an arrival in your wallet by amount and time, and its coins take their days of buying with them. XRP the exchange keeps as a withdrawal fee counts as sold for its service.';
export const NOTES = [
  'A sale or swap of crypto-assets is a private sale (§ 22 Nr. 2 and § 23 Abs. 1 Satz 1 Nr. 2 EStG), taxed only if the coins were held for a year or less. Swapping one crypto-asset for another is a sale of the one and a purchase of the other, and the year starts again for the coins received (BMF letter of 6 March 2025, Rz. 54 and 55).',
  'A coin got on 10 March 2025 is held for more than a year if it is sold on 11 March 2026 or later.',
  'In each wallet, and on each exchange, the coins of one kind got first count as sold first, for the year and for the values (BMF letter, Rz. 61 and 62). Coins sent between your own wallets take their days and costs with them.',
  'A year\'s gains and losses on coins held for a year or less are set against each other. The total is tax free if it is under €1,000 (€600 up to 2023), counting your other private sales. Over it, all of it is taxed at your own rate (§ 23 Abs. 3 Satz 5 EStG). A loss can only be set against private sales of the year before or the years after (§ 23 Abs. 3 Sätze 7 und 8 EStG).',
  'A gift isn\'t a sale. Whoever receives coins as a gift takes over the giver\'s day of buying (§ 23 Abs. 1 Satz 3 EStG).',
  'Values are in euro: US dollar values at the ECB\'s reference rate for the day, or the last day before it. Source: ECB statistics. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day, a daily price the BMF letter accepts (Rz. 43 and 91).',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. The BMF letter doesn\'t deal with pools, so ask a tax adviser.',
  'Dates are German dates. Network fees are left out. Staking rewards and airdrops are other income (§ 22 Nr. 3 EStG), tax free if under €256 in the year with any other such income, and are listed apart.',
  'A record to check, not tax advice.',
];

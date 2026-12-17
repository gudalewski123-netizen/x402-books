import { caDay, caGains, inCad, schedule3 } from './ca-gains.js';
import { book, head, num, serial, sheet, when } from './sheets.js';
import { STATES } from './us-workbook.js';

const KINDS = { swap: 'Swap', join: 'Joined a pool', leave: 'Left a pool', nft: 'NFT', in: 'Arrived', out: 'Left' };
const ANSWERS = { day: 'Bought that day', earned: 'Income that day', paid: 'Bought earlier', back: 'Came back from my own account', mine: 'Still mine', gone: 'Sold or spent that day', got: 'Sold or spent for this amount', gift: 'Given away' };
const MOVES = { buy: 'Bought', sell: 'Sold', out: 'Withdrawal', in: 'Deposit' }, TYPED = ['paid', 'got'];
const exact = (v) => v.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 });
const day = (d) => serial(`${d}T00:00:00Z`, 'date'), money = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')), shares = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const link = (hash) => `https://livenet.xrpl.org/transactions/${hash}`;
const described = (s) => (s.fee ? `${exact(s.units)} XRP, kept by ${s.fee} as a withdrawal fee, reference ${s.hash}` : s.place ? `${exact(s.units)} XRP, sold on ${s.place}, reference ${s.hash}` : `${exact(s.units)} ${shares(s)}${s.gift ? ', given away' : ''}, transaction ${s.hash}`);

/** One year's dispositions, oldest first, with totals in Excel formulas and the lines they go on. */
function statement(g, year) {
  const list = g.sales.filter((s) => s.year === year).reverse(), done = list.filter((s) => s.gain !== null), left = list.filter((s) => s.gain === null), t = schedule3(g.sales, year);
  const COLUMNS = head('Description', 'Date', 'Proceeds C$', 'Adjusted cost base C$', 'Gain or loss C$', 'Superficial loss not allowed C$', 'Gain or loss to report C$');
  const out = [[{ v: `Crypto-asset dispositions, ${year}`, s: 'title' }], [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and exchange files' : ''} did. Totals go on Schedule 3, line 7.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so dispositions may be missing.`]] : []),
    ...(t.open ? [[`${t.open} loss${t.open === 1 ? '\'s' : 'es\''} 30 days after aren't over yet, so what is allowed can still change.`]] : []), [], COLUMNS];
  const line = (s) => { const n = out.length + 1; return [described(s), day(s.day), money(s.proceeds), money(s.acb), { f: `IF(OR(C${n}="",D${n}=""),"",ROUND(C${n}-D${n},2))`, v: s.gain, s: 'money' }, money(s.gain === null ? null : s.denied), { f: `E${n}+F${n}`, v: s.gain === null ? null : s.gain + s.denied, s: 'money' }]; };
  const first = out.length + 1; if (done.length) for (const s of done) out.push(line(s)); else out.push(['No dispositions worked out']);
  const end = out.length, total = (c, v) => ({ f: `SUM(${c}${first}:${c}${end})`, v, s: 'totalMoney' }), n = out.length + 1;
  out.push([{ v: 'Total', s: 'head' }, '', total('C', t.proceeds), total('D', t.acb), total('E', t.gain), total('F', t.denied), total('G', t.reported)], []);
  out.push(['Line 15200, proceeds of disposition', '', '', '', '', '', { f: `C${n}`, v: t.proceeds, s: 'money' }], ['Line 15301, gain or loss', '', '', '', '', '', { f: `G${n}`, v: t.reported, s: 'money' }],
    ['Taxable capital gain, half of a gain, on line 12700 if you sold nothing else', '', '', '', '', '', { f: `MAX(0,ROUND(G${n}/2,2))`, v: t.taxable, s: 'money' }], []);
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], COLUMNS); for (const s of left) out.push(line(s)); }
  return sheet(out, [100, 14, 16, 22, 18, 30, 26]);
}

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. Money is in Canadian dollars. */
export function toCaWorkbook(reports, answers, zip, files = [], rates = {}) {
  const g = { ...caGains(reports, answers, files, rates), wallets: reports.length, exchanges: files.length }, years = [...new Set(g.sales.map((s) => s.year))].sort().reverse();
  const events = inCad(reports, rates).flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', money(i.usd)];
  return book({
    Summary: sheet([
      [{ v: 'Canada swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], [],
      head('Tax year', 'Proceeds C$', 'Adjusted cost base C$', 'Gain or loss C$', 'Losses not allowed C$', 'Gain or loss to report C$', 'Taxable half C$', 'Not worked out'),
      ...years.map((y) => { const t = schedule3(g.sales, y); return [y, num(t.proceeds, 'money'), num(t.acb, 'money'), num(t.gain, 'money'), num(t.denied, 'money'), num(t.reported, 'money'), num(t.taxable, 'money'), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Held, everywhere', 'Adjusted cost base of it C$', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((x) => [x]),
    ], [30, 18, 24, 20, 24, 26, 18, 16]),
    ...Object.fromEntries(years.map((y) => [`Schedule 3 ${y}`, statement(g, y)])),
    Dispositions: sheet([head('Date', 'Tax year', 'What was disposed of', 'Issuer', 'State', 'Amount', 'Proceeds C$', 'Adjusted cost base C$', 'Gain or loss C$', 'Loss not allowed C$', '30 days still open', 'Wallet or exchange', 'Transaction'),
      ...g.sales.map((s) => [day(s.day), s.year, `${shares(s)}${s.gift ? ', given away' : s.fee ? ', withdrawal fee' : ''}`, s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), money(s.proceeds), money(s.acb), money(s.gain), s.gain === null ? '' : num(s.denied, 'money'), s.open ? 'Yes' : '', s.place ?? s.wallet ?? '', s.place ? s.hash : link(s.hash)])], [12, 10, 32, 38, 22, 20, 14, 20, 16, 18, 16, 38, 100], true),
    Movements: sheet([head('Date', 'Tax year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value C$', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, cad]) => { const d = caDay(e.at), coin = e.r.coins[c]; return [day(d), d.slice(0, 4), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), money(cad), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 10, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Tax year', 'Amount', 'Coin', 'Value C$', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), money(i.usd), i.who ?? '', link(i.hash)])], [12, 10, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', 'C$', 'Fee kept, XRP', 'Fee C$', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(caDay(x.at)), MOVES[x.kind], num(x.units), money(x.usd), x.fee ? num(x.fee) : '', x.fee ? money(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed C$', 'Bought on', 'Value that day C$'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 18], true),
  }, zip);
}
const FILE_NOTE = 'XRP bought on an exchange is part of the same pool as the XRP in your wallets, and its sales there are dispositions like any other. A withdrawal is matched to an arrival in your wallet by amount and time. XRP the exchange keeps as a withdrawal fee counts as disposed of for its service.';
export const NOTES = [
  'Swapping one crypto-asset for another disposes of the first, at what the second was worth (CRA, Guide for crypto-asset users).',
  'Identical coins are one pool wherever you hold them, at their average cost: the adjusted cost base (Income Tax Act s. 47, CRA guide T4037). Moving coins between your own wallets changes nothing.',
  'A loss is not allowed when the same coin was bought in the 30 days before or after and was still held 30 days after: a superficial loss. When fewer were bought back than were sold, only that share of the loss is not allowed, which is the usual way of reading the rule. The amount not allowed is added to the cost of the coins held.',
  'A gift counts as disposed of at what it was worth. Income such as staking rewards or pay is listed apart.',
  'Values are in Canadian dollars: US dollar values at the Bank of Canada\'s daily rate for the day, or the last business day before it. Source: Bank of Canada. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day.',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. The CRA hasn\'t said how pools are taxed, so ask a tax professional.',
  'This treats the coins as capital property. If you trade often or as a business, the CRA may see the gains as business income instead.',
  'Dates are Toronto dates. Network fees are left out. Half of a net capital gain is taxable (the inclusion rate is 50%).',
  'A record to check, not tax advice.',
];

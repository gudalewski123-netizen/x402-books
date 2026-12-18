import { EXEMPT, ieDay, ieGains, ieTax, inEur } from './ie-gains.js';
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

/** One year's disposals, oldest first, with the year's sums and the tax in Excel formulas. */
function statement(g, year) {
  const list = g.sales.filter((s) => s.year === year).reverse(), done = list.filter((s) => s.gain !== null), left = list.filter((s) => s.gain === null), t = ieTax(g.sales, year);
  const COLUMNS = head('Description', 'Acquired', 'Disposed', 'Rate', 'Proceeds €', 'Cost €', 'Gain or loss €');
  const out = [[{ v: `Capital gains tax on crypto-assets, ${year}`, s: 'title' }], [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and exchange files' : ''} did. The coins acquired first count as disposed of first.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so disposals may be missing.`]] : []), [], COLUMNS];
  const line = (s) => { const n = out.length + 1; return [described(s), acquired(s.acquired), day(s.day), num(s.rate, 'percent'), money(s.proceeds), money(s.cost), { f: `IF(OR(E${n}="",F${n}=""),"",ROUND(E${n}-F${n},2))`, v: s.gain, s: 'money' }]; };
  const first = out.length + 1; if (done.length) for (const s of done) out.push(line(s)); else out.push(['No disposals worked out']);
  const end = out.length, G = `G${first}:G${end}`, D = `D${first}:D${end}`, total = (c, v) => ({ f: `SUM(${c}${first}:${c}${end})`, v, s: 'totalMoney' });
  out.push([{ v: 'Total', s: 'head' }, '', '', '', total('E', t.proceeds), total('F', t.cost), total('G', t.net)], []);
  const at = {}, put = (key, label, f, v) => { at[key] = out.length + 1; out.push([label, '', '', '', '', '', { f, v, s: 'money' }]); };
  const rate = (r) => t.gains && penny(done.filter((s) => s.rate === r && s.gain > 0).reduce((a, s) => a + s.gain, 0));
  put('gains', 'Gains', `SUMIF(${G},">0")`, t.gains); put('losses', 'Losses', `SUMIF(${G},"<0")`, -t.losses); put('net', 'Net gain or loss', `G${at.gains}+G${at.losses}`, t.net);
  put('exempt', 'Annual exemption, up to €1,270 for the year', `MIN(${EXEMPT},MAX(0,G${at.net}))`, t.exempt); put('taxable', 'Taxable gain', `MAX(0,ROUND(G${at.net}-G${at.exempt},2))`, t.taxable);
  put('high', 'Gains taxed at 33%', `SUMIFS(${G},${G},">0",${D},0.33)`, rate(0.33)); put('low', 'Gains taxed at 31%', `SUMIFS(${G},${G},">0",${D},0.31)`, rate(0.31)); put('off', 'Losses and exemption, taken off those', `-G${at.losses}+G${at.exempt}`, t.losses + t.exempt);
  const [a, b, o] = [`G${at.high}`, `G${at.low}`, `G${at.off}`];
  put('taxLow', 'Tax, with losses and the exemption off the 33% gains first', `ROUND(0.33*MAX(0,${a}-${o})+0.31*MAX(0,${b}-MAX(0,${o}-${a})),2)`, t.tax.low);
  put('taxHigh', 'Tax, with losses and the exemption off the 31% gains first', `ROUND(0.31*MAX(0,${b}-${o})+0.33*MAX(0,${a}-MAX(0,${o}-${b})),2)`, t.tax.high);
  out.push([], [`Due by 15 December ${year}, on disposals to 30 November`, '', '', '', '', '', money(t.early.tax.low)], ...(t.early.tax.low === t.early.tax.high ? [] : [['The same, the other way', '', '', '', '', '', money(t.early.tax.high)]]),
    ...(t.late.tax.low < 0 && t.late.tax.high < 0 ? [[`Due by 31 January ${Number(year) + 1}, on December's disposals`, '', '', '', '', '', money(0)], ['The year\'s tax is less than the 15 December figure by', '', '', '', '', '', money(-t.late.tax.low)], ...(t.late.tax.low === t.late.tax.high ? [] : [['Or, the other way', '', '', '', '', '', money(-t.late.tax.high)]])]
      : [[`Due by 31 January ${Number(year) + 1}, on December's disposals: the rest`, '', '', '', '', '', money(t.late.tax.low)], ...(t.late.tax.low === t.late.tax.high ? [] : [['The same, the other way', '', '', '', '', '', money(t.late.tax.high)]])]), []);
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], COLUMNS); for (const s of left) out.push(line(s)); }
  return sheet(out, [100, 14, 14, 10, 16, 16, 18]);
}
const penny = (v) => Math.round(v * 100) / 100 + 0;

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. Money is in euro. */
export function toIeWorkbook(reports, answers, zip, files = [], rates = {}) {
  const g = { ...ieGains(reports, answers, files, rates), wallets: reports.length, exchanges: files.length }, years = [...new Set(g.sales.map((s) => s.year))].sort().reverse();
  const events = inEur(reports, rates).flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', money(i.usd)];
  return book({
    Summary: sheet([
      [{ v: 'Ireland swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], [],
      head('Tax year', 'Proceeds €', 'Cost €', 'Gains €', 'Losses €', 'Net gain or loss €', 'Exemption €', 'Taxable gain €', 'Tax €, lowest', 'Tax €, highest', 'Not worked out'),
      ...years.map((y) => { const t = ieTax(g.sales, y); return [y, num(t.proceeds, 'money'), num(t.cost, 'money'), num(t.gains, 'money'), num(t.losses, 'money'), num(t.net, 'money'), num(t.exempt, 'money'), num(t.taxable, 'money'), num(t.tax.low, 'money'), num(t.tax.high, 'money'), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Held, everywhere', 'Cost of it €', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((x) => [x]),
    ], [30, 16, 16, 16, 16, 20, 16, 18, 16, 16, 16]),
    ...Object.fromEntries(years.map((y) => [`CGT ${y}`, statement(g, y)])),
    Disposals: sheet([head('Date', 'Tax year', 'What was disposed of', 'Issuer', 'State', 'Amount', 'Acquired', 'Rate', 'Proceeds €', 'Cost €', 'Gain or loss €', 'Wallet or exchange', 'Transaction'),
      ...g.sales.map((s) => [day(s.day), s.year, `${shares(s)}${s.gift ? ', given away' : s.fee ? ', withdrawal fee' : ''}`, s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), acquired(s.acquired), num(s.rate, 'percent'), money(s.proceeds), money(s.cost), money(s.gain), s.place ?? s.wallet ?? '', s.place ? s.hash : link(s.hash)])], [12, 10, 32, 38, 22, 20, 12, 8, 14, 14, 16, 38, 100], true),
    Movements: sheet([head('Date', 'Tax year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value €', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, eur]) => { const d = ieDay(e.at), coin = e.r.coins[c]; return [day(d), d.slice(0, 4), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), money(eur), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 10, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Tax year', 'Amount', 'Coin', 'Value €', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), money(i.usd), i.who ?? '', link(i.hash)])], [12, 10, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', '€', 'Fee kept, XRP', 'Fee €', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(ieDay(x.at)), MOVES[x.kind], num(x.units), money(x.usd), x.fee ? num(x.fee) : '', x.fee ? money(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed €', 'Bought on', 'Value that day €'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 18], true),
  }, zip);
}
const FILE_NOTE = 'XRP bought on an exchange joins the same first-in first-out order as the XRP in your wallets, and its sales there are disposals like any other. A withdrawal is matched to an arrival in your wallet by amount and time. XRP the exchange keeps as a withdrawal fee counts as disposed of for its service.';
export const NOTES = [
  'A swap, a sale, spending coins or giving them away is a disposal for capital gains tax (Revenue, Tax and Duty Manual Part 02-01-03, Taxation of Crypto-Asset Transactions). A gift is disposed of at its market value.',
  'The coins of one kind acquired first count as disposed of first, wherever you hold them: section 580 TCA 1997, which applies to assets that can be dealt in without identifying the individual items. Moving coins between your own wallets changes nothing.',
  'The four-week rule in section 581 is written for shares and securities, so it is not applied. Ask a tax adviser if it matters to you.',
  'Gains are taxed after losses and the annual exemption of €1,270, at 33% for a disposal up to 6 October 2026 and 31% from 7 October 2026. Revenue\'s pages don\'t say which gains the losses and exemption come off when one year has both rates, so the tax is given both ways.',
  'Tax on disposals from 1 January to 30 November is due by 15 December, and on December\'s by 31 January. The return is due by 31 October of the next year. Losses carried from earlier years are not added here.',
  'Values are in euro: US dollar values at the ECB\'s reference rate for the day, or the last one before it. Source: ECB statistics. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day.',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. Revenue hasn\'t said how pools are taxed, so ask a tax adviser.',
  'This treats the coins as investments. Dealing in crypto-assets as a trade is taxed as income instead.',
  'Dates are Dublin dates. Network fees are left out. Income such as staking rewards is listed apart.',
  'A record to check, not tax advice.',
];

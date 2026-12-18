import { jpDay, jpGains, jpIncome, jpTax } from './jp-gains.js';
import { inEur } from './fifo.js';
import { book, head, num, serial, sheet, when } from './sheets.js';
import { STATES } from './us-workbook.js';

const KINDS = { swap: 'Swap', join: 'Joined a pool', leave: 'Left a pool', nft: 'NFT', in: 'Arrived', out: 'Left' };
const ANSWERS = { day: 'Bought or received that day', earned: 'Income that day', paid: 'Bought earlier', back: 'Came back from my own account', mine: 'Still mine', gone: 'Sold or spent that day', got: 'Sold or spent for this amount', gift: 'Given away' };
const MOVES = { buy: 'Bought', sell: 'Sold', out: 'Withdrawal', in: 'Deposit' }, TYPED = ['paid', 'got'];
const day = (d) => serial(`${d}T00:00:00Z`, 'date'), yen = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')), shares = (c) => (c.kind === 'shares' ? `${c.name} pool shares` : c.name);
const link = (hash) => `https://livenet.xrpl.org/transactions/${hash}`;
const exact = (v) => v.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 15 });
const where = (s) => (s.fee ? `kept by ${s.fee} as a withdrawal fee, reference ${s.hash}` : s.place ? `sold on ${s.place}, reference ${s.hash}` : `transaction ${s.hash}`);
const GIVEN = { crypto: 'Another crypto-asset', money: 'Money, on an exchange', gift: 'Given away, at its value', other: 'Sold or spent, as said' };
/** The method's name and where it comes from. */
export const methodLine = (method) => (method === 'moving'
  ? 'Cost by the moving average method, which you chose by notifying the tax office: an average again after each purchase, with what is left after a sale valued at it, rounded up to a yen, as on the tax agency\'s calculation sheet (Income Tax Act s. 48-2, Order s. 119-2, FAQ 2-4 and 2-5).'
  : 'Cost by the total average method, which applies unless you chose another: what was held at the start of the year and bought in it, over how many coins that was (Income Tax Act s. 48-2, Order s. 119-2, FAQ 2-4 and 2-5).');

/** One year's calculation, a row for each coin sold, laid out like the tax agency's calculation sheet, its sums as Excel formulas. */
function calculation(g, year) {
  const t = jpTax(g, year), inc = jpIncome(g.income, year), moving = g.method === 'moving', list = [...g.sales].reverse().filter((s) => s.year === year), left = list.filter((s) => s.cost === null);
  const out = [[{ v: `Crypto-asset calculation, ${year}`, s: 'title' }], ['Miscellaneous income (zatsu shotoku) from selling, spending or swapping crypto-assets, worked out for each kind of coin, as on the National Tax Agency\'s calculation sheet for crypto-assets (暗号資産の計算書).'],
    [methodLine(g.method)], [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and exchange files' : ''} did, with each kind of coin one average wherever it is held. Add what you did elsewhere.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so sales may be missing.`]] : []), [],
    head('Coin', '(A) Held at the start', '(B) Its value ¥', '(C) Bought', '(D) What it cost ¥', '(E) Average ¥', '(F) Sold', '(G) What it cost ¥', '(H) Held at the end', '(I) Its value ¥', 'Sold for ¥', 'Income ¥')];
  const first = out.length + 1;
  for (const c of t.coins) {
    const n = out.length + 1;
    out.push([shares(c), num(c.open.units), yen(c.open.value), num(c.bought.units), yen(c.bought.value),
      moving ? '' : { f: `IF(B${n}+D${n}=0,0,(C${n}+E${n})/(B${n}+D${n}))`, v: c.unit, s: c.unit < 1 ? 'amount' : 'money' }, num(c.sold),
      moving ? { f: `C${n}+E${n}-J${n}`, v: c.cost, s: 'money' } : { f: `F${n}*G${n}`, v: c.cost, s: 'money' },
      { f: `B${n}+D${n}-G${n}`, v: c.close.units }, moving ? yen(c.close.value) : { f: `F${n}*I${n}`, v: c.close.value, s: 'money' },
      yen(c.proceeds), { f: `ROUNDDOWN(K${n},0)-ROUNDUP(H${n},0)`, v: c.income, s: 'money' }]);
  }
  if (!t.coins.length) out.push(['No coin sold that could be worked out']);
  const end = out.length, at = {}, put = (key, label, cell) => { at[key] = out.length + 1; out.push([{ v: label, s: 'head' }, '', '', '', '', '', '', '', '', '', '', cell]); };
  put('trades', 'Income from crypto-asset trades: coins set against each other', { f: `SUM(L${first}:L${end})`, v: t.income, s: 'totalMoney' });
  put('other', 'Other income from crypto-assets, like staking (FAQ 1-7), from the Income sheet', yen(inc.total));
  put('all', 'Miscellaneous income from crypto-assets', { f: `L${at.trades}+L${at.other}`, v: t.income + inc.total, s: 'totalMoney' });
  out.push(['In the return it is miscellaneous income, other (雑所得 その他), with what it was sold for as the income amount (収入金額) and what it cost as the expenses (必要経費). A loss counts as nil: it can\'t be set against your salary or other income, and isn\'t carried to another year (FAQ 2-11).'], []);
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], head('What was sold', 'Sold', 'Sold for ¥', 'Where')); for (const x of left) out.push([`${exact(x.units)} ${shares(x)}`, day(x.day), yen(x.proceeds), where(x)]); }
  return sheet(out, [30, 18, 16, 18, 16, 14, 18, 16, 18, 16, 16, 16]);
}

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. Money is in yen. */
export function toJpWorkbook(reports, answers, zip, files = [], rates = {}, method = 'total') {
  const g = { ...jpGains(reports, answers, files, rates, method), wallets: reports.length, exchanges: files.length }, years = [...new Set([...g.sales, ...g.income].map((s) => s.year))].sort().reverse();
  const events = inEur(reports, rates, jpDay).flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', yen(i.usd)];
  return book({
    Summary: sheet([
      [{ v: 'Japan swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], ['Method', method === 'moving' ? 'Moving average' : 'Total average'], [],
      head('Year', 'Coins sold', 'Sold for ¥', 'Cost ¥', 'Income from trades ¥', 'Other income, like staking ¥', 'Miscellaneous income ¥', 'Coins not worked out'),
      ...years.map((y) => { const t = jpTax(g, y), i = jpIncome(g.income, y); return [y, num(t.coins.length, 'int'), num(t.proceeds, 'money'), num(t.cost, 'money'), num(t.income, 'money'), num(i.total, 'money'), num(t.income + i.total, 'money'), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Held, everywhere', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), methodLine(method), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((x) => [x]),
    ], [30, 14, 16, 16, 20, 24, 22, 20]),
    ...Object.fromEntries(years.filter((y) => g.sales.some((s) => s.year === y)).map((y) => [`Calculation ${y}`, calculation(g, y)])),
    Sales: sheet([head('Date', 'Year', 'What was sold', 'Issuer', 'State', 'Amount', 'Given for', 'Sold for ¥', 'Cost ¥', 'Gain or loss ¥', 'Wallet or exchange', 'Transaction'),
      ...g.sales.map((s) => [day(s.day), s.year, `${shares(s)}${s.gift ? ', given away' : s.fee ? ', withdrawal fee' : ''}`, s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), GIVEN[s.for], yen(s.proceeds), yen(s.cost), yen(s.gain), s.place ?? s.wallet ?? '', s.place ? s.hash : link(s.hash)])],
    [12, 8, 32, 38, 22, 20, 24, 14, 14, 14, 38, 100], true),
    'Held now': sheet([head('Coin', 'Held', 'Cost ¥', 'Average ¥'), ...g.coins.filter((c) => c.average && c.average.units > 0).map((c) => [shares(c), num(c.average.units), yen(c.average.value), yen(Math.round((c.average.value / c.average.units) * 100) / 100)])], [30, 20, 16, 16], true),
    Movements: sheet([head('Date', 'Year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value ¥', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, v]) => { const d = jpDay(e.at), coin = e.r.coins[c]; return [day(d), d.slice(0, 4), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), yen(v), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 8, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Year', 'Amount', 'Coin', 'Value ¥', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), yen(i.usd), i.who ?? '', link(i.hash)])], [12, 8, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', '¥', 'Fee kept, XRP', 'Fee ¥', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(jpDay(x.at)), MOVES[x.kind], num(x.units), yen(x.usd), x.fee ? num(x.fee) : '', x.fee ? yen(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed ¥', 'Bought on', 'Value that day ¥'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 18], true),
  }, zip);
}
const FILE_NOTE = 'XRP bought or sold on an exchange whose file you added counts like any other, in the same average. XRP the exchange keeps as a withdrawal fee counts as spent on its service.';
export const NOTES = [
  'Selling a crypto-asset for yen, spending it, or swapping it for another is miscellaneous income: what it was sold for, or what was received for it, less what it cost (National Tax Agency FAQ on crypto-assets, questions 1-1 to 1-3 and 2-2). The year is the calendar year.',
  'Each kind of coin is one average, wherever it is held. Coins moved between your own wallets and exchanges aren\'t sold.',
  'A coin\'s income is what it was sold for in the year, rounded down to a yen, less what it cost, rounded up, as on the tax agency\'s calculation sheet. Coins are then set against each other. A loss counts as nil against other income and isn\'t carried to another year (FAQ 2-11).',
  'Giving coins away counts as selling them at what they were worth (Income Tax Act s. 40, FAQ 2-10). Coins received as a gift cost what they were worth then (FAQ 1-5), and may be liable to gift tax.',
  'Staking and the like are miscellaneous income at what the coins were worth when received (FAQ 1-7), and that is then what they cost.',
  'Values are in yen: US dollar values at the ECB\'s reference rates for the day, its dollars for a euro over its yen for a euro, or the last day before it. Source: ECB statistics. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day.',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. The tax agency\'s FAQ doesn\'t deal with pools, so ask a tax accountant (zeirishi).',
  'Dates are Japanese dates. Network fees are left out; selling fees can count as expenses.',
  'A record to check, not tax advice.',
];

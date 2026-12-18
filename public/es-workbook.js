import { SCALES, esDay, esGains, esReturn, esTax } from './es-gains.js';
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
/** The savings scale of a year as one Excel formula on the cell given, or null for a year before 2016. */
function scale(ref, year) {
  const bands = SCALES.find(([from]) => year >= from)?.[1]; if (!bands) return null;
  let low = 0; const parts = bands.map(([top, rate]) => { const part = top === Infinity ? `MAX(0,${ref}-${low})*${rate}` : low ? `MAX(0,MIN(${ref},${top})-${low})*${rate}` : `MAX(0,MIN(${ref},${top}))*${rate}`; low = top; return part; });
  return `ROUND(${parts.join('+')},2)`;
}

/** One year's disposals, oldest first, with the year's sums and the tax in Excel formulas, the one-year rule's figures, and the return's lines. */
function statement(g, year) {
  const list = g.sales.filter((s) => s.year === year).reverse(), done = list.filter((s) => s.gain !== null), left = list.filter((s) => s.gain === null), t = esTax(g.sales, year), s = esTax(g.strict.sales, year);
  const COLUMNS = head('Description', 'Acquired', 'Disposed', 'Given for', 'Transmission €', 'Acquisition €', 'Gain or loss €', 'Loss not counted €', 'Counted €');
  const out = [[{ v: `Gains and losses on crypto-assets, IRPF ${year}`, s: 'title' }], [`Only what ${g.wallets > 1 ? 'these wallets' : 'this wallet'}${g.exchanges ? ' and exchange files' : ''} did. The coins acquired first count as disposed of first.`],
    ...(g.open ? [[`Not finished: ${g.open} question${g.open === 1 ? '' : 's'} on the Answers sheet ${g.open === 1 ? 'has' : 'have'} no answer, so disposals may be missing.`]] : []), [], COLUMNS];
  const line = (x) => { const n = out.length + 1; return [described(x), acquired(x.acquired), day(x.day), GIVEN[x.for], money(x.proceeds), money(x.cost), { f: `IF(OR(E${n}="",F${n}=""),"",ROUND(E${n}-F${n},2))`, v: x.gain === null ? null : penny(x.gain - x.notCounted), s: 'money' }, money(x.gain === null ? null : x.notCounted), { f: `IF(G${n}="","",G${n}+H${n})`, v: x.gain, s: 'money' }]; };
  const first = out.length + 1; if (done.length) for (const x of done) out.push(line(x)); else out.push(['No disposals worked out']);
  const end = out.length, I = `I${first}:I${end}`, total = (c, v) => ({ f: `SUM(${c}${first}:${c}${end})`, v, s: 'totalMoney' });
  out.push([{ v: 'Total', s: 'head' }, '', '', '', total('E', t.proceeds), total('F', t.cost), total('G', penny(t.net - t.notCounted)), total('H', t.notCounted), total('I', t.net)], []);
  const at = {}, put = (key, label, f, v) => { at[key] = out.length + 1; out.push([label, '', '', '', '', '', { f, v, s: 'money' }]); };
  put('gains', 'Gains', `SUMIF(${I},">0")`, t.gains); put('losses', 'Losses', `SUMIF(${I},"<0")`, -t.losses); put('net', 'Net gain or loss, savings base', `G${at.gains}+G${at.losses}`, t.net);
  const f = scale(`G${at.net}`, year); if (f) put('tax', 'Tax on this alone, savings scale', f, t.tax); else out.push(['Tax: the scale for years before 2016 is not worked out']);
  out.push([], [{ v: 'If the one-year rule in article 33.5(e) applies', s: 'head' }], ['A loss is held until the coins bought back within the year after are sold. Later costs change too, so these come from the record worked out again.']);
  out.push(['Losses held', '', '', '', '', '', money(s.deferred)], ['Net gain or loss with it', '', '', '', '', '', money(s.net)]);
  const g2 = out.length; const f2 = scale(`G${g2}`, year); if (f2) put('tax2', 'Tax with it', f2, s.tax);
  if (s.open) out.push([`For ${s.open} loss${s.open === 1 ? '' : 'es'} the year after isn't over, so more can be held.`]);
  out.push([], [{ v: 'For the section on virtual currencies', s: 'head' }], head('Coin', 'Given for', 'Disposals', 'Transmission €', 'Acquisition €', 'Gain or loss €'),
    ...esReturn(g.sales, year).map((x) => [shares(x), GIVEN[x.for], num(x.count, 'int'), money(x.proceeds), money(x.cost), money(x.gain)]), []);
  if (left.length) { out.push([{ v: 'Not worked out, and not in the totals above', s: 'head' }], COLUMNS); for (const x of left) out.push(line(x)); }
  return sheet(out, [100, 14, 14, 24, 16, 16, 18, 18, 14]);
}
const penny = (v) => Math.round(v * 100) / 100 + 0;

/** The whole record and its sums as an Excel file, made in the page so that the answers never leave it. Money is in euro. */
export function toEsWorkbook(reports, answers, zip, files = [], rates = {}) {
  const g = { ...esGains(reports, answers, files, rates), wallets: reports.length, exchanges: files.length }, years = [...new Set(g.sales.map((s) => s.year))].sort().reverse();
  const events = inEur(reports, rates, esDay).flatMap((r) => r.events.map((e) => ({ ...e, r }))).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.n - b.n));
  const said = (dir, coin, q, i, a) => [KINDS[dir], shares(g.coins[coin]), q.who ?? '', num(i.times, 'int'), day(i.first), day(i.last), i.hash ? link(i.hash) : '', num(i.units), i.answered ? ANSWERS[a.is] : 'Not answered', i.answered && TYPED.includes(a.is) ? num(a.usd, 'money') : '', i.answered && a.is === 'paid' ? day(a.on) : '', money(i.usd)];
  return book({
    Summary: sheet([
      [{ v: 'Spain swap records', s: 'title' }], ...reports.map((r) => ['Address', r.address ?? 'Example']), ...files.map((f) => ['Exchange file', `${f.name}, ${f.file}`]), ['Read at (UTC)', when(reports[0].at)], ['Network fees paid, in XRP', num(reports.reduce((t, r) => t + r.fees, 0))], [],
      head('Tax year', 'Transmission €', 'Acquisition €', 'Gains €', 'Losses €', 'Net gain or loss €', 'Tax on it alone €', 'Net with the one-year rule €', 'Tax with it €', 'Not worked out'),
      ...years.map((y) => { const t = esTax(g.sales, y), s = esTax(g.strict.sales, y); return [y, num(t.proceeds, 'money'), num(t.cost, 'money'), num(t.gains, 'money'), num(t.losses, 'money'), num(t.net, 'money'), money(t.tax), num(s.net, 'money'), money(s.tax), num(t.missing, 'int')]; }), [],
      head('Coin', 'State', 'Held, everywhere', 'Cost of it €', 'Issuer'), ...g.coins.map((c) => [shares(c), STATES[c.status], num(c.left), money(c.leftCost), c.issuer ?? '']), [],
      head('Notes'), ...[...new Set(reports.flatMap((r) => r.notes)), ...NOTES, ...(files.length ? [FILE_NOTE] : [])].map((x) => [x]),
    ], [30, 16, 16, 16, 16, 20, 18, 26, 16, 16]),
    ...Object.fromEntries(years.map((y) => [`Renta ${y}`, statement(g, y)])),
    Disposals: sheet([head('Date', 'Tax year', 'What was disposed of', 'Issuer', 'State', 'Amount', 'Acquired', 'Given for', 'Transmission €', 'Acquisition €', 'Gain or loss counted €', 'With the one-year rule €', 'Loss held, one-year rule €', 'Wallet or exchange', 'Transaction'),
      ...g.sales.map((s, i) => [day(s.day), s.year, `${shares(s)}${s.gift ? ', given away' : s.fee ? ', withdrawal fee' : ''}`, s.issuer ?? '', STATES[g.coins[s.coin].status], num(s.units), acquired(s.acquired), GIVEN[s.for], money(s.proceeds), money(s.cost), money(s.gain), money(g.strict.sales[i]?.gain ?? null), g.strict.sales[i]?.deferred ? num(g.strict.sales[i].deferred, 'money') : '', s.place ?? s.wallet ?? '', s.place ? s.hash : link(s.hash)])], [12, 10, 32, 38, 22, 20, 12, 22, 14, 14, 18, 20, 20, 38, 100], true),
    Movements: sheet([head('Date', 'Tax year', 'What happened', 'Coin', 'Issuer', 'Amount', 'Value €', 'From or to', 'Transaction', 'Wallet'),
      ...events.flatMap((e) => e.moves.map(([c, units, eur]) => { const d = esDay(e.at), coin = e.r.coins[c]; return [day(d), d.slice(0, 4), KINDS[e.kind], shares(coin), coin.issuer ?? '', num(units), money(eur), e.who ?? '', link(e.hash), e.r.address ?? '']; }))], [12, 10, 22, 28, 38, 20, 14, 38, 100, 38], true),
    Income: sheet([head('Date', 'Tax year', 'Amount', 'Coin', 'Value €', 'From', 'Transaction'), ...g.income.map((i) => [day(i.day), i.year, num(i.units), shares(g.coins[i.coin]), money(i.usd), i.who ?? '', link(i.hash)])], [12, 10, 20, 28, 14, 38, 100], true),
    ...(files.length ? { 'Exchange files': sheet([head('File', 'Date', 'What', 'XRP', '€', 'Fee kept, XRP', 'Fee €', 'Went to or came from', 'Reference'),
      ...g.files.flatMap((f) => f.rows.map((x) => [`${f.name}, ${f.file}`, day(esDay(x.at)), MOVES[x.kind], num(x.units), money(x.usd), x.fee ? num(x.fee) : '', x.fee ? money(x.feeUsd) : '', x.wallet ?? '', x.id]))], [34, 12, 14, 20, 14, 14, 12, 38, 60], true) } : {}),
    Answers: sheet([head('What happened', 'Coin', 'From or to', 'Times', 'First', 'Last', 'Transaction', 'Amount', 'Answer', 'Amount typed €', 'Bought on', 'Value that day €'),
      ...g.questions.flatMap((q) => (answers[q.key]?.is === 'each' ? q.items.map((i) => said(q.dir, q.coin, q, { ...i, times: 1, first: i.day, last: i.day }, answers[i.key])) : [said(q.dir, q.coin, q, q, answers[q.key])]))], [16, 28, 38, 10, 12, 12, 100, 20, 30, 16, 12, 18], true),
  }, zip);
}
const FILE_NOTE = 'XRP bought on an exchange joins the same first-in first-out order as the XRP in your wallets, and its sales there are disposals like any other. A withdrawal is matched to an arrival in your wallet by amount and time. XRP the exchange keeps as a withdrawal fee counts as disposed of for its service.';
export const NOTES = [
  'Selling a crypto-asset, swapping it for another or spending it gives a gain or loss in the savings base (AEAT, Manual práctico de Renta 2025, "Compra y venta de monedas virtuales"; Ley 35/2006 del IRPF, arts. 33, 37.1.h and 46.b). A swap is valued at the higher of what was given and what was received.',
  'The coins of one kind acquired first count as disposed of first, wherever you hold them, even on different exchanges (the same manual). Moving coins between your own wallets changes nothing.',
  'A gift is disposed of at its market value. A gain on it is counted, a loss is not (art. 33.5.c).',
  'Article 33.5.e holds a loss when the same asset is bought again within the year after, until those are sold. The manual does not apply it to crypto-assets and no published ruling settles it, so each year is also worked out with it.',
  'The tax is the savings scale (arts. 66 and 76, state and regional halves together) as if these gains were the only savings income. A net loss can be set against gains in the next four years, and up to 25% of interest and dividends of the same year (art. 49). Not for the Basque Country or Navarre, which have their own income tax.',
  'Values are in euro: US dollar values at the ECB\'s reference rate for the day, or the last one before it. Source: ECB statistics. A swap is worth its official RLUSD or USDC at US$1 each, or what its XRP was worth at Kraken\'s XRP/USD close for the day.',
  'Joining or leaving a pool is treated as a swap for the pool\'s shares. The tax agency hasn\'t said how pools are taxed, so ask a tax adviser.',
  'Dates are Madrid dates. Network fees are left out. Income such as staking rewards is listed apart.',
  'A record to check, not tax advice.',
];

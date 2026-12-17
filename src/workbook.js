import { zipSync } from 'fflate';
import { disposals } from '../public/tax-form.js';
import { book as pack, head, num, returnRows, serial, sheet, when } from '../public/sheets.js';

const book = (sheets) => Buffer.from(pack(sheets, zipSync));

function summaryRows(r) {
  const { summary: s, flags: f } = r;
  const side = (name, t) => [
    head(name, 'Payments', 'Amount', 'US dollars'),
    ...Object.entries(t.byAsset).map(([a, v]) => [a, num(v.count, 'int'), num(v.amount), num(v.usd)]),
    [{ v: 'Total', s: 'total' }, num(t.count, 'total'), { v: '', s: 'total' }, num(t.usd, 'totalAmount')], [],
  ];
  return [
    [{ v: 'x402 payments', s: 'title' }], ['Address', r.address], ['Period (UTC)', `${when(r.from)} to ${when(r.to)}`], [],
    ...side('Sales', s.sales), ...side('Purchases', s.purchases),
    [{ v: 'Who is paying', s: 'head' }, { v: '', s: 'head' }],
    ['Distinct buyers', num(f.distinctBuyers, 'int')],
    ...(f.topBuyer ? [['Most frequent buyer', f.topBuyer.address], ['Most frequent buyer, share of payments', num(f.topBuyer.shareOfPayments, 'percent')]] : []),
    ...(f.topBuyerByValue ? [['Largest buyer by value', f.topBuyerByValue.address], ['Largest buyer by value, share of value', num(f.topBuyerByValue.shareOfValue, 'percent')]] : []),
    ['Claw Credit, share of payments (estimate)', num(f.clawCredit.shareOfPayments, 'percent')],
    ['Payments whose buyer was not checked for Claw Credit', num(f.clawCredit.uncheckedPayments, 'int')], [],
    [{ v: 'Notes', s: 'head' }],
    ...[...r.notes, 'XRP is valued at the daily Kraken XRP/USD close. RLUSD and USDC are valued at one dollar.', 'Journal entries are drafts for review. Receipts are shown as service revenue; change the account if they are deposits or amounts held for others.', 'Gains and losses on XRP spent are not calculated, because they need your cost basis.'].map((n) => [n]),
  ];
}

export function toWorkbook(r) {
  const sheets = {
    Summary: sheet(summaryRows(r), [52, 40, 18, 16]),
    Payments: sheet([head('Date (UTC)', 'Type', 'Other party', 'Asset', 'Amount', 'US dollars', 'Settled as', 'Invoice ref', 'Transaction'),
      ...r.payments.map((p) => [serial(p.date, 'dateTime'), p.kind === 'sale' ? 'Sale' : 'Purchase', p.party, p.asset, num(p.amount), num(p.usd), p.method === 'batch' ? 'Batch check' : 'Payment', p.invoiceRef, `https://livenet.xrpl.org/transactions/${p.hash}`])],
    [20, 10, 38, 12, 14, 14, 12, 38, 100], true),
    Buyers: sheet([head('Buyer', 'Payments', 'US dollars', 'First payment (UTC)', 'Last payment (UTC)', 'Claw Credit (estimate)'),
      ...r.buyers.map((b) => [b.address, num(b.payments, 'int'), num(b.usd), serial(b.first, 'dateTime'), serial(b.last, 'dateTime'), b.clawCredit === null ? 'Not checked' : b.clawCredit ? 'Yes' : 'No'])],
    [38, 12, 14, 20, 20, 22], true),
    Journal: sheet([head('Date', 'Reference', 'Account', 'Debit', 'Credit', 'Description'),
      ...r.journal.map((l) => [serial(`${l.date}T00:00:00Z`, 'date'), l.ref, l.account, num(l.debit, 'money'), num(l.credit, 'money'), l.note])],
    [12, 22, 34, 14, 14, 62], true),
  };
  return book(sheets);
}

/** Every pool join and exit in sterling. The Disposals sheet has a blank column for what the coins cost, which the ledger can't show. */
export function toTaxWorkbook(r) {
  const link = (hash) => `https://livenet.xrpl.org/transactions/${hash}`, day = (x) => serial(`${x.day}T00:00:00Z`, 'date');
  const coins = (kind) => r.rows.filter((x) => x.kind === kind).flatMap((x) => x.coins.map((c) => ({ ...x, ...c, pool: x.name, value: c.gbp })));
  const start = (x) => [day(x), x.year, x.pool, x.name, x.issuer ?? '', num(Math.abs(x.units)), num(x.value, 'money')];
  const list = disposals(r.rows), money = (v) => (v === null ? { v: '', s: 'money' } : num(v, 'money')); // a blank is there to be filled in
  return book({
    Summary: sheet([
      [{ v: 'UK pool records', s: 'title' }], ['Address', r.address], ['Read at (UTC)', when(r.at)], [],
      head('Tax year', 'Times joined', 'Coins put in £', 'Times left', 'Coins taken out £', 'Cost of shares £', 'Gain or loss £', 'Not worked out'),
      ...r.years.map((y) => [y.year, num(y.joins, 'int'), num(y.given, 'money'), num(y.exits, 'int'), num(y.proceeds, 'money'), num(y.cost, 'money'), num(y.gain, 'money'), num(y.leftOut, 'int')]), [],
      head('Pool', 'Gain worked out', 'In it now', 'Pool account'),
      ...r.pools.map((p) => [p.name, p.status === 'ok' ? 'Yes' : 'No', p.left ? 'No' : 'Yes', p.amm]), [],
      head('Notes'), ...[...r.notes, ...TAX_NOTES].map((n) => [n]),
    ], [24, 16, 18, 14, 18, 18, 16, 16]),
    'Tax return': sheet(returnRows(list), [8, 40, 16, 16, 16, 16, 16]),
    Disposals: sheet([head('Date (UK)', 'Tax year', 'What was sold', 'Issuer', 'Pool', 'Amount', 'Value £', 'What it cost £', 'Gain or loss £'),
      ...list.map((d, i) => [day(d), d.year, d.kind === 'shares' ? `${d.name} pool shares` : d.name, d.issuer ?? '', d.pools.join(', '), num(d.amount), money(d.proceeds), money(d.cost),
        { f: `IF(OR(G${i + 2}="",H${i + 2}=""),"",ROUND(G${i + 2}-H${i + 2},2))`, v: d.gain, s: 'money' }])], [12, 10, 28, 38, 28, 18, 14, 16, 16], true),
    Joins: sheet([head('Date (UK)', 'Tax year', 'Pool', 'Coin', 'Issuer', 'Amount', 'Value £', 'Coins entitled to', 'Transaction'),
      ...coins('join').map((x) => [...start(x), num(x.entitled), link(x.hash)])], [12, 10, 22, 12, 38, 18, 14, 18, 100], true),
    Exits: sheet([head('Date (UK)', 'Tax year', 'Pool', 'Pool shares', 'Coins taken out £', 'Cost of shares £', 'Gain or loss £', 'Same day', 'Next 30 days', 'Average', 'Transaction'),
      ...r.rows.filter((x) => x.kind === 'leave').map((x) => [day(x), x.year, x.name, num(-x.shares), num(x.gbp, 'money'), num(x.cost, 'money'), num(x.gain, 'money'), num(x.matched?.sameDay), num(x.matched?.within30), num(x.matched?.average), link(x.hash)])], [12, 10, 22, 20, 18, 18, 16, 18, 18, 18, 100], true),
    'Coins received': sheet([head('Date (UK)', 'Tax year', 'Pool', 'Coin', 'Issuer', 'Amount', 'Value £', 'Transaction'),
      ...coins('leave').map((x) => [...start(x), link(x.hash)])], [12, 10, 22, 12, 38, 18, 14, 100], true),
  });
}
const TAX_NOTES = [
  'Joining a pool is treated as selling the coins that go in, and leaving as selling the pool shares, as in HMRC\'s examples CRYPTO61674 and CRYPTO61680. Whether that applies depends on the facts.',
  'Pool shares are matched to the same day first, then the next 30 days, then the average cost.',
  'A gain on joining needs what the coins cost. Enter it in the Disposals sheet, and the gain and the tax return figures fill in.',
  'Coins received on leaving are new purchases at the value shown.',
  'XRP is valued at the Kraken XRP/GBP daily close and the other coin at the pool\'s own rate a few seconds after the transaction. In a pool of two ordinary tokens, one is valued through its own XRP pool.',
  'In the summary, coins taken out, cost and gain leave out anything not worked out.',
  'Covers this wallet only. Network fees are not included.',
  'A record to check, not tax advice.',
];

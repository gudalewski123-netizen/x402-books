import test from 'node:test';
import assert from 'node:assert/strict';
import { fy, inDay, inGains, inReturn, inTax, lawOf, perRupee } from '../public/in-gains.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day or time, kind, moves, who, hash], each move: [coin, how many, US dollars], oldest first.
const report = (address, coins, events, at = '2026-12-17T12:00:00Z') => ({ address, at, fees: 0, notes: [], complete: true, coins: coins.map(coin),
  events: events.map(([when, kind, moves, who = null, hash = `H${++n}`]) => ({ at: when.length > 10 ? when : `${when}T06:00:00Z`, n: ++n, kind, who, hash, moves })) });
// A hundred rupees for each US dollar, every day from 2021 on, so that the figures below are easy to follow.
const HUNDRED = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 0.01]));
const X = ['XRP', 'CAT'], cat = (s) => s.filter((x) => x.name === 'CAT').reverse().map((x) => [x.day, x.year, x.units, x.proceeds, x.cost, x.gain, x.income]);
const buy = (day, units, usd) => [day, 'swap', [[0, -1, usd], [1, units, usd]]], sell = (day, units, usd) => [day, 'swap', [[1, -units, usd], [0, 1, usd]]];
const line = (day, gain, more = {}) => ({ day, year: fy(day), gain, income: Math.max(gain, 0), proceeds: Math.max(gain, 0), cost: Math.max(-gain, 0), taxed: true, ...more });

test('rupees for a dollar come from the ECB\'s two rates for the same day: dollars for a euro over rupees for a euro', () => {
  const r = perRupee({ '2026-12-16': 1.2, '2026-12-17': 1.25 }, { '2026-12-16': 96, '2026-12-18': 100 }); assert.deepEqual(Object.keys(r), ['2026-12-16']);
  assert.ok(Math.abs(10 / r['2026-12-16'] - 800) < 1e-9); // ten dollars are 800 rupees
});
test('the coins acquired first go first, across all the person\'s wallets, in rupees, with each transfer\'s gain as its income', () => {
  const r = inGains([report(A, X, [buy('2025-05-02', 100, 50), sell('2025-07-01', 100, 300)]), report(B, X, [buy('2025-06-01', 100, 150)])], {}, [], HUNDRED);
  assert.deepEqual(cat(r.sales), [['2025-07-01', '2025-26', 100, 30000, 5000, 25000, 25000]]); assert.equal(r.sales.find((s) => s.name === 'CAT').for, 'crypto');
});
test('days are Indian days, five and a half hours ahead of UTC, and the year runs from April to March', () => {
  assert.equal(inDay('2026-03-31T19:00:00Z'), '2026-04-01'); assert.equal(inDay('2026-03-31T18:00:00Z'), '2026-03-31');
  assert.deepEqual(['2026-03-31', '2026-04-01', '2022-01-15', '2099-12-31'].map(fy), ['2025-26', '2026-27', '2021-22', '2099-00']);
});
test('a loss counts as nil: it isn\'t set off against another transfer\'s gain or carried forward, and the tax is 30% plus 4% cess', () => {
  const t = inTax([line('2026-05-01', 7000), line('2026-06-01', -1000), line('2027-02-01', 0.5)], '2026-27');
  assert.deepEqual([t.count, t.income, t.losses, t.tax, t.cess, t.total], [3, 7000.5, 1000, 2100.15, 84.01, 2184.16]);
});
test('the 30% applies to transfers from April 2022: section 115BBH of the 1961 Act, then section 194 of the 2025 Act from April 2026', () => {
  assert.deepEqual(['2021-22', '2022-23', '2025-26', '2026-27', '2030-31'].map(lawOf), [null, '115BBH', '115BBH', '194', '194']);
  assert.equal(inTax([line('2021-07-01', 500)], '2021-22').tax, null); assert.equal(inTax([line('2022-07-01', 500)], '2022-23').tax, 150);
});
test('a gift made by a person isn\'t a transfer that is taxed (1961 Act s. 47(iii), 2025 Act s. 70(1)(b)), but the coins are gone', () => {
  const ev = (d, units, usd) => [d, 'out', [[1, -units, usd]], 'rFriend'];
  const r = inGains([report(A, X, [buy('2025-05-02', 200, 400), ev('2025-06-01', 100, 600), sell('2025-07-01', 100, 300)])], { 'out|rFriend|CAT.rIssuer': { is: 'gift' } }, [], HUNDRED);
  assert.deepEqual(r.sales.filter((s) => s.name === 'CAT').reverse().map((s) => [s.for, s.gain, s.income, s.taxed]), [['gift', 40000, 0, false], ['crypto', 10000, 10000, true]]);
  const t = inTax(r.sales, '2025-26'); assert.deepEqual([t.count, t.income, t.gifts], [2, 10000, 1]);
});
test('one transfer that takes coins bought on two days is one line, with the first of those days as its date of acquisition', () => {
  const r = inGains([report(A, X, [buy('2025-05-01', 100, 100), buy('2025-06-01', 100, 300), sell('2025-07-01', 150, 300), sell('2025-08-01', 50, 50)])], {}, [], HUNDRED);
  assert.deepEqual(cat(r.sales), [['2025-07-01', '2025-26', 150, 30000, 25000, 5000, 5000], ['2025-08-01', '2025-26', 50, 5000, 15000, -10000, 0]]);
  assert.deepEqual(r.sales.filter((s) => s.name === 'CAT').reverse().map((s) => [s.acquired, s.first]), [['VARIOUS', '2025-05-01'], ['2025-06-01', '2025-06-01']]);
});
test('what the coins were given for: another crypto-asset on the ledger, money on an exchange, or something else answered', () => {
  const file = { name: 'Kraken', file: 'ledgers.csv', rows: [{ id: 'K1', at: '2025-05-05T10:00:00Z', loose: false, kind: 'buy', units: 300, usd: 15000, fee: 0, feeUsd: 0 }, { id: 'K2', at: '2025-08-01T10:00:00Z', loose: false, kind: 'sell', units: 100, usd: 10000, fee: 0, feeUsd: 0 }] };
  const r = inGains([report(A, X, [buy('2025-05-02', 100, 50), ['2025-06-01', 'out', [[1, -50, 60]], 'rShop']])], { 'out|rShop|CAT.rIssuer': { is: 'got', usd: 4000 } }, [file], HUNDRED);
  assert.deepEqual(r.sales.map((s) => [s.name, s.for]).sort(), [['CAT', 'other'], ['XRP', 'crypto'], ['XRP', 'money']]);
});
test('Schedule VDA: one row for each transfer that is taxed, oldest first, a loss entered as nil, and the total of the positive incomes', () => {
  const s = [line('2026-06-01', -1000, { first: '2026-05-01' }), line('2026-05-01', 7000, { first: '2026-04-02' }), line('2026-05-03', 9, { first: '2026-04-03', taxed: false, income: 0 }),
    line('2025-05-01', 3, { first: '2025-04-03' }), { ...line('2026-05-02', 0), gain: null, income: null }];
  const v = inReturn(s, '2026-27'); assert.deepEqual(v.rows.map((x) => [x.no, x.first, x.day, x.cost, x.proceeds, x.income]), [[1, '2026-04-02', '2026-05-01', 0, 7000, 7000], [2, '2026-05-01', '2026-06-01', 1000, 0, 0]]);
  assert.equal(v.total, 7000);
});
test('coins from or to one account worth under ₹100 in all aren\'t asked about, as under €1 isn\'t on the euro pages', () => {
  const r = inGains([report(A, X, [['2025-05-01', 'in', [[1, 10, 0.5]], 'rDust'], ['2025-05-02', 'in', [[1, 10, 2]], 'rSender'], sell('2025-06-01', 20, 10)])], {}, [], HUNDRED);
  assert.deepEqual(r.questions.map((q) => q.who), ['rSender']); assert.equal(r.small.in, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { deDay, deGains, deIncome, deReturn, deTax, limitOf, yearAfter } from '../public/de-gains.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day or time, kind, moves, who], each move: [coin, how many, US dollars], oldest first.
const report = (address, events) => ({ address, at: '2026-12-17T12:00:00Z', fees: 0, notes: [], complete: true, coins: ['XRP', 'CAT'].map(coin),
  events: events.map(([when, kind, moves, who = null]) => ({ at: when.length > 10 ? when : `${when}T10:00:00Z`, n: ++n, kind, who, hash: `H${n}`, moves })) });
// Two US dollars for a euro every day from 2021 on, so that each figure in euro is half the dollars.
const TWO = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 2]));
const buy = (day, units, usd) => [day, 'swap', [[0, -1, usd], [1, units, usd]]], sell = (day, units, usd) => [day, 'swap', [[1, -units, usd], [0, 1, usd]]];
const cat = (r) => r.sales.filter((s) => s.name === 'CAT').reverse();
const piece = (p) => p && [p.units, p.proceeds, p.cost, p.gain, p.from, p.to];
const sale = (day, gain, more = {}) => ({ day, year: day.slice(0, 4), name: 'CAT', gain, taxed: true, taxable: { units: 1, proceeds: Math.max(gain, 0), cost: Math.max(-gain, 0), gain, from: '2025-01-01', to: '2025-01-01' }, free: null, ...more });

test('days are German days, and a coin is held for more than a year from the day after the same date a year on', () => {
  assert.equal(deDay('2025-12-31T23:30:00Z'), '2026-01-01'); assert.equal(deDay('2025-06-30T21:59:00Z'), '2025-06-30');
  assert.deepEqual(['2025-03-10', '2024-02-29', '2025-12-31'].map(yearAfter), ['2026-03-10', '2025-02-28', '2026-12-31']);
});
test('a sale within a year of buying is taxed, in euro; one on the day after the same date a year on isn\'t', () => {
  const r = deGains([report(A, [buy('2025-03-10', 100, 200), sell('2026-03-10', 50, 300), sell('2026-03-11', 50, 500)])], {}, [], TWO);
  assert.deepEqual(cat(r).map((s) => [s.year, s.gain, piece(s.taxable), piece(s.free)]),
    [['2026', 100, [50, 150, 50, 100, '2025-03-10', '2025-03-10'], null], ['2026', 200, null, [50, 250, 50, 200, '2025-03-10', '2025-03-10']]]);
});
test('a sale that takes coins held over a year and coins held under a year is split between them, by how many come from each', () => {
  const r = deGains([report(A, [buy('2024-01-05', 100, 100), buy('2025-02-01', 100, 300), buy('2025-03-01', 100, 500), sell('2025-06-01', 250, 1000)])], {}, [], TWO);
  const [s] = cat(r); assert.deepEqual([s.proceeds, s.cost, s.gain], [500, 325, 175]);
  assert.deepEqual([piece(s.free), piece(s.taxable)], [[100, 200, 50, 150, '2024-01-05', '2024-01-05'], [150, 300, 275, 25, '2025-02-01', '2025-03-01']]);
});
test('each wallet\'s coins go in the order that wallet got them, and coins sent between the person\'s wallets keep the day they were bought', () => {
  const r = deGains([report(A, [buy('2024-01-01', 100, 100), ['2025-05-01', 'out', [[1, -100, 0]], B]]), report(B, [buy('2025-04-01', 100, 400), ['2025-05-01', 'in', [[1, 100, 0]], A], sell('2025-06-01', 100, 1000)])], {}, [], TWO);
  assert.deepEqual(cat(r).map((s) => [s.cost, piece(s.free), piece(s.taxable)]), [[50, [100, 500, 50, 450, '2024-01-01', '2024-01-01'], null]]);
});
test('a gift made isn\'t a sale, since nothing comes back for it, and coins received as a gift keep the giver\'s day of buying', () => {
  const r = deGains([report(A, [buy('2025-01-01', 200, 200), ['2025-02-01', 'out', [[1, -100, 600]], 'rFriend'], ['2025-03-01', 'in', [[1, 50, 90]], 'rAunt'], sell('2025-04-01', 150, 900)])],
    { 'out|rFriend|CAT.rIssuer': { is: 'gift' }, 'in|rAunt|CAT.rIssuer': { is: 'paid', on: '2023-06-01', usd: 20 } }, [], TWO);
  assert.deepEqual(cat(r).map((s) => [s.for, s.taxed, piece(s.taxable), piece(s.free)]),
    [['gift', false, null, null], ['crypto', true, [100, 300, 50, 250, '2025-01-01', '2025-01-01'], [50, 150, 20, 130, '2023-06-01', '2023-06-01']]]);
});
test('a year\'s gains and losses are set against each other, and the total is tax free if it is under €1,000, or €600 up to 2023', () => {
  assert.deepEqual(limitOf('2023'), 600); assert.deepEqual(limitOf('2024'), 1000);
  const under = deTax([sale('2025-02-01', 1200), sale('2025-03-01', -200.01)], '2025'), over = deTax([sale('2025-02-01', 1200), sale('2025-03-01', -200)], '2025');
  assert.deepEqual([under.gains, under.losses, under.net, under.status, under.taxable], [1200, -200.01, 999.99, 'under', 0]);
  assert.deepEqual([over.net, over.status, over.taxable], [1000, 'over', 1000]);
  assert.deepEqual([deTax([sale('2023-02-01', 599.99)], '2023').status, deTax([sale('2023-02-01', 600)], '2023').taxable], ['under', 600]);
});
test('a year\'s loss is only for private sales: kept for the year before or the years after, and coins held over a year count for nothing', () => {
  const t = deTax([sale('2025-02-01', -300), sale('2025-03-01', 100), sale('2025-04-01', 0, { taxable: null, free: { units: 1, proceeds: 900, cost: 100, gain: 800 } }),
    sale('2025-05-01', 50, { taxed: false, taxable: null }), { ...sale('2025-06-01', 0), gain: null, taxable: null }], '2025');
  assert.deepEqual([t.count, t.missing, t.rows, t.net, t.status, t.taxable, t.loss, t.free.count, t.free.gain, t.gifts], [4, 1, 2, -200, 'loss', 0, 200, 1, 800, 1]);
});
test('the separate statement for Anlage SO: one row for each part of a sale that is taxed, oldest first, with what it was bought and sold for', () => {
  const r = deGains([report(A, [buy('2024-01-05', 100, 100), buy('2025-02-01', 100, 300), sell('2025-03-01', 150, 600), sell('2025-01-20', 0.5, 1)].sort((a, b) => (a[0] < b[0] ? -1 : 1)))], {}, [], TWO);
  const v = deReturn(r.sales, '2025');
  assert.deepEqual(v.rows.map((x) => [x.no, x.name, x.from, x.to, x.day, x.units, x.proceeds, x.cost, x.gain]), [[1, 'CAT', '2025-02-01', '2025-02-01', '2025-03-01', 50.5, 101, 75.75, 25.25]]);
  assert.equal(v.net, 25.25);
});
test('staking and airdrop income is other income, tax free if the year\'s total is under €256', () => {
  const r = deGains([report(A, [['2025-02-01', 'in', [[1, 10, 400]], 'rPool'], ['2025-03-01', 'in', [[1, 10, 111.98]], 'rPool']])],
    { 'in|rPool|CAT.rIssuer': { is: 'earned' } }, [], TWO);
  assert.deepEqual(r.income.map((i) => [i.year, i.usd]), [['2025', 55.99], ['2025', 200]]);
  assert.deepEqual(deIncome(r.income, '2025'), { count: 2, missing: 0, total: 255.99, limit: 256, free: true });
});

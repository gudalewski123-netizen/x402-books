import test from 'node:test';
import assert from 'node:assert/strict';
import { jpDay, jpGains, jpIncome, jpTax, perYen, yenDown, yenUp, FILE_ABOVE } from '../public/jp-gains.js';

let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day or time, kind, moves, who], each move: [coin, how many, US dollars], oldest first.
const report = (address, events) => ({ address, at: '2026-12-17T12:00:00Z', fees: 0, notes: [], complete: true, coins: ['XRP', 'CAT'].map(coin),
  events: events.map(([when, kind, moves, who = null]) => ({ at: when.length > 10 ? when : `${when}T03:00:00Z`, n: ++n, kind, who, hash: `H${n}`, moves })) });
// One US dollar for a yen every day from 2021 on, so that the dollars here are the yen of the tax agency's examples.
const ONE = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 1]));
const buy = (day, units, yen) => [day, 'swap', [[0, -1, yen], [1, units, yen]]], sell = (day, units, yen) => [day, 'swap', [[1, -units, yen], [0, 1, yen]]];
const cat = (r) => r.sales.filter((s) => s.name === 'CAT').reverse();
// The tax agency's example in its FAQ, question 2-4: the cost of what was sold is 3,106,000 yen by the total average method, 3,080,200 by the moving average.
const FAQ = [buy('2025-03-01', 4, 1845000), buy('2025-06-20', 2, 1650000), sell('2025-07-10', 2, 2400000), buy('2025-09-15', 0.5, 542800), sell('2025-11-30', 3, 2895000)];

test('days are Japanese days, and yen come from the ECB\'s dollar and yen rates', () => {
  assert.equal(jpDay('2025-12-31T15:30:00Z'), '2026-01-01'); assert.equal(jpDay('2025-06-30T14:59:00Z'), '2025-06-30');
  assert.deepEqual(perYen({ '2026-01-02': 1.2, '2026-01-05': 1.1 }, { '2026-01-02': 180 }), { '2026-01-02': 1.2 / 180 });
});
test('the total average method: the year\'s average cost of each coin, held at the start and bought in the year, is the cost of every sale', () => {
  const r = jpGains([report('rA', FAQ)], {}, [], ONE), t = jpTax(r, '2025'), c = t.coins.find((x) => x.name === 'CAT');
  assert.deepEqual(cat(r).map((s) => [s.proceeds, s.cost, s.gain]), [[2400000, 1242400, 1157600], [2895000, 1863600, 1031400]]);
  assert.deepEqual([c.open, c.bought, c.unit, c.sold, c.proceeds, c.cost, c.close, c.income],
    [{ units: 0, value: 0 }, { units: 6.5, value: 4037800 }, 621200, 5, 5295000, 3106000, { units: 1.5, value: 931800 }, 2189000]);
});
test('the moving average method: the average after each purchase, with what is left after each sale rounded up to a yen, as the tax agency\'s sheet does', () => {
  const r = jpGains([report('rA', FAQ)], {}, [], ONE, 'moving'), c = jpTax(r, '2025').coins.find((x) => x.name === 'CAT');
  assert.deepEqual(cat(r).map((s) => s.cost), [1165000, 1915200]);
  assert.deepEqual([c.unit, c.cost, c.close, c.income], [null, 3080200, { units: 1.5, value: 957600 }, 2214800]);
  const odd = jpGains([report('rA', [buy('2025-01-01', 3, 1000), sell('2025-02-01', 1, 500)])], {}, [], ONE, 'moving');
  assert.deepEqual(cat(odd).map((s) => s.cost), [333]); // 666.67 left is kept as 667, so 333 is what the coin sold cost
});
test('what is left at the end of a year is the next year\'s start, at that year\'s average', () => {
  const r = jpGains([report('rA', [...FAQ, buy('2026-02-01', 1.5, 1068200), sell('2026-03-01', 1, 900000)])], {}, [], ONE), c = jpTax(r, '2026').coins.find((x) => x.name === 'CAT');
  assert.deepEqual([c.open, c.bought, c.unit, c.cost, c.close, c.income], [{ units: 1.5, value: 931800 }, { units: 1.5, value: 1068200 }, 666666.67, 666666.67, { units: 2, value: 1333333.33 }, 233333]);
});
test('a gift made is taxed as if sold at what it was worth, and coins received as a gift cost what they were worth then', () => {
  const r = jpGains([report('rA', [buy('2025-01-01', 2, 200), ['2025-02-01', 'out', [[1, -1, 600]], 'rFriend'], ['2025-03-01', 'in', [[1, 1, 300]], 'rAunt'], sell('2025-04-01', 2, 900)])],
    { 'out|rFriend|CAT.rIssuer': { is: 'gift' }, 'in|rAunt|CAT.rIssuer': { is: 'day' } }, [], ONE);
  assert.deepEqual(cat(r).map((s) => [s.for, s.taxed, s.proceeds, s.cost]), [['gift', true, 600, 166.67], ['crypto', true, 900, 333.33]]);
});
test('a coin\'s income is its sales rounded down to a yen less their cost rounded up, and a year\'s total sets coins against each other', () => {
  const r = jpGains([report('rA', [buy('2025-01-01', 3, 1000), sell('2025-02-01', 1, 500.6), ['2025-03-01', 'swap', [[1, -1, 100], [0, 1, 100]]]])], {}, [], ONE), t = jpTax(r, '2025');
  const c = t.coins.find((x) => x.name === 'CAT'); assert.deepEqual([c.proceeds, c.cost, c.income], [600.6, 666.67, -67]);
  assert.equal(t.income, t.coins.reduce((s, x) => s + x.income, 0)); assert.equal(t.missing, 1); // the XRP spent wasn't bought here
});
test('miscellaneous income from staking and the like is added at what it was worth, and whether a salaried person has to file turns on 200,000 yen', () => {
  assert.equal(FILE_ABOVE, 200000);
  const inc = jpIncome([{ year: '2025', usd: 120000.7 }, { year: '2025', usd: 80000 }, { year: '2025', usd: null }, { year: '2024', usd: 5 }], '2025');
  assert.deepEqual(inc, { count: 2, missing: 1, total: 200000 });
});

test('a yen is rounded up or down as Excel does on the tax agency\'s sheet, even for a fraction of a sen, but not for the last digit a computer can\'t keep', () => {
  assert.deepEqual([yenUp(0.0018), yenDown(418.26), yenUp(3106000.0000000005), yenDown(2189000 - 1e-9), yenUp(0)], [1, 418, 3106000, 2189000, 0]);
});
test('by the moving average method a sale never costs less than nothing: what is left is rounded up to a yen, but not above what was held', () => {
  const r = jpGains([report('rA', [buy('2025-01-01', 1000000, 369.17), sell('2025-02-01', 1, 200)])], {}, [], ONE, 'moving'), c = jpTax(r, '2025').coins.find((x) => x.name === 'CAT');
  assert.deepEqual([cat(r)[0].cost, c.cost, c.close.value, c.income], [0, 0, 369.17, 200]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { caDay, caGains, rateOn, schedule3 } from '../public/ca-gains.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day or time, kind, moves, who, hash], each move: [coin, how many, US dollars], oldest first.
const report = (address, coins, events, at = '2026-12-17T12:00:00Z') => ({ address, at, fees: 0, notes: [], complete: true, coins: coins.map(coin),
  events: events.map(([when, kind, moves, who = null, hash = `H${++n}`]) => ({ at: when.length > 10 ? when : `${when}T17:00:00Z`, n: ++n, kind, who, hash, moves })) });
// Two Canadian dollars for each US dollar, every day from 2024 on, so that the figures below are easy to follow.
const TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2]));
const X = ['XRP', 'CAT'], cat = (r) => r.sales.filter((s) => s.name === 'CAT').reverse().map((s) => [s.day, s.units, s.proceeds, s.acb, s.gain, s.denied]);
const state = (r, name) => r.coins.find((c) => c.name === name).status;
const buy = (day, units, usd) => [day, 'swap', [[0, -1, usd], [1, units, usd]]], sell = (day, units, usd) => [day, 'swap', [[1, -units, usd], [0, 1, usd]]];

test('cost is averaged over every wallet, because identical coins are one pool wherever they are held', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), sell('2025-03-01', 100, 125)]), report(B, X, [buy('2025-02-01', 100, 150)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 250, 200, 50, 0]]); assert.deepEqual([r.coins[1].left, r.coins[1].leftCost], [100, 200]);
});
test('a sale doesn\'t change the average cost of what is left', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), buy('2025-01-15', 300, 250), sell('2025-03-01', 100, 50), sell('2025-08-01', 300, 400)])], {}, [], TWO);
  assert.deepEqual(cat(r).map((s) => s.slice(2, 5)), [[100, 150, -50], [800, 450, 350]]);
});
test('dollar values are turned into Canadian dollars at the Bank of Canada rate for the day, or the last business day before it', () => {
  const rates = { '2026-01-02': 1.5, '2026-01-05': 1.25 };
  assert.deepEqual(['2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05', '2026-01-01', '2026-01-12'].map((d) => rateOn(rates, d)), [1.5, 1.5, 1.5, 1.25, null, null]);
  const r = caGains([report(A, X, [buy('2026-01-03', 100, 100), sell('2026-01-05', 100, 100)])], {}, [], rates); assert.deepEqual(cat(r), [['2026-01-05', 100, 125, 150, -25, 0]]);
  assert.equal(state(caGains([report(A, X, [buy('2026-01-03', 100, 100), sell('2026-01-20', 100, 100)])], {}, [], rates), 'CAT'), 'price');
});
test('days are Toronto days, so a late evening there is not the next tax year', () => {
  assert.equal(caDay('2026-01-01T03:00:00Z'), '2025-12-31'); assert.equal(caDay('2026-07-01T03:59:00Z'), '2026-06-30');
  const r = caGains([report(A, X, [buy('2025-03-01', 100, 10), sell('2026-01-01T03:00:00Z', 100, 50)])], {}, [], TWO); assert.deepEqual(r.sales.filter((s) => s.name === 'CAT').map((s) => s.year), ['2025']);
});

// --- coins that came from or went somewhere else
test('coins moved to your own account and back keep the pool\'s cost, and are still yours in between', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), ['2025-02-01', 'out', [[1, -100, 999]], 'rMine'], ['2025-03-01', 'in', [[1, 100, 999]], 'rMine'], sell('2025-09-01', 100, 25)])],
    { 'out|rMine|CAT.rIssuer': { is: 'mine' }, 'in|rMine|CAT.rIssuer': { is: 'back' } }, [], TWO);
  assert.deepEqual(cat(r), [['2025-09-01', 100, 50, 100, -50, 0]]);
});
test('a gift counts as sold at what it was worth', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), ['2025-02-01', 'out', [[1, -40, 60]], 'rFriend']])], { 'out|rFriend|CAT.rIssuer': { is: 'gift' } }, [], TWO);
  assert.deepEqual(cat(r), [['2025-02-01', 40, 120, 40, 80, 0]]);
});
test('coins bought earlier go into the pool at what was paid', () => {
  const r = caGains([report(A, X, [['2025-06-01', 'in', [[1, 100, 500]], 'rShop'], sell('2025-09-01', 50, 100)])], { 'in|rShop|CAT.rIssuer': { is: 'paid', usd: 60, on: '2024-01-05' } }, [], TWO);
  assert.deepEqual(cat(r), [['2025-09-01', 50, 200, 30, 170, 0]]);
});
test('an arrival nobody has explained leaves the coin unfinished, and is asked about', () => {
  const r = caGains([report(A, X, [['2025-06-01', 'in', [[1, 100, 500]], 'rShop'], sell('2025-09-01', 50, 100)])], {}, [], TWO);
  assert.equal(state(r, 'CAT'), 'ask'); assert.equal(r.open, 1); assert.equal(cat(r)[0][4], null);
});

// --- the superficial loss rule: a loss isn't allowed when the same coin is bought in the 30 days before or after and still held 30 days after
test('a loss with the same coin bought back within 30 days and still held is not allowed, and goes onto the cost of what was bought', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 150), sell('2025-03-01', 100, 50), buy('2025-03-20', 100, 50), sell('2025-06-01', 100, 75)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 100, 300, -200, 200], ['2025-06-01', 100, 150, 300, -150, 0]]);
  const t = schedule3(r.sales.filter((s) => s.name === 'CAT'), '2025'); assert.deepEqual([t.gain, t.denied, t.reported, t.taxable], [-350, 200, -150, 0]);
});
test('bought back fewer than were sold, only that part of the loss is not allowed', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 150), sell('2025-03-01', 100, 50), buy('2025-03-20', 40, 20)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 100, 300, -200, 80]]); assert.deepEqual([r.coins[1].left, r.coins[1].leftCost], [40, 120]);
});
test('coins bought in the 30 days before a loss and still held count too', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 150), buy('2025-02-20', 100, 50), sell('2025-03-01', 100, 50)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 100, 200, -100, 100]]); assert.equal(r.coins[1].leftCost, 300);
});
test('a loss is allowed when what was bought back was sold again within the 30 days, or bought more than 30 days away', () => {
  const resold = caGains([report(A, X, [buy('2025-01-02', 100, 150), sell('2025-03-01', 100, 50), buy('2025-03-10', 100, 50), sell('2025-03-20', 100, 50)])], {}, [], TWO);
  assert.deepEqual(cat(resold).map((s) => s[5]), [0, 0]);
  const later = caGains([report(A, X, [buy('2025-01-02', 100, 150), sell('2025-03-01', 100, 50), buy('2025-04-01', 100, 50)])], {}, [], TWO); assert.deepEqual(cat(later)[0].slice(4), [-200, 0]);
});
test('a gain is never touched, and a loss whose 30 days aren\'t over yet is marked as still open', () => {
  const r = caGains([report(A, X, [buy('2026-12-01', 100, 150), sell('2026-12-05', 100, 50), buy('2026-12-10', 100, 50)])], {}, [], TWO);
  assert.equal(r.sales.find((s) => s.name === 'CAT').open, true);
  assert.deepEqual(cat(caGains([report(A, X, [buy('2025-01-02', 100, 50), sell('2025-03-01', 100, 150), buy('2025-03-02', 100, 50)])], {}, [], TWO))[0].slice(4), [200, 0]);
});
test('a year\'s totals: the loss not allowed is taken off, and half of a net gain is taxable', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 200, 100), sell('2025-03-01', 100, 150), sell('2025-05-01', 50, 10), buy('2025-05-10', 10, 5)])], {}, [], TWO);
  const t = schedule3(r.sales.filter((s) => s.name === 'CAT'), '2025'); assert.deepEqual([t.count, t.proceeds, t.acb, t.gain, t.denied, t.reported, t.taxable, t.missing], [2, 320, 150, 170, 6, 176, 88, 0]);
});

// --- exchange files, in Canadian dollars
const kraken = (...rows) => ({ name: 'Kraken', file: 'ledgers.csv', rows: rows.map((r, i) => ({ id: `K${i}`, loose: false, fee: 0, feeUsd: 0, ...r })) });
test('XRP bought on an exchange is in the same pool, its sales there are listed, and a withdrawal fee is a sale', () => {
  const f = kraken({ at: '2025-01-05T10:00:00Z', kind: 'buy', units: 300, usd: 600 }, { at: '2025-02-01T10:00:00Z', kind: 'sell', units: 100, usd: 300 }, { at: '2025-03-01T10:00:00Z', kind: 'out', units: 101, usd: null, fee: 1, feeUsd: 3 });
  const r = caGains([report(A, X, [['2025-03-01T10:05:00Z', 'in', [[0, 100, 150]], 'rKrakenHot'], ['2025-06-01', 'swap', [[0, -100, 200], [1, 1000, 200]]]])], {}, [f], TWO);
  const xrp = r.sales.filter((s) => s.name === 'XRP').reverse().map((s) => [s.day, s.units, s.proceeds, s.acb, s.gain, s.place ?? s.wallet]);
  assert.deepEqual(xrp, [['2025-02-01', 100, 300, 200, 100, 'Kraken'], ['2025-03-01', 1, 3, 2, 1, 'Kraken'], ['2025-06-01', 100, 400, 200, 200, A]]);
  assert.deepEqual([r.questions.length, r.files[0].traced, state(r, 'XRP')], [0, 1, 'ok']);
});

// --- edges
test('a purchase with no price, or selling more than was held, leaves the coin not worked out', () => {
  assert.equal(state(caGains([report(A, X, [[`2025-01-02`, 'swap', [[0, -1, null], [1, 100, null]]], sell('2025-03-01', 100, 50)])], {}, [], TWO), 'CAT'), 'price');
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), sell('2025-03-01', 150, 50)])], {}, [], TWO); assert.equal(state(r, 'CAT'), 'short'); assert.equal(r.coins[1].leftCost, null);
});
test('a pool sold down to nothing starts again from nothing, without a trace of rounding left', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 0.3, 0.3), sell('2025-02-01', 0.1, 1), sell('2025-02-02', 0.1, 1), sell('2025-02-03', 0.1, 1)])], {}, [], TWO); assert.deepEqual([r.coins[1].left, r.coins[1].leftCost], [0, 0]);
});
test('the 30 days include the 30th day before and after', () => {
  for (const back of ['2025-01-30', '2025-03-31']) {
    const r = caGains([report(A, X, [buy('2024-11-01', 100, 150), buy(back, 100, 50), sell('2025-03-01', 100, 50)].sort((a, b) => (a[0] < b[0] ? -1 : 1)))], {}, [], TWO);
    assert.ok(cat(r).find((s) => s[0] === '2025-03-01')[5] > 0, back);
  }
});
test('the loss not allowed joins the cost once the replacement coins are bought, not before', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 200, 200), sell('2025-03-01', 100, 50), sell('2025-03-06', 50, 50), buy('2025-03-11', 100, 50)])], {}, [], TWO);
  assert.deepEqual(cat(r).map((s) => s.slice(3)), [[200, -100, 100], [100, 0, 0]]); assert.equal(r.coins[1].leftCost, 300);
});
test('coins bought earlier count from the day they were bought, for the 30-day rule too', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 150), sell('2025-03-01', 100, 50), ['2025-05-01', 'in', [[1, 100, 500]], 'rShop']])], { 'in|rShop|CAT.rIssuer': { is: 'paid', usd: 100, on: '2025-03-10' } }, [], TWO);
  assert.deepEqual(cat(r)[0].slice(4), [-200, 200]);
});
test('a departure nobody has explained leaves the coin unfinished, and the year counts what is missing', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), ['2025-02-01', 'out', [[1, -40, 60]], 'rFriend'], sell('2025-03-01', 60, 50)])], {}, [], TWO);
  assert.equal(state(r, 'CAT'), 'ask'); assert.equal(schedule3(r.sales.filter((s) => s.name === 'CAT'), '2025').missing, 1);
});
test('a withdrawal the file\'s coins can\'t cover was bought before the file begins, so its arrival is asked about', () => {
  const f = kraken({ at: '2025-01-05T10:00:00Z', kind: 'buy', units: 100, usd: 200 }, { at: '2025-03-01T10:00:00Z', kind: 'out', units: 100, usd: null, fee: 1, feeUsd: 3 });
  const r = caGains([report(A, X, [['2025-03-01T10:05:00Z', 'in', [[0, 100, 150]], 'rKrakenHot'], ['2025-06-01', 'swap', [[0, -100, 200], [1, 1000, 200]]]])], {}, [f], TWO);
  assert.deepEqual([r.files[0].traced, r.files[0].early, r.questions.length], [0, 1, 1]);
});
test('coins bought earlier join the average cost on the day they were bought, not when they arrive', () => {
  const r = caGains([report(A, X, [buy('2025-01-02', 100, 50), sell('2025-04-01', 50, 100), ['2025-05-01', 'in', [[1, 100, 500]], 'rShop']])], { 'in|rShop|CAT.rIssuer': { is: 'paid', usd: 300, on: '2025-03-10' } }, [], TWO);
  assert.deepEqual(cat(r)[0].slice(2, 5), [200, 100, 100]); assert.deepEqual([r.coins[1].left, r.coins[1].leftCost], [150, 300]);
});

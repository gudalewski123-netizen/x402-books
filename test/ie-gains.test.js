import test from 'node:test';
import assert from 'node:assert/strict';
import { ieDay, ieGains, ieTax, rateFor } from '../public/ie-gains.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day or time, kind, moves, who, hash], each move: [coin, how many, US dollars], oldest first.
const report = (address, coins, events, at = '2026-12-17T12:00:00Z') => ({ address, at, fees: 0, notes: [], complete: true, coins: coins.map(coin),
  events: events.map(([when, kind, moves, who = null, hash = `H${++n}`]) => ({ at: when.length > 10 ? when : `${when}T12:00:00Z`, n: ++n, kind, who, hash, moves })) });
// Two US dollars for each euro, every day from 2024 on, so that the figures below are easy to follow.
const TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2]));
const X = ['XRP', 'CAT'], cat = (r) => r.sales.filter((s) => s.name === 'CAT').reverse().map((s) => [s.day, s.units, s.proceeds, s.cost, s.gain, s.acquired]);
const buy = (day, units, usd) => [day, 'swap', [[0, -1, usd], [1, units, usd]]], sell = (day, units, usd) => [day, 'swap', [[1, -units, usd], [0, 1, usd]]];

test('the coins bought first are sold first, whichever of the person\'s wallets they are in (s. 580)', () => {
  const r = ieGains([report(A, X, [buy('2025-01-02', 100, 50), sell('2025-03-01', 100, 300)]), report(B, X, [buy('2025-02-01', 100, 150)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 150, 25, 125, '2025-01-02']]);
  assert.deepEqual([r.coins[1].left, r.coins[1].held.map((l) => [l.units, l.cost, l.day])], [100, [[100, 75, '2025-02-01']]]);
});
test('a sale that uses coins from two purchases has both costs, and is dated "various"', () => {
  const r = ieGains([report(A, X, [buy('2025-01-02', 100, 50), buy('2025-01-15', 100, 250), sell('2025-03-01', 150, 300)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 150, 150, 87.5, 62.5, 'VARIOUS']]);
});
test('dollar values are turned into euro at the ECB rate for the day, or the last one before it', () => {
  const rates = { '2026-01-02': 1.25, '2026-01-05': 1.6 };
  const r = ieGains([report(A, X, [buy('2026-01-03', 100, 100), sell('2026-01-05', 100, 100)])], {}, [], rates); assert.deepEqual(cat(r), [['2026-01-05', 100, 62.5, 80, -17.5, '2026-01-03']]);
});
test('days are Dublin days, an hour ahead of UTC in summer', () => {
  assert.equal(ieDay('2025-12-31T23:30:00Z'), '2025-12-31'); assert.equal(ieDay('2026-06-30T23:30:00Z'), '2026-07-01');
});
test('buying the same coin back soon after a loss doesn\'t change the loss: the four-week rule is for shares and securities', () => {
  const r = ieGains([report(A, X, [buy('2025-01-02', 100, 200), sell('2025-03-01', 100, 100), buy('2025-03-05', 100, 100)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 50, 100, -50, '2025-01-02']]);
});
test('the rate is 33% for a sale up to 6 October 2026, and 31% from 7 October 2026', () => {
  assert.deepEqual(['2025-05-01', '2026-10-06', '2026-10-07', '2027-01-01'].map(rateFor), [0.33, 0.33, 0.31, 0.31]);
});

const line = (day, gain) => ({ year: day.slice(0, 4), day, proceeds: 1000, cost: 1000 - gain, gain });
test('the year: gains less losses less the €1,270 exemption, at 33% before 7 October 2026', () => {
  const t = ieTax([line('2025-03-01', 3000), line('2025-05-01', -500), line('2025-12-10', 1000), { ...line('2025-06-01', 0), gain: null }], '2025');
  assert.deepEqual([t.count, t.missing, t.gains, t.losses, t.net, t.exempt, t.taxable, t.tax], [3, 1, 4000, 500, 3500, 1270, 2230, { low: 735.9, high: 735.9 }]);
  assert.deepEqual([t.early.taxable, t.early.tax, t.late.tax], [1230, { low: 405.9, high: 405.9 }, { low: 330, high: 330 }]); // due 15 December, then 31 January
});
test('in 2026 gains are taxed at two rates, and which of them the losses and exemption come off is shown as a range', () => {
  const t = ieTax([line('2026-03-01', 2000), line('2026-11-01', 2000), line('2026-12-01', -730)], '2026');
  assert.deepEqual([t.net, t.taxable, t.tax], [3270, 2000, { low: 620, high: 660 }]); // 2,000 left at 31% or at 33%
  assert.deepEqual([t.early.taxable, t.early.tax], [2730, { low: 860.9, high: 886.3 }]);
});
test('a year with more losses than gains has nothing to pay, and says what is left to carry forward', () => {
  const t = ieTax([line('2025-03-01', 300), line('2025-05-01', -800)], '2025'); assert.deepEqual([t.net, t.exempt, t.taxable, t.tax, t.carried], [-500, 0, 0, { low: 0, high: 0 }, 500]);
});
test('coins answered as bought earlier count from the day they were bought, so they go before coins bought after it', () => {
  const r = ieGains([report(A, X, [buy('2025-03-01', 100, 400), ['2025-04-01', 'in', [[1, 100, 600]], 'rExchange'], sell('2025-05-01', 100, 1000)])], { 'in|rExchange|CAT.rIssuer': { is: 'paid', usd: 30, on: '2025-01-15' } }, [], TWO);
  assert.deepEqual(cat(r), [['2025-05-01', 100, 500, 30, 470, '2025-01-15']]); assert.deepEqual(r.coins[1].held.map((l) => [l.units, l.cost, l.day]), [[100, 200, '2025-03-01']]);
});
test('an exchange\'s purchases are lots like any other, and its sales are disposals', () => {
  const file = { name: 'Kraken', file: 'ledgers.csv', rows: [{ id: 'K1', at: '2025-01-05T10:00:00Z', loose: false, kind: 'buy', units: 300, usd: 150, fee: 0, feeUsd: 0 }, { id: 'K2', at: '2025-02-01T10:00:00Z', loose: false, kind: 'buy', units: 300, usd: 600, fee: 0, feeUsd: 0 }, { id: 'K3', at: '2025-03-01T10:00:00Z', loose: false, kind: 'sell', units: 400, usd: 1000, fee: 0, feeUsd: 0 }, { id: 'K4', at: '2025-03-15T10:00:00Z', loose: false, kind: 'out', units: 100, usd: 300, fee: 0, feeUsd: 0 }] };
  const r = ieGains([report(A, X, [['2025-03-15T10:05:00Z', 'in', [[0, 100, 600]], 'rKrakenHot'], buy('2025-04-01', 10, 20)])], {}, [file], TWO), s = r.sales.filter((x) => x.place === 'Kraken');
  assert.deepEqual(s.map((x) => [x.units, x.proceeds, x.cost, x.gain, x.acquired]), [[400, 1000, 350, 650, 'VARIOUS']]); assert.equal(r.open, 0); assert.equal(r.coins[0].status, 'ok');
  assert.deepEqual(r.coins[0].held.map((l) => [l.units, l.cost, l.day]), [[199, 398, '2025-02-01']]); // 100 still on Kraken and 99 in the wallet: 1 paid for the CAT
});
test('a disposal that can\'t be worked out yet has no acquired date either, since an answer can change which coins it used', () => {
  const r = ieGains([report(A, X, [['2025-01-02', 'in', [[1, 100, 50]], 'rSomeone'], sell('2025-03-01', 100, 300)])], {}, [], TWO);
  assert.deepEqual(cat(r), [['2025-03-01', 100, 150, null, null, null]]);
});

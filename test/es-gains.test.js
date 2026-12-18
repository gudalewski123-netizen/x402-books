import test from 'node:test';
import assert from 'node:assert/strict';
import { esDay, esGains, esReturn, esTax, savingsTax } from '../public/es-gains.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day or time, kind, moves, who, hash], each move: [coin, how many, US dollars], oldest first.
const report = (address, coins, events, at = '2026-12-17T12:00:00Z') => ({ address, at, fees: 0, notes: [], complete: true, coins: coins.map(coin),
  events: events.map(([when, kind, moves, who = null, hash = `H${++n}`]) => ({ at: when.length > 10 ? when : `${when}T12:00:00Z`, n: ++n, kind, who, hash, moves })) });
// Two US dollars for each euro, every day from 2024 on, so that the figures below are easy to follow.
const TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2]));
const X = ['XRP', 'CAT'], cat = (s) => s.filter((x) => x.name === 'CAT').reverse().map((x) => [x.day, x.units, x.proceeds, x.cost, x.gain]);
const buy = (day, units, usd) => [day, 'swap', [[0, -1, usd], [1, units, usd]]], sell = (day, units, usd) => [day, 'swap', [[1, -units, usd], [0, 1, usd]]];
const line = (day, gain) => ({ day, year: day.slice(0, 4), gain, proceeds: Math.max(gain, 0), cost: Math.max(-gain, 0) });

test('the coins acquired first go first, across all the person\'s wallets and exchanges (AEAT, Manual Renta 2025, monedas virtuales)', () => {
  const r = esGains([report(A, X, [buy('2025-01-02', 100, 50), sell('2025-03-01', 100, 300)]), report(B, X, [buy('2025-02-01', 100, 150)])], {}, [], TWO);
  assert.deepEqual(cat(r.sales), [['2025-03-01', 100, 150, 25, 125]]); assert.equal(r.sales.find((s) => s.name === 'CAT').for, 'crypto');
});
test('days are Madrid days, an hour ahead of UTC in winter, so a swap late on 31 December UTC falls in the next year', () => {
  assert.equal(esDay('2025-12-31T23:30:00Z'), '2026-01-01'); assert.equal(esDay('2025-07-01T22:30:00Z'), '2025-07-02');
});
test('the savings scale, state and regional halves together, for each year since 2016 (Ley 35/2006, arts. 66 and 76)', () => {
  assert.equal(savingsTax(60000, '2026'), 12680); // 19% to 6,000, 21% to 50,000, 23% after
  assert.deepEqual(['2020', '2022', '2024', '2025'].map((y) => savingsTax(350000, y)), [79380, 83880, 85880, 86880]);
  assert.equal(savingsTax(1000, '2015'), null); assert.equal(savingsTax(0, '2026'), 0);
});
test('the year: gains less losses, taxed on the savings scale, and a net loss is carried forward for four years (art. 49)', () => {
  const t = esTax([line('2026-03-01', 7000), line('2026-05-01', -1000)], '2026');
  assert.deepEqual([t.gains, t.losses, t.net, t.tax, t.carried], [7000, 1000, 6000, 1140, 0]);
  const l = esTax([line('2025-03-01', 300), line('2025-05-01', -800)], '2025'); assert.deepEqual([l.net, l.tax, l.carried, l.until], [-500, 0, 500, '2029']);
});
test('a loss on coins given away isn\'t counted (art. 33.5.c), but a gain is', () => {
  const ev = (d, units, usd) => [d, 'out', [[1, -units, usd]], 'rFriend'];
  const r = esGains([report(A, X, [buy('2025-01-02', 200, 400), ev('2025-03-01', 100, 100), ev('2025-04-01', 100, 600)])], { 'out|rFriend|CAT.rIssuer': { is: 'gift' } }, [], TWO);
  assert.deepEqual(r.sales.filter((s) => s.name === 'CAT').reverse().map((s) => [s.gain, s.notCounted, s.for]), [[0, 50, 'gift'], [200, 0, 'gift']]);
});
test('buying the same coin back within a year: the strict view holds the loss until those coins are sold (art. 33.5.e)', () => {
  const r = esGains([report(A, X, [buy('2025-01-02', 100, 200), sell('2025-03-01', 100, 100), buy('2025-06-01', 100, 100), sell('2026-02-01', 100, 300)])], {}, [], TWO);
  assert.deepEqual(cat(r.sales), [['2025-03-01', 100, 50, 100, -50], ['2026-02-01', 100, 150, 50, 100]]);
  assert.deepEqual(cat(r.strict.sales), [['2025-03-01', 100, 50, 100, 0], ['2026-02-01', 100, 150, 100, 50]]);
  assert.deepEqual(r.strict.sales.filter((s) => s.name === 'CAT').reverse().map((s) => [s.deferred, s.open]), [[50, false], [0, false]]);
  assert.deepEqual([esTax(r.sales, '2025').net, esTax(r.strict.sales, '2025').net, esTax(r.sales, '2026').net, esTax(r.strict.sales, '2026').net], [-50, 0, 100, 50]);
});
test('only the share bought back is held, a purchase before the sale doesn\'t count, and a year not yet over is marked open', () => {
  const r = esGains([report(A, X, [buy('2026-01-02', 100, 200), buy('2026-02-01', 100, 200), sell('2026-03-01', 100, 100), buy('2026-05-01', 40, 40)])], {}, [], TWO);
  const s = r.strict.sales.find((x) => x.name === 'CAT'); assert.deepEqual([s.gain, s.deferred, s.open], [-30, 20, true]);
});
test('what the coins were given for: another crypto-asset on the ledger, money on an exchange, or something else answered', () => {
  const file = { name: 'Kraken', file: 'ledgers.csv', rows: [{ id: 'K1', at: '2025-01-05T10:00:00Z', loose: false, kind: 'buy', units: 300, usd: 150, fee: 0, feeUsd: 0 }, { id: 'K2', at: '2025-03-01T10:00:00Z', loose: false, kind: 'sell', units: 100, usd: 100, fee: 0, feeUsd: 0 }] };
  const r = esGains([report(A, X, [buy('2025-01-02', 100, 50), ['2025-02-01', 'out', [[1, -50, 60]], 'rShop']])], { 'out|rShop|CAT.rIssuer': { is: 'got', usd: 40 } }, [file], TWO);
  assert.deepEqual(r.sales.map((s) => [s.name, s.for]).sort(), [['CAT', 'other'], ['XRP', 'crypto'], ['XRP', 'money']]);
});
test('for the return: one line for each coin and what it was given for, with the values of transmission and acquisition', () => {
  const s = [{ year: '2026', name: 'XRP', issuer: null, kind: 'coins', for: 'crypto', proceeds: 100, cost: 40, gain: 60 }, { year: '2026', name: 'XRP', issuer: null, kind: 'coins', for: 'crypto', proceeds: 50, cost: 70, gain: -20 },
    { year: '2026', name: 'XRP', issuer: null, kind: 'coins', for: 'money', proceeds: 10, cost: 5, gain: 5 }, { year: '2025', name: 'XRP', issuer: null, kind: 'coins', for: 'money', proceeds: 1, cost: 1, gain: 0 },
    { year: '2026', name: 'CAT', issuer: 'rI', kind: 'coins', for: 'crypto', proceeds: 9, cost: null, gain: null }];
  assert.deepEqual(esReturn(s, '2026').map((x) => [x.name, x.for, x.count, x.proceeds, x.cost, x.gain]), [['XRP', 'crypto', 2, 150, 110, 40], ['XRP', 'money', 1, 10, 5, 5]]);
});
test('a long run of losses, each bought back, is held all the way to the last sale, however many there are', () => {
  const ev = [buy('2025-01-01', 100, 400)], d = (i) => new Date(Date.UTC(2025, 1, 1 + 2 * i)).toISOString().slice(0, 10), e = (i) => new Date(Date.UTC(2025, 1, 2 + 2 * i)).toISOString().slice(0, 10);
  for (let i = 0; i < 30; i++) { ev.push(sell(d(i), 100, 300)); if (i < 29) ev.push(buy(e(i), 100, 300)); }
  const r = esGains([report(A, X, ev)], {}, [], TWO), s = r.strict.sales.filter((x) => x.name === 'CAT').reverse();
  assert.equal(esTax(r.sales, '2025').net, -50); assert.equal(esTax(r.strict.sales, '2025').net, -50);
  assert.deepEqual(s.slice(0, 29).map((x) => [x.gain, x.deferred]), Array(29).fill([0, 50])); assert.deepEqual([s[29].gain, s[29].deferred], [-50, 0]);
});

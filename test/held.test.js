import test from 'node:test';
import assert from 'node:assert/strict';
import { isLong, usGains } from '../public/us-gains.js';
import { caGains } from '../public/ca-gains.js';
import { holdings } from '../public/held.js';

const A = 'rWalletA'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day, kind, moves, who], each move: [coin, how many, US dollars], oldest first.
const report = (coins, events) => ({ address: A, at: '2026-12-17T12:00:00Z', fees: 0, notes: [], complete: true, coins: coins.map(coin),
  events: events.map(([day, kind, moves, who = null]) => ({ at: `${day}T17:00:00Z`, day, n: ++n, kind, who, hash: `H${n}`, moves })) });
const X = ['XRP', 'CAT'], TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2]));
// 1,000 XRP from an exchange answered as bought that day, then two purchases of CAT a year and a half apart, never sold.
const wallet = report(X, [['2025-01-01', 'in', [[0, 1000, 1000]], 'rExchange'], ['2025-01-02', 'swap', [[0, -50, 50], [1, 100, 50]]], ['2026-06-01', 'swap', [[0, -150, 150], [1, 100, 150]]]]);
const answers = { 'in|rExchange|XRP': { is: 'day' } };
const now = [{ address: A, coins: [{ name: 'XRP', issuer: null, kind: 'coins', units: 800, usd: 2 }, { name: 'CAT', issuer: 'rIssuer', kind: 'coins', units: 200, usd: 1.25 }] }];
const row = (h, name) => h.rows.find((r) => r.name === name);

test('US: what each coin still held cost, what it is worth today, and the gain or loss, split into long-term and short-term', () => {
  const h = holdings(usGains([wallet], answers), now, { today: '2026-12-17', long: isLong });
  assert.deepEqual(row(h, 'CAT'), { name: 'CAT', issuer: 'rIssuer', kind: 'coins', units: 200, cost: 200, value: 250, gain: 50, why: null, long: { units: 100, cost: 50, value: 125, gain: 75 }, short: { units: 100, cost: 150, value: 125, gain: -25 } });
  assert.deepEqual(row(h, 'XRP'), { name: 'XRP', issuer: null, kind: 'coins', units: 800, cost: 800, value: 1600, gain: 800, why: null, long: { units: 800, cost: 800, value: 1600, gain: 800 }, short: null });
  assert.deepEqual(h.total, { cost: 1000, value: 1850, gain: 850, long: 875, short: -25 });
});
test('Canada: one pool for each coin at its average cost, in Canadian dollars', () => {
  const h = holdings(caGains([wallet], answers, [], TWO), now, { today: '2026-12-17', money: (usd) => usd * 2 });
  assert.deepEqual(row(h, 'CAT'), { name: 'CAT', issuer: 'rIssuer', kind: 'coins', units: 200, cost: 400, value: 500, gain: 100, why: null, long: null, short: null });
  assert.deepEqual(h.total, { cost: 2000, value: 3700, gain: 1700, long: null, short: null });
});
test('a coin whose cost isn\'t known yet, or with no price today, is listed but left out of the totals', () => {
  const h = holdings(usGains([wallet], {}), [{ address: A, coins: [{ ...now[0].coins[0] }, { ...now[0].coins[1], usd: null }] }], { today: '2026-12-17', long: isLong });
  assert.deepEqual([row(h, 'XRP').why, row(h, 'XRP').gain, row(h, 'CAT').why, row(h, 'CAT').value], ['cost', null, 'price', null]);
  assert.deepEqual(h.total, { cost: 0, value: 0, gain: 0, long: 0, short: 0 }); assert.equal(h.left, 2);
});
test('coins all sold, or too few to be worth a cent, are not listed', () => {
  const sold = report(X, [['2025-01-01', 'in', [[0, 1000, 1000]], 'rExchange'], ['2025-01-02', 'swap', [[0, -50, 50], [1, 100, 50]]], ['2025-02-01', 'swap', [[1, -100, 80], [0, 40, 80]]]]);
  assert.deepEqual(holdings(usGains([sold], answers), now, { today: '2026-12-17', long: isLong }).rows.map((r) => r.name), ['XRP']);
});

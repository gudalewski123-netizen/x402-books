import test from 'node:test';
import assert from 'node:assert/strict';
import { dayIn, fifo } from '../public/fifo.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true });
// Each event: [day, kind, moves, who], each move: [coin, how many, US dollars], oldest first.
const report = (address, events) => ({ address, at: '2026-12-17T12:00:00Z', fees: 0, notes: [], complete: true, coins: ['XRP', 'CAT'].map(coin),
  events: events.map(([day, kind, moves, who = null]) => ({ at: `${day}T10:00:00Z`, n: ++n, kind, who, hash: `H${n}`, moves })) });
// One US dollar for a euro every day, so that dollars and euro are the same here.
const ONE = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 1]));
const buy = (day, units, usd) => [day, 'swap', [[0, -1, usd], [1, units, usd]]], sell = (day, units, usd) => [day, 'swap', [[1, -units, usd], [0, 1, usd]]];
const utc = dayIn('UTC'), cat = (r) => r.sales.filter((s) => s.name === 'CAT').reverse();

test('by default the coins bought first go first wherever they are held, and a sale says nothing of its lots', () => {
  const r = fifo([report(A, [buy('2025-01-01', 100, 100)]), report(B, [buy('2025-03-01', 100, 300), sell('2025-04-01', 100, 500)])], {}, [], ONE, utc);
  assert.deepEqual(cat(r).map((s) => [s.wallet, s.cost, s.parts]), [[B, 100, undefined]]);
});
test('wallet by wallet, a sale takes the coins bought first in the wallet it leaves from', () => {
  const r = fifo([report(A, [buy('2025-01-01', 100, 100)]), report(B, [buy('2025-03-01', 100, 300), sell('2025-04-01', 100, 500)])], {}, [], ONE, utc, undefined, undefined, { byWallet: true });
  assert.deepEqual(cat(r).map((s) => [s.wallet, s.cost, s.acquired]), [[B, 300, '2025-03-01']]);
  assert.deepEqual(r.coins[1].held, [{ units: 100, cost: 100, day: '2025-01-01' }]); assert.equal(r.coins[1].left, 100);
});
test('coins sent between two of the person\'s wallets take their lots with them, each with the day and cost it was bought at', () => {
  const r = fifo([report(A, [buy('2025-01-01', 100, 100), buy('2025-02-01', 100, 200), ['2025-03-01', 'out', [[1, -150, 0]], B]]),
    report(B, [buy('2025-02-15', 100, 400), ['2025-03-01', 'in', [[1, 150, 0]], A], sell('2025-04-01', 200, 1000)])], {}, [], ONE, utc, undefined, undefined, { byWallet: true });
  assert.deepEqual(cat(r).map((s) => [s.cost, s.parts]), [[400, [{ day: '2025-01-01', units: 100, cost: 100 }, { day: '2025-02-01', units: 50, cost: 100 }, { day: '2025-02-15', units: 50, cost: 200 }]]]);
  assert.deepEqual(r.coins[1].held, [{ units: 50, cost: 100, day: '2025-02-01' }, { units: 50, cost: 200, day: '2025-02-15' }]);
});
test('coins said to be still the person\'s, somewhere the page doesn\'t see, are away until they come back, with their own days and costs', () => {
  const r = fifo([report(A, [buy('2025-01-01', 100, 100), ['2025-02-01', 'out', [[1, -100, 120]], 'rLedgerNano'], buy('2025-03-01', 100, 500),
    sell('2025-03-15', 100, 700), ['2025-04-01', 'in', [[1, 100, 130]], 'rLedgerNano'], sell('2025-05-01', 100, 900)])], { 'out|rLedgerNano|CAT.rIssuer': { is: 'mine' }, 'in|rLedgerNano|CAT.rIssuer': { is: 'back' } },
  [], ONE, utc, undefined, undefined, { byWallet: true });
  assert.deepEqual(cat(r).map((s) => [s.cost, s.acquired]), [[500, '2025-03-01'], [100, '2025-01-01']]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { boxes, disposals, returnYear } from '../public/tax-form.js';
import { ME, BUYER } from './helpers.js';

const xrp = (units, gbp) => ({ name: 'XRP', issuer: null, units, gbp, entitled: null }), usd = (units, gbp, issuer = ME) => ({ name: 'RLUSD', issuer, units, gbp, entitled: null });
const join = (day, coins, o = {}) => ({ amm: 'P1', name: 'XRP / RLUSD', kind: 'join', day, year: '2025/26', shares: 10, gbp: 0, cost: null, gain: null, coins, ...o });
const leave = (day, gbp, cost, o = {}) => ({ amm: 'P1', name: 'XRP / RLUSD', kind: 'leave', day, year: '2025/26', shares: -5, gbp, cost, gain: cost === null || gbp === null ? null : Math.round((gbp - cost) * 100) / 100, coins: [xrp(1, 1), usd(1, 1)], ...o });

test('HMRC\'s example: joining sells two coins, leaving sells the pool shares', () => { // CRYPTO61680
  const list = disposals([leave('2026-03-24', 87.5, 60), join('2025-11-11', [xrp(-50, 60), usd(-100, 60)])]);
  assert.deepEqual(list.map((d) => [d.day, d.kind, d.name, d.amount, d.proceeds, d.cost, d.gain]), [['2026-03-24', 'shares', 'XRP / RLUSD', 5, 87.5, 60, 27.5], ['2025-11-11', 'coins', 'XRP', 50, 60, null, null], ['2025-11-11', 'coins', 'RLUSD', 100, 60, null, null]]);
  const b = boxes(list, '2025/26');
  assert.deepEqual(b.shares, { count: 1, proceeds: 87.5, cost: 60, gains: 27.5, losses: 0, noCost: 0, noValue: 0 });
  assert.deepEqual(b.coins, { count: 2, proceeds: 120, cost: 0, gains: 0, losses: 0, noCost: 2, noValue: 0 });
});
test('one kind of coin put into two pools on the same day is one disposal', () => { // TCGA 1992 s.105(1)(a)
  const list = disposals([join('2025-06-02', [xrp(-10, 10.1), usd(-5, 5)]), join('2025-06-02', [xrp(-20, 20.2), usd(-5, 6, BUYER)], { amm: 'P2', name: 'XRP / RLUSD 2' })]);
  assert.deepEqual(list.map((d) => [d.name, d.issuer, d.amount, d.proceeds]), [['XRP', null, 30, 30.3], ['RLUSD', ME, 5, 5], ['RLUSD', BUYER, 5, 6]]);
  assert.deepEqual(list[0].pools, ['XRP / RLUSD', 'XRP / RLUSD 2']);
});
test('two exits from a pool on one day are one disposal, so a gain and a loss are not both shown', () => {
  const b = boxes(disposals([leave('2025-06-02', 100, 80), leave('2025-06-02', 50, 60)]), '2025/26').shares;
  assert.equal(b.count, 1); assert.equal(b.gains, 10); assert.equal(b.losses, 0);
});
test('exits from different pools, and on different days, stay apart, with gains and losses kept separate', () => {
  const b = boxes(disposals([leave('2025-06-02', 100, 80), leave('2025-06-02', 50, 60, { amm: 'P2' }), leave('2025-06-03', 10, 40)]), '2025/26').shares;
  assert.deepEqual(b, { count: 3, proceeds: 160, cost: 180, gains: 20, losses: 40, noCost: 0, noValue: 0 });
});
test('a coin that didn\'t move is not a disposal', () => assert.deepEqual(disposals([join('2025-06-02', [xrp(-10, 10), usd(0, 0)])]).map((d) => d.name), ['XRP']));
test('each tax year stands alone', () => {
  const list = disposals([leave('2026-04-06', 10, 5, { year: '2026/27' }), leave('2026-04-05', 20, 5)]);
  assert.equal(boxes(list, '2025/26').shares.proceeds, 20); assert.equal(boxes(list, '2026/27').shares.proceeds, 10);
});
test('an exit that could not be worked out is counted and its missing cost is said, never taken as nil', () => {
  const b = boxes(disposals([leave('2025-06-02', 100, null), leave('2025-06-03', 50, 40)]), '2025/26').shares;
  assert.deepEqual(b, { count: 2, proceeds: 150, cost: 40, gains: 10, losses: 0, noCost: 1, noValue: 0 });
});
test('a disposal with no sterling price is counted as missing its value, even if only part of it is missing', () => {
  const b = boxes(disposals([join('2025-06-02', [xrp(-10, null)]), join('2025-06-02', [xrp(-10, 5)], { amm: 'P2' })]), '2025/26').coins;
  assert.equal(b.count, 1); assert.equal(b.noValue, 1); assert.equal(b.proceeds, 0);
});
test('nothing from 6 April 2027 is put on a form, because new rules are due', () => assert.deepEqual(disposals([leave('2027-04-06', 10, 5, { year: '2027/28' }), join('2027-04-06', [xrp(-1, 1)], { year: '2027/28' })]), []));
test('the return to fill in is for the last year that has ended', () => {
  const list = disposals([leave('2026-06-01', 1, 1, { year: '2026/27' }), leave('2025-06-01', 1, 1), leave('2024-06-01', 1, 1, { year: '2024/25' })]);
  assert.equal(returnYear(list, '2026-12-17T12:00:00Z'), '2025/26');
  assert.equal(returnYear(list, '2026-04-05T12:00:00Z'), '2024/25'); // 2025/26 still has a day to run
  assert.equal(returnYear(list, '2026-04-05T23:30:00Z'), '2025/26'); // already 6 April in the UK
  assert.equal(returnYear(disposals([leave('2026-06-01', 1, 1, { year: '2026/27' })]), '2026-12-17T12:00:00Z'), null);
});

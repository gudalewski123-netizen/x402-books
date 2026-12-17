import test from 'node:test';
import assert from 'node:assert/strict';
import { fill, joinReports, unpriced } from '../public/join.js';
import { gains } from '../public/gains.js';

const A = 'rWalletA', B = 'rWalletB';
const coin = (name, over = {}) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: 'coins', ties: true, ...over });
const report = (address, coins, events, over = {}) => ({ address, at: '2026-12-17T12:00:00Z', fees: 0.1, notes: [], complete: true, coins: coins.map((c) => (typeof c === 'string' ? coin(c) : c)), events: events.map(([day, kind, hash, moves, who = null]) => ({ day, kind, hash, who, moves })), ...over });
const names = (r) => r.events.map((e) => [e.day, e.kind, e.who, e.moves.map(([c, n, v]) => [r.coins[c].name, n, v])]);

test('one wallet on its own is left as it is', () => { const r = report(A, ['XRP'], [['2025-05-01', 'in', 'H1', [[0, 5, 8]], 'rX']]); assert.deepEqual(names(joinReports([r])), names(r)); });

test('a transfer between two of your wallets cancels out, so it is neither a sale nor a question', () => {
  const r = joinReports([
    report(A, ['XRP'], [['2025-05-01', 'in', 'H1', [[0, 1000, 1600]], 'rExchange'], ['2025-05-02', 'out', 'H2', [[0, -400, 640]], B]]),
    report(B, ['CAT', 'XRP'], [['2025-05-02', 'in', 'H2', [[1, 400, 640]], A], ['2025-05-03', 'swap', 'H3', [[1, -400, 700], [0, 9, 700]]]])]);
  assert.deepEqual(names(r), [['2025-05-01', 'in', 'rExchange', [['XRP', 1000, 1600]]], ['2025-05-03', 'swap', null, [['XRP', -400, 700], ['CAT', 9, 700]]]]);
  assert.equal(r.own, 1); assert.deepEqual(gains(r).questions.map((q) => q.who), ['rExchange']);
});

test('coins of one kind share one average across wallets', () => {
  const r = gains(joinReports([
    report(A, ['XRP', 'CAT'], [['2025-01-01', 'swap', 'H1', [[0, -10, 100], [1, 100, 100]]]]),
    report(B, ['XRP', 'CAT'], [['2025-01-02', 'swap', 'H2', [[0, -30, 300], [1, 100, 300]]], ['2025-06-01', 'swap', 'H3', [[1, -100, 500], [0, 50, 500]]]])]));
  assert.deepEqual(r.disposals.filter((d) => d.name === 'CAT').map((d) => [d.cost, d.gain]), [[200, 300]]);
});
test('tokens with the same name from different issuers stay apart', () => {
  const r = joinReports([report(A, ['CAT'], [['2025-01-01', 'in', 'H1', [[0, 1, 1]], 'rX']]), report(B, [coin('CAT', { issuer: 'rOther' })], [['2025-01-01', 'in', 'H2', [[0, 1, 1]], 'rX']])]);
  assert.deepEqual(r.coins.map((c) => c.issuer), ['rIssuer', 'rOther']);
});
test('pool shares are one coin even when only one wallet knows the pool\'s name', () => {
  const shares = (name) => coin(name, { kind: 'shares', issuer: 'rPool' });
  const r = joinReports([report(A, [shares('Pool shares')], [['2025-01-01', 'in', 'H1', [[0, 5, null]], 'rX']]), report(B, [shares('XRP / CAT')], [['2025-01-02', 'leave', 'H2', [[0, -5, 9]]]])]);
  assert.deepEqual(r.coins.map((c) => c.name), ['XRP / CAT']);
});

test('when one of your wallets fills the other\'s offer, only what went outside counts', () => {
  const r = joinReports([
    report(A, ['XRP', 'CAT'], [['2025-05-01', 'swap', 'H1', [[0, -100, 160], [1, 1000, 160]]]]),
    report(B, ['XRP', 'CAT'], [['2025-05-01', 'swap', 'H1', [[1, -300, 48], [0, 30, 48]]]])]);
  assert.deepEqual(names(r), [['2025-05-01', 'swap', null, [['XRP', -70, 112], ['CAT', 700, 112]]]]);
  assert.deepEqual(joinReports([report(A, ['XRP', 'CAT'], [['2025-05-01', 'swap', 'H1', [[0, -100, 160], [1, 1000, 160]]]]), report(B, ['XRP', 'CAT'], [['2025-05-01', 'swap', 'H1', [[1, -1000, 160], [0, 100, 160]]]])]).events, []);
});
test('paying your other wallet in a different coin is a swap, worth what the XRP was worth', () => {
  const r = joinReports([report(A, ['XRP'], [['2025-05-01', 'out', 'H1', [[0, -100, 160]], B]]), report(B, ['CAT'], [['2025-05-01', 'in', 'H1', [[0, 1000, 157.5]], A]])]);
  assert.deepEqual(names(r), [['2025-05-01', 'swap', null, [['XRP', -100, 160], ['CAT', 1000, 160]]]]);
});
test('what an issuer keeps of a transfer between your wallets is still shown as gone', () => {
  const r = joinReports([report(A, ['CAT'], [['2025-05-01', 'out', 'H1', [[0, -1010, 101]], B]]), report(B, ['CAT'], [['2025-05-01', 'in', 'H1', [[0, 1000, 100]], A]])]);
  assert.deepEqual(names(r), [['2025-05-01', 'out', 'the token\'s issuer, as a transfer fee', [['CAT', -10, 1]]]]);
});
test('rounding in the last digits is not a transfer fee', () => {
  const r = joinReports([report(A, ['CAT'], [['2025-05-01', 'out', 'H1', [[0, -0.3, 1]], B]]), report(B, ['CAT'], [['2025-05-01', 'in', 'H1', [[0, 0.1 + 0.2, 1]], A]])]); assert.deepEqual(r.events, []);
});
test('a transfer only one wallet has seen, such as through an escrow, still counts as your own', () => {
  const r = joinReports([report(A, ['XRP'], [['2025-05-01', 'out', 'H1', [[0, -10, 16]], B], ['2025-05-02', 'out', 'H2', [[0, -10, 16]], 'rShop']]), report(B, ['XRP'], [])]);
  assert.deepEqual(names(r).map((e) => e[2]), ['rShop']); assert.equal(r.own, 1);
});
test('a swap is never dropped for touching your own wallet, and a missing price stays missing', () => {
  const r = joinReports([report(A, ['CAT', 'DOG'], [['2025-05-01', 'swap', 'H1', [[0, -10, null], [1, 5, null]]]]), report(B, ['CAT', 'DOG'], [['2025-05-01', 'swap', 'H1', [[0, 4, null], [1, -2, null]]]])]);
  assert.deepEqual(names(r), [['2025-05-01', 'swap', null, [['CAT', -6, null], ['DOG', 3, null]]]]);
});

test('a coin that doesn\'t add up in one wallet isn\'t worked out in any, and fees and notes are put together', () => {
  const r = joinReports([report(A, [coin('XRP', { ties: false })], [], { notes: ['Same.', 'One.'] }), report(B, ['XRP'], [], { notes: ['Same.'] })]);
  assert.equal(r.coins[0].ties, false); assert.deepEqual(r.notes, ['Same.', 'One.']); assert.equal(r.fees, 0.2); assert.deepEqual(r.addresses, [A, B]);
});
test('the same wallet twice counts once', () => { const r = report(A, ['XRP'], [['2025-05-01', 'in', 'H1', [[0, 5, 8]], 'rX']]); assert.equal(joinReports([r, r]).events[0].moves[0][1], 5); });
test('joining doesn\'t change the reports it was given', () => {
  const a = report(A, ['XRP'], [['2025-05-01', 'out', 'H1', [[0, -10, 16]], B]]), b = report(B, ['XRP'], [['2025-05-01', 'in', 'H1', [[0, 10, 16]], A]]), before = JSON.stringify([a, b]); joinReports([a, b]); assert.equal(JSON.stringify([a, b]), before);
});

// --- trades from an exchange
const file = (...trades) => ({ name: 'Kraken', trades: trades.map(([id, day, units, gbp, fee = 0]) => ({ id, day, units, gbp, fee })) });
test('trades on an exchange join the same average, and its fees count as a cost', () => {
  const a = report(A, ['CAT', 'XRP'], [['2025-05-01', 'in', 'H1', [[1, 1000, 1600]], 'rExchange'], ['2025-07-01', 'swap', 'H2', [[1, -500, 900], [0, 7, 900]]]]);
  const r = joinReports([a], [file(['T1', '2025-04-20', 2000, 1000], ['T2', '2025-09-01', -300, 450, 3])]);
  const g = gains(r, { 'in|rExchange|XRP': { is: 'mine' } });
  assert.deepEqual(g.disposals.filter((d) => d.name === 'XRP').map((d) => [d.day, d.proceeds, d.cost, d.gain]), [['2025-09-01', 450, 153, 297], ['2025-07-01', 900, 250, 650]]);
  assert.equal(g.coins.find((c) => c.name === 'XRP').left, 1200); assert.deepEqual(r.events.map((e) => [e.kind, e.where]), [['bought', 'Kraken'], ['in', A], ['swap', A], ['sold', 'Kraken']]);
});
test('a trade in two files counts once, and XRP is added when the wallet never held any', () => {
  const r = joinReports([report(A, ['CAT'], [])], [file(['T1', '2025-04-20', 2000, 1000]), file(['T1', '2025-04-20', 2000, 1000], ['T2', '2025-04-21', 1, 1])]);
  assert.equal(r.events.length, 2); assert.deepEqual(r.coins.map((c) => [c.name, c.issuer, c.ties]), [['CAT', 'rIssuer', true], ['XRP', null, true]]);
});

test('finds arrivals with no price that now matter, fills them in, and doesn\'t ask twice', () => {
  const a = report(A, ['CAT', 'DOG'], [['2025-05-01', 'in', 'H1', [[0, 10, null]], 'rX'], ['2025-05-01', 'in', 'H2', [[1, 10, null]], 'rX'], ['2025-05-03', 'in', 'H4', [[0, 10, null]], 'rX']]), b = report(B, ['XRP', 'CAT'], [['2025-05-02', 'swap', 'H3', [[1, -5, 9], [0, 4, 9]]]]);
  assert.deepEqual(unpriced([a]), []); assert.deepEqual(unpriced([a, b]), [{ address: A, hashes: ['H1', 'H4'] }]);
  fill([a, b], A, ['H1', 'H4'], { H1: [7] }); assert.deepEqual(a.events.map((e) => e.moves[0][2]), [7, null, null]); assert.deepEqual(unpriced([a, b]), []);
});
test('one wallet that doesn\'t add up is enough, whichever is read first, and every wallet\'s notes are kept', () => {
  const r = joinReports([report(A, ['XRP'], []), report(B, [coin('XRP', { ties: false })], [], { notes: ['Two.'] })]); assert.equal(r.coins[0].ties, false); assert.deepEqual(r.notes, ['Two.']);
});
test('filling in a price leaves the ones already there', () => { const a = report(A, ['XRP', 'CAT'], [['2025-05-01', 'in', 'H1', [[0, 1, 5], [1, 1, null]], 'rX']]); fill([a], A, ['H1'], { H1: [9, 7] }); assert.deepEqual(a.events[0].moves.map((m) => m[2]), [5, 7]); });

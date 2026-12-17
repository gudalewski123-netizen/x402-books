import test from 'node:test';
import assert from 'node:assert/strict';
import { gains, groups, SMALL } from '../public/gains.js';

// A report as the server sends it. Each event: [day, kind, moves, who], and each move: [coin, how many, pounds].
const report = (coins, events) => ({
  at: '2026-12-17T12:00:00Z', coins: coins.map((name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: name.endsWith('shares') ? 'shares' : 'coins', ties: true })),
  events: events.map(([day, kind, moves, who = null], i) => ({ day, date: `${day}T12:00:00Z`, kind, who, hash: `H${i}`, moves })),
});
const of = (r, coin) => r.disposals.filter((d) => d.coin === coin).reverse(); // oldest first
const G = 0, H = 1, whole = Math.round;

// HMRC's example 7, CRYPTO22257. Elina swaps G and H back and forth. Each side is worth what came back for it, as HMRC does it.
test('matches HMRC\'s example of swapping one token for another', () => {
  const r = gains(report(['G', 'H'], [
    ['2024-01-01', 'swap', [[G, 100000, 300000]]],
    ['2025-08-31', 'swap', [[G, -1000, 3200], [H, 10000, 3200]]],
    ['2025-08-31', 'swap', [[H, -5000, 1920], [G, 600, 1700]]],
    ['2025-08-31', 'swap', [[G, -550, 1650], [H, 5000, 1760]]],
    ['2025-09-04', 'swap', [[H, -2000, 558], [G, 180, 560]]],
    ['2025-09-16', 'swap', [[G, -400, 1080], [H, 4000, 1080]]],
    ['2025-10-27', 'swap', [[H, -12000, 2430], [G, 900, 2400]]],
  ]));
  assert.deepEqual(of(r, G).map((d) => [d.day, d.amount, d.proceeds, whole(d.cost), whole(d.gain)]), [['2025-08-31', 1550, 4850, 4570, 280], ['2025-09-16', 400, 1080, 1200, -120]]);
  assert.deepEqual(of(r, H).map((d) => [d.day, d.amount, d.proceeds, whole(d.cost), whole(d.gain)]), [['2025-08-31', 5000, 1920, 1653, 267], ['2025-09-04', 2000, 558, 540, 18], ['2025-10-27', 12000, 2430, 3847, -1417]]);
  assert.deepEqual(of(r, G)[0].matched, { sameDay: 600, within30: 180, average: 770 });
  assert.deepEqual(r.coins.map((c) => [c.status, c.left, whole(c.leftCost)]), [['ok', 99730, 298890], ['ok', 0, 0]]);
});

// --- coins that arrived or left without a swap
const XRP = 0, CAT = 1;
const trader = (...more) => report(['XRP', 'CAT'], [
  ['2025-05-01', 'in', [[XRP, 1000, 1600]], 'rExchange'],
  ['2025-05-02', 'swap', [[XRP, -400, 640], [CAT, 8000, 640]]],
  ['2025-07-01', 'swap', [[CAT, -8000, 1000], [XRP, 500, 1000]]], ...more]);
const key = 'in|rExchange|XRP';
test('a token bought and sold here is worked out without asking anything', () => {
  const r = gains(trader());
  assert.deepEqual(of(r, CAT).map((d) => [d.year, d.proceeds, d.cost, d.gain]), [['2025/26', 1000, 640, 360]]); assert.equal(r.coins[CAT].status, 'ok');
});
test('a coin that arrived with no known cost has no gain until that is answered', () => {
  const r = gains(trader()); assert.equal(r.coins[XRP].status, 'ask'); assert.deepEqual(of(r, XRP).map((d) => [d.proceeds, d.cost, d.gain]), [[640, null, null]]);
  assert.deepEqual(r.questions.map((g) => [g.key, g.units, g.gbp, g.times, g.first, g.last]), [[key, 1000, 1600, 1, '2025-05-01', '2025-05-01']]);
});
test('bought the day it arrived: that day\'s price is the cost', () => {
  const r = gains(trader(), { [key]: { is: 'day' } }); assert.deepEqual(of(r, XRP).map((d) => [d.cost, d.gain]), [[640, 0]]); assert.equal(r.questions[0].answered, true);
});
test('bought earlier: the amount paid is spread over the coins and goes straight into the average', () => {
  const two = trader(['2025-05-20', 'in', [[XRP, 1000, 1700]], 'rExchange']);
  const r = gains(two, { [key]: { is: 'paid', gbp: 1000 } }); assert.deepEqual(of(r, XRP).map((d) => [d.cost, d.gain]), [[200, 440]]); // 50p each
  assert.deepEqual(of(r, XRP)[0].matched, { sameDay: 0, within30: 0, average: 400 });
  assert.deepEqual(of(gains(two, { [key]: { is: 'day' } }), XRP)[0].matched, { sameDay: 0, within30: 400, average: 0 });
});
test('a typed amount that is not a number counts as no answer', () => { for (const gbp of [undefined, null, NaN, -1, '']) assert.equal(gains(trader(), { [key]: { is: 'paid', gbp } }).coins[XRP].status, 'ask'); });
test('paying nothing is an answer', () => assert.deepEqual(of(gains(trader(), { [key]: { is: 'paid', gbp: 0 } }), XRP).map((d) => d.cost), [0]));

const away = ['2025-08-01', 'out', [[XRP, -300, 900]], 'rElsewhere'], gone = 'out|rElsewhere|XRP';
test('coins moved to your own wallet are still yours, so nothing is sold and the average keeps them', () => {
  const r = gains(trader(away), { [key]: { is: 'day' }, [gone]: { is: 'mine' } }); assert.equal(of(r, XRP).length, 1); assert.equal(r.coins[XRP].left, 1100);
});
test('coins spent or given away are sold at that day\'s price', () => {
  const r = gains(trader(away), { [key]: { is: 'day' }, [gone]: { is: 'gone' } }); const d = of(r, XRP)[1];
  assert.deepEqual([d.day, d.amount, d.proceeds, d.cost], ['2025-08-01', 300, 900, 534.55]); // 600 cost £960 and 500 cost £1,000, so 300 of them cost £534.55
});
test('coins sold elsewhere for a known amount use that amount', () => assert.equal(of(gains(trader(away), { [key]: { is: 'day' }, [gone]: { is: 'got', gbp: 750 } }), XRP)[1].proceeds, 750));
test('coins that left without an answer stop that coin only', () => {
  const r = gains(trader(away), { [key]: { is: 'day' } }); assert.equal(r.coins[XRP].status, 'ask'); assert.equal(r.coins[CAT].status, 'ok'); assert.deepEqual(r.questions.map((q) => Boolean(q.answered)), [true, false]);
});
test('selling more than the record shows buying is not worked out', () => {
  const r = gains(trader(), { [key]: { is: 'mine' } }); assert.equal(r.coins[XRP].status, 'short'); assert.equal(of(r, XRP)[0].gain, null);
});

test('small arrivals and departures are not asked about', () => {
  const r = gains(trader(['2025-08-01', 'in', [[XRP, 0.1, SMALL - 0.01]], 'rSpam'], ['2025-08-02', 'out', [[XRP, -0.1, SMALL - 0.01]], 'rFee']), { [key]: { is: 'day' } });
  assert.deepEqual(r.questions.map((q) => q.who), ['rExchange']); assert.equal(r.coins[XRP].status, 'ok'); assert.deepEqual(r.small, { in: 1, out: 1 });
});
test('a coin that never left is not asked about', () => {
  const r = gains(report(['XRP', 'CAT', 'GIFT'], [['2025-05-01', 'in', [[2, 50, 500]], 'rGiver']])); assert.deepEqual(r.questions, []); assert.equal(r.coins[2].status, 'kept');
});
test('arrivals are grouped by who sent them and by coin', () => {
  const g = groups(report(['XRP', 'CAT'], [['2025-05-01', 'in', [[0, 1, 2]], 'rA'], ['2025-06-01', 'in', [[0, 3, 4]], 'rA'], ['2025-06-01', 'in', [[1, 3, null]], 'rA'], ['2025-06-01', 'in', [[0, 3, 4]], 'rB']]));
  assert.deepEqual(g.map((x) => [x.key, x.units, x.gbp, x.times]), [['in|rA|XRP', 4, 6, 2], ['in|rA|CAT.rIssuer', 3, null, 1], ['in|rB|XRP', 3, 4, 1]]);
});
test('no price for a swap means no gain for either coin', () => {
  const r = gains(report(['CAT', 'DOG'], [['2025-05-01', 'swap', [[0, 10, 5], [1, -1, 5]]], ['2025-05-02', 'swap', [[0, -10, null], [1, 2, null]]]])); assert.equal(r.coins[0].status, 'price'); assert.equal(of(r, 0)[0].gain, null);
});
test('a coin whose record does not add up to what the wallet holds is not worked out', () => {
  const r = trader(); r.coins[CAT].ties = false; const g = gains(r); assert.equal(g.coins[CAT].status, 'gap'); assert.equal(of(g, CAT)[0].gain, null);
});
test('pool joins and exits from 6 April 2027 are not worked out, because new rules are due', () => {
  const r = gains(report(['XRP', 'CAT', 'XRP / CAT shares'], [['2027-04-01', 'swap', [[1, 10, 5], [0, -1, 5]]], ['2027-04-06', 'join', [[1, -10, 5], [2, 1, 5]]]])); assert.equal(r.coins[1].status, 'rules'); assert.deepEqual(r.disposals.filter((d) => d.day >= '2027-04-06'), []);
});
test('joining a pool sells the coins at a cost it now knows, and leaving sells the shares', () => {
  const r = gains(report(['XRP', 'CAT', 'XRP / CAT shares'], [
    ['2025-05-01', 'swap', [[0, -100, 160], [1, 1000, 160]]], ['2025-06-01', 'join', [[0, -100, 200], [1, -1000, 200], [2, 10, 400]]], ['2025-12-01', 'leave', [[2, -10, 500], [0, 120, 250], [1, 900, 250]]]]));
  assert.deepEqual(of(r, 1).map((d) => [d.proceeds, d.cost, d.gain]), [[200, 160, 40]]); assert.deepEqual(of(r, 2).map((d) => [d.kind, d.proceeds, d.cost, d.gain]), [['shares', 500, 400, 100]]);
});
test('swaps on one day are one disposal of each coin', () => {
  const r = gains(report(['XRP', 'CAT'], [['2025-05-01', 'swap', [[0, -100, 160], [1, 1000, 160]]], ['2025-06-01', 'swap', [[1, -400, 100], [0, 50, 100]]], ['2025-06-01', 'swap', [[1, -600, 200], [0, 100, 200]]]]));
  assert.deepEqual(of(r, 1).map((d) => [d.amount, d.proceeds, d.cost, d.gain]), [[1000, 300, 160, 140]]);
});
test('says how many questions are still open, because an unanswered departure may be a missing sale', () => {
  const only = report(['XRP'], [['2025-05-01', 'in', [[0, 1000, 1600]], 'rExchange'], ['2025-08-01', 'out', [[0, -300, 900]], 'rElsewhere']]);
  const r = gains(only, { 'in|rExchange|XRP': { is: 'day' } }); assert.deepEqual([r.disposals.length, r.open], [0, 1]);
  assert.equal(gains(only, { 'in|rExchange|XRP': { is: 'day' }, 'out|rElsewhere|XRP': { is: 'mine' } }).open, 0);
  const typedLater = gains(only, { 'in|rExchange|XRP': { is: 'paid' }, 'out|rElsewhere|XRP': { is: 'mine' } }); assert.equal(typedLater.questions.length, 1); // nothing was sold, so what it cost doesn't matter
});

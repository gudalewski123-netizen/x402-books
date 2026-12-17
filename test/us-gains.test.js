import test from 'node:test';
import assert from 'node:assert/strict';
import { form8949, isLong, usDay, usGains } from '../public/us-gains.js';

const A = 'rWalletA', B = 'rWalletB'; let n = 0;
const coin = (name) => ({ name, issuer: name === 'XRP' ? null : 'rIssuer', kind: name.endsWith('shares') ? 'shares' : 'coins', ties: true });
// Each event: [day or time, kind, moves, who, hash], each move: [coin, how many, dollars], oldest first.
const report = (address, coins, events) => ({ address, at: '2026-12-17T12:00:00Z', fees: 0, notes: [], complete: true, coins: coins.map(coin),
  events: events.map(([at, kind, moves, who = null, hash = `H${++n}`]) => ({ at: at.length > 10 ? at : `${at}T17:00:00Z`, day: at.slice(0, 10), n: ++n, kind, who, hash, moves })) });
const X = ['XRP', 'CAT'], plain = (r, name = 'CAT') => r.sales.filter((s) => s.name === name).reverse().map((s) => [s.day, s.acquired, s.units, s.proceeds, s.basis, s.gain, s.long]);
const state = (r, name) => r.coins.find((c) => c.name === name).status;

// Treas. Reg. 1.1012-1(j)(5)(ii), Example 2: 10 units bought for $2 and 20 for $5 are moved into a wallet, then 10 are spent at $10 with no record of which.
test('matches the regulation\'s example: the units bought first go first, whenever they were moved in', () => {
  const r = usGains([report(A, ['DE'], [['2026-09-01', 'in', [[0, 20, 200]], 'rSecondLot'], ['2026-09-01', 'in', [[0, 10, 100]], 'rFirstLot'], ['2026-09-02', 'out', [[0, -10, 100]], 'rMerchant']])],
    { 'in|rFirstLot|DE.rIssuer': { is: 'paid', usd: 20, on: '2025-01-01' }, 'in|rSecondLot|DE.rIssuer': { is: 'paid', usd: 100, on: '2026-01-01' }, 'out|rMerchant|DE.rIssuer': { is: 'gone' } });
  assert.deepEqual(plain(r, 'DE'), [['2026-09-02', '2025-01-01', 10, 100, 20, 80, true]]); assert.deepEqual([r.coins[0].left, r.coins[0].leftCost], [20, 100]);
});

test('a swap sells one token and buys the other for the same value', () => {
  const r = usGains([report(A, X, [['2026-01-02', 'swap', [[0, -100, 200], [1, 1000, 200]]], ['2026-03-01', 'swap', [[1, -400, 120], [0, 50, 120]]]])]); assert.deepEqual(plain(r), [['2026-03-01', '2026-01-02', 400, 120, 80, 40, false]]);
});
test('a sale that uses up several purchases is one line for each holding period', () => {
  const r = usGains([report(A, X, [['2025-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2025-02-02', 'swap', [[0, -1, 20], [1, 100, 20]]], ['2026-01-20', 'swap', [[0, -1, 30], [1, 100, 30]]], ['2026-06-01', 'swap', [[1, -250, 100], [0, 1, 100]]]])]);
  assert.deepEqual(plain(r).sort((a, b) => a[2] - b[2]), [['2026-06-01', '2026-01-20', 50, 20, 15, 5, false], ['2026-06-01', 'VARIOUS', 200, 80, 30, 50, true]]);
});
test('held for exactly a year is short term, and one day more is long term', () => {
  for (const [from, to, long] of [['2025-01-15', '2026-01-15', false], ['2025-01-15', '2026-01-16', true], ['2024-02-29', '2025-02-28', false], ['2024-02-29', '2025-03-01', true], ['2023-02-28', '2024-02-29', false], ['2023-02-28', '2024-03-01', true], ['2025-12-31', '2026-12-31', false], ['2025-12-31', '2027-01-01', true]]) assert.equal(isLong(from, to), long, `${from} ${to}`);
});
test('days are New York days, so a late evening there is not the next tax year', () => { assert.equal(usDay('2026-01-01T03:00:00Z'), '2025-12-31'); assert.equal(usDay('2026-07-01T03:59:00Z'), '2026-06-30');
  const r = usGains([report(A, X, [['2025-03-01', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-01-01T03:00:00Z', 'swap', [[1, -100, 50], [0, 1, 50]]]])]); assert.deepEqual(r.sales.filter((s) => s.name === 'CAT').map((s) => s.year), ['2025']); });
test('two swaps on one day stay apart, in the order they happened', () => {
  const r = usGains([report(A, X, [['2026-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-01-02', 'swap', [[1, -100, 12], [0, 1, 12]]], ['2026-01-02', 'swap', [[0, -1, 99], [1, 100, 99]]], ['2026-01-02', 'swap', [[1, -100, 90], [0, 1, 90]]]])]);
  assert.deepEqual(plain(r).map((s) => s[5]), [2, -9]);
});
test('cents split between two lines still add up to the sale', () => {
  const r = usGains([report(A, X, [['2025-01-02', 'swap', [[0, -1, 1], [1, 1, 1]]], ['2026-01-20', 'swap', [[0, -1, 1], [1, 2, 1]]], ['2026-06-01', 'swap', [[1, -3, 100], [0, 1, 100]]]])]); assert.equal(Math.round(plain(r).reduce((t, s) => t + s[3], 0) * 100), 10000);
});

// --- what the ledger can't show
const funded = (...more) => report(A, X, [['2026-01-01', 'in', [[0, 1000, 2000]], 'rExchange'], ['2026-02-01', 'swap', [[0, -400, 900], [1, 10, 900]]], ...more]), from = 'in|rExchange|XRP', to = 'out|rOther|XRP', away = ['2026-03-01', 'out', [[0, -300, 700]], 'rOther'];
test('coins that arrived need an answer before they can be worked out', () => { const r = usGains([funded()]); assert.equal(state(r, 'XRP'), 'ask'); assert.deepEqual(plain(r, 'XRP'), [['2026-02-01', null, 400, 900, null, null, null]]); assert.deepEqual(r.questions.map((q) => [q.key, q.answered]), [[from, false]]); });
test('bought or earned that day uses the day\'s value', () => assert.deepEqual(plain(usGains([funded()], { [from]: { is: 'day' } }), 'XRP'), [['2026-02-01', '2026-01-01', 400, 900, 800, 100, false]]));
test('bought earlier needs both what was paid and when', () => {
  assert.deepEqual(plain(usGains([funded()], { [from]: { is: 'paid', usd: 500, on: '2021-05-05' } }), 'XRP'), [['2026-02-01', '2021-05-05', 400, 900, 200, 700, true]]);
  for (const bad of [{ usd: 500 }, { on: '2021-05-05' }, { usd: -1, on: '2021-05-05' }, { usd: 500, on: '2026-01-02' }, { usd: 500, on: '2021-5' }, { usd: 500, on: '2021-02-31' }]) assert.equal(state(usGains([funded()], { [from]: { is: 'paid', ...bad } }), 'XRP'), 'ask', JSON.stringify(bad));
});
test('coins sent to your own account are not sold, and come back with the cost and date they left with', () => {
  const r = usGains([funded(away, ['2026-04-01', 'in', [[0, 300, 750]], 'rOther'], ['2026-05-01', 'swap', [[0, -600, 1800], [1, 1, 1800]]])], { [from]: { is: 'paid', usd: 1000, on: '2022-01-01' }, [to]: { is: 'mine' }, 'in|rOther|XRP': { is: 'back' } });
  assert.deepEqual(plain(r, 'XRP').map((s) => [s[0], s[2], s[4], s[6]]), [['2026-02-01', 400, 400, true], ['2026-05-01', 600, 600, true]]); assert.equal(state(r, 'XRP'), 'ok');
});
test('selling more than was ever held leaves that coin unworked, not part worked', () => {
  const r = usGains([funded(['2026-05-01', 'swap', [[0, -900, 1800], [1, 1, 1800]]])], { [from]: { is: 'day' } }); assert.equal(state(r, 'XRP'), 'short');
  assert.deepEqual(plain(r, 'XRP').map((s) => s.slice(2)), [[400, 900, null, null, null], [900, 1800, null, null, null]]);
});
test('airdrops and pay are income that day, and the same value is what they cost', () => {
  const r = usGains([funded()], { [from]: { is: 'earned' } }); assert.deepEqual(plain(r, 'XRP'), [['2026-02-01', '2026-01-01', 400, 900, 800, 100, false]]); assert.deepEqual(r.income.map((i) => [i.day, i.year, i.name, i.units, i.usd, i.who]), [['2026-01-01', '2026', 'XRP', 1000, 2000, 'rExchange']]);
  assert.deepEqual(usGains([funded()], { [from]: { is: 'day' } }).income, []);
});
test('arrivals from one account can be answered one by one', () => {
  const r = report(A, X, [['2026-01-01', 'in', [[0, 10, 20]], 'rExchange', 'ONE'], ['2026-01-05', 'in', [[0, 10, 30]], 'rExchange', 'TWO'], ['2026-02-01', 'swap', [[0, -20, 100], [1, 1, 100]]]]), each = { [from]: { is: 'each' } };
  assert.equal(usGains([r], each).open, 1); assert.deepEqual(usGains([r], each).questions[0].items.map((i) => [i.key, i.day, i.units, i.usd, i.answered]), [[`${from}|ONE`, '2026-01-01', 10, 20, false], [`${from}|TWO`, '2026-01-05', 10, 30, false]]);
  const done = usGains([r], { ...each, [`${from}|ONE`]: { is: 'paid', usd: 5, on: '2022-01-01' }, [`${from}|TWO`]: { is: 'day' } }); assert.equal(done.open, 0);
  assert.deepEqual(plain(done, 'XRP').sort((a, b) => a[4] - b[4]), [['2026-02-01', '2022-01-01', 10, 50, 5, 45, true], ['2026-02-01', '2026-01-05', 10, 50, 30, 20, false]]);
});
test('more coming back than was sent out can\'t be worked out', () => assert.equal(state(usGains([funded()], { [from]: { is: 'back' } }), 'XRP'), 'short'));
test('a gift to someone isn\'t a sale, and takes the earliest coins with it', () => {
  const r = usGains([funded(away)], { [from]: { is: 'day' }, [to]: { is: 'gift' } }); assert.equal(plain(r, 'XRP').length, 1); assert.deepEqual([r.coins[0].left, r.coins[0].leftCost, r.open], [300, 600, 0]);
});
test('spent coins are sold at the day\'s value, or for the amount typed', () => {
  assert.deepEqual(plain(usGains([funded(away)], { [from]: { is: 'day' }, [to]: { is: 'gone' } }), 'XRP')[1].slice(3, 6), [700, 600, 100]); assert.equal(plain(usGains([funded(away)], { [from]: { is: 'day' }, [to]: { is: 'got', usd: 650 } }), 'XRP')[1][3], 650);
});
test('an unanswered departure is counted as open', () => { const r = usGains([funded(away)], { [from]: { is: 'day' } }); assert.equal(r.open, 1); assert.equal(state(r, 'XRP'), 'ask'); assert.equal(state(r, 'CAT'), 'kept'); });
test('a missing price, or a record that doesn\'t add up, stops that coin only', () => {
  const r = usGains([report(A, ['XRP', 'CAT', 'DOG'], [['2026-01-01', 'swap', [[1, 5, null], [2, -5, null]]], ['2026-02-01', 'swap', [[1, -5, 9], [0, 4, 9]]]])]); assert.deepEqual([state(r, 'CAT'), state(r, 'DOG')], ['price', 'price']);
  const bad = report(A, X, [['2026-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-02-02', 'swap', [[1, -1, 10], [0, 1, 10]]]]); bad.coins[1].ties = false; assert.equal(state(usGains([bad]), 'CAT'), 'gap');
});
test('under a dollar from or to one account isn\'t asked about', () => { const r = usGains([funded(['2026-03-01', 'out', [[0, -0.1, 0.5]], 'rTip'])], { [from]: { is: 'day' } }); assert.deepEqual(r.small, { in: 0, out: 1 }); assert.equal(r.open, 0); assert.equal(plain(r, 'XRP').length, 2); });
test('joining a pool sells both coins and buys its shares', () => {
  const r = usGains([report(A, ['XRP', 'CAT', 'XRP / CAT shares'], [['2026-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-02-02', 'join', [[0, -5, 60], [1, -100, 60], [2, 7, 120]]], ['2026-03-02', 'leave', [[2, -7, 100], [0, 4, 50], [1, 90, 50]]]])]);
  assert.deepEqual(plain(r), [['2026-02-02', '2026-01-02', 100, 60, 10, 50, false]]); assert.deepEqual(plain(r, 'XRP / CAT shares').map((s) => s.slice(3, 6)), [[100, 120, -20]]);
});

// --- several wallets, each with its own queue
test('each wallet sells its own earliest coins, not the earliest anywhere', () => {
  const r = usGains([report(A, X, [['2024-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]]]), report(B, X, [['2026-01-02', 'swap', [[0, -1, 80], [1, 100, 80]]], ['2026-02-02', 'swap', [[1, -100, 90], [0, 1, 90]]]])]); assert.deepEqual(plain(r), [['2026-02-02', '2026-01-02', 100, 90, 80, 10, false]]); assert.equal(r.sales.find((s) => s.name === 'CAT').wallet, B);
});
test('moving coins between your wallets takes their cost and date along, and asks nothing', () => {
  const r = usGains([report(A, X, [['2024-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2025-06-01', 'swap', [[0, -1, 50], [1, 100, 50]]], ['2026-01-10', 'out', [[1, -150, 70]], B, 'MOVE']]), report(B, X, [['2026-01-10', 'in', [[1, 150, 70]], A, 'MOVE'], ['2026-02-02', 'swap', [[1, -120, 240], [0, 1, 240]]]])]);
  assert.deepEqual(plain(r).sort((a, b) => a[2] - b[2]), [['2026-02-02', '2025-06-01', 20, 40, 10, 30, false], ['2026-02-02', '2024-01-02', 100, 200, 10, 190, true]]); assert.ok(r.questions.every((q) => q.coin !== r.coins.findIndex((c) => c.name === 'CAT'))); assert.equal(r.coins.find((c) => c.name === 'CAT').left, 80);
});
test('what an issuer keeps of a transfer is a small sale, and only that', () => {
  const r = usGains([report(A, X, [['2026-01-02', 'swap', [[0, -1, 10], [1, 1000, 10]]], ['2026-01-10', 'out', [[1, -1000, 10]], B, 'MOVE']]), report(B, X, [['2026-01-10', 'in', [[1, 990, 9.9]], A, 'MOVE']])]);
  assert.deepEqual(plain(r).map((s) => [s[2], s[3], s[4]]), [[10, 0.1, 0.1]]); assert.equal(r.coins.find((c) => c.name === 'CAT').left, 990);
});
test('two of your wallets trading with each other sell nothing', () => {
  const r = usGains([report(A, X, [['2025-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-01-10', 'swap', [[1, -100, 70], [0, 35, 70]], null, 'T']]), report(B, X, [['2026-01-01', 'in', [[0, 40, 80]], 'rExchange'], ['2026-01-10', 'swap', [[1, 100, 70], [0, -35, 70]], null, 'T'], ['2026-02-01', 'swap', [[1, -100, 90], [0, 45, 90]]]])], { [from]: { is: 'day' } });
  assert.deepEqual(plain(r), [['2026-02-01', '2025-01-02', 100, 90, 10, 80, true]]);
});
test('paying your other wallet in a different token is a swap', () => {
  const r = usGains([report(A, ['XRP'], [['2026-01-01', 'in', [[0, 100, 200]], 'rExchange'], ['2026-01-10', 'out', [[0, -100, 220]], B, 'T']]), report(B, ['CAT'], [['2026-01-10', 'in', [[0, 9, 215]], A, 'T']])], { [from]: { is: 'day' } });
  assert.deepEqual(plain(r, 'XRP').map((s) => s.slice(3, 6)), [[220, 200, 20]]); assert.equal(r.coins.find((c) => c.name === 'CAT').left, 9);
});
test('an escrow between your own wallets keeps the cost and date', () => {
  const r = usGains([report(A, ['XRP'], [['2026-01-01', 'in', [[0, 100, 200]], 'rExchange'], ['2026-01-10', 'out', [[0, -100, 220]], B, 'E1']]), report(B, X, [['2026-02-10', 'in', [[0, 100, 250]], A, 'E2'], ['2026-03-01', 'swap', [[0, -100, 300], [1, 1, 300]]]])], { [from]: { is: 'day' } });
  assert.deepEqual(plain(r, 'XRP'), [['2026-03-01', '2026-01-01', 100, 300, 200, 100, false]]); assert.equal(r.open, 0);
});
test('nothing given to it is changed', () => { const a = [funded(away)], was = JSON.stringify(a); usGains(a, { [from]: { is: 'day' } }); assert.equal(JSON.stringify(a), was); });
test('adds up the two parts of the form for one year, and counts what is missing', () => {
  const line = (year, long, proceeds, basis) => ({ year, long, proceeds, basis, gain: basis === null ? null : Math.round((proceeds - basis) * 100) / 100 });
  assert.deepEqual(form8949([line('2026', false, 10.1, 5.2), line('2026', false, 1, 3), line('2026', true, 100, 40), line('2026', null, 7, null), line('2026', null, null, null), line('2025', true, 9, 9)], '2026'),
    { short: { count: 2, proceeds: 11.1, basis: 8.2, gain: 2.9 }, long: { count: 1, proceeds: 100, basis: 40, gain: 60 }, missing: 2 });
});
test('when two of your wallets read one swap at different prices, dollars beat XRP', () => {
  const d = { name: 'RLUSD', issuer: 'rIssuer', kind: 'coins', ties: true }, a = report(A, ['XRP'], [['2026-01-01', 'in', [[0, 100, 200]], 'rExchange'], ['2026-01-10', 'out', [[0, -100, 220]], B, 'T']]), b = { ...report(B, ['XRP'], [['2026-01-10', 'in', [[0, 215, 215]], A, 'T']]), coins: [d] };
  assert.deepEqual(plain(usGains([a, b], { [from]: { is: 'day' } }), 'XRP').map((s) => s.slice(3, 6)), [[215, 200, 15]]);
});
test('the page\'s invented example has every transaction once, and works out fully once its questions are answered', async () => {
  const { readFile } = await import('node:fs/promises'), d = JSON.parse(await readFile(new URL('../public/us-example.json', import.meta.url))); assert.equal(new Set(d.events.map((e) => e.hash)).size, d.events.length);
  const blank = usGains([d]); assert.deepEqual(blank.questions.map((q) => [q.dir, q.units, q.times]), [['in', 3000, 2], ['out', 700, 1]]);
  const done = usGains([d], { 'in|An exchange|XRP': { is: 'paid', usd: 1500, on: '2021-03-04' }, 'out|Another wallet|XRP': { is: 'mine' } }); assert.ok(done.coins.every((c) => c.status === 'ok'), JSON.stringify(done.coins)); assert.ok(done.sales.some((s) => s.acquired === 'VARIOUS') && done.sales.some((s) => s.long) && done.sales.some((s) => !s.long));
});
test('coins bought on the same day go in the order they were bought, even when moved in from another wallet', () => {
  const a = report(A, X, [['2026-01-02T15:00:00Z', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-01-02T17:00:00Z', 'in', [[1, 100, 30]], B, 'M'], ['2026-01-03', 'swap', [[1, -100, 60], [0, 1, 60]]]]), b = report(B, X, [['2026-01-02T14:00:00Z', 'swap', [[0, -1, 50], [1, 100, 50]]], ['2026-01-02T17:00:00Z', 'out', [[1, -100, 30]], A, 'M']]);
  for (const list of [[a, b], [b, a]]) assert.deepEqual(plain(usGains(list)), [['2026-01-03', '2026-01-02', 100, 60, 50, 10, false]]); // whichever wallet is given first
});
test('a coin whose record doesn\'t add up in one wallet isn\'t worked out in any, and a pool\'s name is taken from wherever it is known', () => {
  const a = report(A, X, [['2026-01-02', 'swap', [[0, -1, 10], [1, 100, 10]]], ['2026-01-03', 'swap', [[1, -100, 60], [0, 1, 60]]]]), b = report(B, X, [['2026-01-02', 'swap', [[0, -1, 10], [1, 5, 10]]]]); b.coins[1].ties = false; assert.equal(state(usGains([a, b]), 'CAT'), 'gap');
  const s = (name) => ({ name, issuer: 'rPool', kind: 'shares', ties: true }); assert.equal(usGains([{ ...a, coins: [a.coins[0], s('Pool shares')] }, { ...b, coins: [b.coins[0], s('XRP / CAT')] }]).coins[1].name, 'XRP / CAT');
});
test('an issuer\'s cut is a sale however large, and nobody is asked about it', () => {
  const r = usGains([report(A, X, [['2026-01-02', 'swap', [[0, -1, 1000], [1, 1000, 1000]]], ['2026-01-10', 'out', [[1, -1000, 1000]], B, 'MOVE']]), report(B, X, [['2026-01-10', 'in', [[1, 900, 900]], A, 'MOVE']])]); assert.deepEqual(plain(r).map((s) => s.slice(2, 6)), [[100, 100, 100, 0]]); assert.ok(!r.questions.some((q) => q.dir === 'out')); assert.equal(r.open, 0);
});
test('one amount typed for several arrivals is spread over the coins', () => {
  const r = usGains([report(A, X, [['2026-01-01', 'in', [[0, 10, 20]], 'rExchange'], ['2026-01-05', 'in', [[0, 30, 90]], 'rExchange'], ['2026-02-01', 'swap', [[0, -10, 100], [1, 1, 100]]]])], { [from]: { is: 'paid', usd: 40, on: '2022-01-01' } }); assert.deepEqual(plain(r, 'XRP')[0].slice(3, 6), [100, 10, 90]); assert.equal(r.coins[0].leftCost, 30);
});
test('coins given away can\'t come back as your own', () => assert.equal(state(usGains([funded(away, ['2026-04-01', 'in', [[0, 300, 750]], 'rOther'])], { [from]: { is: 'day' }, [to]: { is: 'gift' }, 'in|rOther|XRP': { is: 'back' } }), 'XRP'), 'short'));
test('a cent that can\'t be split goes to one side only', () => {
  const r = usGains([report(A, X, [['2025-01-02', 'swap', [[0, -1, 1], [1, 1, 1]]], ['2026-01-20', 'swap', [[0, -1, 1], [1, 1, 1]]], ['2026-06-01', 'swap', [[1, -2, 1.01], [0, 1, 1.01]]]])]); assert.equal(Math.round(plain(r).reduce((t, s) => t + s[3], 0) * 100), 101);
});
test('coins that only arrived aren\'t asked about, and income is listed newest first', () => {
  const r = usGains([report(A, ['XRP', 'DOG'], [['2026-01-01', 'in', [[0, 10, 20]], 'rExchange'], ['2026-01-05', 'in', [[0, 10, 30]], 'rExchange'], ['2026-01-06', 'in', [[1, 10, 30]], 'rSpam'], ['2026-02-01', 'out', [[0, -20, 100]], 'rShop']])], { [from]: { is: 'earned' } }); assert.deepEqual(r.questions.map((q) => q.who), ['rShop', 'rExchange']); assert.deepEqual(r.income.map((i) => i.usd), [30, 20]);
});
test('two lots bought on the same typed day go in the order they arrived, even after moving between wallets', () => {
  const r = [report(A, X, [['2026-01-02', 'in', [[0, 10, 30]], 'rLater'], ['2026-01-03', 'in', [[0, 10, 30]], B, 'M'], ['2026-02-01', 'swap', [[0, -10, 100], [1, 1, 100]]]]), report(B, X, [['2026-01-01', 'in', [[0, 10, 30]], 'rFirst'], ['2026-01-03', 'out', [[0, -10, 30]], A, 'M']])], on = '2020-08-15';
  assert.deepEqual(plain(usGains(r, { 'in|rFirst|XRP': { is: 'paid', usd: 10, on }, 'in|rLater|XRP': { is: 'paid', usd: 50, on } }), 'XRP').map((s) => s[4]), [10]);
});

// --- exchange files: an account at an exchange is one more place coins are held, earliest bought going first (Treas. Reg. 1.1012-1(j)(3))
const K = 'rKrakenHot', row = (at, kind, units, usd = null, more = {}) => ({ id: `K${++n}`, at: at.length > 10 ? at : `${at}T15:00:00Z`, kind, units, usd, fee: 0, feeUsd: 0, ...more });
const kraken = (...rows) => ({ name: 'Kraken', file: 'ledgers.csv', rows });
const xrp = (r) => plain(r, 'XRP').map((s) => s.slice(1));
test('XRP withdrawn from an exchange brings what it cost there and when it was bought', () => {
  const f = kraken(row('2024-03-01', 'buy', 100, 50), row('2025-06-01', 'buy', 200, 400), row('2026-01-10T10:00:00Z', 'out', 150));
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 150, 450]], K], ['2026-02-01', 'swap', [[0, -150, 300], [1, 1000, 300]]]])], {}, [f]);
  assert.deepEqual(r.questions, []); assert.deepEqual(xrp(r).sort((a, b) => b[1] - a[1]), [['2024-03-01', 100, 200, 50, 150, true], ['2025-06-01', 50, 100, 100, 0, false]]);
  assert.deepEqual(r.files.map(({ rows, ...f }) => f), [{ name: 'Kraken', file: 'ledgers.csv', bought: 2, sold: 0, out: 1, traced: 1, in: 0, back: 0, early: 0 }]);
});
test('the exchange\'s withdrawal fee is a small sale of the earliest coins there', () => {
  const f = kraken(row('2024-03-01', 'buy', 100, 50), row('2026-01-10T10:00:00Z', 'out', 50, null, { fee: 1, feeUsd: 2 }));
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 50, 100]], K]])], {}, [f]);
  assert.deepEqual(xrp(r), [['2024-03-01', 1, 2, 0.5, 1.5, true]]); assert.equal(r.sales[0].fee, 'Kraken'); assert.deepEqual([r.coins[0].left, r.coins[0].leftCost], [50, 25]);
});
test('sales on the exchange use up its earliest coins, and are left to the exchange\'s own form', () => {
  const f = kraken(row('2024-03-01', 'buy', 100, 50), row('2025-03-01', 'buy', 100, 300), row('2025-08-01', 'sell', 100, 280), row('2026-01-10T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 100, 200]], K], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])], {}, [f]);
  assert.deepEqual(xrp(r), [['2025-03-01', 100, 250, 300, -50, false]]); assert.equal(r.files[0].sold, 1);
});
test('coins sent to the exchange keep their cost there, and bring it back', () => {
  const f = kraken(row('2025-05-01T12:10:00Z', 'in', 100), row('2026-01-10T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2025-04-01', 'in', [[0, 100, 90]], 'rFriend'], ['2025-05-01T12:00:00Z', 'out', [[0, -100, 95]], K], ['2026-01-10T10:05:00Z', 'in', [[0, 100, 200]], K], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])],
    { 'in|rFriend|XRP': { is: 'paid', usd: 10, on: '2023-01-01' } }, [f]);
  assert.deepEqual(r.questions.map((q) => q.key), ['in|rFriend|XRP']); assert.deepEqual(xrp(r), [['2023-01-01', 100, 250, 10, 240, true]]); assert.deepEqual([r.files[0].in, r.files[0].back], [1, 1]);
});
test('an arrival that matches no withdrawal by amount and time is still asked about', () => {
  const f = kraken(row('2024-03-01', 'buy', 300, 150), row('2026-01-10T10:00:00Z', 'out', 100), row('2026-03-01T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 99, 200]], K], ['2026-02-20T10:05:00Z', 'in', [[0, 100, 200]], K]])], {}, [f]);
  assert.equal(r.files[0].traced, 0); assert.equal(r.questions.length, 0); // nothing sold yet, so nothing to ask
  const s = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 99, 200]], K], ['2026-02-20T10:05:00Z', 'in', [[0, 100, 200]], K], ['2026-04-01', 'swap', [[0, -199, 400], [1, 1, 400]]]])], {}, [f]);
  assert.deepEqual(s.questions.map((q) => [q.key, q.units, q.times]), [['in|rKrakenHot|XRP', 199, 2]]);
});
test('a withdrawal of coins bought before the file begins is asked about instead', () => {
  const f = kraken(row('2026-01-01', 'buy', 50, 100), row('2026-01-10T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 100, 200]], K], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])], { 'in|rKrakenHot|XRP': { is: 'paid', usd: 30, on: '2022-01-01' } }, [f]);
  assert.deepEqual(r.questions.map((q) => q.answered), [true]); assert.deepEqual([r.files[0].traced, r.files[0].early], [0, 1]); assert.deepEqual(xrp(r), [['2022-01-01', 100, 250, 30, 220, true]]);
});
test('two withdrawals of the same amount go to the arrivals nearest in time, one each', () => {
  const f = kraken(row('2024-01-01', 'buy', 100, 10), row('2025-01-01', 'buy', 100, 500), row('2026-01-10T10:00:00Z', 'out', 100), row('2026-01-11T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2026-01-10T10:02:00Z', 'in', [[0, 100, 200]], K], ['2026-01-11T10:03:00Z', 'in', [[0, 100, 200]], K], ['2026-01-20', 'swap', [[0, -100, 250], [1, 1000, 250]]]])], {}, [f]);
  assert.equal(r.files[0].traced, 2); assert.deepEqual(xrp(r), [['2024-01-01', 100, 250, 10, 240, true]]);
});
test('a withdrawal with only a date matches an arrival any time that day, and one naming a wallet only that wallet', () => {
  const f = kraken(row('2024-01-01', 'buy', 300, 30), row('2026-01-10T17:00:00Z', 'out', 100, null, { loose: true }), row('2026-01-12T10:00:00Z', 'out', 100, null, { to: B }), row('2026-01-12T10:00:00Z', 'out', 100, null, { to: A }));
  const r = usGains([report(A, X, [['2026-01-10T13:00:00Z', 'in', [[0, 100, 200]], K], ['2026-01-12T10:01:00Z', 'in', [[0, 100, 200]], K]]), report(B, X, [['2026-01-12T10:02:00Z', 'in', [[0, 100, 200]], K]])], {}, [f]);
  assert.equal(r.files[0].traced, 3); const g = usGains([report(A, X, [['2026-01-10T13:00:00Z', 'in', [[0, 100, 200]], K]])], {}, [kraken(row('2024-01-01', 'buy', 300, 30), row('2026-01-10T17:00:00Z', 'out', 100))]); assert.equal(g.files[0].traced, 0);
});
test('a withdrawal is only matched with an arrival, and a deposit with a departure', () => {
  const f = kraken(row('2026-01-10T10:05:00Z', 'in', 100));
  const r = usGains([report(A, X, [['2026-01-10T10:00:00Z', 'in', [[0, 100, 200]], K], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])], { 'in|rKrakenHot|XRP': { is: 'paid', usd: 30, on: '2022-01-01' } }, [f]);
  assert.equal(r.files[0].back, 0); assert.deepEqual(xrp(r), [['2022-01-01', 100, 250, 30, 220, true]]);
});
test('a withdrawal naming a wallet goes to that one even when another\'s arrival is nearer in time', () => {
  const f = kraken(row('2024-01-01', 'buy', 100, 10), row('2026-01-10T10:00:00Z', 'out', 100, null, { to: B }));
  const r = usGains([report(A, X, [['2026-01-10T10:01:00Z', 'in', [[0, 100, 200]], K]]), report(B, X, [['2026-01-10T10:30:00Z', 'in', [[0, 100, 200]], K], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])], { 'in|rKrakenHot|XRP': { is: 'day' } }, [f]);
  assert.deepEqual(xrp(r), [['2024-01-01', 100, 250, 10, 240, true]]);
});
test('an arrival can be the withdrawal less the fee, when the exchange counts the fee in the amount', () => {
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 99.8, 200]], K]])], {}, [kraken(row('2024-01-01', 'buy', 100, 10), row('2026-01-10T10:00:00Z', 'out', 100, null, { fee: 0.2, feeUsd: 0.4 }))]);
  assert.equal(r.files[0].traced, 1); assert.deepEqual(r.coins[0].left, 99.8);
});
test('an arrival nearer in time wins, even when it comes later in the list', () => {
  const f = kraken(row('2024-01-01', 'buy', 100, 10), row('2026-01-10T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2026-01-10T09:30:00Z', 'in', [[0, 100, 200]], K, 'EARLY'], ['2026-01-10T10:01:00Z', 'in', [[0, 100, 200]], K, 'NEAR'], ['2026-02-01', 'swap', [[0, -200, 500], [1, 1000, 500]]]])], {}, [f]);
  assert.deepEqual(r.questions.flatMap((q) => q.items.map((i) => i.hash)), ['EARLY']);
});
test('two withdrawals can\'t both be one arrival', () => {
  const f = kraken(row('2024-01-01', 'buy', 300, 30), row('2026-01-10T10:00:00Z', 'out', 100), row('2026-01-10T10:05:00Z', 'out', 100));
  assert.equal(usGains([report(A, X, [['2026-01-10T10:06:00Z', 'in', [[0, 100, 200]], K]])], {}, [f]).files[0].traced, 1);
});
test('a withdrawal that can\'t also pay its fee from the file\'s coins took coins bought before the file begins', () => {
  const r = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 100, 200]], K]])], {}, [kraken(row('2024-01-01', 'buy', 100, 10), row('2026-01-10T10:00:00Z', 'out', 100, null, { fee: 1, feeUsd: 2 }))]);
  assert.deepEqual([r.files[0].traced, r.files[0].early], [0, 1]);
});
test('a fee with no price, or withdrawn coins with no price, leave XRP not worked out', () => {
  const fee = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 50, 100]], K]])], {}, [kraken(row('2024-03-01', 'buy', 100, 50), row('2026-01-10T10:00:00Z', 'out', 50, null, { fee: 1, feeUsd: null }))]);
  const cost = usGains([report(A, X, [['2026-01-10T10:05:00Z', 'in', [[0, 50, 100]], K], ['2026-02-01', 'swap', [[0, -50, 250], [1, 1000, 250]]]])], {}, [kraken(row('2024-03-01', 'buy', 100, null), row('2026-01-10T10:00:00Z', 'out', 50))]);
  assert.deepEqual([fee.coins[0].status, cost.coins[0].status], ['price', 'price']);
});
test('a withdrawal to somewhere the page can\'t see can come back later as your own, with its cost', () => {
  const f = kraken(row('2024-01-01', 'buy', 100, 10), row('2025-06-01T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2025-09-01', 'in', [[0, 100, 200]], 'rOther'], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])], { 'in|rOther|XRP': { is: 'back' } }, [f]);
  assert.deepEqual(xrp(r), [['2024-01-01', 100, 250, 10, 240, true]]);
});
test('coins sent somewhere of yours and deposited at the exchange later keep their cost there', () => {
  const f = kraken(row('2025-06-01T10:00:00Z', 'in', 100), row('2026-01-10T10:00:00Z', 'out', 100));
  const r = usGains([report(A, X, [['2025-04-01', 'in', [[0, 100, 90]], 'rFriend'], ['2025-05-01', 'out', [[0, -100, 95]], 'rOther'], ['2026-01-10T10:05:00Z', 'in', [[0, 100, 200]], K], ['2026-02-01', 'swap', [[0, -100, 250], [1, 1000, 250]]]])],
    { 'in|rFriend|XRP': { is: 'paid', usd: 10, on: '2023-01-01' }, 'out|rOther|XRP': { is: 'mine' } }, [f]);
  assert.deepEqual(xrp(r), [['2023-01-01', 100, 250, 10, 240, true]]);
});

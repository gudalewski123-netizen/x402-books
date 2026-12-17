import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeBoard, stateAt } from '../src/board.js';
import { makePrices, savedPrices } from '../src/prices.js';
import { withServer, ME, BUYER } from './helpers.js';

const iso = (ms) => new Date(ms).toISOString().slice(0, 10), DAY = 86_400_000, LAST = Date.parse('2026-12-14');
const weeks = (n) => Array.from({ length: n }, (_, i) => iso(LAST - (n - 1 - i) * 7 * DAY));
const A = 'rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3', TOKEN = { currency: 'ABC', issuer: BUYER };
const pool = (amm, points, coin = TOKEN) => ({ amm, coin, points });
// XRP closed at $1 every day until Sunday 13 December, then $2. A Monday reading is taken as that Monday starts, so it uses Sunday's close, not Monday's.
const prices = makePrices(Array.from({ length: 200 }, (_, i) => [(LAST + (3 - i) * DAY) / 1000, 0, 0, 0, i === 3 ? '9' : i < 5 ? '2' : '1']));
const live = (states, { fail } = {}) => { const asked = []; return Object.assign(async (m, p) => {
  asked.push([m, p]); if (fail?.(m, p)) return { error: 'noNetwork' };
  if (m === 'ledger') return { ledger_index: 900, ledger: { close_time_iso: p.at ?? '2026-12-17T06:00:00Z' } };
  if (m === 'ledger_index') return { ledger_index: 500 };
  const s = states[p.amm_account]; return s ? { amm: { amount: String(s[0] * 1e6), amount2: { ...TOKEN, value: String(s[1]) }, lp_token: { value: String(s[2]) } } } : { error: p.amm_account === BUYER ? 'actNotFound' : 'actMalformed' };
}, { asked }); };
const five = (a, b = a) => [a, a, a, a, b]; // five Mondays

test('a pool counts if it was big when the period started, however small it is now', () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool('fell', five([10000, 10000, 10000], [10, 10000000, 10000])), pool('grew', five([9999, 1, 1], [500000, 1, 1])), pool('new', [null, null, null, [90000, 1, 1], [90000, 1, 1]])] }, prices);
  const { periods: [p] } = b.table(); assert.equal(p.weeks, 4); assert.equal(p.from, '2026-11-16'); assert.deepEqual(p.rows.map((r) => r.amm), ['fell']); assert.equal(p.ahead, 0); assert.equal(p.counted, 1);
  assert.ok(p.rows[0].versus < -0.9);
});
test('periods longer than the history are left out', () => { 
  for (const [n, want] of [[14, [4, 13]], [13, [4]], [4, []]]) assert.deepEqual(makeBoard({ dates: weeks(n), pools: [] }, prices).table().periods.map((p) => p.weeks), want);
  const [p] = makeBoard({ dates: weeks(5), pools: [] }, prices).table().periods; assert.equal(p.counted, 0); assert.equal(p.middle, null);
});
test('the middle result is the one in the middle, or halfway between the two in the middle', () => {
  const ends = [0.5, 0.8, 1.25, 1].map((g, i) => pool(`p${i}`, five([20000, 20000, 20000], [20000, 20000, 20000 / g]))), middle = (n) => makeBoard({ dates: weeks(5), pools: ends.slice(0, n) }, prices).table().periods[0].middle;
  assert.equal(middle(1), -0.5); assert.equal(middle(2), -0.35); assert.equal(middle(3), -0.2); assert.equal(middle(4), -0.1);
});
test('a result too small to show is plain zero, not minus zero', () => { const [r] = makeBoard({ dates: weeks(5), pools: [pool(A, five([20000, 20000, 20000], [20000, 20000, 20000.1]))] }, prices).table().periods[0].rows; assert.ok(Object.is(r.versus, 0)); });
test('rows are biggest first, and say what $1,000 became', () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool('small', five([20000, 20000, 20000])), pool('big', five([30000, 30000, 30000], [15000, 60000, 24000]))] }, prices), { periods: [p] } = b.table();
  assert.deepEqual(p.rows.map((r) => r.amm), ['big', 'small']); const [r] = p.rows;
  // Fees 25%, and a token at a quarter of its old price: exactly level with holding. 500 XRP at $2 and 500 tokens at 50 cents.
  assert.equal(r.fees, 0.25); assert.equal(r.moves, -0.2); assert.equal(r.versus, 0); assert.deepEqual([r.pool, r.held, r.xrp], [1250, 1250, 2000]); assert.equal(r.size, 60000); assert.equal(r.name, 'ABC'); assert.equal(r.issuer, BUYER);
  assert.equal(p.middle, 0); assert.equal(p.ahead, 0);
});
test('reading the ledger again moves every pool to the same new moment', async () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool(A, five([20000, 20000, 20000]))] }, prices), call = live({ [A]: [40000, 40000, 20000] }); assert.equal(b.table().at, '2026-12-14T00:00:00Z');
  await b.refresh(call, async () => prices); const t = b.table(); assert.equal(t.at, '2026-12-17T06:00:00Z'); assert.equal(t.periods[0].rows[0].fees, 1); assert.ok(call.asked.filter(([m]) => m === 'amm_info').every(([, p]) => p.ledger_index === 900));
});
test('a pool that has closed is listed as closed and left out of the count', async () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool(A, five([20000, 20000, 20000])), pool(ME, five([30000, 1, 1])), pool(BUYER, five([30000, 1, 1])), pool('rrrrrrrrrrrrrrrrrrrrBZbvji', five([30000, 1, 1]))] }, prices); await b.refresh(live({ [A]: [20000, 20000, 19000], rrrrrrrrrrrrrrrrrrrrBZbvji: [0, 0, 0] }), async () => prices);
  const { periods: [p] } = b.table(); assert.equal(p.counted, 1); assert.equal(p.ahead, 1); assert.equal(p.closed, 3); const gone = p.rows.find((r) => r.amm === ME); assert.equal(gone.closed, true); assert.equal(gone.versus, null);
});
test('a half-failed reading is thrown away, so pools are never compared at different times', async () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool(A, five([20000, 20000, 20000])), pool(ME, five([20000, 20000, 20000]))] }, prices), before = JSON.stringify(b.table());
  await assert.rejects(b.refresh(live({ [A]: [40000, 40000, 20000] }, { fail: (m, p) => p.amm_account === ME }), async () => prices)); assert.equal(JSON.stringify(b.table()), before);
  await assert.rejects(b.refresh(live({ [A]: [1, 1, 1], [ME]: [1, 1, 1] }), async () => makePrices([])), /price/); assert.equal(JSON.stringify(b.table()), before);
});
test('a server that answers without a ledger number or a time changes nothing', async () => {
  for (const [method, answer] of [['ledger_index', {}], ['ledger', { ledger_index: 900 }], ['ledger', { error: 'noNetwork' }]]) {
    const b = makeBoard({ dates: weeks(5).slice(0, 3), pools: [pool(A, [[20000, 20000, 20000], [20000, 20000, 20000], [20000, 20000, 20000]])] }, prices), before = JSON.stringify(b.table()), good = live({ [A]: [20000, 20000, 10000] });
    await assert.rejects(b.refresh(async (m, p) => (m === method ? answer : good(m, p)), async () => prices), /did not answer/); assert.equal(JSON.stringify(b.table()), before);
  }
});
test('a reading taken just as a Monday begins adds that Monday, with new prices and each pool\'s own figures', async () => {
  const b = makeBoard({ dates: weeks(5).slice(0, 4), pools: [pool(A, Array(4).fill([20000, 20000, 20000])), pool(ME, Array(4).fill([30000, 30000, 30000]))] }, prices), base = live({ [A]: [20000, 20000, 10000], [ME]: [30000, 30000, 10000] });
  const newer = makePrices(Array.from({ length: 60 }, (_, i) => [(LAST + (3 - i) * DAY) / 1000, 0, 0, 0, '5'])); await b.refresh((m, p) => base(m, m === 'ledger' ? { ...p, at: '2026-12-14T00:00:00Z' } : p), async () => newer);
  const [a, c] = [b.pool(A), b.pool(ME)].map((h) => h.points.find((x) => x.date === '2026-12-14')); assert.deepEqual([a.g, c.g, a.usd], [2, 3, 5]);
  assert.deepEqual(b.pool(A).points.map((x) => x.date).slice(-3), ['2026-12-07', '2026-12-14', '2026-12-14'], 'the Monday itself, then now');
});
test('weeks that pass while the site is running are added to the history', async () => {
  const b = makeBoard({ dates: weeks(5).slice(0, 3), pools: [pool(A, [[20000, 20000, 20000], [20000, 20000, 20000], [20000, 20000, 20000]])] }, prices), call = live({ [A]: [20000, 20000, 10000] });
  await b.refresh(call, async () => prices); const h = b.pool(A); assert.deepEqual(h.points.map((x) => x.date), ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-17']);
  assert.deepEqual(call.asked.filter(([m]) => m === 'ledger_index').map(([, p]) => p.date), ['2026-12-07T00:00:00Z', '2026-12-14T00:00:00Z']);
});
test('every pool with a history can be picked, biggest now first, then the closed ones', async () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool(ME, five([500, 1, 1])), pool(A, five([100, 1, 1])), pool('rrrrrrrrrrrrrrrrrrrrBZbvji', five([300, 1, 1])), pool('late', [null, null, null, null, [900, 1, 1]])] }, prices);
  assert.deepEqual(b.table().list.map((p) => p.amm), [ME, 'rrrrrrrrrrrrrrrrrrrrBZbvji', A], 'one Monday isn\'t enough to draw a line');
  await b.refresh(live({ [A]: [400, 1, 1], rrrrrrrrrrrrrrrrrrrrBZbvji: [300, 1, 1], late: [900, 1, 1] }), async () => prices); assert.deepEqual(b.table().list.map((p) => [p.amm, p.closed]), [['late', false], [A, false], ['rrrrrrrrrrrrrrrrrrrrBZbvji', false], [ME, true]]);
});
test('one pool\'s history is enough to draw its chart', () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool(A, [null, null, [100, 100, 100], [100, 100, 100], [50, 200, 100]])] }, prices), h = b.pool(A);
  assert.equal(h.name, 'ABC'); assert.deepEqual(h.points, [{ date: '2026-11-30', g: 1, p: 1, usd: 1 }, { date: '2026-12-07', g: 1, p: 1, usd: 1 }, { date: '2026-12-14', g: 1, p: 0.25, usd: 2 }]); assert.equal(b.pool('nope'), null);
});
test('the site serves the page, the table and one pool, and says no to a pool it doesn\'t have', async () => {
  const board = makeBoard({ dates: weeks(5), pools: [pool(A, five([20000, 20000, 20000]))] }, prices);
  await withServer({ board }, async (u) => {
    assert.match(await (await fetch(`${u}/`)).text(), /<title>Did XRPL pools beat holding/); const r = await fetch(`${u}/api/board`); assert.equal((await r.json()).periods[0].rows.length, 1); assert.match(r.headers.get('cache-control'), /max-age/);
    assert.equal((await (await fetch(`${u}/api/board/${A}`)).json()).points.length, 5); assert.equal((await fetch(`${u}/api/board/${ME}`)).status, 404);
  });
});
test('the saved history is whole: every Monday, every pool, and no impossible readings', () => {
  const h = JSON.parse(readFileSync(new URL('../src/pool-history.json', import.meta.url))); assert.ok(h.pools.length > 200);
  h.dates.forEach((d, i) => { assert.equal(new Date(d).getUTCDay(), 1); if (i) assert.equal(Date.parse(d) - Date.parse(h.dates[i - 1]), 7 * DAY); });
  assert.equal(new Set(h.pools.map((p) => p.amm)).size, h.pools.length);
  for (const p of h.pools) { assert.equal(p.points.length, h.dates.length, p.amm); assert.ok(p.coin.issuer, p.amm); for (const s of p.points) assert.ok(s === null || (s.length === 3 && s.every((v) => v > 0 && Number.isFinite(v))), p.amm); }
  const { periods, list } = makeBoard(h, savedPrices).table(); assert.deepEqual(periods.map((p) => p.weeks), [4, 13, 26, 52, 104]); assert.ok(list.length > 200); assert.ok(periods.every((p) => p.counted > 50));
});
test('the XRP side is found whichever way round the ledger lists the pool', async () => {
  const tokens = { ...TOKEN, value: '7' }, at = (amount, amount2) => stateAt(async () => ({ amm: { amount, amount2, lp_token: { value: '3' } } }), A, 1);
  assert.deepEqual(await at('5000000', tokens), [5, 7, 3]); assert.deepEqual(await at(tokens, '5000000'), [5, 7, 3]);
});
test('a pool with no readings left to compare still has a chart that says it closed', async () => {
  const b = makeBoard({ dates: weeks(5), pools: [pool(A, five([20000, 20000, 20000]))] }, prices); await b.refresh(live({}), async () => prices); const h = b.pool(A); assert.equal(h.closed, true); assert.equal(h.points.at(-1).date, '2026-12-14');
});
test('the scoreboard is the front page, its old address still works with the pool and date kept, and payments has its own page', async () => {
  await withServer({ board: makeBoard({ dates: weeks(5), pools: [] }, prices) }, async (u) => {
    const ask = async (path) => { const r = await fetch(u + path, { redirect: 'manual' }); return [r.status, r.headers.get('location')]; };
    assert.deepEqual(await ask('/scoreboard'), [302, '/']); assert.deepEqual(await ask(`/scoreboard?pool=${A}&from=2025-06-16`), [302, `/?pool=${A}&from=2025-06-16`]); assert.deepEqual(await ask('/scoreboard?//example.com'), [302, '/?//example.com']);
    assert.match(await (await fetch(`${u}/payments`)).text(), /<title>x402 payments/);
  });
});
test('every page has the same menu, marks itself in it, and links only to pages that exist', async () => {
  await withServer({ board: makeBoard({ dates: weeks(5), pools: [] }, prices) }, async (u) => {
    const menus = await Promise.all(['', 'pools', 'us', 'swaps', 'tax', 'payments'].map(async (p) => [p, (await (await fetch(`${u}/${p}`)).text()).match(/<nav[^>]*>(.*)<\/nav>/)[1]]));
    for (const [p, menu] of menus) {
      assert.equal(menu.match(/href="([^"]*)" aria-current="page"/)[1], p || './'); assert.equal(menu.replace(' aria-current="page"', ''), menus[0][1].replace(' aria-current="page"', ''));
      for (const [, to] of menu.matchAll(/href="([^"]*)"/g)) assert.equal((await fetch(new URL(to, `${u}/`), { redirect: 'manual' })).status, 200, to);
    }
  });
});

// Twenty pools over 27 Mondays. Pool i earns i% in the first 13 weeks and then `after(i)`; its token's price falls to a quarter in the second 13 if `drop(i)`.
const twenty = (after, drop = () => false, n = 20, big = () => 20000) => Array.from({ length: n }, (_, i) => pool(`p${i}`, Array.from({ length: 27 }, (_, w) => {
  const g = w < 13 ? 1 : w < 26 ? 1 + i / 100 : (1 + i / 100) * (1 + after(i)), x = big(i, w); return drop(i) && w === 26 ? [x / 2, x * 2, x / g] : [x, x, x / g];
})));
test('past fees: pools are put in quarters by what they earned before, then judged on what came after', () => {
  const { past } = makeBoard({ dates: weeks(27), pools: twenty((i) => (i >= 15 ? 0.1 : i >= 10 ? 0.3 : 0), (i) => i >= 10 && i < 15).reverse() }, prices).table();
  assert.equal(past.weeks, 13); assert.equal(past.tests, 1); assert.equal(past.won, 1); assert.equal(past.from, weeks(27)[0]);
  // Lowest two quarters earned nothing more, so they were level, which isn't ahead. The third earned 30% and lost 20% to the price move: +4%. The top earned 10%.
  assert.deepEqual(past.quarters.map((q) => [q.count, q.ahead, q.middle, q.before, q.after, q.behind]), [[5, 0, 0, 0.02, 0, 0], [5, 0, 0, 0.07, 0, 0], [5, 5, 0.04, 0.12, 0.3, 0], [5, 5, 0.1, 0.17, 0.1, 0]]);
});
test('past fees: every Monday with three months either side is a test, and a tie isn\'t a win', () => {
  const flat = (n) => Array.from({ length: 20 }, (_, i) => pool(`p${i}`, Array(n).fill([20000, 20000, 20000]))), past = (n) => makeBoard({ dates: weeks(n), pools: flat(n) }, prices).table().past;
  assert.equal(past(30).tests, 4); assert.equal(past(30).won, 0); assert.equal(past(26), null, 'too short for one test');
  assert.equal(makeBoard({ dates: weeks(27), pools: twenty(() => 0, undefined, 19) }, prices).table().past, null, 'too few pools to split');
});
test('past fees: only pools big when they are sorted count, and one that closed next is left out and said', () => {
  const ps = twenty(() => 0.1, undefined, 22, (i, w) => (i === 0 && w === 13 ? 9999 : 20000)); ps[21].points[26] = null;
  const { past } = makeBoard({ dates: weeks(27), pools: ps }, prices).table(); assert.equal(past.quarters.reduce((n, q) => n + q.count, 0), 20); assert.equal(past.closed, 1);
  assert.equal(past.quarters[0].before, 0.035, 'pool 0 was too small that day, so the lowest six of the 21 are pools 1 to 6');
});
test('past fees: a pool more than 10% behind holding is counted as well behind', () => {
  const { past } = makeBoard({ dates: weeks(27), pools: twenty((i) => (i === 7 ? 0.2 : 0), (i) => i < 5 || i === 7 || i === 19) }, prices).table(); assert.deepEqual(past.quarters.map((q) => q.behind), [5, 0, 0, 1], 'pool 7 ended 4% behind, which isn\'t well behind');
});
test('past fees: each large pool is placed in a quarter by the last three months, using the newest reading', async () => {
  const b = makeBoard({ dates: weeks(27), pools: twenty((i) => i / 100) }, prices), place = (t, amm) => t.past.now.find((p) => p.amm === amm); assert.deepEqual(place(b.table(), 'p0'), { amm: 'p0', fees: 0, quarter: 0 }); assert.deepEqual(place(b.table(), 'p19'), { amm: 'p19', fees: 0.19, quarter: 3 });
  await b.refresh(live(Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}`, i === 5 ? [9000, 9000, 1] : i === 0 ? [20000, 20000, 5000] : [20000, 20000, 20000]]))), async () => prices);
  assert.equal(place(b.table(), 'p0').quarter, 3); assert.equal(place(b.table(), 'p0').fees, 3); assert.equal(place(b.table(), 'p5'), undefined, 'too small now');
});

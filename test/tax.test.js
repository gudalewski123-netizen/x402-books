import test from 'node:test';
import assert from 'node:assert/strict';
import { makePrices } from '../src/prices.js';
import { taxReport, matchShares, ukDay, taxYear } from '../src/tax.js';
import { ME, BUYER, RLUSD } from './helpers.js';
import { POOL, LP, ledger } from './pool-ledger.js';

const TODAY = '2026-12-16T12:00:00Z', rows = (days, i) => days.map((d) => [Date.parse(d[0]) / 1000, 0, 0, 0, d[i]]);
const prices = (...days) => makePrices(rows(days, 1), rows(days, 2)); // [day, dollars, pounds]
const join = (o = {}) => ({ type: 'AMMDeposit', date: '2025-06-02', shares: 100, xrp: -100, token: -100, pool: [1000, 1000, 1000], ...o });
const leave = (o = {}) => ({ type: 'AMMWithdraw', date: '2025-11-11', shares: -50, xrp: 50, token: 50, pool: [1000, 1000, 1000], ...o });
const report = (l, rates, o = {}) => taxReport(ME, { call: typeof l === 'function' ? l : ledger(l), prices: rates, at: TODAY, progress: new Map(), ...o });

// --- HMRC's own example, CRYPTO61680. Georgia puts in 50 A at £1.20 and 100 B at £0.60 for 10 pool tokens, so they cost £120.
// Later 5 of them bring back 25 A at £1.50 and 100 B at £0.50. That is £87.50, less half the cost, £60: a gain of £27.50.
const GEORGIA = { events: [join({ date: '2025-11-11', shares: 10, xrp: -50, token: -100, pool: [1000, 2000, 400] }), leave({ date: '2026-05-24', shares: -5, xrp: 25, token: 100, pool: [1000, 3000, 395] })], now: [1000, 3000, 395] };
const HERS = prices(['2025-11-11', 1.6, 1.2], ['2026-05-24', 2, 1.5]);
test('matches HMRC\'s example to the penny', async () => {
  const { rows: [out, into], years, complete } = await report(GEORGIA, HERS);
  assert.equal(into.kind, 'join'); assert.deepEqual(into.coins.map((c) => [c.name, c.units, c.gbp]), [['XRP', -50, 60], ['RLUSD', -100, 60]]); assert.equal(into.gbp, 120); assert.equal(into.gain, null);
  assert.equal(out.kind, 'leave'); assert.deepEqual(out.coins.map((c) => [c.units, c.gbp]), [[25, 37.5], [100, 50]]);
  assert.equal(out.gbp, 87.5); assert.equal(out.cost, 60); assert.equal(out.gain, 27.5); assert.equal(complete, true);
  assert.deepEqual(years, [{ year: '2026/27', joins: 0, given: 0, exits: 1, proceeds: 87.5, cost: 60, gain: 27.5, leftOut: 0 }, { year: '2025/26', joins: 1, given: 120, exits: 0, proceeds: 0, cost: 0, gain: 0, leftOut: 0 }]);
});
test('records how many coins each join entitled the wallet to, which the draft 2027 law needs', async () => {
  const { rows: [, into] } = await report(GEORGIA, HERS); assert.deepEqual(into.coins.map((c) => c.entitled), [25, 50]); // 10 of 400 shares
});

// --- matching shares: same day, then the next 30 days, then the average
const e = (day, shares, gbp) => ({ day, shares, gbp });
const costs = (...list) => matchShares(list).map((m) => m && Math.round(m.cost * 100) / 100);
test('average cost: two joins at £100 and £200 for 100 shares each, then half leave', () => assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-04-01', 100, 200), e('2025-07-01', -100, 180)), [null, null, 150]));
// 100 leave; 40 come back nine days later for £60, so 40 cost £60 and the other 60 cost the £1.50 average, £90. The £60 never joins the pool:
// the last 140 cost £210, not £270.
test('shares bought back within 30 days are matched first and stay out of the average', () => assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-04-01', 100, 200), e('2025-07-01', -100, 180), e('2025-07-10', 40, 60), e('2025-12-01', -100, 150)), [null, null, 150, null, 150]));
test('day 30 counts and day 31 does not', () => {
  assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-07-01', -50, 80), e('2025-07-31', 50, 90)), [null, 90, null]);
  assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-07-01', -50, 80), e('2025-08-01', 50, 90)), [null, 50, null]);
});
test('the same day comes before everything, whichever happened first', () => {
  assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-07-01', -50, 80), e('2025-07-01', 50, 90), e('2025-07-05', 50, 500)), [null, 90, null, null]);
  assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-07-01', 80, 160), e('2025-07-01', -50, 80)), [null, null, 100]);
});
test('an earlier exit takes the buy-back first', () => assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-07-01', -30, 1), e('2025-07-05', -30, 1), e('2025-07-10', 40, 80)), [null, 60, 40, null])); // 30 at £2, then 10 at £2 + 20 at £1
test('two exits on one day share that day\'s cost by size', () => assert.deepEqual(costs(e('2025-01-01', 100, 100), e('2025-07-01', -30, 1), e('2025-07-01', -10, 1), e('2025-07-10', 20, 60)), [null, 60, 20, null])); // 20 at £3 + 20 at £1 = £80

// HMRC's own matching examples, CRYPTO22252 to CRYPTO22256. Costs are in whole pounds there. The opening balance is an old purchase.
const whole = (...list) => matchShares(list).map((m) => m && Math.round(m.cost));
test('HMRC example 2, same day', () => { const [, a, , b] = matchShares([e('2024-01-01', 5000, 500), e('2025-06-23', -1000, 800), e('2025-06-23', 1600, 1000), e('2025-06-23', -500, 600)]); assert.equal(Math.round(a.cost + b.cost), 938); });
test('HMRC example 3, 30 days', () => assert.deepEqual(whole(e('2024-01-01', 2000, 1000), e('2025-03-31', -1000, 400), e('2025-04-20', -500, 150), e('2025-04-21', 700, 175), e('2025-04-28', 500, 100), e('2025-05-01', 500, 150), e('2025-12-01', -2200, 1)), [null, 235, 130, null, null, null, 1060]));
test('HMRC example 4, same day and average', () => { const m = matchShares([e('2024-01-01', 8000, 1000), e('2025-01-31', -5000, 500), e('2025-01-31', 4000, 320), e('2025-01-31', 1000, 75), e('2025-01-31', 1000, 70), e('2025-01-31', -2000, 142), e('2025-01-31', 500, 35)]); assert.equal(m[1].cost + m[5].cost, 562.5); });
test('HMRC example 5, 30 days and average', () => assert.deepEqual(whole(e('2024-01-01', 14000, 200000), e('2025-08-30', -4000, 160000), e('2025-09-11', 500, 17500), e('2025-12-01', -10500, 1)), [null, 67500, null, 150000]));
test('HMRC example 6, all three', () => assert.deepEqual(whole(e('2024-01-01', 100000, 300000), e('2025-07-31', 10000, 45000), e('2025-07-31', -30000, 150000), e('2025-08-05', -20000, 100000), e('2025-08-06', 50000, 225000), e('2025-08-07', -100000, 150000)), [null, null, 135000, 90000, null, 313636])); // HMRC rounds its own figure up to 313,637

// --- dates
test('UK time decides the day and the tax year', () => {
  assert.equal(ukDay('2026-04-05T23:30:00Z'), '2026-04-06'); assert.equal(ukDay('2026-01-05T23:30:00Z'), '2026-01-05');
  assert.equal(taxYear('2026-04-05'), '2025/26'); assert.equal(taxYear('2026-04-06'), '2026/27'); assert.equal(taxYear('2100-01-01'), '2099/00');
});
test('nothing from 6 April 2027 is worked out under the old rules', async () => {
  const events = [join(), leave({ date: '2027-04-05T22:30:00Z' }), leave({ date: '2027-04-05T23:30:00Z', shares: -20, xrp: 20, token: 20 })];
  const { rows: [after, before], notes } = await report({ events, now: [1000, 1000, 1000] }, prices(['2025-06-02', 1, 1], ['2027-04-05', 1, 1]), { at: '2027-05-01T00:00:00Z' });
  assert.equal(before.gain, 0); assert.equal(after.gain, null); assert.equal(after.gbp, 40); assert.match(notes.join(' '), /6 April 2027/);
});
// An exit just before the change, then a buy-back just after it. Which rules win isn't settled, so it isn't guessed.
test('an exit whose 30 days run past 6 April 2027 is not worked out if shares were bought back after it', async () => {
  const events = [join(), leave({ date: '2027-03-20' }), join({ date: '2027-04-10', shares: 10, xrp: -10, token: -10 })];
  const { rows: [, out] } = await report({ events, now: [1000, 1000, 1000] }, prices(['2025-06-02', 1, 1], ['2027-03-20', 1, 1], ['2027-04-10', 1, 1]), { at: '2027-05-01T00:00:00Z' }); assert.equal(out.gain, null);
});

// --- records that don't add up
test('shares that also moved some other way stop the gain being worked out, and it says why', async () => {
  const l = ledger({ events: [join(), leave()], now: [1000, 1000, 1000] });
  const call = async (m, p) => { const r = await l(m, p); if (m === 'account_lines') r.lines = r.lines.map((x) => (x.account === POOL ? { ...x, balance: '20' } : x)); return r; }; // 50 left by the records, 20 really there
  const r = await report(call, prices(['2025-06-02', 1, 1], ['2025-11-11', 1, 1])); assert.equal(r.rows[0].gain, null); assert.equal(r.rows[0].gbp, 100); assert.deepEqual([r.years[0].gain, r.years[0].proceeds, r.years[0].exits, r.years[0].leftOut], [0, 0, 1, 1]); assert.match(r.notes.join(' '), /some other way/); assert.equal(r.pools[0].status, 'moved');
});
test('shares held with no join on record are caught too', async () => {
  const r = await report({ events: [], now: [1000, 1000, 1000], extraLines: [{ account: POOL, currency: LP, balance: '7', limit: '0' }] }, prices()); assert.equal(r.rows.length, 0); assert.match(r.notes.join(' '), /some other way/);
});
test('a pool left long ago is found, even when the last exit closed it', async () => {
  const l = ledger({ events: [join({ type: 'AMMCreate', pool: [100, 100, 100] }), leave({ shares: -100, xrp: 100, token: 100, ledger: 150, pool: undefined })], now: [1, 1, 1] });
  const call = async (m, p) => l(m, m === 'amm_info' && p.ledger_index === 149 ? { ...p, ledger_index: 100 } : p);
  const r = await report(call, prices(['2025-06-02', 1, 1], ['2025-11-11', 1, 1.5])); assert.equal(r.pools[0].status, 'ok'); assert.equal(r.pools[0].left, true); assert.equal(r.rows[0].gain, 100); // £150 of XRP and £150 of RLUSD, less £200
});
test('failed tries and other people\'s joins are ignored', async () => {
  const other = ledger({ events: [join()], now: [1, 1, 1], wallet: BUYER }), [theirs] = (await other('account_tx', { tx_type: 'AMMDeposit', ledger_index_max: 900 })).transactions;
  const mine = ledger({ events: [join()], now: [1, 1, 1] }), [tried] = (await mine('account_tx', { tx_type: 'AMMDeposit', ledger_index_max: 900 })).transactions;
  const extraTxs = [{ ...theirs, hash: 'THEIRS' }, { ...tried, hash: 'FAILED', meta: { ...tried.meta, TransactionResult: 'tecAMM_FAILED', AffectedNodes: [] } }];
  const r = await report({ events: [join()], now: [1000, 1000, 1000], extraTxs }, prices(['2025-06-02', 1, 1])); assert.equal(r.rows.length, 1); assert.equal(r.pools[0].status, 'ok');
});

// 20 shares arrive by post and all 120 leave, so it ends at nothing, as it should. Only the step in the middle gives it away.
test('a gap in the middle is caught even when the end looks right', async () => {
  const l = ledger({ events: [join(), join({ date: '2025-07-01', shares: 20, xrp: 0, token: 0 }), leave({ shares: -120 })], now: [1000, 1000, 1000] });
  const call = async (m, p) => { const r = await l(m, p); if (m === 'account_tx') r.transactions = r.transactions.filter((t) => t.hash !== 'T1'); return r; };
  const r = await report(call, prices(['2025-06-02', 1, 1], ['2025-11-11', 1, 1])); assert.equal(r.rows.length, 2); assert.equal(r.pools[0].status, 'moved'); assert.equal(r.rows[0].gain, null);
});
test('coins clawed back by their issuer are not treated as an ordinary exit', async () => { const r = await report({ events: [join(), leave({ type: 'AMMClawback', by: BUYER })], now: [1000, 1000, 1000] }, prices(['2025-06-02', 1, 1], ['2025-11-11', 1, 1])); assert.equal(r.rows.length, 2); assert.equal(r.pools[0].status, 'moved'); });
test('warns that a recent exit can still change, but not an old one', async () => {
  const said = async (date) => (await report({ events: [join(), leave({ date })], now: [1000, 1000, 1000] }, prices(['2025-06-02', 1, 1], [date, 1, 1]))).notes.join(' '); assert.match(await said('2026-12-01'), /last 30 days/); assert.equal(await said('2026-11-01'), '');
});

// --- values
test('a pool with no XRP uses its official dollar, turned into pounds', async () => {
  const USDC = { currency: '5553444300000000000000000000000000000000', issuer: 'rGm7WCVp9gb4jZHWTEtGUr4dd74z2XuWhE' }, l = ledger({ events: [join({ xrp: 0 })], now: [1000, 1000, 1000] });
  const call = async (m, p) => { const r = await l(m, p); if (r.amm) r.amm.amount = { ...USDC, value: '1000' }; return r; };
  const r = await report(call, prices(['2025-06-02', 2, 1.5])); assert.deepEqual(r.rows[0].coins.map((c) => [c.name, c.gbp]), [['USDC', 0], ['RLUSD', 75]]);
});
// A pool of two ordinary tokens, 1,000 DROP and 4,000 FUZZY. DROP's own XRP pool holds 200 XRP to 100 DROP, so a DROP is worth 2 XRP, and here
// a FUZZY is a quarter of that. FUZZY has an XRP pool too, but it is shallow and out of line, so it isn't used.
const hex = (s) => Buffer.from(s).toString('hex').toUpperCase().padEnd(40, '0'), DROP = { currency: hex('DROP'), issuer: BUYER }, FUZZY = { currency: hex('FUZZY'), issuer: ME };
const twoTokens = (o = {}) => {
  const l = ledger({ events: [join({ xrp: 0, pool: [1, 4000, 1000] })], now: [1, 4000, 1000], token: FUZZY, wallet: BUYER }), xrpPool = (xrp, coin, held) => ({ amm: { amount: { ...coin, value: String(held) }, amount2: String(xrp * 1e6), lp_token: { value: '1' } } });
  return async (m, p) => {
    if (m === 'amm_info' && p.asset2) { assert.deepEqual(p.asset, { currency: 'XRP' }); assert.equal(p.ledger_index, 100); return (p.asset2.currency === DROP.currency ? o.drop : o.fuzzy) ?? (p.asset2.currency === DROP.currency ? xrpPool(200, DROP, 100) : xrpPool(5, FUZZY, 1)); }
    const r = await l(m, p); if (r.amm) r.amm.amount = { ...DROP, value: '1000' }; return r;
  };
};
const two = (o, more = {}) => taxReport(BUYER, { call: twoTokens(o), prices: prices(['2025-06-02', 1, 0.5]), at: TODAY, progress: new Map(), ...more });
test('a pool of two ordinary tokens is valued through the one with the deeper XRP pool', async () => { const r = await two(); assert.deepEqual(r.rows[0].coins.map((c) => [c.name, c.units, c.gbp]), [['DROP', 0, 0], ['FUZZY', -100, 25]]); }); // 100 x 2 XRP / 4 x 50p
test('when only one of the tokens has an XRP pool, that one is used', async () => { const r = await two({ drop: { error: 'actNotFound' } }); assert.equal(r.rows[0].coins[1].gbp, 250); }); // 100 x 5 XRP x 50p
test('with no XRP pool for either token there is no value, and a failed look-up is not mistaken for that', async () => {
  const none = await two({ drop: { error: 'actNotFound' }, fuzzy: { error: 'actNotFound' } }); assert.equal(none.rows[0].gbp, null); assert.equal(none.complete, true);
  const failed = await two({ drop: { error: 'noNetwork' } }); assert.equal(failed.complete, false); assert.deepEqual(failed.rows, []);
});
test('with no sterling price the amounts are kept and no value is made up', async () => {
  const r = await report({ events: [join(), leave()], now: [1000, 1000, 1000] }, prices()); assert.equal(r.rows[0].gbp, null); assert.equal(r.rows[0].gain, null); assert.equal(r.rows[0].coins[0].units, 50); assert.match(r.notes.join(' '), /sterling/);
});
test('every row foots, and totals are the rows added up', async () => {
  const events = [join({ xrp: -33.333333, token: -66.666667 }), ...Array.from({ length: 5 }, (_, i) => leave({ date: `2025-11-1${i}`, shares: -13.37, xrp: 7.7777 + i, token: 3.3333 }))];
  const r = await report({ events, now: [1000, 1000, 1000] }, prices(['2025-06-02', 1.1, 0.777], ...[0, 1, 2, 3, 4].map((i) => [`2025-11-1${i}`, 1, 0.5 + i / 7])));
  const cents = (v) => Math.round(v * 100), out = r.rows.filter((x) => x.kind === 'leave');
  for (const x of r.rows) assert.equal(cents(x.coins[0].gbp) + cents(x.coins[1].gbp), cents(x.gbp)); for (const x of out) assert.equal(cents(x.gain), cents(x.gbp) - cents(x.cost));
  assert.equal(cents(r.years[0].gain), out.reduce((t, x) => t + cents(x.gain), 0)); assert.equal(cents(r.years[0].gain), cents(r.years[0].proceeds) - cents(r.years[0].cost));
});

test('servers may list a pool\'s coins in either order', async () => {
  const l = ledger({ events: [join({ token: 0 }), leave({ xrp: 0, pool: [1000, 2000, 1000] })], now: [1, 1, 1] }); // 100 XRP in. 50 RLUSD out, when 2 RLUSD make 1 XRP.
  const call = async (m, p) => { const r = await l(m, p); if (r.amm && p.ledger_index === 101) [r.amm.amount, r.amm.amount2] = [r.amm.amount2, r.amm.amount]; return r; };
  const { rows: [out] } = await report(call, prices(['2025-06-02', 1, 1], ['2025-11-11', 1, 1])); assert.deepEqual(out.coins.map((c) => [c.name, c.units, c.gbp]), [['XRP', 0, 0], ['RLUSD', 50, 25]]);
  const pair = ledger({ events: [join({ xrp: 0, pool: [1, 4000, 1000] }), join({ xrp: 0, pool: [1, 4000, 1000], date: '2025-06-03' })], now: [1, 1, 1], token: FUZZY, wallet: BUYER });
  const flip = async (m, p) => { if (p.asset2) return p.asset2.currency === DROP.currency ? { amm: { amount: '200000000', amount2: { ...DROP, value: '100' }, lp_token: { value: '1' } } } : { error: 'actNotFound' }; const r = await pair(m, p); if (r.amm) { r.amm.amount = { ...DROP, value: '1000' }; if (p.ledger_index === 101) [r.amm.amount, r.amm.amount2] = [r.amm.amount2, r.amm.amount]; } return r; };
  const two = await taxReport(BUYER, { call: flip, prices: prices(['2025-06-02', 1, 0.5], ['2025-06-03', 1, 0.5]), at: TODAY, progress: new Map() }); assert.deepEqual(two.rows.map((x) => x.coins.map((c) => [c.name, c.gbp])), [[['DROP', 0], ['FUZZY', 25]], [['DROP', 0], ['FUZZY', 25]]]);
});

// --- reading the ledger
const MANY = { events: Array.from({ length: 12 }, (_, i) => join({ shares: 10, xrp: -10, token: -10, ledger: 100 + (i > 3 && i < 8 ? 4 : i) })), now: [1000, 1000, 1000] };
test('reads every page, even when a page ends in the middle of a ledger', async () => {
  for (const page of [1, 2, 3, 5]) { const r = await report({ ...MANY, page }, prices(['2025-06-02', 1, 1])); assert.equal(r.rows.length, 12, `page of ${page}`); assert.equal(r.pools[0].status, 'ok'); }
});
test('running out of time gives no half-finished figures, and the next try carries on', async () => {
  const l = ledger({ ...MANY, page: 2 }), asked = []; const progress = new Map();
  const call = async (m, p) => { if (m === 'account_tx' && p.tx_type === 'AMMDeposit') { asked.push(`${p.ledger_index_max}/${p.marker?.seq ?? ''}`); await new Promise((r) => setTimeout(r, 15)); } return l(m, p); };
  const first = await report(call, prices(['2025-06-02', 1, 1]), { maxMs: 25, progress }); assert.equal(first.complete, false); assert.deepEqual(first.rows, []); assert.deepEqual(first.years, []); assert.equal(first.readTo, '2025-06-02');
  const again = await report(call, prices(['2025-06-02', 1, 1]), { progress }); assert.equal(again.complete, true); assert.equal(again.rows.length, 12); assert.equal(new Set(asked).size, asked.length, 'read nothing twice'); assert.equal(progress.size, 0);
});
test('a ledger server that fails is an error, not an empty record', async () => { await assert.rejects(report({ events: [join()], now: [1, 1, 1], broken: ['account_tx'] }, prices()), /did not answer/); });
test('a wallet that never used a pool gets an empty, finished record', async () => { const r = await report({ events: [], now: [1, 1, 1] }, prices()); assert.equal(r.complete, true); assert.deepEqual([r.rows, r.years, r.pools, r.notes], [[], [], [], []]); });
test('too many joins and exits is said plainly', async () => { const r = await report({ ...MANY }, prices(), { maxEvents: 5 }); assert.equal(r.complete, true); assert.deepEqual(r.rows, []); assert.match(r.notes.join(' '), /more than 5/); });
test('it stops reading once there are too many, instead of reading them all', async () => { const l = ledger({ ...MANY, page: 1 }); await report(l, prices(), { maxEvents: 5 }); assert.ok(l.calls.filter((c) => c === 'account_tx').length <= 9); });
test('running out of time before anything is found is unfinished, not empty', async () => {
  const call = async (m) => (m === 'account_tx' ? { transactions: [], marker: { ledger: 50, seq: 1 } } : { ledger_index: 900, lines: [] }), r = await report(call, prices(), { maxMs: 20 }); assert.equal(r.complete, false);
});
test('unfinished reading is dropped after an hour, and only the latest 50 wallets are kept', async () => {
  const call = async (m) => { if (m === 'account_lines') return { ledger_index: 900, lines: [] }; return { transactions: [] }; }, progress = new Map([['old', { begun: Date.now() - 3_700_000 }], ...Array.from({ length: 50 }, (_, i) => [`w${i}`, { begun: Date.now() }])]);
  await taxReport(ME, { call, prices: prices(), at: TODAY, maxMs: 0, progress }); assert.ok(!progress.has('old')); assert.ok(!progress.has('w0')); assert.equal(progress.size, 50); assert.ok(progress.has(ME));
});
test('says when a wallet has too many tokens to read them all', async () => { const call = async (m) => (m === 'account_lines' ? { ledger_index: 900, lines: [], marker: 'more' } : { transactions: [] }); assert.match((await report(call, prices())).notes.join(' '), /too many tokens/); });
test('a server that ignores the type filter and sends everything gives the same answer', async () => {
  const l = ledger({ events: [join(), join({ type: 'Payment', date: '2025-07-01', shares: 20, xrp: 0, token: 0 })], now: [1000, 1000, 1000] }); // 20 shares sent by someone, not a join
  const call = async (m, p) => (m === 'account_tx' ? { transactions: [...(await l(m, { ...p, tx_type: 'Payment' })).transactions, ...(await l(m, { ...p, tx_type: 'AMMDeposit' })).transactions] } : l(m, p));
  const r = await report(call, prices(['2025-06-02', 1, 1], ['2025-07-01', 1, 1])); assert.equal(r.rows.length, 1); assert.equal(r.pools[0].status, 'moved');
});
test('a pool holding a kind of token it can\'t read is left out with a note, and the rest still works', async () => {
  const l = ledger({ events: [join()], now: [1000, 1000, 1000], extraLines: [{ account: BUYER, currency: LP, balance: '7', limit: '0' }] }), odd = { amm: { amount: '5', amount2: { mpt_issuance_id: 'AB', value: '9' }, lp_token: { value: '1' } } };
  const theirs = await report(async (m, p) => (m === 'amm_info' && p.amm_account === BUYER ? odd : l(m, p)), prices(['2025-06-02', 1, 1])); assert.deepEqual(theirs.pools.map((p) => p.status), ['ok', 'other']); assert.equal(theirs.rows.length, 1); assert.match(theirs.notes.join(' '), /1 pool holds a kind of token/);
  const joined = await report(async (m, p) => (m === 'amm_info' ? odd : l(m, p)), prices(['2025-06-02', 1, 1])); assert.equal(joined.complete, true); assert.deepEqual(joined.rows, []); assert.match(joined.notes.join(' '), /2 pools hold a kind of token/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { makePrices } from '../src/prices.js';
import { poolReport, remember } from '../src/pools.js';
import { ME, BUYER, RLUSD } from './helpers.js';

const POOL = 'rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3', LP = '03B245BE580EC4F4386A751C084489EC4B514A2F', JOINED = '2026-11-01', LEFT = '2026-11-15', TODAY = '2026-12-16T12:00:00Z';
const close = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what ?? ''} ${a} should be ${b}`);
const prices = (...days) => makePrices(days.map(([d, p]) => [Date.parse(d) / 1000, 0, 0, 0, p]));
const trust = (a, b, currency, was, now) => { // a's view of a trust line, stored the way the ledger does it: from the lower account's side
  const low = a < b, v = (x) => ({ currency, issuer: 'rrrrrrrrrrrrrrrrrrrrBZbvji', value: String(low ? x : -x) });
  const F = { Balance: v(now), LowLimit: { currency, issuer: low ? a : b, value: '0' }, HighLimit: { currency, issuer: low ? b : a, value: '0' } };
  return { F, prev: { Balance: v(was) } };
};

/**
 * A stand-in ledger holding one pool. Each event: { type, date, shares (change), xrp, token (change in the wallet's coins), pool: [xrp, token, all shares] }.
 * `now` is the pool today. Transactions are chained as on the real ledger: each names the one that changed the share line before it.
 */
function ledger({ events, now, token = RLUSD, wallet = ME, broken = [], extraLines = [], lineKept = false }) {
  let held = 0; const txs = new Map(), states = new Map([[900, now]]);
  events.forEach((e, i) => {
    const was = held; held = Math.round((held + e.shares) * 1e9) / 1e9; const L = 100 + i; states.set(L, e.pool);
    const fee = e.by === undefined ? 12 : 0, share = trust(wallet, POOL, LP, was, held), nodes = [];
    nodes.push(was === 0 && !(lineKept && i) ? { CreatedNode: { LedgerEntryType: 'RippleState', LedgerIndex: '1', NewFields: share.F } }
      : { ModifiedNode: { LedgerEntryType: 'RippleState', LedgerIndex: '1', FinalFields: share.F, PreviousFields: share.prev, PreviousTxnID: `T${i - 1}` } });
    nodes.push({ ModifiedNode: { LedgerEntryType: 'AccountRoot', LedgerIndex: '2', FinalFields: { Account: wallet, Balance: String(Math.round(1e12 + (e.xrp ?? 0) * 1e6) - fee) }, PreviousFields: { Balance: String(1e12) } } });
    if (e.token) { const t = token.issuer === wallet ? trust(wallet, POOL, token.currency, 0, e.token) : trust(wallet, token.issuer, token.currency, 1e6, 1e6 + e.token); nodes.push({ ModifiedNode: { LedgerEntryType: 'RippleState', LedgerIndex: '3', FinalFields: t.F, PreviousFields: t.prev } }); }
    txs.set(`T${i}`, { validated: true, ledger_index: L, close_time_iso: `${e.date}T10:00:00Z`, hash: `T${i}`, tx_json: { TransactionType: e.type, Account: e.by ?? wallet, Fee: '12' }, meta: { TransactionResult: 'tesSUCCESS', AffectedNodes: nodes } });
  });
  const calls = [];
  const call = async (method, p) => {
    calls.push(method); if (broken.includes(method)) return { error: 'noNetwork' };
    if (method === 'account_lines') return { ledger_index: 900, lines: [{ account: token.issuer, currency: token.currency, balance: '5', limit: '9' }, ...(held ? [{ account: POOL, currency: LP, balance: String(held), limit: '0' }] : []), ...extraLines] };
    if (method === 'ledger_entry') return { node: { PreviousTxnID: `T${events.length - 1}` } };
    if (method === 'tx') return txs.get(p.transaction) ?? { error: 'txnNotFound' };
    if (method === 'amm_info') {
      if (p.amm_account !== POOL) return { error: 'actMalformed' };
      const [x, t, all] = states.get(p.ledger_index);
      return { amm: { account: POOL, amount: String(Math.round(x * 1e6)), amount2: { ...token, value: String(t) }, lp_token: { currency: LP, issuer: POOL, value: String(all) }, trading_fee: 300 } };
    }
    throw new Error(method);
  };
  return Object.assign(call, { calls });
}
const join = (o = {}) => ({ type: 'AMMDeposit', date: JOINED, shares: 100, xrp: -100, token: -100, pool: [1000, 1000, 1000], ...o });
const report = (l, rates = prices([JOINED, 1], [LEFT, 1], ['2026-12-16', 0.25])) => poolReport(ME, { call: ledger(l), prices: rates, at: TODAY });

// Joined with 100 XRP + 100 RLUSD when XRP was $1: a tenth of the pool. XRP then falls to $0.25, so the pool holds 2,000 XRP + 500 RLUSD.
// A tenth is 200 XRP + 50 RLUSD = $100. Holding the coins gives 100 x 0.25 + 100 = $125.
test('with no fees, the whole difference is price moves', async () => {
  const { pools: [p], totals } = await report({ events: [join()], now: [2000, 500, 1000] });
  assert.equal(p.status, 'ok'); assert.deepEqual(p.usd, { now: 100, out: 0, held: 125, difference: -25, fees: 0, moves: -25, putThen: 200, outThen: 0 }); assert.equal(totals.difference, -25);
});
// Same, but trading fees have grown both sides by a tenth: 220 XRP + 55 RLUSD = $110, of which $10 is fees.
test('fees are the growth in the pool itself', async () => {
  const { pools: [p] } = await report({ events: [join()], now: [2200, 550, 1000] });
  assert.equal(p.usd.fees, 10); assert.equal(p.usd.moves, -25); assert.equal(p.usd.difference, -15); close(p.coins[0].now, 220); close(p.coins[1].now, 55);
});
// Pool grows a tenth from fees (1,100 + 1,100). Half the shares leave with 55 + 55, of which 5 + 5 is fees. The other half stays worth 55 + 55.
test('fees already taken out still count', async () => {
  const out = { type: 'AMMWithdraw', date: LEFT, shares: -50, xrp: 55, token: 55, pool: [1045, 1045, 950] };
  const { pools: [p] } = await report({ events: [join(), out], now: [1045, 1045, 950] }, prices([JOINED, 1], [LEFT, 1], ['2026-12-16', 1]));
  assert.deepEqual(p.usd, { now: 110, out: 110, held: 200, difference: 20, fees: 20, moves: 0, putThen: 200, outThen: 110 });
});
// 210 RLUSD and no XRP goes into a 1,000 + 1,000 pool, which makes 100 new shares (the square root of 1,000 x 1,210 is 1,100). XRP is now $1.21 in
// the pool, so the share is 90.91 XRP + 110 RLUSD = $220. The extra $10 comes from the pool's rate moving, not from fees.
test('joining with one coin: the change in the pool\'s rate is not called a fee', async () => {
  const e = join({ xrp: 0, token: -210, pool: [1000, 1210, 1100] });
  const { pools: [p] } = await report({ events: [e], now: [1000, 1210, 1100] }, prices([JOINED, 1.21], ['2026-12-16', 1.21]));
  close(p.coins[0].put, 0); close(p.coins[1].put, 210); assert.equal(p.usd.fees, 0); assert.equal(p.usd.now, 220); assert.equal(p.usd.difference, 10);
});
for (const lineKept of [false, true]) test(`only the latest stay counts after leaving completely${lineKept ? ', even if the empty share record was kept' : ''}`, async () => {
  const gone = { type: 'AMMWithdraw', date: LEFT, shares: -100, xrp: 100, token: 100, pool: [900, 900, 900] };
  const { pools: [p] } = await report({ events: [join(), gone, join({ date: '2026-12-01', xrp: -50, token: -50, shares: 50, pool: [950, 950, 950] })], now: [950, 950, 950], lineKept }, prices(['2026-12-01', 1], ['2026-12-16', 1]));
  assert.equal(p.since, '2026-12-01T10:00:00Z'); close(p.coins[0].put, 50); close(p.coins[0].out, 0);
});
test('the network fee is not counted as money put in', async () => { const { pools: [p] } = await report({ events: [join()], now: [1000, 1000, 1000] }); close(p.coins[0].put, 100); });
test('a token\'s own issuer can fund its pool', async () => {
  const { pools: [p] } = await report({ token: { currency: 'ABC', issuer: ME }, events: [join({ type: 'AMMCreate', shares: 1000, xrp: -1000, token: -1000 })], now: [1000, 1000, 1000] });
  close(p.coins[1].put, 1000); assert.equal(p.status, 'ok');
});
test('shares that arrived another way: value shown, profit not guessed, left out of the totals', async () => {
  const { pools: [p], totals, notes } = await report({ events: [join({ type: 'Payment', by: BUYER, xrp: 0, token: 0 })], now: [2000, 500, 1000] });
  assert.equal(p.status, 'moved'); assert.equal(p.usd.now, 100); assert.equal(p.usd.difference, null); assert.equal(totals.counted, 0); assert.match(notes.join(' '), /left out/);
});
test('too many changes to follow is said, not guessed', async () => {
  const events = [join(), ...Array.from({ length: 70 }, () => join({ shares: 1, xrp: -1, token: -1 }))];
  const { pools: [p] } = await report({ events, now: [1000, 1000, 1000] }); assert.equal(p.status, 'long'); assert.equal(p.usd.difference, null);
});
test('a pool with neither XRP nor an official dollar has coins but no dollars', async () => {
  const other = { currency: 'ABC', issuer: BUYER }, call = ledger({ events: [join({ xrp: 0 })], now: [1000, 1000, 1000], token: other });
  const swap = async (m, p) => { const r = await call(m, p); if (r.amm) r.amm.amount = { currency: 'XYZ', issuer: BUYER, value: '1000' }; return r; };
  const { pools: [p], totals } = await poolReport(ME, { call: swap, prices: prices([JOINED, 1], ['2026-12-16', 1]), at: TODAY });
  assert.equal(p.status, 'unpriced'); assert.equal(p.usd.now, null); close(p.coins[1].put, 100); assert.equal(totals.counted, 0);
});
test('no XRP price that far back: today\'s comparison still works, the old value is left blank', async () => {
  const { pools: [p], totals } = await report({ events: [join()], now: [2000, 500, 1000] }, prices(['2026-12-16', 0.25])); assert.equal(p.usd.difference, -25); assert.equal(p.usd.putThen, null); assert.equal(totals.putThen, null);
});
test('a fake RLUSD is not valued as a dollar or shown as the real one', async () => {
  const { pools: [p] } = await report({ token: { ...RLUSD, issuer: BUYER }, events: [join()], now: [2000, 500, 1000] }); assert.match(p.coins[1].name, /not official/);
});
test('rows and totals add up to the cent', async () => {
  for (let i = 1; i < 40; i++) {
    const x = 1000 + i * 13.377, t = 900 + i * 7.113, { pools: [p], totals } = await report({ events: [join({ xrp: -33.333 * i, token: -17.171 * i })], now: [x, t, 987.654] }, prices([JOINED, 1], ['2026-12-16', 0.7325]));
    const c = (v) => Math.round(v * 100), u = p.usd; assert.equal(c(u.fees) + c(u.moves), c(u.difference)); assert.equal(c(u.now) + c(u.out) - c(u.held), c(u.difference)); assert.equal(totals.fees, u.fees);
    for (const v of Object.values(u)) assert.ok(Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, `${v} is in whole cents`);
  }
});
test('an ordinary token whose code looks like pool shares is ignored', async () => {
  const r = await report({ events: [join()], now: [1000, 1000, 1000], extraLines: [{ account: BUYER, currency: LP, balance: '7', limit: '9' }] }); assert.equal(r.pools.length, 1);
});
test('a wallet in no pools, or never used, gives an empty report; a ledger that does not answer is an error', async () => {
  for (const r of [{ lines: [], ledger_index: 900 }, { error: 'actNotFound' }]) assert.deepEqual((await poolReport(ME, { call: async () => r, prices: prices(), at: TODAY })).pools, []);
  await assert.rejects(report({ events: [join()], now: [1000, 1000, 1000], broken: ['account_lines'] }), /did not answer/);
});
test('one pool that cannot be read does not spoil the rest of the report', async () => {
  const { pools: [p], notes } = await report({ events: [join()], now: [2000, 500, 1000], broken: ['tx'] }); assert.equal(p.status, 'unread'); assert.equal(p.usd.now, 100); assert.match(notes.join(' '), /left out/);
});
test('stops when it runs out of time and says which pools are missing', async () => {
  const call = ledger({ events: [join()], now: [2000, 500, 1000] }), { pools: [p] } = await poolReport(ME, { call, prices: prices(['2026-12-16', 0.25]), at: TODAY, maxMs: 0 }); assert.equal(p.status, 'unread'); assert.ok(!call.calls.includes('tx'), 'stopped asking');
});
test('says which XRP price it used, or that there was none', async () => {
  assert.equal((await report({ events: [join()], now: [2000, 500, 1000] })).xrpUsd, 0.25);
  assert.equal((await report({ events: [join()], now: [2000, 500, 1000] }, prices())).xrpUsd, null);
});
// 100 XRP at $0.50 and 50 RLUSD at $1 go in: $100. Mixing the two coins up would give $125.
test('the ledger may list a pool\'s two coins in either order', async () => {
  const call = ledger({ events: [join({ token: -50, pool: [1000, 500, 1000] })], now: [1000, 500, 1000] });
  const flip = async (m, p) => { const r = await call(m, p); if (r.amm && p.ledger_index !== 900) [r.amm.amount, r.amm.amount2] = [r.amm.amount2, r.amm.amount]; return r; };
  const { pools: [p] } = await poolReport(ME, { call: flip, prices: prices([JOINED, 0.5], ['2026-12-16', 0.5]), at: TODAY }); assert.equal(p.usd.difference, 0); assert.equal(p.usd.putThen, 100);
});
// Three pools spread over two pages of the wallet's tokens. One can't be read at all.
test('reads every page of tokens, puts the biggest pool first, and says when one is missing', async () => {
  const line = (account) => ({ account, currency: LP, balance: '10', limit: '0' }), xrp = { [POOL]: 100, [BUYER]: 5000 };
  const call = async (m, p) => {
    if (m === 'account_lines') return p.marker ? { ledger_index: 900, lines: [line(BUYER), line(RLUSD.issuer)] } : { ledger_index: 900, marker: 'more', lines: [line(POOL)] };
    if (m === 'amm_info' && xrp[p.amm_account]) return { amm: { amount: String(xrp[p.amm_account] * 1e6), amount2: { ...RLUSD, value: '100' }, lp_token: { currency: LP, value: '100' } } };
    return { error: 'noNetwork' };
  };
  const r = await poolReport(ME, { call, prices: prices(['2026-12-16', 1]), at: TODAY }); assert.deepEqual(r.pools.map((p) => p.amm), [BUYER, POOL]); assert.match(r.notes.join(' '), /1 pool could not be read at all/);
});
test('an address with endless tokens, such as a big issuer, stops at a limit and says so', async () => {
  let pages = 0; const call = async (m) => { if (m !== 'account_lines') return { error: 'noNetwork' }; if (++pages > 500) throw new Error('never stops'); return { ledger_index: 900, marker: `m${pages}`, lines: [] }; };
  const r = await poolReport(ME, { call, prices: prices(), at: TODAY }); assert.ok(pages <= 30, `${pages} pages`); assert.match(r.notes.join(' '), /too many tokens/);
});
// A wallet that changed its share many times can need longer than one report is allowed. Old transactions never change, so a second try must carry on.
test('a report that ran out of time carries on from there next time', async () => {
  const events = Array.from({ length: 12 }, () => join({ shares: 10, xrp: -10, token: -10 }));
  const slow = ledger({ events, now: [1000, 1000, 1000] }), asked = [];
  const call = remember(async (m, p) => { if (m === 'tx') { asked.push(p.transaction); await new Promise((r) => setTimeout(r, 20)); } return slow(m, p); });
  const go = (maxMs) => poolReport(ME, { call, prices: prices([JOINED, 1], ['2026-12-16', 1]), at: TODAY, maxMs });
  const first = await go(90); assert.equal(first.pools[0].status, 'unread'); assert.equal(first.complete, false);
  const again = await go(5000); assert.equal(again.pools[0].status, 'ok'); assert.equal(again.pools[0].changes, 12); assert.equal(again.complete, true);
  assert.equal(new Set(asked).size, asked.length, 'no transaction was read twice');
});
test('only finished history is remembered: never today\'s state, a failed read or a transaction still settling', async () => {
  let n = 0; const call = remember(async (m, p) => { n++; return m === 'tx' ? (p.transaction === 'settling' ? { validated: false, meta: {} } : p.transaction === 'lost' ? { error: 'noNetwork' } : { validated: true, meta: {} }) : { amm: {}, ledger_index: 5 }; });
  const times = async (m, p) => { n = 0; await call(m, p); await call(m, p); return n; };
  assert.equal(await times('tx', { transaction: 'done' }), 1); assert.equal(await times('tx', { transaction: 'settling' }), 2); assert.equal(await times('tx', { transaction: 'lost' }), 2);
  assert.equal(await times('amm_info', { amm_account: POOL, ledger_index: 5 }), 1); assert.equal(await times('amm_info', { amm_account: POOL, ledger_index: 'validated' }), 2); assert.equal(await times('account_lines', { account: ME, ledger_index: 5 }), 2);
});
test('what is remembered has a limit', async () => {
  let n = 0; const call = remember(async () => { n++; return { validated: true, meta: {} }; }, 2);
  for (const t of ['a', 'b', 'c', 'a']) await call('tx', { transaction: t }); assert.equal(n, 4); await call('tx', { transaction: 'a' }); assert.equal(n, 4);
});

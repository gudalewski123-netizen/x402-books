import test from 'node:test';
import assert from 'node:assert/strict';
import { makePrices } from '../src/prices.js';
import { heldNow, swapReport, worthOf } from '../src/swaps.js';
import { gains } from '../public/gains.js';
import { usGains } from '../public/us-gains.js';
import { ME, BUYER, RLUSD } from './helpers.js';
import { AMM, CAT, DOG, SHARES, key, walletLedger } from './wallet-ledger.js';

const rows = (days, i) => days.map((d) => [Date.parse(d[0]) / 1000, 0, 0, 0, d[i]]);
const prices = (() => { const days = ['2025-05-01', '2025-05-02', '2025-07-01', '2025-08-01'].map((d, i) => [d, 2.5, [1.6, 1.6, 2, 2][i]]); return makePrices(rows(days, 1), rows(days, 2)); })(); // dollars, then pounds
const read = (l, o = {}) => swapReport(ME, { call: typeof l === 'function' ? l : walletLedger(l), prices, at: '2026-12-17T12:00:00Z', progress: new Map(), ...o });
const fund = { type: 'Payment', by: BUYER, to: ME, date: '2025-05-01', xrp: 1000 }, buy = { type: 'Payment', to: ME, date: '2025-05-02', xrp: -400, tokens: [[CAT, 8000]] }, sell = { type: 'OfferCreate', date: '2025-07-01', xrp: 500, tokens: [[CAT, -8000]] };
const plain = (r) => r.events.map((e) => [e.kind, e.who, e.day, e.moves.map(([c, u, g]) => [r.coins[c].name, u, g])]);

test('lists what a wallet swapped, oldest first, valued from the XRP side', async () => {
  const r = await read({ events: [fund, buy, sell] }); assert.equal(r.complete, true);
  assert.deepEqual(plain(r), [['in', BUYER, '2025-05-01', [['XRP', 1000, 1600]]], ['swap', null, '2025-05-02', [['XRP', -400, 640], ['CAT', 8000, 640]]], ['swap', null, '2025-07-01', [['XRP', 500, 1000], ['CAT', -8000, 1000]]]]);
  assert.deepEqual(r.coins.map((c) => [c.name, c.issuer, c.kind, c.ties]), [['XRP', null, 'coins', true], ['CAT', CAT.issuer, 'coins', true]]);
  assert.deepEqual(gains(r).disposals.filter((d) => d.name === 'CAT').map((d) => d.gain), [360]);
});
test('the network fee is kept apart from the swap', async () => { const r = await read({ events: [fund, { ...buy, fee: 5 }] }); assert.equal(r.events[1].moves[0][1], -400); assert.equal(r.fees, 5); assert.equal(r.coins[0].ties, true); });
test('a failed transaction moves nothing but its fee', async () => { const r = await read({ events: [fund, { type: 'OfferCreate', date: '2025-05-02', result: 'tecKILLED', fee: 0.5 }] }); assert.equal(r.events.length, 1); assert.equal(r.fees, 0.5); assert.equal(r.coins[0].ties, true); });
test('someone else taking the wallet\'s offer is a swap too', async () => { const r = await read({ events: [fund, { ...buy, type: 'OfferCreate', by: BUYER, to: undefined }] }); assert.equal(r.events[1].kind, 'swap'); assert.deepEqual(r.events[1].moves.map((m) => m[1]), [-400, 8000]); });
test('a swap for official RLUSD is valued in dollars turned into pounds', async () => {
  const r = await read({ events: [{ ...fund, xrp: 10, tokens: [[CAT, 50]] }, { type: 'OfferCreate', date: '2025-05-02', tokens: [[CAT, -50], [RLUSD, 100]] }] });
  assert.deepEqual(r.events.at(-1).moves.map(([c, , g]) => [r.coins[c].name, g]), [['CAT', 64], ['RLUSD', 64]]); // $100 at 1.6 / 2.5
});
test('two ordinary tokens are valued through the one with the deeper XRP pool', async () => {
  const pools = { [key(CAT)]: { xrp: 100, held: 1000 }, [key(DOG)]: { xrp: 5000, held: 1000 } }; // a DOG is 5 XRP
  const r = await read({ events: [{ ...fund, tokens: [[CAT, 50]] }, { type: 'OfferCreate', date: '2025-05-02', tokens: [[CAT, -50], [DOG, 2]] }], pools });
  assert.deepEqual(r.events.at(-1).moves.map((m) => m[2]), [16, 16]);
});
test('two ordinary tokens with no XRP pool have no price', async () => { const r = await read({ events: [{ ...fund, tokens: [[CAT, 50]] }, { type: 'OfferCreate', date: '2025-05-02', tokens: [[CAT, -50], [DOG, 2]] }] }); assert.deepEqual(r.events.at(-1).moves.map((m) => m[2]), [null, null]); });
const bot = (n) => [{ ...fund, tokens: [[CAT, 1000]] }, ...Array.from({ length: n }, (_, i) => ({ type: 'OfferCreate', date: '2025-05-02', tokens: i % 2 ? [[DOG, -2], [CAT, 50]] : [[CAT, -50], [DOG, 2]] }))];
const lookups = (l) => l.calls.filter(([m, p]) => m === 'amm_info' && p.asset2).length;
test('tokens that never had an XRP pool are looked up a few times, not on every swap', async () => {
  const l = walletLedger({ events: bot(400) }), r = await read(l);
  assert.equal(r.complete, true); assert.ok(r.events.slice(1).every((e) => e.moves.every((m) => m[2] === null))); assert.ok(lookups(l) <= 30, `${lookups(l)} lookups`);
});
test('what was found about a token without a pool is kept when the report takes several goes', async () => {
  const l = walletLedger({ events: bot(400) }), progress = new Map(); let n = 0, r;
  for (let go = 0; go < 200 && !(r = await read(l, { progress, maxMs: 5, clock: () => n++ })).complete; go++);
  assert.equal(r.complete, true); assert.ok(lookups(l) <= 30, `${lookups(l)} lookups`);
});
test('a token whose XRP pool opened partway through is valued from then on', async () => {
  const l = walletLedger({ events: bot(400), pools: { [key(DOG)]: { from: 300, xrp: 5000, held: 1000 } } }), r = await read(l), worth = r.events.slice(1).map((e) => e.moves[0][2]);
  assert.equal(r.complete, true);
  assert.ok(worth.slice(0, 199).every((w) => w === null)); assert.ok(worth.slice(200).every((w) => w === 16), String(worth.slice(195, 205)));
});
test('a day with no XRP price gives no value', async () => { const r = await read({ events: [{ ...fund, date: '2020-01-01' }] }); assert.equal(r.events[0].moves[0][2], null); });

test('coins sent out name who got them, and tokens are priced from their pool', async () => {
  const r = await read({ events: [fund, buy, { type: 'Payment', to: BUYER, date: '2025-07-01', tokens: [[CAT, -100]] }], pools: { [key(CAT)]: { xrp: 100, held: 1000 } } });
  assert.deepEqual(plain(r).at(-1), ['out', BUYER, '2025-07-01', [['CAT', -100, 20]]]);
});
test('tokens that arrived and never left are not looked up, so spam costs nothing', async () => {
  const l = walletLedger({ events: [fund, { type: 'Payment', by: BUYER, to: ME, date: '2025-05-02', tokens: [[DOG, 5]] }] }); await read(l); assert.equal(l.calls.filter(([m]) => m === 'amm_info').length, 0);
});
test('joining and leaving a pool sells and buys its shares', async () => {
  const r = await read({ events: [fund, buy, { type: 'AMMDeposit', date: '2025-07-01', xrp: -100, tokens: [[CAT, -2000], [SHARES, 10]] }, { type: 'AMMWithdraw', date: '2025-08-01', xrp: 50, tokens: [[CAT, 1000], [SHARES, -5]] }], lp: [1000, 20000, 100, CAT] });
  assert.deepEqual(plain(r).slice(2), [['join', null, '2025-07-01', [['XRP', -100, 200], ['CAT', -2000, 200], ['XRP / CAT', 10, 400]]], ['leave', null, '2025-08-01', [['XRP', 50, 100], ['CAT', 1000, 100], ['XRP / CAT', -5, 200]]]]);
  assert.equal(r.coins[2].kind, 'shares'); assert.equal(r.coins[2].ties, true); assert.equal(gains(r).disposals.find((d) => d.kind === 'shares').gain, 0);
});
test('money for an NFT is counted, and it says the NFT itself is not', async () => {
  const r = await read({ events: [fund, { type: 'NFTokenAcceptOffer', date: '2025-05-02', xrp: 20 }] }); assert.deepEqual(plain(r)[1], ['nft', null, '2025-05-02', [['XRP', 20, 32]]]); assert.match(r.notes.join(' '), /NFT/);
});

test('a balance that does not match the ledger is marked', async () => { const r = await read({ events: [fund, buy], off: { [key(CAT)]: 1 } }); assert.deepEqual(r.coins.map((c) => c.ties), [true, false]); assert.match(r.notes.join(' '), /CAT/); });
test('UK time decides the day', async () => { const r = await read({ events: [{ ...fund, date: '2025-04-05T23:30:00Z' }] }); assert.equal(r.events[0].day, '2025-04-06'); });
test('reads a long history in parts at once without losing or repeating anything', async () => {
  for (const gap of [1, 7, 1000]) for (const page of [2, 4, 50]) { // all of it together, spread out, or mostly empty
    const events = [fund, ...Array.from({ length: 43 }, (_, i) => ({ ...buy, xrp: -1, tokens: [[CAT, 1]], ledger: 101 + Math.floor(i / 5) * gap }))]; events[0].ledger = 100;
    const l = walletLedger({ events, page }), late = async (m, p) => { const r = await l(m, p); return m === 'account_info' ? { ...r, ledger_index: 101 + 9 * gap } : r; };
    const r = await read(late); assert.equal(r.events.length, 44, `${gap} ${page}`); assert.equal(new Set(r.events.map((e) => e.hash)).size, 44); assert.equal(r.coins[1].ties, true); assert.equal(r.events[0].kind, 'in');
    const asked = l.calls.filter(([m, p]) => m === 'account_tx' && !p.forward).length; assert.ok(asked <= 3 * Math.ceil(44 / page) + 3, `${asked} requests for ${Math.ceil(44 / page)} pages`); // empty stretches aren't hunted through
  }
});
test('when time runs out it gives no figures, and the next tries carry on', async () => {
  const events = [fund, ...Array.from({ length: 29 }, () => ({ ...buy, xrp: -1, tokens: [[CAT, 1]] }))], l = walletLedger({ events, page: 3 }), progress = new Map(); let now = 0;
  const slow = async (m, p) => { now += 10; return l(m, p); }, o = { progress, maxMs: 50, clock: () => now };
  let r = await read(slow, o), goes = 1; assert.equal(r.complete, false); assert.deepEqual(r.events, []); assert.ok(r.read > 0 && r.read < 30);
  while (!r.complete && goes < 20) { r = await read(slow, o); goes++; }
  assert.ok(goes > 2); assert.equal(r.events.length, 30); assert.equal(r.coins[1].ties, true); assert.equal(progress.size, 0);
});
test('running out of time before anything is read is not an empty record', async () => { const r = await read({ events: [fund] }, { maxMs: 0 }); assert.equal(r.complete, false); });
test('a wallet with too long a history says so instead of giving part of it', async () => { const r = await read({ events: Array.from({ length: 12 }, () => fund), page: 3 }, { maxEntries: 6 }); assert.equal(r.complete, true); assert.deepEqual(r.events, []); assert.match(r.notes[0], /too many/); });
test('a wallet that issues tokens is not covered', async () => { const r = await read({ events: [fund], extraLines: [{ account: BUYER, currency: 'CAT', balance: '-500' }] }); assert.deepEqual(r.events, []); assert.match(r.notes[0], /issues/); });
test('servers that do not answer are an error, not an empty record', async () => { for (const m of ['account_tx', 'account_lines', 'account_info']) await assert.rejects(read({ events: [fund], broken: [m] }), /did not answer/); });
test('a price that could not be read is tried again later, not left blank', async () => { const r = await read({ events: [{ ...fund, tokens: [[CAT, 50]] }, { type: 'OfferCreate', date: '2025-05-02', tokens: [[CAT, -50], [DOG, 2]] }], broken: ['amm_info'] }); assert.equal(r.complete, false); });
test('an address that was never used has nothing to list', async () => { const r = await read({ events: [] }); assert.equal(r.complete, true); assert.deepEqual(r.events, []); });
test('a robot is turned away before its history is read', async () => {
  for (const [sequence, first, read_] of [[50_000, 100, false], [90_000_100, 90_000_000, true], [90_020_000, 90_000_000, false], [5000, 100, true]]) { // newer wallets start counting at the ledger they were made in
    const l = walletLedger({ events: [{ ...fund, ledger: first }], sequence }), full = async (m, p) => { const r = await l(m, p); return m === 'account_info' ? { ...r, ledger_index: 99_000_000 } : r; };
    const r = await read(full); assert.equal(r.events.length > 0, read_, String(sequence)); if (!read_) assert.match(r.notes[0], /too many/); assert.equal(l.calls.filter(([m, p]) => m === 'account_tx' && !p.forward).length > 0, read_);
  }
});

test('an arrival that wasn\'t priced can be priced later, when another wallet turns out to have sold that token', async () => {
  const l = walletLedger({ events: [fund, { type: 'Payment', by: BUYER, to: ME, date: '2025-07-01', tokens: [[CAT, 100]] }], pools: { [key(CAT)]: { xrp: 100, held: 1000 } } });
  assert.equal((await read(l)).events[1].moves[0][2], null); assert.deepEqual(await worthOf(ME, ['T1', 'T0', 'T9'], { call: l, prices }), { address: ME, worth: { T1: [20], T0: [1600] } });
});
test('a server that doesn\'t answer is not taken for a missing price', async () => { await assert.rejects(worthOf(ME, ['T0'], { call: async () => ({ error: 'noNetwork' }), prices }), /did not answer/); });

// --- the same record in dollars, for US tax
const usd = (l, o) => read(l, { money: 'usd', ...o });
test('reads the same record in dollars, with the time of each transaction instead of a UK day', async () => {
  const r = await usd({ events: [fund, buy, sell] }), uk = await read({ events: [fund, buy, sell] });
  assert.equal(r.money, 'usd'); assert.deepEqual(r.events.map((e) => e.moves.map((m) => m[2])), [[2500], [1000, 1000], [1250, 1250]]);
  assert.ok(r.events.every((e) => /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(e.at) && Number.isInteger(e.n) && !('day' in e))); assert.deepEqual(r.coins, uk.coins);
  assert.ok(uk.events.every((e) => !('at' in e) && 'day' in e)); assert.ok(!('money' in uk)); // the UK page's record is as it was
  assert.deepEqual(usGains([r]).sales.filter((s) => s.name === 'CAT').map((s) => [s.day, s.acquired, s.gain]), [['2025-07-01', '2025-05-02', 250]]);
});
test('official RLUSD is a dollar, whatever XRP was worth', async () => {
  const r = await usd({ events: [{ ...fund, xrp: 10, tokens: [[CAT, 50]] }, { type: 'OfferCreate', date: '2020-05-02', tokens: [[CAT, -50], [RLUSD, 100]] }] }); assert.deepEqual(r.events.find((e) => e.kind === 'swap').moves.map((m) => m[2]), [100, 100]);
});
test('a half read dollar record is not carried on in pounds, however far it got', async () => {
  let halves = 0; for (let maxMs = 1; maxMs < 40; maxMs++) {
    const progress = new Map(), call = walletLedger({ events: [fund, buy, sell] }); let n = 0;
    if (!(await usd(call, { progress, maxMs, clock: () => n++ })).complete) halves++; const r = await read(call, { progress }); assert.deepEqual(plain(r).map((e) => e[3][0][2]), [1600, 640, 1000], String(maxMs));
  }
  assert.ok(halves > 3);
});
test('two transactions in one ledger keep their order', async () => {
  const call = walletLedger({ events: [fund, buy, sell] }), busy = async (m, p) => { const r = await call(m, p); return m === 'account_tx' && r.transactions ? { ...r, transactions: r.transactions.map((t, i) => ({ ...t, meta: { ...t.meta, TransactionIndex: 70 - i } })) } : r; }; // newest first
  const { events } = await usd(busy); assert.deepEqual(events.map((e) => e.n), [68, 69, 70]);
});
test('prices transactions in dollars when asked', async () => {
  const call = walletLedger({ events: [{ ...fund, tokens: [[CAT, 50]] }], pools: { [key(CAT)]: { xrp: 100, held: 1000 } } }), hash = (await read(call)).events[0].hash;
  assert.deepEqual((await worthOf(ME, [hash], { call, prices, money: 'usd' })).worth[hash].toSorted((a, b) => a - b), [12.5, 2500]);
});
test('in dollars, XRP swapped for official RLUSD is worth the RLUSD, not XRP\'s price at the end of the day', async () => {
  const l = { events: [fund, { type: 'OfferCreate', date: '2025-05-02', xrp: -100, tokens: [[RLUSD, 240]] }] }; assert.deepEqual((await usd(l)).events[1].moves.map((m) => m[2]), [240, 240]); assert.deepEqual((await read(l)).events[1].moves.map((m) => m[2]), [160, 160]);
});
test('a server that doesn\'t answer while looking for pools is asked again, never taken to mean there is no pool', async () => {
  assert.equal((await read(walletLedger({ events: bot(400), broken: ['amm_info'] }))).complete, false);
  const l = walletLedger({ events: bot(400), pools: { [key(DOG)]: { from: 300, xrp: 5000, held: 1000 } } }), progress = new Map(); let fails = 3, r;
  const flaky = async (m, p) => (m === 'amm_info' && fails-- > 0 ? { error: 'noNetwork' } : l(m, p));
  for (let go = 0; go < 5 && !(r = await read(flaky, { progress })).complete; go++);
  assert.equal(r.complete, true); assert.ok(r.events.slice(201).every((e) => e.moves[0][2] === 16));
});

test('what a wallet holds now, each coin at today\'s dollar price', async () => {
  const pools = { [key(CAT)]: { xrp: 100, held: 1000 } }; // a CAT is 0.1 XRP
  const l = { events: [{ ...fund, tokens: [[CAT, 50], [RLUSD, 20], [DOG, 3]] }, { type: 'OfferCreate', date: '2025-05-02', tokens: [[DOG, -3]] }], pools };
  const r = await heldNow(ME, { call: walletLedger(l), prices, at: '2025-08-01T15:00:00Z' });
  assert.deepEqual(r.coins.map((c) => [c.name, c.units, c.usd]), [['XRP', 999.999988, 2.5], ['CAT', 50, 0.25], ['RLUSD', 20, 1]]);
  assert.equal(r.address, ME); assert.equal(r.at, '2025-08-01T15:00:00Z');
});
test('a coin with no XRP pool now has no price, and a day with no XRP close uses the day before', async () => {
  const r = await heldNow(ME, { call: walletLedger({ events: [{ ...fund, tokens: [[CAT, 50]] }] }), prices, at: '2025-08-02T09:00:00Z' });
  assert.deepEqual(r.coins.map((c) => c.usd), [2.5, null]);
});
test('pool shares held now are worth their part of what the pool holds today', async () => {
  const l = { events: [fund, buy, { type: 'AMMDeposit', date: '2025-07-01', xrp: -100, tokens: [[CAT, -2000], [SHARES, 10]] }], lp: [1000, 20000, 100, CAT] }; // a CAT is 0.05 XRP, a share 10 XRP and 200 CAT
  const r = await heldNow(ME, { call: walletLedger(l), prices, at: '2025-08-01T15:00:00Z' });
  assert.deepEqual(r.coins.filter((c) => c.kind === 'shares').map((c) => [c.name, c.units, c.usd]), [['Pool shares', 10, 50]]);
});

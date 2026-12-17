import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, payConfig } from '../src/server.js';
import { serve, publicUrl } from '../src/host.js';
import { walletProblems } from '../src/wallet.js';
import { withServer, sign, pay, PAID, ME, BUYER } from './helpers.js';

const OTHERS = ['rUYSFUdjarWfdGdY5ZWmCKQVmjcC57HHYe', 'rBi1QrVjwaNofisZAQnovoXdHkS73FG1tJ', BUYER];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const empty = { entries: [], complete: true, scannedTo: null };

test('the health check answers without reading the ledger', () => withServer({}, async (u, calls) => {
  const r = await fetch(`${u}/healthz`); assert.equal(r.status, 200); assert.equal((await r.json()).ok, true); assert.equal(calls.scan, 0);
}));

test('the limit follows the address the host reports, not one the visitor makes up', () => withServer({ freeLimit: 1, trustProxy: 1, visitorHeader: 'x-real-ip' }, async (u) => {
  const from = (real, claimed, days) => fetch(`${u}/api/report?address=${ME}&days=${days}`, { headers: { 'X-Real-IP': real, 'X-Forwarded-For': claimed } }).then((r) => r.status);
  assert.equal(await from('203.0.113.1', '1.1.1.1', 7), 200);
  assert.equal(await from('203.0.113.1', '2.2.2.2', 90), 429, 'a made-up address must not buy more free reports');
  assert.equal(await from('203.0.113.2', '1.1.1.1', 90), 200, 'another visitor has their own limit');
  assert.equal((await (await fetch(`${u}/healthz`, { headers: { 'X-Real-IP': '203.0.113.9' } })).json()).you, '203.0.113.9');
}));

test('when many new reports run at once, free ones wait and paying agents still get in', async () => {
  let release; const slow = new Promise((r) => { release = r; });
  await withServer({ scan: async () => { await slow; return empty; }, maxFree: 2, maxAll: 3 }, async (u, calls) => {
    const running = [ME, OTHERS[0]].map((a) => fetch(`${u}/api/report?address=${a}&days=30`)); await wait(50);
    const third = await fetch(`${u}/api/report?address=${OTHERS[1]}&days=30`);
    assert.equal(third.status, 503); assert.ok(third.headers.get('retry-after')); assert.match((await third.json()).error, /busy/i);
    const paid = pay(PAID(u, OTHERS[1])); await wait(80);
    const full = await pay(PAID(u, OTHERS[2])); assert.equal(full.status, 503); assert.match((await full.json()).error, /not charged/i);
    release(); assert.deepEqual((await Promise.all(running)).map((r) => r.status), [200, 200]); assert.equal((await paid).status, 200);
    assert.equal(calls.settle, 1);
    assert.equal((await fetch(`${u}/api/report?address=${OTHERS[2]}&days=30`)).status, 200, 'room again afterwards');
  });
});

test('price quotes and the listing use the public address', () => withServer({ publicUrl: 'https://books.example.com' }, async (u) => {
  assert.equal((await (await fetch(PAID(u))).json()).resource.url.startsWith('https://books.example.com/v1/report'), true);
  assert.equal((await (await fetch(`${u}/.well-known/x402`)).json()).resources[0].url, 'https://books.example.com/v1/report');
}));

test('stopping the app lets a sale in progress finish, then closes', async () => {
  let settled = 0;
  const facilitator = { verify: async () => ({ isValid: true }), settle: async () => { await wait(200); settled++; return { success: true, transaction: 'F'.repeat(64) }; } };
  const app = createApp({ scan: async () => empty, prices: async () => ({}), funder: async () => null, pay: { to: ME, network: 'xrpl:1', asset: 'XRP', price: '1', facilitator } });
  const { server, stop } = await serve(app, { port: 0, host: '127.0.0.1' });
  const u = `http://127.0.0.1:${server.address().port}`;
  const headers = await sign(PAID(u)); const sale = fetch(PAID(u), { headers }); await wait(80);
  const started = Date.now(); const stopped = stop(); await wait(20);
  await assert.rejects(fetch(`${u}/healthz`), 'no new visitors while stopping');
  assert.equal((await sale).status, 200); assert.equal(settled, 1);
  await stopped; assert.ok(Date.now() - started < 2000, 'an idle connection must not hold it open');
});

const wallet = ({ flags = {}, lines = [{ currency: '524C555344000000000000000000000000000000', account: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De', limit: '1000', balance: '0' }], error } = {}) => async (method) => (error ? { error } : method === 'account_info' ? { account_flags: flags, account_data: {} } : { lines });

test('a receiving wallet that would lose or refuse RLUSD is named before any sale', async () => {
  assert.deepEqual(await walletProblems(ME, wallet()), []);
  const first = async (w) => (await walletProblems(ME, wallet(w)))[0];
  assert.match(await first({ lines: [] }), /trust line/i);
  assert.match(await first({ lines: [{ currency: '524C555344000000000000000000000000000000', account: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De', limit: '5', balance: '5' }] }), /limit/i);
  assert.match(await first({ lines: [{ currency: '524C555344000000000000000000000000000000', account: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De', limit: '5', balance: '0', freeze_peer: true }] }), /frozen/i);
  assert.match(await first({ flags: { requireDestinationTag: true } }), /exchange/i);
  assert.match(await first({ flags: { depositAuth: true } }), /blocks/i);
  assert.match(await first({ error: 'actNotFound' }), /not been activated/i);
  await assert.rejects(walletProblems(ME, wallet({ error: 'tooBusy' })), /tooBusy/);
});

test('live settings: the public address comes from the host, and a bad one is refused', () => {
  const env = { PAY_TO: ME, PAY_NETWORK: 'xrpl:0' };
  assert.equal(payConfig(env).price, '0.05');
  assert.equal(publicUrl({ RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app' }), 'https://x.up.railway.app');
  assert.equal(publicUrl({ RAILWAY_PUBLIC_DOMAIN: 'x.up.railway.app', PUBLIC_URL: 'https://books.example.com/' }), 'https://books.example.com'); assert.equal(publicUrl({}), null);
  for (const PAY_PRICE of ['abc', '0', '-1', '50000']) assert.throws(() => payConfig({ ...env, PAY_PRICE }), /PAY_PRICE/, PAY_PRICE);
  assert.throws(() => payConfig({ ...env, PAY_TO: 'sEdTM1uX8pu2do5XvTnutH6HsouMaM2' }), /never a secret/);
});

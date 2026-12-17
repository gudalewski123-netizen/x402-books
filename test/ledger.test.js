import test from 'node:test';
import assert from 'node:assert/strict';
import { scan, firstFunder } from '../src/ledger.js';
import { fixture, entry, ME, BUYER } from './helpers.js';

const at = (date) => entry({ date });
// A stand-in ledger server: newest first, `size` per page. Real servers disagree on whether a marker means
// "start here" or "start after this", so each call alternates between the two, as a failover would.
const server = (all, size) => {
  let calls = 0;
  const rpc = async (_m, p) => {
    const quirk = calls++ % 2;
    const list = all.filter((e) => p.ledger_index_max === -1 || e.ledger_index <= p.ledger_index_max);
    const start = p.marker === undefined ? 0 : p.marker + (quirk ? 1 : 0);
    const page = list.slice(start, start + (size ?? p.limit));
    return { transactions: page, marker: start + page.length < list.length ? start + page.length - quirk : undefined };
  };
  return Object.assign(rpc, { calls: () => calls });
};

test('reads pages newest first and stops once it passes the start date', async () => {
  const rpc = server(['2026-12-03', '2026-12-02', '2026-11-01', '2026-10-01', '2026-09-01'].map((d) => at(`${d}T00:00:00Z`)), 2);
  const r = await scan(ME, { from: '2026-12-01T00:00:00Z', rpc });
  assert.equal(r.entries.length, 2); assert.equal(r.complete, true); assert.equal(rpc.calls(), 2);
});

test('never skips or repeats a payment, even when the servers page differently', async () => {
  const all = fixture('weather');
  for (const size of [7, 25, 60, 200]) {
    const r = await scan(ME, { from: '2000-01-01T00:00:00Z', rpc: server(all, size) });
    assert.deepEqual(r.entries.map((e) => e.hash), all.map((e) => e.hash), `page size ${size}`);
    assert.equal(r.complete, true);
  }
});

test('stops at the limit and says how far back it got', async () => {
  const rpc = server(['2026-12-03', '2026-12-02', '2026-12-01', '2026-11-30'].map((d) => at(`${d}T00:00:00Z`)), 2);
  const r = await scan(ME, { from: '2026-01-01T00:00:00Z', maxEntries: 2, rpc });
  assert.equal(r.complete, false); assert.equal(r.scannedTo, '2026-12-02T00:00:00Z');
});

test('stops when it runs out of time, and says so', async () => {
  const r = await scan(ME, { from: '2026-01-01T00:00:00Z', maxMs: 0, rpc: server([at('2026-12-03T00:00:00Z'), at('2026-12-01T00:00:00Z')], 1) });
  assert.equal(r.entries.length, 1); assert.equal(r.complete, false); assert.equal(r.scannedTo, '2026-12-03T00:00:00Z');
});

test('a ledger too full to page past is reported as incomplete, not as an endless scan', async () => {
  const all = Array.from({ length: 9 }, () => entry({ date: '2026-12-03T00:00:00Z', ledger: 500 }));
  const r = await scan(ME, { from: '2026-01-01T00:00:00Z', rpc: server(all, 3) });
  assert.equal(r.complete, false);
});

test('an address that was never used is an empty result; a ledger failure is an error', async () => {
  assert.deepEqual((await scan(ME, { from: '2026-01-01T00:00:00Z', rpc: async () => ({ error: 'actNotFound' }) })).entries, []);
  await assert.rejects(scan(ME, { from: '2026-01-01T00:00:00Z', rpc: async () => ({ error: 'noNetwork' }) }), /ledger/i);
});

test('finds who first funded a wallet', async () => {
  assert.equal(await firstFunder(BUYER, async () => ({ transactions: [entry({ from: ME, to: BUYER })] })), ME);
  assert.equal(await firstFunder(BUYER, async () => ({ transactions: [] })), null);
});

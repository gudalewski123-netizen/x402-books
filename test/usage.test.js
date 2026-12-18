import test from 'node:test';
import assert from 'node:assert/strict';
import { usage } from '../src/usage.js';
import { withServer, ME, BUYER, RLUSD } from './helpers.js';

const read = (line) => { const [, day, json] = line.match(/^usage (\S+) (.*)$/); return { day, ...JSON.parse(json) }; };
test('counts pages, reports and people, and never writes down who they were', () => {
  const lines = [], u = usage((l) => lines.push(l), () => '2026-12-16');
  u.opened('/pools'); u.opened('/pools'); u.made('tax', '203.0.113.9'); u.made('tax', '203.0.113.9'); u.made('pools', '203.0.113.10'); u.made('pools', '203.0.113.11'); u.write();
  assert.deepEqual(read(lines[0]), { day: '2026-12-16', opened: { '/pools': 2 }, reports: { tax: 2, pools: 2 }, people: 3 }); assert.doesNotMatch(lines.join(), /203\.0/);
  u.write(); assert.equal(lines.length, 1, 'nothing new, nothing written');
});
test('each day starts again from nothing, after writing the last one down', () => {
  let day = '2026-12-16'; const lines = [], u = usage((l) => lines.push(l), () => day);
  u.made('tax', 'a'); day = '2026-12-17'; u.opened('/'); assert.deepEqual(read(lines[0]), { day: '2026-12-16', opened: {}, reports: { tax: 1 }, people: 1 });
  u.write(); assert.deepEqual(read(lines[1]), { day: '2026-12-17', opened: { '/': 1 }, reports: {}, people: 0 });
});
test('the site counts real use: pages people open and new finished reports, not robots, repeats or refusals', async () => {
  const lines = [], used = usage((l) => lines.push(l), () => '2026-12-16'), person = { headers: { 'User-Agent': 'Mozilla/5.0 Safari/605' } };
  await withServer({ used, tax: async (a) => ({ address: a, complete: a === ME }) }, async (u) => {
    await fetch(`${u}/tax`, person); await fetch(`${u}/scoreboard`, person); await fetch(`${u}/payments`, person); await fetch(`${u}/tax`); await fetch(`${u}/nope`, person); await fetch(`${u}/style.css`, person); await fetch(`${u}/tax`, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } });
    for (const a of [ME, ME, 'nope', BUYER]) await fetch(`${u}/api/tax?address=${a}`, person);
  });
  used.write(); const { opened, reports, people } = read(lines[0]); assert.deepEqual([opened, reports, people], [{ '/tax': 1, '/': 1, '/payments': 1 }, { tax: 1 }, 1]); assert.ok(!lines[0].includes(ME));
});
test('US, Canada, Irish, Spanish, Indian, German, Japanese and UK swap reports are counted apart', async () => {
  const lines = [], used = usage((l) => lines.push(l), () => '2026-12-16'), person = { headers: { 'User-Agent': 'Mozilla/5.0 Safari/605' } };
  await withServer({ used, swaps: async (a) => ({ address: a, complete: true }) }, async (u) => { for (const p of ['us', 'ca', 'ie', 'es', 'in', 'de', 'jp', `api/swaps?address=${ME}`, `api/swaps?address=${ME}&money=usd`, `api/swaps?address=${BUYER}&money=usd&page=ca`, `api/swaps?address=${RLUSD.issuer}&money=usd&page=ie`, `api/swaps?address=rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh&money=usd&page=es`, `api/swaps?address=r9vfYkNMKrFhpVh5QMS89mCD3Ddb29AZvH&money=usd&page=in`, `api/swaps?address=r4HWGbicq3okRFojYkwGvUp5CNmA6dYzb1&money=usd&page=de`, `api/swaps?address=rKTcqJMXSSjH7vExdA6825u4sojV2DboLo&money=usd&page=jp`]) await fetch(`${u}/${p}`, person); });
  used.write(); const { opened, reports } = read(lines[0]); assert.deepEqual([opened, reports], [{ '/us': 1, '/ca': 1, '/ie': 1, '/es': 1, '/in': 1, '/de': 1, '/jp': 1 }, { swaps: 1, 'us-swaps': 1, 'ca-swaps': 1, 'ie-swaps': 1, 'es-swaps': 1, 'in-swaps': 1, 'de-swaps': 1, 'jp-swaps': 1 }]);
});

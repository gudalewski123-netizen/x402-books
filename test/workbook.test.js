import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { toWorkbook, toTaxWorkbook } from '../src/workbook.js';
import { buildReport } from '../src/report.js';
import { makePrices } from '../src/prices.js';
import { entry, ME, RLUSD } from './helpers.js';

test('workbook has the four sheets, real numbers, and text that cannot run as a formula', () => {
  const r = buildReport({ address: ME, from: '2026-12-01T00:00:00Z', to: '2026-12-31T00:00:00Z', prices: makePrices([]), funders: new Map(), complete: true, entries: [entry({ amount: { ...RLUSD, value: '1.5' }, date: '2026-12-10T12:00:00Z' })] });
  r.payments[0].invoiceRef = '=cmd|"/c calc"!A1 <b>&';
  const z = unzipSync(toWorkbook(r));
  const wb = strFromU8(z['xl/workbook.xml']);
  for (const n of ['Summary', 'Payments', 'Buyers', 'Journal']) assert.match(wb, new RegExp(`name="${n}"`));
  const pay = strFromU8(z['xl/worksheets/sheet2.xml']);
  assert.match(pay, /<v>1\.5<\/v>/);
  assert.doesNotMatch(pay, /<f>/);
  // Dates are real Excel dates: 2026-12-10T12:00:00Z is day 46366.5.
  assert.match(pay, /<c r="A2" s="10"><v>46366\.5<\/v><\/c>/);
  assert.match(pay, /<pageSetup orientation="landscape" fitToHeight="0"\/>/);
  assert.match(pay, /=cmd\|&quot;\/c calc&quot;!A1 &lt;b&gt;&amp;/);
});

const tx = 'A'.repeat(64);
test('the tax workbook lists every coin and exit, leaves room for what coins cost, and works out the gain from it', () => {
  const r = { address: ME, at: '2026-12-16T12:00:00Z', complete: true, notes: ['A note.'], pools: [{ name: 'XRP / RLUSD', amm: ME, status: 'ok', left: false }],
    years: [{ year: '2026/27', joins: 1, given: 120, exits: 1, proceeds: 87.5, cost: 60, gain: 27.5, leftOut: 0 }],
    rows: [
      { amm: ME, name: 'XRP / RLUSD', kind: 'leave', date: '2026-05-24T10:00:00Z', day: '2026-05-24', year: '2026/27', shares: -5, gbp: 87.5, cost: 60, gain: 27.5, matched: { sameDay: 0, within30: 0, average: 5 }, hash: tx, coins: [{ name: 'XRP', issuer: null, units: 25, gbp: 37.5, entitled: null }, { name: '=1+1', issuer: ME, units: 100, gbp: 50, entitled: null }] },
      { amm: ME, name: 'XRP / RLUSD', kind: 'join', date: '2026-05-01T23:30:00Z', day: '2026-05-02', year: '2026/27', shares: 10, gbp: 120, cost: null, gain: null, matched: null, hash: tx, coins: [{ name: 'XRP', issuer: null, units: -50, gbp: 60, entitled: 25 }, { name: 'RLUSD', issuer: ME, units: -100, gbp: 60, entitled: 50 }] },
    ] };
  const z = unzipSync(toTaxWorkbook(r)), text = (n) => strFromU8(z[`xl/worksheets/sheet${n}.xml`]), wb = strFromU8(z['xl/workbook.xml']);
  for (const n of ['Summary', 'Joins', 'Exits', 'Coins received']) assert.match(wb, new RegExp(`name="${n}"`));
  const value = (xml, at) => xml.match(new RegExp(`<c r="${at}"[^>]*>(?:<f>(.*?)</f>)?(?:<v>(.*?)</v>|<is><t[^>]*>(.*?)</t></is>)`))?.slice(1).find((v) => v !== undefined);
  // Joins: UK day, year, pool, coin, issuer, amount, value, cost to fill in, gain, coins entitled to, transaction
  assert.deepEqual(['A2', 'B2', 'D2', 'F2', 'G2', 'H2', 'I2', 'J2'].map((c) => value(text(2), c)), ['46144', '2026/27', 'XRP', '50', '60', undefined, 'IF(H2=&quot;&quot;,&quot;&quot;,G2-H2)', '25']); assert.match(text(2), /<c r="H2"/);
  assert.deepEqual(['D2', 'E2', 'F2', 'G2', 'H2', 'I2', 'J2'].map((c) => value(text(3), c)), ['5', '87.5', '60', '27.5', '0', '0', '5']);
  assert.deepEqual(['D3', 'F3', 'G3'].map((c) => value(text(4), c)), ['=1+1', '100', '50']); assert.doesNotMatch(text(4), /<f>/); assert.match(text(1), /27\.5/); assert.match(text(1), /A note\./);
});

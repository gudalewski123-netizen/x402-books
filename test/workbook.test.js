import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { toWorkbook } from '../src/workbook.js';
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

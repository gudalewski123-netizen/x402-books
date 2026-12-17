import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toCaWorkbook } from '../public/ca-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T17:00:00Z`, n: 1, kind, who, hash, moves });
const TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2]));
// 1,000 XRP bought for $500 (C$1,000). 400 swapped for CAT in May 2025, CAT sold at a loss in July and bought back in August, and kept.
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2025-05-01', 'in', BUYER, H('A'), [[0, 1000, 2500]]), ev('2025-05-02', 'swap', null, H('B'), [[0, -400, 1000], [1, 8000, 1000]]), ev('2025-07-01', 'swap', null, H('C'), [[1, -8000, 600], [0, 300, 600]]), ev('2025-07-20', 'swap', null, H('D'), [[0, -100, 200], [1, 4000, 200]])] };
const open = (answers) => { const z = unzipSync(toCaWorkbook([r], answers, zipSync, [], TWO)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]) }; };
const rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const paid = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 1000, on: '2024-01-01' } };

test('each year lists every disposition with its adjusted cost base and the loss not allowed, and totals for Schedule 3, line 7', () => {
  const { names, text } = open(paid); assert.deepEqual(names, ['Summary', 'Schedule 3 2025', 'Dispositions', 'Movements', 'Income', 'Answers']);
  const all = rows(text('Schedule 3 2025')), at = all.findIndex((x) => x[0] === 'Description');
  // XRP has an average cost of C$1, then C$2 after July's purchase. CAT: 8,000 cost C$2,000 and sold for C$1,200, a C$800 loss. 4,000 bought back 19 days later and kept, so half the loss isn't allowed.
  assert.deepEqual(all[at + 1].slice(0, 1), [`400 XRP, transaction ${H('B')}`]); assert.deepEqual(all[at + 1].slice(2), ['2000', '400', '1600', '0', '1600']);
  assert.deepEqual(all[at + 2].slice(2), ['1200', '2000', '-800', '400', '-400']); assert.deepEqual(all[at + 3].slice(2), ['400', '200', '200', '0', '200']);
  const total = all[at + 4]; assert.deepEqual(total, ['Total', '3600', '2600', '1000', '400', '1400']);
  assert.match(text('Schedule 3 2025'), /<f>SUM\(C\d+:C\d+\)<\/f><v>3600<\/v>/); assert.match(text('Schedule 3 2025'), /<f>E\d+\+F\d+<\/f>/);
  const line = (name) => all.find((x) => x[0]?.startsWith(name)).at(-1); assert.deepEqual([line('Line 15200'), line('Line 15301'), line('Taxable')], ['3600', '1400', '700']);
});
test('the summary has the year\'s figures, and nothing typed is a formula', () => {
  const { text } = open(paid), sum = rows(text('Summary')), y = sum.find((x) => x[0] === '2025'); assert.deepEqual(y, ['2025', '3600', '2600', '1000', '400', '1400', '700', '0']);
  assert.match(text('Summary'), /A note\./); assert.match(text('Summary'), /Bank of Canada/); for (const n of ['Dispositions', 'Movements', 'Answers']) assert.doesNotMatch(text(n), /<f>/);
  assert.ok(rows(text('Movements')).some((x) => x.includes('=1+1')));
  assert.ok(rows(text('Movements')).some((x) => x.includes('5000'))); assert.match(text('Schedule 3 2025'), /<f>MAX\(0,ROUND\(G\d+\/2,2\)\)<\/f>/);
});
test('a year waiting for an answer says so, and its dispositions are listed apart', () => {
  const all = rows(open({}).text('Schedule 3 2025')); assert.ok(all.some((x) => /^Not finished/.test(x[0] ?? ""))); assert.ok(all.some((x) => /^Not worked out/.test(x[0] ?? "")));
});
test('an exchange file adds a sheet of what it showed, and its sales and withdrawal fees are dispositions', () => {
  const file = { name: 'Kraken', file: 'ledgers.csv', rows: [{ id: 'K1', at: '2025-01-05T10:00:00Z', loose: false, kind: 'buy', units: 300, usd: 600, fee: 0, feeUsd: 0 }, { id: 'K2', at: '2025-02-01T10:00:00Z', loose: false, kind: 'sell', units: 100, usd: 300, fee: 0, feeUsd: 0 }] };
  const z = unzipSync(toCaWorkbook([r], paid, zipSync, [file], TWO)), names = [...strFromU8(z['xl/workbook.xml']).matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(names.includes('Exchange files')); const s3 = strFromU8(z[`xl/worksheets/sheet${names.indexOf('Schedule 3 2025') + 1}.xml`]); assert.match(s3, /100 XRP, sold on Kraken, reference K2/); assert.match(s3, /wallet and exchange files did/);
});

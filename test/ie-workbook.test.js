import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toIeWorkbook } from '../public/ie-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T12:00:00Z`, n: 1, kind, who, hash, moves });
const TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2])); // two dollars to the euro
// 1,000 XRP bought for €1,000. 400 swapped for CAT in May 2025, the CAT sold at a loss in July, more bought, then a gain on XRP in March 2026 (33%) and on CAT in November 2026 (31%).
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2025-05-01', 'in', BUYER, H('A'), [[0, 1000, 2500]]), ev('2025-05-02', 'swap', null, H('B'), [[0, -400, 1000], [1, 8000, 1000]]), ev('2025-07-01', 'swap', null, H('C'), [[1, -8000, 600], [0, 300, 600]]),
    ev('2025-07-20', 'swap', null, H('D'), [[0, -100, 200], [1, 4000, 200]]), ev('2026-03-01', 'swap', null, H('E'), [[0, -200, 3000], [1, 1000, 3000]]), ev('2026-11-15', 'swap', null, H('F'), [[1, -4000, 5000], [0, 2000, 5000]])] };
const open = (answers) => { const z = unzipSync(toIeWorkbook([r], answers, zipSync, [], TWO)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]) }; };
const rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const paid = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 1000, on: '2024-01-01' } };
const value = (all, name) => all.find((x) => x[0]?.startsWith(name))?.at(-1);

test('each year lists every disposal with the coins it used, first in first out, and its rate', () => {
  const { names, text } = open(paid); assert.deepEqual(names, ['Summary', 'CGT 2026', 'CGT 2025', 'Disposals', 'Movements', 'Income', 'Answers']);
  const all = rows(text('CGT 2025')), at = all.findIndex((x) => x[0] === 'Description');
  assert.deepEqual(all[at + 1], [`400 XRP, transaction ${H('B')}`, '45292', '45779', '0.33', '500', '400', '100']);
  assert.deepEqual(all[at + 2].slice(3), ['0.33', '300', '500', '-200']); assert.deepEqual(all[at + 3].slice(3), ['0.33', '100', '100', '0']);
  assert.deepEqual(all[at + 4], ['Total', '900', '1000', '-100']);
  assert.deepEqual(['Gains', 'Losses', 'Net gain or loss', 'Annual exemption', 'Taxable gain'].map((n) => value(all, n)), ['100', '-200', '-100', '0', '0']);
});
test('2026 has gains at 33% and 31%, and the tax both ways, in formulas', () => {
  const { text } = open(paid), x = text('CGT 2026'), all = rows(x);
  assert.deepEqual(['Gains', 'Losses', 'Net gain or loss', 'Annual exemption', 'Taxable gain', 'Gains taxed at 33%', 'Gains taxed at 31%'].map((n) => value(all, n)), ['3700', '0', '3700', '1270', '2430', '1300', '2400']);
  assert.equal(value(all, 'Tax, with losses and the exemption off the 33% gains first'), '753.9'); assert.equal(value(all, 'Tax, with losses and the exemption off the 31% gains first'), '779.3');
  assert.match(x, /<f>MIN\(1270,MAX\(0,G\d+\)\)<\/f>/); assert.match(x, /<f>SUMIFS\(G\d+:G\d+,G\d+:G\d+,&quot;&gt;0&quot;,D\d+:D\d+,0\.33\)<\/f>/);
  assert.equal(value(all, 'Due by 15 December 2026'), '753.9');
});
test('the summary has each year, and nothing typed is a formula', () => {
  const { text } = open(paid), sum = rows(text('Summary'));
  assert.deepEqual(sum.find((x) => x[0] === '2026'), ['2026', '4000', '300', '3700', '0', '3700', '1270', '2430', '753.9', '779.3', '0']);
  assert.match(text('Summary'), /A note\./); assert.match(text('Summary'), /Source: ECB statistics/); for (const n of ['Disposals', 'Movements', 'Answers']) assert.doesNotMatch(text(n), /<f>/);
  assert.ok(rows(text('Movements')).some((x) => x.includes('=1+1'))); assert.ok(rows(text('Movements')).some((x) => x.includes('1250')));
});
test('when December\'s losses bring the year\'s tax below what was due by 15 December, nothing is shown as due by 31 January', () => {
  const late = { ...r, events: [...r.events, ev('2026-12-05', 'swap', null, H('G'), [[1, -1000, 600], [0, 100, 600]])] };
  const z = unzipSync(toIeWorkbook([late], paid, zipSync, [], TWO)), all = rows(strFromU8(z['xl/worksheets/sheet2.xml']));
  assert.equal(value(all, 'Due by 31 January 2027'), '0'); assert.equal(value(all, 'The year\'s tax is less than the 15 December figure by'), '372.6');
});

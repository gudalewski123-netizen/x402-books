import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toEsWorkbook } from '../public/es-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T12:00:00Z`, n: 1, kind, who, hash, moves });
const TWO = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 2])); // two dollars to the euro
// 1,000 XRP bought for €1,000. 400 swapped for CAT in May 2025, the CAT sold at a loss in July, and 5,000 of the 8,000 bought back within the year (July and March), then gains in 2026.
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2025-05-01', 'in', BUYER, H('A'), [[0, 1000, 2500]]), ev('2025-05-02', 'swap', null, H('B'), [[0, -400, 1000], [1, 8000, 1000]]), ev('2025-07-01', 'swap', null, H('C'), [[1, -8000, 600], [0, 300, 600]]),
    ev('2025-07-20', 'swap', null, H('D'), [[0, -100, 200], [1, 4000, 200]]), ev('2026-03-01', 'swap', null, H('E'), [[0, -200, 3000], [1, 1000, 3000]]), ev('2026-11-15', 'swap', null, H('F'), [[1, -4000, 5000], [0, 2000, 5000]])] };
const open = (answers) => { const z = unzipSync(toEsWorkbook([r], answers, zipSync, [], TWO)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]) }; };
const rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const paid = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 1000, on: '2024-01-01' } };
const value = (all, name) => all.find((x) => x.length > 1 && x[0]?.startsWith(name))?.at(-1);

test('each year lists every disposal, first in first out, with what it was given for, and the year in formulas', () => {
  const { names, text } = open(paid); assert.deepEqual(names, ['Summary', 'Renta 2026', 'Renta 2025', 'Disposals', 'Movements', 'Income', 'Answers']);
  const all = rows(text('Renta 2025')), at = all.findIndex((x) => x[0] === 'Description');
  assert.deepEqual(all[at + 1], [`400 XRP, transaction ${H('B')}`, '45292', '45779', 'Another crypto-asset', '500', '400', '100', '0', '100']);
  assert.deepEqual(all[at + 2].slice(4), ['300', '500', '-200', '0', '-200']); assert.deepEqual(all[at + 3].slice(4), ['100', '100', '0', '0', '0']);
  assert.deepEqual(['Gains', 'Losses', 'Net gain or loss', 'Tax on this alone'].map((n) => value(all, n)), ['100', '-200', '-100', '0']);
  assert.deepEqual(['Losses held', 'Net gain or loss with it', 'Tax with it'].map((n) => value(all, n)), ['125', '25', '4.75']);
});
test('the tax is the savings scale of the year as a formula, both ways', () => {
  const { text } = open(paid), x = text('Renta 2026'), all = rows(x);
  assert.deepEqual(['Net gain or loss', 'Tax on this alone', 'Net gain or loss with it', 'Tax with it'].map((n) => value(all, n)), ['3700', '703', '3600', '684']);
  assert.match(x, /<f>ROUND\(MAX\(0,MIN\(G\d+,6000\)\)\*0\.19\+MAX\(0,MIN\(G\d+,50000\)-6000\)\*0\.21\+MAX\(0,MIN\(G\d+,200000\)-50000\)\*0\.23\+MAX\(0,MIN\(G\d+,300000\)-200000\)\*0\.27\+MAX\(0,G\d+-300000\)\*0\.3,2\)<\/f>/);
  const ret = all.findIndex((r) => r[0] === 'Coin'); assert.deepEqual(all.slice(ret + 1, ret + 3).map((r) => r.slice(0, 6)), [['=1+1', 'Another crypto-asset', '1', '2500', '100', '2400'], ['XRP', 'Another crypto-asset', '1', '1500', '200', '1300']]);
});
test('the summary has each year, and nothing typed is a formula', () => {
  const { text } = open(paid), sum = rows(text('Summary'));
  assert.deepEqual(sum.find((x) => x[0] === '2026'), ['2026', '4000', '300', '3700', '0', '3700', '703', '3600', '684', '0']);
  assert.match(text('Summary'), /A note\./); assert.match(text('Summary'), /Source: ECB statistics/); for (const n of ['Disposals', 'Movements', 'Answers']) assert.doesNotMatch(text(n), /<f>/);
  assert.ok(rows(text('Movements')).some((x) => x.includes('=1+1')));
});

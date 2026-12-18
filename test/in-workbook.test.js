import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toInWorkbook } from '../public/in-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T06:00:00Z`, n: 1, kind, who, hash, moves });
const HUNDRED = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 0.01])); // a hundred rupees to the dollar
// 1,000 XRP bought for ₹1,00,000. 400 swapped for CAT in May 2025 at a gain, the CAT swapped back at a loss in July, 100 XRP given away in
// March 2026, then 500 XRP swapped for CAT at a gain in May 2026 and that CAT swapped back at a loss in November.
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2025-05-01', 'in', BUYER, H('A'), [[0, 1000, 2500]]), ev('2025-05-02', 'swap', null, H('B'), [[0, -400, 1000], [1, 8000, 1000]]), ev('2025-07-01', 'swap', null, H('C'), [[1, -8000, 600], [0, 300, 600]]),
    ev('2026-03-01', 'out', 'rFriend', H('D'), [[0, -100, 300]]), ev('2026-05-01', 'swap', null, H('E'), [[0, -500, 5000], [1, 2000, 5000]]), ev('2026-11-15', 'swap', null, H('F'), [[1, -2000, 4000], [0, 1000, 4000]])] };
const answers = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 100000, on: '2024-01-01' }, 'out|rFriend|XRP': { is: 'gift' } };
const open = () => { const z = unzipSync(toInWorkbook([r], answers, zipSync, [], HUNDRED)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]) }; };
const rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const value = (all, name) => all.find((x) => x.length > 1 && x[0]?.startsWith(name))?.at(-1);

test('Schedule VDA for each year: every transfer that is taxed, in the return\'s columns, with a loss entered as nil', () => {
  const { names, text } = open(); assert.deepEqual(names, ['Summary', 'VDA 2026-27', 'VDA 2025-26', 'Transfers', 'Movements', 'Income', 'Answers']);
  const all = rows(text('VDA 2025-26')), at = all.findIndex((x) => x[0] === 'Sl. No.');
  assert.deepEqual(all[at + 1], ['1', '45292', '45779', 'Capital gain', '40000', '100000', '60000', '60000', `400 XRP, transaction ${H('B')}`]);
  assert.deepEqual(all[at + 2].slice(0, 8), ['2', '45779', '45839', 'Capital gain', '100000', '60000', '0', '-40000']);
  assert.deepEqual(['Total', 'Tax at 30%', 'Health and Education Cess', 'Tax and cess', 'Losses, which count for nothing'].map((n) => value(all, n)), ['60000', '18000', '720', '18720', '-40000']);
  assert.ok(all.some((x) => /^100 XRP, given away/.test(x[0] ?? '')));
});
test('the income, the tax and the cess are formulas on the rows, as the return works them out', () => {
  const { text } = open(), x = text('VDA 2026-27'), all = rows(x);
  assert.deepEqual(['Total', 'Tax at 30%', 'Health and Education Cess', 'Tax and cess'].map((n) => value(all, n)), ['450000', '135000', '5400', '140400']);
  assert.match(x, /<f>MAX\(0,ROUND\(F\d+-E\d+,2\)\)<\/f>/); assert.match(x, /<f>ROUND\(G\d+\*0\.3,2\)<\/f>/); assert.match(x, /<f>ROUND\(G\d+\*0\.04,2\)<\/f>/);
  assert.match(x, /Income-tax Act, 2025/); assert.match(text('VDA 2025-26'), /section 115BBH/);
});
test('the summary has each year, and nothing typed is a formula', () => {
  const { text } = open(), sum = rows(text('Summary'));
  assert.deepEqual(sum.find((x) => x[0] === '2026-27'), ['2026-27', '2', '900000', '550000', '450000', '100000', '135000', '5400', '140400', '0']);
  assert.deepEqual(sum.find((x) => x[0] === '2025-26'), ['2025-26', '2', '160000', '140000', '60000', '40000', '18000', '720', '18720', '0']);
  assert.match(text('Summary'), /A note\./); assert.match(text('Summary'), /Source: ECB statistics/); for (const n of ['Transfers', 'Movements', 'Answers']) assert.doesNotMatch(text(n), /<f>/);
  assert.ok(rows(text('Movements')).some((x) => x.includes('=1+1')));
});

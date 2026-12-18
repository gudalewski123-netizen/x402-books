import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toDeWorkbook } from '../public/de-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T10:00:00Z`, n: 1, kind, who, hash, moves });
const TWO = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 2])); // two dollars to the euro
const xl = (d) => String(Date.parse(d) / 86400000 + 25569);
// 1,000 XRP bought for €1,000 on 1 January 2024. In 2025: 400 XRP swapped for CAT (held over a year, so not taxed), the CAT swapped back at
// a €1,000 loss, 600 XRP swapped for CAT (not taxed), and that CAT swapped back at a €1,500 gain: €500 in all, under the €1,000 limit.
// In 2026: 100 XRP given away, 1,200 XRP swapped for CAT at a €1,833.33 loss, and the CAT swapped back at a €4,000 gain: €2,166.67 in all.
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2024-01-02', 'in', BUYER, H('A'), [[0, 1000, 2400]]), ev('2025-03-01', 'swap', null, H('B'), [[0, -400, 3000], [1, 8000, 3000]]), ev('2025-05-01', 'swap', null, H('C'), [[1, -8000, 1000], [0, 300, 1000]]),
    ev('2025-08-01', 'swap', null, H('D'), [[0, -600, 6000], [1, 2000, 6000]]), ev('2025-11-15', 'swap', null, H('E'), [[1, -2000, 9000], [0, 1000, 9000]]), ev('2026-02-01', 'out', 'rFriend', H('F'), [[0, -100, 300]]),
    ev('2026-04-01', 'swap', null, H('G'), [[0, -1200, 6000], [1, 6000, 6000]]), ev('2026-10-01', 'swap', null, H('I'), [[1, -6000, 14000], [0, 2000, 14000]])] };
const answers = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 1000, on: '2024-01-01' }, 'out|rFriend|XRP': { is: 'gift' } };
const open = () => { const z = unzipSync(toDeWorkbook([r], answers, zipSync, [], TWO)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]) }; };
const rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const value = (all, name) => all.find((x) => x.length > 1 && x[0]?.startsWith(name))?.at(-1);

test('a statement for Anlage SO for each year: every part of a sale held for a year or less, with its gain or loss as a formula', () => {
  const { names, text } = open(); assert.deepEqual(names, ['Summary', 'Anlage SO 2026', 'Anlage SO 2025', 'Sales', 'Held now', 'Movements', 'Income', 'Answers']);
  const all = rows(text('Anlage SO 2025')), at = all.findIndex((x) => x[0] === 'No.');
  assert.deepEqual(all[at + 1], ['1', '=1+1', xl('2025-03-01'), xl('2025-03-01'), xl('2025-05-01'), '8000', '500', '1500', '0', '-1000', `transaction ${H('C')}`]);
  assert.deepEqual(all[at + 2].slice(0, 10), ['2', '=1+1', xl('2025-08-01'), xl('2025-08-01'), xl('2025-11-15'), '2000', '4500', '3000', '0', '1500']);
  assert.deepEqual(['Gains and losses set against each other', 'Taxable', 'Loss to carry'].map((n) => value(all, n)), ['500', '0', '0']);
  assert.match(text('Anlage SO 2025'), /<f>ROUND\(G\d+-H\d+-I\d+,2\)<\/f>/); assert.match(text('Anlage SO 2025'), /<f>IF\(AND\(J\d+&gt;0,J\d+&lt;1000\),0,MAX\(J\d+,0\)\)<\/f>/);
  assert.ok(all.some((x) => x[0] === 'XRP' && x.includes(xl('2024-01-01')) && x.includes('1100'))); // held over a year, so listed apart
});
test('a year over the limit is taxed in full, and a gift is listed apart, as no sale', () => {
  const { text } = open(), all = rows(text('Anlage SO 2026'));
  assert.deepEqual(['Gains and losses set against each other', 'Taxable', 'Loss to carry'].map((n) => value(all, n)), ['2166.67', '2166.67', '0']);
  const at = all.findIndex((x) => x[0] === 'No.'); assert.deepEqual(all[at + 1].slice(0, 10), ['1', 'XRP', xl('2025-05-01'), xl('2025-11-15'), xl('2026-04-01'), '1200', '3000', '4833.33', '0', '-1833.33']);
  assert.ok(all.some((x) => /^100 XRP, given away/.test(x[0] ?? ''))); assert.match(text('Anlage SO 2026'), /§ 23 Abs\. 1 Satz 1 Nr\. 2 EStG/);
});
test('the summary has each year, what is held now says from when it is tax free, and nothing typed is a formula', () => {
  const { text } = open(), sum = rows(text('Summary'));
  assert.deepEqual(sum.find((x) => x[0] === '2025'), ['2025', '2', '5000', '4500', '1500', '-1000', '500', '1000', '0', '0', '3500', '0', '0']);
  assert.deepEqual(sum.find((x) => x[0] === '2026'), ['2026', '2', '10000', '7833.33', '4000', '-1833.33', '2166.67', '1000', '2166.67', '0', '0', '0', '0']);
  assert.deepEqual(rows(text('Held now')).find((x) => x[0] === 'XRP'), ['XRP', '2000', '7000', xl('2026-10-01'), xl('2027-10-02')]);
  assert.match(text('Summary'), /A note\./); assert.match(text('Summary'), /Source: ECB statistics/); for (const n of ['Sales', 'Movements', 'Answers', 'Held now']) assert.doesNotMatch(text(n), /<f>/);
});

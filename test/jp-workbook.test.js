import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toJpWorkbook } from '../public/jp-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T03:00:00Z`, n: 1, kind, who, hash, moves });
const ONE = Object.fromEntries(Array.from({ length: 2400 }, (_, i) => [new Date(Date.UTC(2021, 0, 1 + i)).toISOString().slice(0, 10), 1])); // a dollar for a yen
// 10 XRP bought for 1,000 yen, then the tax agency's own example (FAQ 2-4) in CAT, each purchase and sale for one XRP.
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2025-01-02', 'in', BUYER, H('A'), [[0, 10, 1500]]), ev('2025-03-01', 'swap', null, H('B'), [[0, -1, 1845000], [1, 4, 1845000]]), ev('2025-06-20', 'swap', null, H('C'), [[0, -1, 1650000], [1, 2, 1650000]]),
    ev('2025-07-10', 'swap', null, H('D'), [[1, -2, 2400000], [0, 1, 2400000]]), ev('2025-09-15', 'swap', null, H('E'), [[0, -1, 542800], [1, 0.5, 542800]]), ev('2025-11-30', 'swap', null, H('F'), [[1, -3, 2895000], [0, 1, 2895000]])] };
const answers = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 1000, on: '2025-01-01' } };
const open = (method) => { const z = unzipSync(toJpWorkbook([r], answers, zipSync, [], ONE, method)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]) }; };
const rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const value = (all, name) => all.find((x) => x.length > 1 && x[0]?.startsWith(name))?.at(-1);

test('a calculation for each year like the tax agency\'s sheet for the total average method, with its sums as formulas', () => {
  const { names, text } = open(); assert.deepEqual(names, ['Summary', 'Calculation 2025', 'Sales', 'Held now', 'Movements', 'Income', 'Answers']);
  const all = rows(text('Calculation 2025')), cat = all.find((x) => x[0] === '=1+1');
  assert.deepEqual(cat, ['=1+1', '0', '0', '6.5', '4037800', '621200', '5', '3106000', '1.5', '931800', '5295000', '2189000']);
  const xml = text('Calculation 2025');
  for (const f of [/<f>IF\(B\d+\+D\d+=0,0,\(C\d+\+E\d+\)\/\(B\d+\+D\d+\)\)<\/f>/, /<f>F\d+\*G\d+<\/f>/, /<f>B\d+\+D\d+-G\d+<\/f>/, /<f>F\d+\*I\d+<\/f>/, /<f>ROUNDDOWN\(K\d+,0\)-ROUNDUP\(H\d+,0\)<\/f>/]) assert.match(xml, f);
  const xrp = all.find((x) => x[0] === 'XRP'); assert.deepEqual([xrp[3], xrp[4], xrp[7], xrp[10], xrp[11]], ['12', '5296000', '1324000', '4037800', '2713800']); // 12 XRP cost 5,296,000 yen, so 3 cost 1,324,000
  assert.equal(value(all, 'Income from crypto-asset trades'), '4902800'); assert.equal(value(all, 'Miscellaneous income from crypto-assets'), '4902800');
  assert.match(xml, /total average method/); assert.match(xml, /Income Tax Act s\. 48-2/);
});
test('by the moving average method what is held at the end is a value, and what was sold cost the rest', () => {
  const { text } = open('moving'), all = rows(text('Calculation 2025')), cat = all.find((x) => x[0] === '=1+1');
  assert.deepEqual(cat, ['=1+1', '0', '0', '6.5', '4037800', '5', '3080200', '1.5', '957600', '5295000', '2214800']); // no average column: it changes with each purchase
  assert.match(text('Calculation 2025'), /<f>C\d+\+E\d+-J\d+<\/f>/); assert.match(text('Calculation 2025'), /moving average method/);
});
test('the summary has each year, what is held now is at its average cost, and nothing typed is a formula', () => {
  const { text } = open(), sum = rows(text('Summary'));
  assert.deepEqual(sum.find((x) => x[0] === '2025'), ['2025', '2', '9332800', '4430000', '4902800', '0', '4902800', '0']);
  const held = rows(text('Held now')); assert.deepEqual(held.find((x) => x[0] === '=1+1'), ['=1+1', '1.5', '931800', '621200']);
  assert.doesNotMatch(text('Summary'), /<f>1\+1<\/f>/); assert.match(text('Summary'), /A note\./);
});

// Values with fractions of a sen, over two years, so that a sum or a carried value worked out from more than the sheet shows would show.
const odd = { ...r, events: [ev('2025-01-02', 'in', BUYER, H('A'), [[0, 10, 1500]]), ev('2025-03-01', 'swap', null, H('B'), [[0, -1, 1000.006], [1, 3, 1000.006]]), ev('2025-04-01', 'swap', null, H('C'), [[0, -1, 333.337], [1, 1, 333.337]]),
  ev('2025-05-01', 'swap', null, H('D'), [[1, -1, 500.004], [0, 1, 500.004]]), ev('2026-02-01', 'swap', null, H('E'), [[0, -1, 0.333], [1, 0.001, 0.333]]), ev('2026-03-01', 'swap', null, H('F'), [[1, -2.9, 1700.555], [0, 1, 1700.555]])] };
const cells = (method) => {
  const z = unzipSync(toJpWorkbook([odd], answers, zipSync, [], ONE, method)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]);
  return names.filter((n) => n.startsWith('Calculation')).flatMap((n) => rows(strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`])).filter((x) => x.length >= 11 && /^\d/.test(x[1])).map((x) => [n, ...x]));
};
test('every figure on the calculation sheets is what Excel gets again from the cells it shows, so the page and the sheet agree to the sen', () => {
  const up = (v) => Math.ceil(Math.round(v * 100) / 100), near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.006, `${what}: ${a} against ${b}`);
  const total = cells('total'), moving = cells('moving'); assert.equal(total.length, 4); assert.equal(moving.length, 4);
  for (const [sheet, coin, ...x] of total) {
    const [A, B, C, D, E, F, G, H, I, K, L] = x.map(Number), unit = A + C === 0 ? 0 : (B + D) / (A + C);
    near(E, unit, `${sheet} ${coin} E`); near(G, unit * F, `${sheet} ${coin} G`); near(H, A + C - F, `${sheet} ${coin} H`); near(I, unit * H, `${sheet} ${coin} I`); assert.equal(L, Math.floor(K) - up(unit * F), `${sheet} ${coin} L`);
  }
  for (const [sheet, coin, ...x] of moving) {
    const [A, B, C, D, F, G, H, I, K, L] = x.map(Number);
    near(G, B + D - I, `${sheet} ${coin} G`); near(H, A + C - F, `${sheet} ${coin} H`); assert.equal(L, Math.floor(K) - up(B + D - I), `${sheet} ${coin} L`);
  }
  const by = (list, sheet, coin) => list.find((x) => x[0] === sheet && x[1] === coin);
  for (const list of [total, moving]) assert.equal(by(list, 'Calculation 2026', '=1+1')[3], by(list, 'Calculation 2025', '=1+1').at(list === total ? 10 : 9)); // last year's end is this year's start
});

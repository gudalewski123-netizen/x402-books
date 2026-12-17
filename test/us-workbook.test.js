import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { boxOf, toUsWorkbook } from '../public/us-workbook.js';
import { ME, BUYER } from './helpers.js';

const H = (c) => c.repeat(64), ev = (at, kind, who, hash, moves) => ({ at: `${at}T17:00:00Z`, n: 1, kind, who, hash, moves });
const r = { address: ME, at: '2026-12-17T12:00:00Z', money: 'usd', complete: true, fees: 0.02, notes: ['A note.'], coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [ev('2025-05-01', 'in', BUYER, H('A'), [[0, 1000, 2500]]), ev('2025-05-02', 'swap', null, H('B'), [[0, -400, 1000], [1, 8000, 1000]]), ev('2026-07-01', 'swap', null, H('C'), [[1, -8000, 1600], [0, 500, 1600]]), ev('2026-08-01', 'swap', null, H('D'), [[0, -700, 2100], [1, 10, 2100]])] };
const open = (answers, reports = [r]) => { const z = unzipSync(toUsWorkbook(reports, answers, zipSync)), wb = strFromU8(z['xl/workbook.xml']), names = [...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]); return { names, text: (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]), styles: strFromU8(z['xl/styles.xml']) }; };
const value = (xml, at) => xml.match(new RegExp(`<c r="${at}"[^>]*>(?:<f>.*?</f>)?(?:<v>(.*?)</v>|<is><t[^>]*>(.*?)</t></is>)`))?.slice(1).find((v) => v !== undefined);
const cells = (xml, ...at) => at.map((c) => value(xml, c)), rows = (xml) => [...xml.matchAll(/<row r="\d+">(.*?)<\/row>/g)].map((m) => [...m[1].matchAll(/<c r="([A-Z])\d+"[^>]*>(?:<f>(.*?)<\/f>)?(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)?/g)].map((c) => c[3] ?? c[4] ?? ''));
const serial = (d) => String(Date.parse(d) / 86_400_000 + 25_569), paid = { [`in|${BUYER}|XRP`]: { is: 'paid', usd: 500, on: '2020-01-01' } };

test('each year has a statement laid out like Form 8949, short term then long term, with totals that add up in Excel', () => {
  const { names, text } = open(paid); assert.deepEqual(names, ['Summary', 'Form 8949 2026', 'Form 8949 2025', 'Sales', 'Movements', 'Income', 'Answers']);
  const all = rows(text('Form 8949 2026')), short = all.findIndex((x) => /^Part I\b.*box I/.test(x[0])), long = all.findIndex((x) => /^Part II\b.*box L/.test(x[0]));
  assert.deepEqual(all[short + 1].slice(0, 3), ['(a) Description of property', '(b) Date acquired', '(c) Date sold']);
  // 700 XRP sold in August: 600 of the first 1,000, held since 2020, then 100 of the 500 from July.
  assert.deepEqual(all[short + 2], [`100 XRP, transaction ${H('D')}`, serial('2026-07-01'), serial('2026-08-01'), '300', '320', '', '', '-20']); assert.deepEqual(all[short + 3], ['Total', '300', '320', '0', '-20']);
  assert.deepEqual(all.slice(long + 2, long + 4), [[`600 XRP, transaction ${H('D')}`, serial('2020-01-01'), serial('2026-08-01'), '1800', '300', '', '', '1500'], [`8000 =1+1, transaction ${H('C')}`, serial('2025-05-02'), serial('2026-07-01'), '1600', '1000', '', '', '600']]);
  const n = long + 5; assert.match(text('Form 8949 2026'), new RegExp(`<c r="D${n}"[^>]*><f>SUM\\(D${long + 3}:D${long + 4}\\)</f><v>3400</v>`)); assert.equal(value(text('Form 8949 2026'), `H${n}`), '2100');
});
test('sales still waiting for an answer are listed apart, and the totals say so', () => {
  const { text } = open({}), all = rows(text('Form 8949 2026')), at = all.findIndex((x) => /^Not worked out/.test(x[0])); assert.ok(at > 0); assert.deepEqual(all[at + 2].slice(0, 1), [`700 XRP, transaction ${H('D')}`]); assert.match(text('Form 8949 2026'), /1 question on the Answers sheet has no answer/); assert.equal(value(text('Answers'), 'I2'), 'Not answered');
});
test('the other sheets list the sales, movements, income and answers, with ledger names as plain text', () => {
  const { text, styles } = open({ [`in|${BUYER}|XRP`]: { is: 'earned' } });
  assert.deepEqual(cells(text('Income'), 'A2', 'C2', 'D2', 'E2', 'F2'), [serial('2025-05-01'), '1000', 'XRP', '2500', BUYER]);
  assert.deepEqual(cells(text('Movements'), 'A2', 'C2', 'D2', 'F2', 'G2', 'H2'), [serial('2025-05-01'), 'Arrived', 'XRP', '1000', '2500', BUYER]); assert.deepEqual(cells(text('Sales'), 'C2', 'L2'), ['XRP', ME]);
  assert.deepEqual(cells(text('Answers'), 'A2', 'B2', 'C2', 'I2'), ['Arrived', 'XRP', BUYER, 'Income that day']); for (const n of ['Sales', 'Movements', 'Income', 'Answers']) assert.doesNotMatch(text(n), /<f>/); assert.match(text('Summary'), /A note\./); assert.match(styles, /mm\/dd\/yyyy/);
});
test('arrivals answered one by one are listed one by one', () => {
  const two = { ...r, events: [...r.events, ev('2026-09-01', 'in', BUYER, H('E'), [[0, 5, 15]])] }, k = `in|${BUYER}|XRP`;
  const { text } = open({ [k]: { is: 'each' }, [`${k}|${H('A')}`]: { is: 'paid', usd: 9, on: '2021-02-03' } }, [two]); assert.deepEqual(cells(text('Answers'), 'H2', 'I2', 'J2', 'K2', 'H3', 'I3'), ['1000', 'Bought earlier', '9', serial('2021-02-03'), '5', 'Not answered']);
});
test('the box letters changed with the 2025 form, and a typed adjustment changes the gain', () => {
  assert.deepEqual(['2024', '2025', '2026'].map((y) => Object.values(boxOf(y)).join('')), ['CF', 'IL', 'IL']); assert.match(open(paid).text('Form 8949 2026'), /ROUND\(D(\d+)-E\1\+G\1,2\)/);
});
test('an exchange file adds a sheet of what it showed, and its withdrawal fees are lines of their own', () => {
  const file = { name: 'Kraken', file: 'ledgers.csv', rows: [{ id: 'Kraken R1', at: '2020-01-01T15:00:00Z', kind: 'buy', units: 1001, usd: 500.5, fee: 0, feeUsd: 0 }, { id: 'Kraken R2', at: '2025-05-01T16:00:00Z', kind: 'out', units: 1000, usd: null, fee: 1, feeUsd: 2.5 }] };
  const z = unzipSync(toUsWorkbook([r], {}, zipSync, [file])), names = [...strFromU8(z['xl/workbook.xml']).matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]), text = (n) => strFromU8(z[`xl/worksheets/sheet${names.indexOf(n) + 1}.xml`]);
  assert.ok(names.includes('Exchange files')); const ex = rows(text('Exchange files')); assert.deepEqual(ex[2].slice(0, 5), ['Kraken, ledgers.csv', serial('2025-05-01'), 'Withdrawal', '1000', '']); assert.equal(ex[2].at(-2), ME);
  const all = rows(text('Form 8949 2025')); assert.ok(all.some((x) => x[0] === '1 XRP, kept by Kraken as a withdrawal fee, reference R2' && x[3] === '2.5' && x[4] === '0.5'), JSON.stringify(all));
  const sales = rows(text('Sales')), fee = sales.find((x) => x.includes('Kraken R2')); assert.deepEqual(fee.slice(-2), ['Kraken', 'Kraken R2']);
});

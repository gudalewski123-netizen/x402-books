import test from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, unzipSync, zipSync } from 'fflate';
import { toSwapWorkbook } from '../public/swap-workbook.js';
import { joinReports } from '../public/join.js';
import { ME, BUYER } from './helpers.js';

const r = { address: ME, at: '2026-12-17T12:00:00Z', complete: true, fees: 0.02, notes: ['A note.'],
  coins: [{ name: 'XRP', issuer: null, kind: 'coins', ties: true }, { name: '=1+1', issuer: BUYER, kind: 'coins', ties: true }],
  events: [{ day: '2025-05-01', kind: 'in', who: BUYER, hash: 'A1', moves: [[0, 1000, 1600]] }, { day: '2025-05-02', kind: 'swap', who: null, hash: 'A2', moves: [[0, -400, 640], [1, 8000, 640]] }, { day: '2025-07-01', kind: 'swap', who: null, hash: 'A3', moves: [[1, -8000, 1000], [0, 500, 1000]] }] };
const open = (answers) => { const z = unzipSync(toSwapWorkbook(r, answers, zipSync)); return { wb: strFromU8(z['xl/workbook.xml']), text: (n) => strFromU8(z[`xl/worksheets/sheet${n}.xml`]) }; };
const value = (xml, at) => xml.match(new RegExp(`<c r="${at}"[^>]*>(?:<f>.*?</f>)?(?:<v>(.*?)</v>|<is><t[^>]*>(.*?)</t></is>)`))?.slice(1).find((v) => v !== undefined);
const cells = (xml, ...at) => at.map((c) => value(xml, c));

test('the swap workbook holds the form figures, every disposal, every movement and what was answered', () => {
  const { wb, text } = open({ [`in|${BUYER}|XRP`]: { is: 'paid', gbp: 1000 } });
  assert.deepEqual([...wb.matchAll(/sheet name="([^"]+)"/g)].map((m) => m[1]), ['Summary', 'Tax return', 'Disposals', 'Movements', 'Answers']);
  assert.deepEqual(cells(text(2), 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9'), ['2025/26', '2', '1640', '1040', '600', '0', '0']);
  assert.deepEqual(cells(text(3), 'B2', 'C2', 'D2', 'E2', 'F2', 'G2', 'H2', 'I2', 'J2', 'K2', 'L2'), ['2025/26', '=1+1', BUYER, 'Worked out', '8000', '1000', '640', '360', '0', '0', '8000']);
  assert.deepEqual(cells(text(4), 'C2', 'D2', 'F2', 'G2', 'H2', 'I2'), ['Arrived', 'XRP', '1000', '1600', BUYER, 'https://livenet.xrpl.org/transactions/A1']); assert.deepEqual(cells(text(4), 'C3', 'F3', 'F4'), ['Swap', '-400', '8000']);
  assert.deepEqual(cells(text(5), 'A2', 'B2', 'H2', 'I2'), ['Arrived', 'XRP', 'Bought earlier', '1000']); assert.doesNotMatch(text(4) + text(5), /<f>/); assert.doesNotMatch(text(2), /no answer/); assert.match(text(1), /A note\./);
});
test('without an answer the cost is a blank to fill in, and the form figures say so', () => {
  const { text } = open({}); assert.deepEqual(cells(text(3), 'C3', 'E3', 'G3', 'H3'), ['XRP', 'Needs an answer', '640', undefined]); assert.equal(value(text(2), 'C9'), '1'); assert.equal(value(text(5), 'H2'), 'Not answered'); assert.match(text(2), /1 question on the Answers sheet has no answer/);
});
test('several wallets and an exchange file are all named, with where each movement was and any fee', () => {
  const j = joinReports([r, { ...r, address: BUYER, events: [] }], [{ name: 'Kraken', trades: [{ id: 'T1', day: '2025-08-01', units: -100, gbp: 200, fee: 0.5 }] }]);
  const z = unzipSync(toSwapWorkbook(j, { [`in|${BUYER}|XRP`]: { is: 'day' } }, zipSync)), text = (n) => strFromU8(z[`xl/worksheets/sheet${n}.xml`]);
  assert.deepEqual(cells(text(1), 'A2', 'B2', 'A3', 'B3', 'A4', 'B4'), ['Address', ME, 'Address', BUYER, 'Exchange trades', 'Kraken']); assert.match(text(2), /these wallets and files/);
  const last = [...text(4).matchAll(/<row r="(\d+)"/g)].at(-1)[1]; assert.deepEqual(cells(text(4), ...['C', 'F', 'G', 'I', 'J', 'K'].map((c) => c + last)), ['Sold on an exchange', '-100', '200', undefined, 'Kraken', '0.5']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readTrades } from '../public/trades.js';

const price = (day) => ({ '2025-05-01': 1.5, '2025-05-02': 2 })[day] ?? null;
const read = (lines) => readTrades(Array.isArray(lines) ? lines.join('\n') : lines, price);
const rows = (r) => r.trades.map((t) => [t.day, t.units, t.gbp, t.fee]);

// --- Kraken trades
const KT = '"txid","ordertxid","pair","time","type","ordertype","price","cost","fee","vol","margin","misc","ledgers"';
const kt = (id, pair, time, type, cost, fee, vol, margin = 0) => `"${id}","O1","${pair}","${time}","${type}","limit",1.6,${cost},${fee},${vol},${margin},"","L1,L2"`;
test('reads Kraken trades: a fee is part of what was paid, and a cost of selling', () => {
  const r = read([KT, kt('T1', 'XXRPZGBP', '2025-05-01 10:00:00.1234', 'buy', 160, 0.4, 100), kt('T2', 'XRP/GBP', '2025-05-02 10:00:00.1234', 'sell', 100, 0.25, 50)]);
  assert.equal(r.name, 'Kraken'); assert.deepEqual(rows(r), [['2025-05-01', 100, 160.4, 0], ['2025-05-02', -50, 100, 0.25]]); assert.deepEqual(r.trades.map((t) => t.id), ['Kraken T1', 'Kraken T2']);
});
test('Kraken\'s times are UTC, so a late evening in summer is the next day here', () => assert.equal(read([KT, kt('T1', 'XRPGBP', '2025-05-01 23:30:00', 'buy', 160, 0, 100)]).trades[0].day, '2025-05-02'));
test('trades not priced in pounds use the day\'s XRP price, and are counted', () => {
  const r = read([KT, kt('T1', 'XXRPZUSD', '2025-05-01 10:00:00', 'buy', 200, 1, 100), kt('T2', 'XXRPXXBT', '2025-05-02 10:00:00', 'sell', 0.01, 0, 100), kt('T3', 'XRPUSDT', '2020-01-01 10:00:00', 'buy', 9, 0, 100)]);
  assert.deepEqual(rows(r), [['2020-01-01', 100, null, 0], ['2025-05-01', 100, 150, 0], ['2025-05-02', -100, 200, 0]]); assert.equal(r.atDayPrice, 3);
});
test('other coins are left out, and XRP used to buy one counts as going', () => {
  const r = read([KT, kt('T1', 'XXBTZGBP', '2025-05-01 10:00:00', 'buy', 200, 1, 0.01), kt('T2', 'SOL/XRP', '2025-05-01 10:00:00', 'buy', 40, 2, 1), kt('T3', 'SOL/XRP', '2025-05-02 10:00:00', 'sell', 40, 2, 1)]);
  assert.deepEqual(rows(r), [['2025-05-01', -42, 63, 0], ['2025-05-02', 38, 76, 0]]); assert.equal(r.others, 1);
});
test('margin trades are left out and counted', () => { const r = read([KT, kt('T1', 'XXRPZGBP', '2025-05-01 10:00:00', 'buy', 160, 0.4, 100, 32)]); assert.deepEqual([r.trades.length, r.margin], [0, 1]); });

// --- Kraken ledger
const KL = '"txid","refid","time","type","subtype","aclass","asset","amount","fee","balance"';
const kl = (ref, type, asset, amount, fee = 0, time = '2025-05-01 10:00:00') => `"L${ref}${asset}","${ref}","${time}","${type}","","currency","${asset}",${amount},${fee},0`;
test('reads a Kraken ledger, where a trade is two rows and so is a purchase from the app', () => {
  const r = read([KL, kl('R0', 'deposit', 'ZGBP', 500), kl('R1', 'trade', 'ZGBP', -160, 0.4), kl('R1', 'trade', 'XXRP', 100), kl('R2', 'spend', 'GBP', -50, 1), kl('R2', 'receive', 'XRP', 30), kl('R3', 'trade', 'XXRP', -20), kl('R3', 'trade', 'ZGBP', 40, 0.1), kl('R4', 'withdrawal', 'XXRP', -60, 0.02), kl('R5', 'trade', 'XXBT', 1), kl('R5', 'trade', 'ZGBP', -9)]);
  assert.deepEqual(rows(r), [['2025-05-01', 100, 160.4, 0], ['2025-05-01', 30, 51, 0], ['2025-05-01', -20, 40, 0.1]]); assert.deepEqual([r.others, r.unsure], [1, 0]);
});
test('a Kraken fee taken in XRP is XRP not received', () => assert.deepEqual(rows(read([KL, kl('R1', 'trade', 'ZGBP', -160), kl('R1', 'trade', 'XXRP', 100, 0.5)])), [['2025-05-01', 99.5, 160, 0]]));
test('the same trade has the same number in Kraken\'s two files', () => assert.equal(read([KL, kl('T1', 'trade', 'ZGBP', -160, 0.4), kl('T1', 'trade', 'XXRP', 100)]).trades[0].id, read([KT, kt('T1', 'XXRPZGBP', '2025-05-01 10:00:00', 'buy', 160, 0.4, 100)]).trades[0].id));
test('XRP a ledger shows arriving as a reward is counted as not understood', () => { const r = read([KL, kl('R1', 'earn', 'XXRP', 3)]); assert.deepEqual([r.trades.length, r.unsure], [0, 1]); });
test('a Kraken margin row is counted, not read', () => { const r = read([KL, kl('R1', 'margin', 'ZGBP', -3)]); assert.deepEqual([r.trades.length, r.margin], [0, 1]); });

// --- Coinbase
const CB = 'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes';
const cb = (id, type, asset, n, sub, total, fee, notes = '', cur = 'GBP', time = '2025-05-01 10:00:00 UTC') => `${id},${time},${type},${asset},${n},${cur},£1.60,${sub},${total},${fee},${notes}`;
test('reads Coinbase, below the lines it puts above the headings', () => {
  const r = read(['', 'Transactions', 'User,Someone,1234', CB, cb('c1', 'Buy', 'XRP', 100, '£160.00', '"£1,162.39"', '£2.39'), cb('c2', 'Advanced Trade Sell', 'XRP', -50, '-£100.00', '-£99.40', '£0.60'), cb('c3', 'Send', 'XRP', -10, '£1', '£1', '£0'), cb('c4', 'Buy', 'BTC', 1, '£1', '£1', '£0')]);
  assert.equal(r.name, 'Coinbase'); assert.deepEqual(rows(r), [['2025-05-01', 100, 1162.39, 0], ['2025-05-01', -50, 100, 0.6]]); assert.equal(r.others, 1);
});
test('Coinbase conversions are read from their note, once, whichever coin the row is for', () => {
  const r = read([CB, cb('c1', 'Convert', 'USDC', -50, '£40.00', '£41.00', '£1.00', 'Converted 50 USDC to 25.5 XRP'), cb('c2', 'Convert', 'XRP', 25.5, '£40.00', '£41.00', '£1.00', 'Converted 50 USDC to 25.5 XRP'), cb('c3', 'Convert', 'XRP', -10, '£16.00', '£16.50', '£0.50', '"Converted 1,010 XRP to 20 USDC"'), cb('c4', 'Convert', 'BTC', 1, '£1', '£1', '£0', 'Converted 1 BTC to 2 ETH')]);
  assert.deepEqual(rows(r), [['2025-05-01', 25.5, 41, 0], ['2025-05-01', -1010, 16, 0]]); assert.equal(r.others, 1);
});
test('a Coinbase file not in pounds uses the day\'s XRP price', () => { const r = read([CB, cb('c1', 'Buy', 'XRP', 100, '$200', '$202', '$2', '', 'USD')]); assert.deepEqual(rows(r), [['2025-05-01', 100, 150, 0]]); assert.equal(r.atDayPrice, 1); });
test('rewards and other kinds of XRP income at Coinbase are counted as not understood', () => { const r = read([CB, cb('c1', 'Rewards Income', 'XRP', 1, '£1', '£1', '£0')]); assert.deepEqual([r.trades.length, r.unsure], [0, 1]); });
test('reads Coinbase\'s older headings', () => {
  const r = read(['Timestamp,Transaction Type,Asset,Quantity Transacted,Spot Price Currency,Spot Price at Transaction,Subtotal,Total (inclusive of fees),Fees,Notes', '2024-01-05T23:30:00Z,Buy,XRP,10,GBP,0.5,5.00,5.10,0.10,Bought 10 XRP']);
  assert.deepEqual(rows(r), [['2024-01-05', 10, 5.1, 0]]);
});

// --- a list of your own
test('reads a list of your own, with UK dates as a spreadsheet saves them', () => {
  const r = read(['Date,Type,XRP,Pounds,Fee', '01/05/2025,Bought,"1,000",£500.00,£2.50', '2025-05-02,sell,200,400,1', '', ',,,,']);
  assert.equal(r.name, 'Your list'); assert.deepEqual(rows(r), [['2025-05-01', 1000, 502.5, 0], ['2025-05-02', -200, 400, 1]]); assert.equal(r.unsure, 0);
});
test('the fee column can be left out, and tabs or semicolons work too', () => {
  assert.deepEqual(rows(read(['Date\tType\tXRP\tPounds', '2025-05-01\tbuy\t10\t16'])), [['2025-05-01', 10, 16, 0]]); assert.deepEqual(rows(read(['﻿date;type;xrp;pounds', '2025-05-01;buy;10;16\r'])), [['2025-05-01', 10, 16, 0]]);
});
test('rows that can\'t be read are counted, never guessed', () => {
  const r = read(['Date,Type,XRP,Pounds', '31/02/2025,buy,10,16', '13/13/2025,buy,10,16', 'May,buy,10,16', '2025-05-01,swap,10,16', '2025-05-01,buy,lots,16', '2025-05-01,buy,10,', '2025-05-01,buy,0,16', '2025-05-01,buy,10,16']);
  assert.equal(r.trades.length, 1); assert.equal(r.unsure, 7);
});
test('two rows the same in one file are two trades, and the same file again is the same trades', () => {
  const list = ['Date,Type,XRP,Pounds', '2025-05-01,buy,10,16', '2025-05-01,buy,10,16'], ids = read(list).trades.map((t) => t.id); assert.equal(new Set(ids).size, 2); assert.deepEqual(read(list).trades.map((t) => t.id), ids);
});
test('a file it doesn\'t know is refused, with what would work', () => { for (const text of ['', 'a,b\n1,2', '<html>']) assert.throws(() => read(text), /Kraken.*Coinbase.*Date, Type, XRP, Pounds/s); });
test('a Kraken sweep of several coins into pounds is not split by guesswork', () => {
  const r = read([KL, kl('R1', 'spend', 'XXRP', -3), kl('R1', 'spend', 'SOL', -1), kl('R1', 'receive', 'ZGBP', 90), kl('R2', 'trade', 'XXRP', -3), kl('R2', 'trade', 'ZGBP', 9), kl('R2', 'trade', 'KFEE', -2)]); assert.deepEqual([rows(r), r.unsure], [[['2025-05-01', -3, 9, 0]], 1]);
});
test('a quotation mark inside a note doesn\'t shift the columns', () => { const r = read([CB, cb('c1', 'Buy', 'XRP', 100, '£160', '£161', '£1', '"a ""b, c"" d"'), cb('c2', 'Buy', 'XRP', 1, '£2', '£2', '£0')]); assert.deepEqual(rows(r).map((x) => x[1]), [100, 1]); assert.equal(r.unsure, 0); });

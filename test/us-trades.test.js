import test from 'node:test';
import assert from 'node:assert/strict';
import { US_COLUMNS, readUsMoves } from '../public/trades.js';

const price = (day) => ({ '2025-05-01': 2, '2025-05-02': 2.5 })[day] ?? null; // dollars for one XRP, by UTC day
const read = (lines) => readUsMoves(lines.join('\n'), price);
const rows = (r) => r.rows.map((x) => [x.at, x.kind, x.units, x.usd, x.fee, x.feeUsd, ...(x.to ? [x.to] : [])]);
const W = 'rMyWa11etXXXXXXXXXXXXXXXXXXXXXX';

const KT = '"txid","ordertxid","pair","time","type","ordertype","price","cost","fee","vol","margin","misc","ledgers"';
const kt = (id, pair, time, type, cost, fee, vol) => `"${id}","O1","${pair}","${time}","${type}","limit",2,${cost},${fee},${vol},0,"","L1"`;
test('Kraken trades in dollars: the fee adds to what a purchase cost and comes off what a sale brought in, to the second', () => {
  const r = read([KT, kt('T1', 'XXRPZUSD', '2025-05-01 10:00:00.1234', 'buy', 200, 0.5, 100), kt('T2', 'XRP/USD', '2025-05-02 23:30:05', 'sell', 125, 0.25, 50), kt('T3', 'XXRPZEUR', '2025-05-01 11:00:00', 'buy', 180, 0, 100)]);
  assert.equal(r.name, 'Kraken'); assert.deepEqual(rows(r), [['2025-05-01T10:00:00Z', 'buy', 100, 200.5, 0, 0], ['2025-05-01T11:00:00Z', 'buy', 100, 200, 0, 0], ['2025-05-02T23:30:05Z', 'sell', 50, 124.75, 0, 0]]); assert.equal(r.atDayPrice, 1);
});

const KL = '"txid","refid","time","type","subtype","aclass","asset","amount","fee","balance"';
const kl = (ref, type, asset, amount, fee = 0, time = '2025-05-01 10:00:00') => `"L${ref}${asset}","${ref}","${time}","${type}","","currency","${asset}",${amount},${fee},0`;
test('a Kraken ledger gives its XRP withdrawals and deposits too, with the fee the exchange kept', () => {
  const r = read([KL, kl('R0', 'deposit', 'ZUSD', 500), kl('R1', 'trade', 'ZUSD', -200, 0.5), kl('R1', 'trade', 'XXRP', 100), kl('R2', 'withdrawal', 'XXRP', -60, 0.02, '2025-05-02 08:00:00'), kl('R3', 'deposit', 'XXRP', 25, 0, '2025-05-02 09:00:00'), kl('R4', 'transfer', 'XXRP', -5)]);
  assert.deepEqual(rows(r), [['2025-05-01T10:00:00Z', 'buy', 100, 200.5, 0, 0], ['2025-05-02T08:00:00Z', 'out', 60, null, 0.02, 0.05], ['2025-05-02T09:00:00Z', 'in', 25, null, 0, 0]]);
});

const CB = 'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes';
const cb = (id, type, asset, n, sub, total, fee, notes = '', cur = 'USD', time = '2025-05-01 10:00:00 UTC') => `${id},${time},${type},${asset},${n},${cur},$2.00,${sub},${total},${fee},${notes}`;
test('Coinbase in dollars, with sends to a wallet and what was received', () => {
  const r = read([CB, cb('c1', 'Buy', 'XRP', 100, '$200.00', '$202.99', '$2.99'), cb('c2', 'Advanced Trade Sell', 'XRP', -50, '-$100.00', '-$99.40', '$0.60'), cb('c3', 'Send', 'XRP', -40, '-$80', '-$80', '$0', `Sent 40 XRP to ${W}`), cb('c4', 'Receive', 'XRP', 10, '$20', '$20', '$0', 'Received 10 XRP from an external account')]);
  assert.deepEqual(rows(r), [['2025-05-01T10:00:00Z', 'buy', 100, 202.99, 0, 0], ['2025-05-01T10:00:00Z', 'sell', 50, 99.4, 0, 0], ['2025-05-01T10:00:00Z', 'out', 40, null, 0, 0, W], ['2025-05-01T10:00:00Z', 'in', 10, null, 0, 0]]);
});
test('XRP earned at Coinbase is a purchase at its value then', () => assert.deepEqual(rows(read([CB, cb('c1', 'Staking Income', 'XRP', 1, '$2', '$2', '$0')])), [['2025-05-01T10:00:00Z', 'buy', 1, 2, 0, 0]]));

test('a list of your own, with US dates and withdrawals', () => {
  const r = read([`${US_COLUMNS},Fee`, '5/1/2025,Bought,"1,000","$2,000.00",$5', '2025-05-02,sold,200,500,1', '05/02/2025,Withdrawal,300,,0.2', '5/2/2025,deposit,50,,']);
  assert.equal(r.name, 'Your list'); assert.deepEqual(rows(r), [['2025-05-01T17:00:00Z', 'buy', 1000, 2005, 0, 0], ['2025-05-02T17:00:00Z', 'sell', 200, 499, 0, 0], ['2025-05-02T17:00:00Z', 'out', 300, null, 0.2, 0.5], ['2025-05-02T17:00:00Z', 'in', 50, null, 0, 0]]);
  assert.ok(r.rows.every((x) => x.loose)); assert.equal(r.unsure, 0);
});
test('a file it doesn\'t know is refused, with the US headings', () => assert.throws(() => read(['a,b', '1,2']), /Kraken.*Coinbase.*Date, Type, XRP, Dollars/s));
test('the UK reader is unchanged by any of this', async () => {
  const { readTrades } = await import('../public/trades.js'); assert.deepEqual(readTrades([KL, kl('R1', 'trade', 'ZGBP', -160, 0.4), kl('R1', 'trade', 'XXRP', 100), kl('R2', 'withdrawal', 'XXRP', -60, 0.02)].join('\n'), () => 1.5).trades.map((t) => [t.day, t.units, t.gbp]), [['2025-05-01', 100, 160.4]]);
});
test('each page only takes the list in its own money', async () => {
  const { readTrades } = await import('../public/trades.js');
  assert.throws(() => readTrades('Date,Type,XRP,Dollars\n2025-05-01,buy,10,16', () => 1), /Pounds/); assert.throws(() => read(['Date,Type,XRP,Pounds', '2025-05-01,buy,10,16']), /Dollars/);
});

// --- the Canada page reads the same files in Canadian dollars
test('in Canadian dollars, trades in CAD are taken as they are and others at the day\'s price', () => {
  const r = readUsMoves([KT, kt('T1', 'XXRPZCAD', '2025-05-01 10:00:00', 'buy', 270, 1, 100), kt('T2', 'XXRPZUSD', '2025-05-02 10:00:00', 'buy', 200, 0, 100)].join('\n'), price, { cur: 'CAD' });
  assert.deepEqual(rows(r), [['2025-05-01T10:00:00Z', 'buy', 100, 271, 0, 0], ['2025-05-02T10:00:00Z', 'buy', 100, 250, 0, 0]]); assert.equal(r.atDayPrice, 1);
});
test('a Canadian list is in Canadian dollars with dates written 2025-05-01, since 05/01 could be either day', () => {
  const r = readUsMoves([US_COLUMNS, '2025-05-01,buy,100,270', '05/01/2025,buy,10,27', '2025-05-02 08:00,withdrawal,50,'].join('\n'), price, { cur: 'CAD', iso: true });
  assert.deepEqual(rows(r), [['2025-05-01T17:00:00Z', 'buy', 100, 270, 0, 0], ['2025-05-02T17:00:00Z', 'out', 50, null, 0, 0]]); assert.equal(r.unsure, 1);
  assert.throws(() => readUsMoves('Date,Type,XRP,Pounds\n2025-05-01,buy,10,16', price, { cur: 'CAD', iso: true }), /Date, Type, XRP, Dollars/);
});
test('the Irish page\'s typed list has a Euro column, and says so when it is missing', () => {
  const r = readUsMoves('Date,Type,XRP,Euro\n2025-05-01,Buy,100,180\n2025-06-01,Sell,40,90', () => null, { cur: 'EUR', iso: true });
  assert.deepEqual(r.rows.map((x) => [x.at, x.kind, x.units, x.usd]), [['2025-05-01T17:00:00Z', 'buy', 100, 180], ['2025-06-01T17:00:00Z', 'sell', 40, 90]]);
  assert.throws(() => readUsMoves('Date,Type,XRP,Dollars\n2025-05-01,Buy,100,180', () => null, { cur: 'EUR', iso: true }), /Date, Type, XRP, Euro/);
});

test('the Indian page\'s typed list has a Rupees column, which may have the rupee sign and Indian grouping, and says so when it is missing', () => {
  const r = readUsMoves('Date,Type,XRP,Rupees\n2025-05-01,Buy,100,"₹1,80,000"\n2025-06-01,Sell,40,9000', () => null, { cur: 'INR', iso: true });
  assert.deepEqual(r.rows.map((x) => [x.kind, x.units, x.usd]), [['buy', 100, 180000], ['sell', 40, 9000]]);
  assert.throws(() => readUsMoves('Date,Type,XRP,Euro\n2025-05-01,Buy,100,180', () => null, { cur: 'INR', iso: true }), /Date, Type, XRP, Rupees/);
});

test('the Japanese page\'s typed list has a Yen column, which may have the yen sign, and says so when it is missing', () => {
  const r = readUsMoves('Date,Type,XRP,Yen\n2025-05-01,Buy,100,"¥36,000"\n2025-06-01,Sell,40,"￥15,200"', () => null, { cur: 'JPY', iso: true });
  assert.deepEqual(r.rows.map((x) => [x.kind, x.units, x.usd]), [['buy', 100, 36000], ['sell', 40, 15200]]);
  assert.throws(() => readUsMoves('Date,Type,XRP,Euro\n2025-05-01,Buy,100,180', () => null, { cur: 'JPY', iso: true }), /Date, Type, XRP, Yen/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { makePrices } from '../src/prices.js';
import { buildReport } from '../src/report.js';
import { buildJournal } from '../src/journal.js';
import { entry, ME, BUYER, RLUSD } from './helpers.js';

const day = (d) => Date.parse(d) / 1000;
const prices = makePrices([[day('2026-12-01'), '0', '0', '0', '0.80'], [day('2026-12-02'), '0', '0', '0', '0.70']]);
const rl = (value) => ({ ...RLUSD, value });
const base = { address: ME, from: '2026-11-01T00:00:00Z', to: '2026-12-31T23:59:59Z', prices, funders: new Map(), complete: true };
const OTHER = 'rUYSFUdjarWfdGdY5ZWmCKQVmjcC57HHYe';

test('values XRP at that day\'s close, RLUSD at one dollar, and refuses to guess a missing day', () => {
  assert.equal(prices.usd('XRP', '10', '2026-12-01T23:59:00Z').toString(), '8');
  assert.equal(prices.usd('XRP', '10', '2026-12-02T00:00:00Z').toString(), '7');
  assert.equal(prices.usd('RLUSD', '0.003', '2026-12-02T00:00:00Z').toString(), '0.003');
  assert.equal(prices.usd('XRP', '10', '2026-12-09T00:00:00Z'), null);
  assert.equal(prices.usd('USDC.r123', '10', '2026-12-01T00:00:00Z'), null);
});

test('totals, buyers and flags', () => {
  const r = buildReport({ ...base, entries: [entry({ amount: rl('1.50') }), entry({ amount: rl('0.50') }), entry({ amount: '10000000' }), entry({ amount: rl('2'), from: OTHER })] });
  assert.equal(r.summary.sales.count, 4);
  assert.equal(r.summary.sales.usd, '12');
  assert.deepEqual(r.summary.sales.byAsset, { RLUSD: { count: 3, amount: '4', usd: '4' }, XRP: { count: 1, amount: '10', usd: '8' } });
  assert.equal(r.flags.distinctBuyers, 2);
  assert.equal(r.flags.topBuyer.address, BUYER);
  assert.equal(r.flags.topBuyer.shareOfPayments, 0.75);
  assert.equal(r.flags.topBuyer.shareOfValue, 10 / 12);
});

test('adds tiny amounts exactly', () => {
  const r = buildReport({ ...base, entries: Array.from({ length: 1000 }, () => entry({ amount: rl('0.001') })) });
  assert.equal(r.summary.sales.usd, '1');
});

test('Claw Credit share counts known wallets and wallets they funded, and says what was not checked', () => {
  const funders = new Map([[BUYER, 'rBtttd61FExHC68vsZ8dqmS3DfjFEceA1A'], [OTHER, null]]);
  const third = 'rHyLmYewCQABAx6MMRBBuYYUUYWve2E1Lf';
  const r = buildReport({ ...base, funders, entries: [entry(), entry({ from: OTHER }), entry({ from: third }), entry({ from: 'rPR7LYMJeVE68HEgJwpwVnxiSDUGRBaAUo' })] });
  assert.equal(r.flags.clawCredit.payments, 2);
  assert.equal(r.flags.clawCredit.uncheckedPayments, 1);
  assert.equal(r.buyers.find((b) => b.address === OTHER).clawCredit, false);
  assert.equal(r.buyers.find((b) => b.address === third).clawCredit, null);
});

test('an unpriced payment stays listed, is left out of dollars, and is called out', () => {
  const r = buildReport({ ...base, entries: [entry({ date: '2026-12-09T00:00:00Z' }), entry({ amount: rl('1') })] });
  assert.equal(r.summary.sales.count, 2); assert.equal(r.summary.sales.usd, '1'); assert.equal(r.summary.sales.unvalued, 1);
  assert.ok(r.notes.some((n) => /1 payment .*no dollar value/i.test(n)));
});

test('an incomplete scan is called out, and dates outside the period are excluded', () => {
  const r = buildReport({ ...base, complete: false, scannedTo: '2026-12-01T09:00:00Z', entries: [entry(), entry({ date: '2026-10-01T00:00:00Z' })] });
  assert.equal(r.summary.sales.count, 1); assert.equal(r.complete, false);
  assert.match(r.notes[0], /not the full period/i);
});

test('an address with no x402 activity gives an empty report, not an error', () => {
  const r = buildReport({ ...base, entries: [] });
  assert.equal(r.summary.sales.count, 0); assert.equal(r.flags.topBuyer, null); assert.deepEqual(r.journal, []);
});

test('journal is monthly, balanced, rounded once, and never posts a zero line', () => {
  const r = buildReport({ ...base, entries: [
    ...Array.from({ length: 62 }, () => entry({ amount: rl('0.003') })),
    entry({ amount: '10000000' }),
    entry({ amount: rl('0.001'), date: '2026-11-05T00:00:00Z' }),
    entry({ from: ME, to: OTHER, amount: rl('3') }),
  ] });
  const j = r.journal;
  const sum = (k) => j.reduce((t, l) => t + Math.round(Number(l[k] || 0) * 100), 0);
  assert.equal(sum('debit'), sum('credit'));
  const rev = j.filter((l) => l.account === 'Service revenue - x402');
  assert.deepEqual(rev.map((l) => l.credit).sort(), ['0.19', '8.00']);
  assert.ok(j.every((l) => Number(l.debit || 0) + Number(l.credit || 0) > 0));
  assert.ok(j.some((l) => l.account === 'Service costs - x402' && l.debit === '3.00'));
  assert.ok(rev.every((l) => l.date === '2026-12-31'));
  assert.ok(r.notes.some((n) => /below half a cent/i.test(n)));
});

test('a part month is labelled on the journal line and in the notes', () => {
  const entries = [entry({ amount: rl('100'), date: '2026-11-20T00:00:00Z' }), entry({ amount: rl('5'), date: '2026-12-02T00:00:00Z' })];
  const part = buildReport({ ...base, from: '2026-11-16T00:00:00Z', to: '2026-12-16T18:00:00Z', entries });
  const nov = part.journal.find((l) => l.date === '2026-11-30'), dec = part.journal.find((l) => l.date === '2026-12-16');
  assert.match(nov.note, /16 to 30 November only/); assert.match(nov.ref, /-PART$/); assert.match(dec.note, /1 to 16 December only/);
  assert.ok(part.notes.some((n) => /part month/i.test(n)));
  const full = buildReport({ ...base, entries });
  assert.ok(full.journal.every((l) => !/only|PART/.test(l.note + l.ref))); assert.ok(!full.notes.some((n) => /part month/i.test(n)));
  const cut = buildReport({ ...base, complete: false, scannedTo: '2026-11-18T09:00:00Z', entries });
  assert.match(cut.journal[0].note, /18 to 30 November only/);
});

test('the largest buyer by value is flagged even when another wallet pays more often', () => {
  const r = buildReport({ ...base, entries: [...Array.from({ length: 10 }, () => entry({ amount: rl('0.001') })), entry({ amount: rl('1000'), from: OTHER })] });
  assert.equal(r.flags.topBuyer.address, BUYER);
  assert.equal(r.flags.topBuyerByValue.address, OTHER); assert.ok(r.flags.topBuyerByValue.shareOfValue > 0.99);
});

test('today\'s XRP price is called provisional', () => {
  const run = (to) => buildReport({ ...base, to, entries: [entry({ date: '2026-12-01T10:00:00Z' })] }).notes.some((n) => /still moving/i.test(n));
  assert.equal(run('2026-12-01T18:00:00Z'), true); assert.equal(run('2026-12-02T18:00:00Z'), false);
});

test('a token the report cannot read is not blamed on a missing invoice', () => {
  const r = buildReport({ ...base, entries: [entry({ amount: { mpt_issuance_id: '00'.repeat(24), value: '5' } })] });
  assert.ok(r.notes.some((n) => /token/i.test(n))); assert.ok(!r.notes.some((n) => /invoice ID/.test(n)));
});

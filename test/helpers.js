import { readFileSync } from 'node:fs';
import { encode } from 'xrpl';
import { createApp } from '../src/server.js';
import { makePrices } from '../src/prices.js';
export const fixture = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}.json`, import.meta.url)));
export const ME = 'rnFHPGmgTLSg7hjzfr8wiHaTdTh3PijrZZ';
export const BUYER = 'rM8kmmnz5qPMg7V3r7SHYXgDGvm8PhzLvM';
export const RLUSD = { currency: '524C555344000000000000000000000000000000', issuer: 'rMxCKbEDwqr76QuheSUMdEGf4B9xJ8m5De' };
let n = 0;
// One validated x402 payment entry, as account_tx (api_version 2) returns it.
export const entry = ({ from = BUYER, to = ME, amount = '1000', delivered = amount, date = '2026-12-01T10:00:00Z', invoice = 'A'.repeat(64), tag = 804681468, result = 'tesSUCCESS', memos, type = 'Payment', ledger } = {}) => ({
  hash: (++n).toString(16).toUpperCase().padStart(64, '0'), validated: true, close_time_iso: date, ledger_index: ledger ?? Math.floor(Date.parse(date) / 4000),
  meta: { TransactionResult: result, delivered_amount: delivered, AffectedNodes: [] },
  tx_json: { TransactionType: type, Account: from, Destination: to, DeliverMax: amount, Fee: '12', SourceTag: tag, ...(invoice ? { InvoiceID: invoice } : {}), ...(memos ? { Memos: memos } : {}) },
});

export async function withServer({ settle, landed = async () => false, ...opts }, fn) {
  const calls = { verify: 0, settle: 0, scan: 0 };
  const facilitator = {
    verify: async () => { calls.verify++; return { isValid: true }; },
    settle: async () => { calls.settle++; if (settle) return settle(calls.settle); return { success: true, transaction: 'F'.repeat(64), network: 'xrpl:1', payer: ME }; },
  };
  const app = createApp({
    scan: async () => { calls.scan++; return { entries: [entry({ amount: { ...RLUSD, value: '2' }, date: new Date(Date.now() - 3600e3).toISOString().slice(0, 19) + 'Z' })], complete: true, scannedTo: null }; },
    prices: async () => makePrices([]), funder: async () => null,
    pay: { to: ME, network: 'xrpl:1', asset: 'XRP', price: '50000', facilitator, landed, recheckMs: 1 }, freeLimit: 5, ...opts,
  });
  const s = app.listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r));
  try { await fn(`http://127.0.0.1:${s.address().port}`, calls); } finally { s.close(); s.closeAllConnections(); }
}
// A signed payment for one quote. The blob is a real serialized transaction, so it has a real hash.
const blob = encode({ TransactionType: 'Payment', Account: ME, Destination: BUYER, Amount: '50000', Fee: '12', Sequence: 1, SigningPubKey: '', TxnSignature: 'AB' });
export const sign = async (url) => {
  const accepted = (await (await fetch(url)).json()).accepts[0];
  return { 'PAYMENT-SIGNATURE': Buffer.from(JSON.stringify({ x402Version: 2, accepted, payload: { invoiceId: accepted.extra.invoiceId, signedTxBlob: blob } })).toString('base64') };
};
export const pay = async (url) => fetch(url, { headers: await sign(url) });
export const PAID = (u, a = ME) => `${u}/v1/report?address=${a}&days=30`;

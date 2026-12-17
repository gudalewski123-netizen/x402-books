import test from 'node:test';
import assert from 'node:assert/strict';
import { Account } from '@xrplf/secret-numbers';
import { Wallet, encode, hashes } from 'xrpl';
import { decodePaymentSignatureHeader } from 'x402-xrpl';
import { ME, RLUSD, withServer } from './helpers.js';
import { buyReport, paymentProblems, quoteProblems, walletFrom } from '../src/buy.js';

const buyer = Wallet.generate(), PRICE = '0.05';
const accept = (o = {}) => ({ scheme: 'exact', network: 'xrpl:0', asset: RLUSD.currency, amount: PRICE, payTo: ME, maxTimeoutSeconds: 600, extra: { issuer: RLUSD.issuer, invoiceId: 'i' }, ...o });
const quote = (o) => ({ x402Version: 2, accepts: [accept(o)] });
const rlusd = (value) => ({ ...RLUSD, value });
const tx = (o = {}) => encode({ TransactionType: 'Payment', Account: buyer.address, Destination: ME, Amount: rlusd(PRICE), SendMax: rlusd(PRICE), Fee: '12', Sequence: 1, LastLedgerSequence: 100, SigningPubKey: '', ...o });

// --- reading the wallet's secret
// Both seeds are public: the XRP Ledger's first account, and an example from XRPL's own address library. Never use them.
test('a secp256k1 seed opens the right wallet', () => assert.equal(walletFrom('snoPBrXtMeMyMHUVTgbuqAfg1SUTb').address, 'rHb9CJAWyB4rj91VRWn96DkukG4bwdtyTh'));
test('an ed25519 seed opens the right wallet', () => assert.equal(walletFrom('sEdTM1uX8pu2do5XvTnutH6HsouMaM2').address, 'rG31cLyErnqeVj2eomEjBZtq7PYaupGYzL'));
test('eight groups of secret numbers open the right wallet, however they are spaced', () => {
  const a = new Account(); const groups = a.getSecret();
  for (const typed of [groups.join(' '), groups.join(''), ` ${groups.join('  ')}\n`, groups.map((g, i) => `${'ABCDEFGH'[i]}: ${g}`).join(' ')]) assert.equal(walletFrom(typed).address, a.getAddress());
});
test('a wrong secret is refused without repeating it', () => {
  for (const bad of ['snoPBrXtMeMyMHUVTgbuqAfg1SUTc', '123456 123456', 'hello world', '']) assert.throws(() => walletFrom(bad), (e) => !bad || !e.message.includes(bad));
});

// --- the price quote
test('a correct quote has no problems', () => assert.deepEqual(quoteProblems(quote(), { payTo: ME }), []));
test('each wrong quote is refused', () => {
  const wrong = { 'a higher price': { amount: '0.06' }, 'a price of nothing': { amount: '0' }, 'a price that is not a number': { amount: 'abc' }, 'a price hidden in another number format': { amount: '5e1' }, 'another wallet': { payTo: buyer.address },
    'another network': { network: 'xrpl:1' }, 'XRP instead of RLUSD': { asset: 'XRP' }, 'a fake RLUSD': { extra: { issuer: ME, invoiceId: 'i' } }, 'another way to pay': { scheme: 'upto' }, 'a signature that stays usable for hours': { maxTimeoutSeconds: 7200 } };
  for (const [name, o] of Object.entries(wrong)) assert.notEqual(quoteProblems(quote(o), { payTo: ME }).length, 0, name);
  for (const body of [{}, { accepts: [] }, { accepts: [accept(), accept({ amount: '5' })] }, null]) assert.notEqual(quoteProblems(body, { payTo: ME }).length, 0, JSON.stringify(body)?.slice(0, 40));
});

// --- the signed payment
test('a correct signed payment has no problems', () => assert.deepEqual(paymentProblems(tx(), { accept: accept(), from: buyer.address }), []));
test('each wrong signed payment is refused', () => {
  const wrong = { 'too much': { Amount: rlusd('5') }, 'a larger spending limit': { SendMax: rlusd('5') }, 'another wallet': { Destination: buyer.address, Account: ME }, 'a fake RLUSD': { Amount: { ...rlusd(PRICE), issuer: ME } },
    'XRP instead of RLUSD': { Amount: '50000' }, 'spending XRP': { SendMax: '5000000' }, 'a large network fee': { Fee: '10001' }, 'no time limit': { LastLedgerSequence: undefined }, 'a partial payment': { Flags: 0x20000 } };
  for (const [name, o] of Object.entries(wrong)) assert.notEqual(paymentProblems(tx(o), { accept: accept(), from: buyer.address }).length, 0, name);
  const trust = encode({ TransactionType: 'TrustSet', Account: buyer.address, LimitAmount: rlusd('9'), Fee: '12', Sequence: 1, LastLedgerSequence: 100, SigningPubKey: '' });
  assert.notEqual(paymentProblems(trust, { accept: accept(), from: buyer.address }).length, 0, 'another kind of transaction');
});

// --- the whole purchase, against the real app with a stand-in ledger and payment service
const looked = [], hashOf = (header) => hashes.hashSignedTx(decodePaymentSignatureHeader(header).payload.signedTxBlob);
const ledger = ({ has = '1', receiver = '0', active = true, delivered } = {}) => async (method, p) => {
  if (method === 'account_info') return p.account === buyer.address && !active ? { error: 'actNotFound' } : { account_data: { Balance: '2000000' }, account_flags: {} };
  if (method === 'account_lines') { const v = p.account === buyer.address ? has : receiver; return { lines: v === null ? [] : [{ currency: RLUSD.currency, account: RLUSD.issuer, balance: v, limit: '1000' }] }; }
  if (method === 'tx') looked.push(p.transaction);
  if (method === 'tx') return delivered === null ? { error: 'txnNotFound' } : { validated: true, meta: { TransactionResult: 'tesSUCCESS', delivered_amount: delivered ?? rlusd(PRICE) }, tx_json: { Destination: ME } };
  throw new Error(method);
};
const client = { autofill: async (t) => ({ Fee: '12', Sequence: 1, ...t }), request: async ({ command }) => ({ result: command === 'server_info' ? { info: { network_id: 0, validated_ledger: { seq: 100 } } } : { ledger_index: 100, ledger: { ledger_index: 100 }, ledger_current_index: 101 } }) };
const shop = { network: 'xrpl:0', asset: RLUSD.currency, issuer: RLUSD.issuer, price: PRICE, to: ME, landed: async () => false, recheckMs: 1 };
async function purchase({ answers = [buyer.seed, 'PAY'], call = ledger(), settle, pay = {}, server = {}, payTo = ME, fetchImpl, signer = client } = {}) {
  const said = [], asked = []; let out, calls;
  const facilitator = { verify: async () => { calls.verify++; return { isValid: true }; }, settle: async (a) => { calls.settle++; calls.header = a.paymentHeader; return settle ? settle(calls.settle) : { success: true, transaction: hashOf(a.paymentHeader), network: 'xrpl:0', payer: buyer.address }; } };
  await withServer({ ...server, pay: 'pay' in server ? server.pay : { ...shop, facilitator, ...pay } }, async (base, c) => {
    calls = c;
    out = await buyReport({ base, payTo, client: signer, call, waitMs: 1, fetchImpl: fetchImpl ?? fetch, say: (t) => said.push(t), ask: async (q, o) => { asked.push([q, o]); return answers.shift() ?? ''; } });
  });
  return { out, said: said.join('\n'), asked, calls };
}
test('pays once, hands over the report and confirms it on the ledger', async () => {
  const { out, said, calls } = await purchase();
  assert.equal(out.paid, true); assert.equal(calls.settle, 1); assert.ok(out.report.summary); assert.equal(out.confirmed, true);
  const hash = hashOf(calls.header); assert.equal(looked.at(-1), hash); assert.ok(said.includes(hash));
});
test('shows the amount and both wallets before asking to pay', async () => {
  const { said, asked } = await purchase(); const before = said + asked[1][0];
  for (const t of [PRICE, ME, buyer.address]) assert.ok(before.includes(t), t);
});
test('asks for the secret hidden, and never shows it', async () => {
  const { said, asked } = await purchase(); assert.equal(asked[0][1].hidden, true); assert.ok(!said.includes(buyer.seed) && !JSON.stringify(asked).includes(buyer.seed));
});
test('anything but PAY stops it, and nothing is signed or sent', async () => {
  for (const word of ['', 'no', 'yes', 'pay please']) { const { out, calls } = await purchase({ answers: [buyer.seed, word] }); assert.equal(out.paid, false); assert.equal(calls.verify + calls.settle, 0, word); }
});
test('stops before asking for the secret when the quote is wrong', async () => {
  for (const pay of [{ price: '0.06' }, { to: buyer.address }]) { const { out, asked, calls } = await purchase({ pay }); assert.equal(out.paid, false); assert.equal(asked.length, 0); assert.equal(calls.settle, 0); }
});
test('says payments are off when they are off', async () => {
  const { out, said, asked } = await purchase({ server: { pay: null } }); assert.equal(out.paid, false); assert.match(said, /switched on/); assert.equal(asked.length, 0);
});
test('stops when a wallet is not ready', async () => {
  for (const [name, call] of Object.entries({ empty: ledger({ has: '0.04' }), 'no trust line': ledger({ has: null }), 'not activated': ledger({ active: false }), 'receiver without RLUSD': ledger({ receiver: null }) })) {
    const { out, calls } = await purchase({ call }); assert.equal(out.paid, false, name); assert.equal(calls.settle, 0, name);
  }
});
test('refuses to pay from the receiving wallet', async () => {
  const { out, calls } = await purchase({ payTo: buyer.address, pay: { to: buyer.address } }); assert.equal(out.paid, false); assert.equal(calls.settle, 0);
});
test('stops if the price changes after you agree to it', async () => {
  let n = 0; const fetchImpl = async (u, i) => { const r = await fetch(u, i); if (++n < 2 || r.status !== 402) return r; const b = await r.json(); b.accepts[0].amount = '0.04'; return Response.json(b, { status: 402 }); };
  const { out, calls } = await purchase({ fetchImpl }); assert.equal(out.paid, false); assert.equal(calls.settle, 0);
});
test('an unclear answer is asked again with the same signature, not a new payment', async () => {
  const { out, calls } = await purchase({ settle: (i) => (i < 3 ? { success: false, errorReason: 'submit_timeout' } : { success: true, transaction: 'F'.repeat(64) }) });
  assert.ok(out.report, 'the report'); assert.equal(calls.verify, 1);
});
test('a lost connection is retried with the same signature', async () => {
  const sent = new Set(); let cut = true;
  const fetchImpl = async (u, i) => { const h = i?.headers?.['PAYMENT-SIGNATURE']; const r = await fetch(u, i); if (h) { sent.add(h); if (cut) { cut = false; throw new TypeError('fetch failed'); } } return r; };
  const { out, calls } = await purchase({ fetchImpl }); assert.ok(out.report, 'the report'); assert.equal(sent.size, 1); assert.equal(calls.settle, 1);
});
test('a refused payment is reported as not paid, with the reference to look up', async () => {
  const { out, said } = await purchase({ call: ledger({ delivered: null }), settle: () => ({ success: false, errorReason: 'insufficient_funds' }) });
  assert.equal(out.paid, false); assert.match(said, /not charged/); assert.match(said, /[0-9A-F]{64}/);
});
test('does not call it confirmed until the ledger shows the full amount arrived', async () => {
  for (const delivered of [null, rlusd('0.01')]) { const { out, said } = await purchase({ call: ledger({ delivered }) }); assert.equal(out.confirmed, false); assert.doesNotMatch(said, /Confirmed/); }
});
test('a signed payment that does not match the quote is never sent', async () => {
  const signer = { ...client, autofill: async (t) => ({ ...t, Fee: '12', Sequence: 1, Amount: rlusd('5'), SendMax: rlusd('5') }) };
  const { out, calls } = await purchase({ signer }); assert.equal(out.paid, false); assert.equal(calls.verify + calls.settle, 0);
});
test('money that moved without a report arriving is reported as paid', async () => {
  const fetchImpl = async (u, i) => { const r = await fetch(u, i); return i?.headers?.['PAYMENT-SIGNATURE'] ? Response.json({ error: 'unknown_invoice_id' }, { status: 400 }) : r; };
  const { out, said } = await purchase({ fetchImpl }); assert.equal(out.paid, true); assert.equal(out.report, null); assert.match(said, /report did not arrive/);
});

import { Wallet, decode, hashes, walletFromSecretNumbers } from 'xrpl';
import { XRPLPresignedPaymentPayer, paymentRequiredFromWire, paymentRequirementsFromWire } from 'x402-xrpl';
import { rpc } from './ledger.js';
import { walletProblems } from './wallet.js';
import { RLUSD_CODE, RLUSD_ISSUER } from './constants.js';

export const MAX_RLUSD = 0.05;
const MAX_FEE_DROPS = 10_000; // 0.01 XRP
const MAX_SECONDS = 900; // how long a signed payment may stay usable
const LIVE = { network: 'xrpl:0', issuer: RLUSD_ISSUER, ws: 'wss://s1.ripple.com:51233' };
const FIELDS = new Set(['TransactionType', 'Account', 'Destination', 'Amount', 'SendMax', 'Fee', 'Sequence', 'LastLedgerSequence', 'Flags', 'NetworkID',
  'SourceTag', 'InvoiceID', 'Memos', 'SigningPubKey', 'TxnSignature']);

/** Opens a wallet from a secret starting with s, or from eight groups of six numbers. Errors never repeat what was typed. */
export function walletFrom(typed) {
  const text = typed.trim();
  try {
    // xrpl.js assumes ed25519 for every seed, which opens the wrong wallet for older secrets that don't start with sEd.
    if (/^s[1-9A-HJ-NP-Za-km-z]{20,40}$/.test(text)) return Wallet.fromSeed(text, { algorithm: text.startsWith('sEd') ? 'ed25519' : 'ecdsa-secp256k1' });
    const digits = /^[A-H\d\s:.,-]+$/i.test(text) ? text.replace(/\D/g, '') : '';
    if (digits.length === 48) return walletFromSecretNumbers(digits.match(/.{6}/g));
  } catch { /* the library's own message could repeat the secret */ }
  throw new Error('That secret could not be read. Use the eight groups of six numbers, or the secret that starts with s.');
}

const isRlusd = (a, value, issuer) => a?.currency === RLUSD_CODE && a.issuer === issuer && Number(a.value) === Number(value);

/** Reasons not to accept this price quote. Empty means it asks for what we expect and nothing else. */
export function quoteProblems(body, { payTo, terms = LIVE }) {
  const all = Array.isArray(body?.accepts) ? body.accepts : [];
  if (all.length !== 1) return ['The site did not give exactly one price.'];
  const a = all[0], problems = [];
  if (a.scheme !== 'exact') problems.push('It does not ask for one fixed payment.');
  if (a.network !== terms.network) problems.push(`It asks for payment on another network (${a.network}).`);
  if (a.asset !== RLUSD_CODE || a.extra?.issuer !== terms.issuer) problems.push('It does not ask for official RLUSD.');
  if (typeof a.amount !== 'string' || !/^\d{1,9}(\.\d{1,9})?$/.test(a.amount) || !(Number(a.amount) > 0)) problems.push('The price could not be read.');
  else if (Number(a.amount) > MAX_RLUSD) problems.push(`The price is ${a.amount} RLUSD, above this script's limit of ${MAX_RLUSD}.`);
  if (a.payTo !== payTo) problems.push(`It asks you to pay ${a.payTo}, not the wallet you gave.`);
  if (!(a.maxTimeoutSeconds > 0 && a.maxTimeoutSeconds <= MAX_SECONDS)) problems.push('The signed payment would stay usable for too long.');
  return problems;
}

/** Reasons not to send this signed payment. Reads the signed bytes themselves, so it doesn't rely on the library that made them. */
export function paymentProblems(blob, { accept, from }) {
  const tx = decode(blob), { issuer } = accept.extra, problems = [];
  if (tx.TransactionType !== 'Payment') problems.push('It is not a payment.');
  if (tx.Account !== from || tx.Destination !== accept.payTo) problems.push('It is not between the two wallets you agreed to.');
  if (!isRlusd(tx.Amount, accept.amount, issuer) || !isRlusd(tx.SendMax, accept.amount, issuer)) problems.push('The amount is not the one you agreed to.');
  if (!/^\d+$/.test(tx.Fee) || Number(tx.Fee) > MAX_FEE_DROPS) problems.push('The network fee is too high.');
  if (!(tx.LastLedgerSequence > 0)) problems.push('It has no time limit.');
  if (![undefined, 0, 0x80000000].includes(tx.Flags)) problems.push('It uses options we did not ask for.');
  const extra = Object.keys(tx).filter((k) => !FIELDS.has(k));
  if (extra.length) problems.push(`It has unexpected parts (${extra.join(', ')}).`);
  return problems;
}

async function payerProblems(address, amount, call, issuer) {
  const ask = async (method, extra) => {
    const r = await call(method, { account: address, ledger_index: 'validated', api_version: 2, ...extra });
    if (r.error && r.error !== 'actNotFound') throw new Error(`The XRP Ledger servers did not answer (${r.error})`);
    return r;
  };
  if ((await ask('account_info')).error) return ['The paying wallet has not been activated yet. Send it a little XRP first.'];
  const line = (await ask('account_lines', { peer: issuer })).lines?.find((l) => l.currency === RLUSD_CODE && l.account === issuer);
  if (!line) return ['The paying wallet has no RLUSD trust line. Add RLUSD in your wallet app, then send it some.'];
  if (line.freeze_peer) return ['The issuer has frozen RLUSD in the paying wallet.'];
  return Number(line.balance) >= Number(amount) ? [] : [`The paying wallet holds ${line.balance} RLUSD, which is less than ${amount}.`];
}

/**
 * Buys one report with real RLUSD. Signs once at most, and only after the person types PAY. If an answer is unclear it
 * asks again with the same signature, which can't pay twice. The last word comes from the ledger, not from the site.
 * `terms`, `client` and `call` are there so tests and Testnet rehearsals can run the same code without real money.
 */
export async function buyReport({ base, payTo, address = 'rnFHPGmgTLSg7hjzfr8wiHaTdTh3PijrZZ', days = 30, ask, say, terms = LIVE, client, call = rpc, fetchImpl = fetch, waitMs = 5000 }) {
  const url = `${base}/v1/report?address=${address}&days=${days}`;
  const get = (headers = {}) => fetchImpl(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(90_000) });
  const wait = () => new Promise((r) => setTimeout(r, waitMs));
  const stop = (...why) => { say(`${why.join('\n')}\nStopped. Nothing was paid.`); return { paid: false, confirmed: false, report: null }; };
  const quote = async () => {
    const r = await get(), body = await r.json().catch(() => null);
    if (r.status === 503 && /not switched on/.test(body?.error)) return { problems: ['Payments are not switched on for this site yet.'] };
    if (r.status !== 402) return { problems: [`The site answered ${r.status} instead of giving a price.`] };
    return { body, accept: body?.accepts?.[0], problems: quoteProblems(body, { payTo, terms }) };
  };

  const first = await quote();
  if (first.problems.length) return stop(...first.problems);
  const receiver = await walletProblems(payTo, call);
  if (receiver.length) return stop('The receiving wallet is not ready.', ...receiver);

  let wallet;
  try { wallet = walletFrom(await ask('Paying wallet\'s secret. Nothing shows as you type, and it is never saved or sent: ', { hidden: true })); } catch (e) { return stop(e.message); }
  if (wallet.address === payTo) return stop('That is the receiving wallet. Pay from a different one.');
  const { amount } = first.accept;
  const payer = await payerProblems(wallet.address, amount, call, terms.issuer);
  if (payer.length) return stop(...payer);

  say(`\nPay     ${amount} RLUSD, plus a network fee of at most ${MAX_FEE_DROPS / 1e6} XRP\nFrom    ${wallet.address}\nTo      ${payTo}\nFor     a ${days}-day report on ${address}\n`);
  if ((await ask('Type PAY to send it, or anything else to stop: ')).trim() !== 'PAY') return stop('You did not type PAY.');

  // A quote runs out while someone is reading, so take a fresh one. It has to match what was agreed.
  const { body, accept, problems } = await quote();
  if (problems.length) return stop(...problems);
  if (accept.amount !== amount) return stop(`The price changed to ${accept.amount} RLUSD.`);
  const library = new XRPLPresignedPaymentPayer({ wallet, network: terms.network, wsUrl: terms.ws, maxFeeDrops: String(MAX_FEE_DROPS) }, { client });
  const signed = await library.preparePayment(paymentRequirementsFromWire(accept), { resource: paymentRequiredFromWire(body).resource });
  const wrong = paymentProblems(signed.signedTxBlob, { accept, from: wallet.address });
  if (wrong.length) return stop('The signed payment did not match, so it was not sent.', ...wrong);

  const hash = hashes.hashSignedTx(signed.signedTxBlob);
  say(`Sending one payment. Reference: ${hash}`);
  let report = null, refusal = '';
  for (let i = 0; i < 12 && !report && !refusal; i++) {
    if (i) await wait();
    try {
      const r = await get({ 'PAYMENT-SIGNATURE': signed.paymentHeader });
      if (r.status === 200) report = await r.json();
      else if (![409, 429].includes(r.status) && r.status < 500) refusal = (await r.json().catch(() => null))?.error ?? `status ${r.status}`;
    } catch { /* no clear answer, so ask again with the same signature */ }
  }

  let confirmed = false;
  for (let i = 0; i < 6 && !confirmed; i++) {
    if (i) await wait();
    const t = await call('tx', { transaction: hash, api_version: 2 });
    confirmed = t.validated === true && t.meta?.TransactionResult === 'tesSUCCESS' && t.tx_json?.Destination === payTo && isRlusd(t.meta.delivered_amount, amount, terms.issuer);
  }
  if (confirmed) say(`Confirmed on the ledger: ${amount} RLUSD reached ${payTo}.`);
  if (report && !confirmed) say('The report arrived, but the ledger does not show the full payment yet. Look up the reference above in a few minutes.');
  if (!report && confirmed) say(`The payment went through, but the report did not arrive${refusal ? ` (${refusal})` : ''}. Do not pay again.`);
  if (!report && !confirmed) {
    say(`No report, and the ledger does not show a payment, so you were not charged so far${refusal ? `. The site said: ${refusal}` : '.'}\n`
      + `The signed payment stops working about ${Math.ceil(accept.maxTimeoutSeconds / 60) + 1} minutes after signing. Look up the reference above after that, before you try again.`);
  }
  return { paid: Boolean(report) || confirmed, confirmed, report, hash };
}

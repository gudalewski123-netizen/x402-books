import { requirePayment } from 'x402-xrpl/express';
import { FacilitatorClient, decodePaymentSignatureHeader } from 'x402-xrpl';
import { hashes } from 'xrpl';
import { rpc } from './ledger.js';
import { X402_TAG } from './constants.js';

const KEEP_MS = 60 * 60_000;
const TESTNET = ['https://s.altnet.rippletest.net:51234/'];

/** Price quotes waiting to be paid. Capped, so unpaid requests can't fill the memory. */
export class Quotes {
  #map = new Map();
  constructor(max = 20_000) { this.max = max; }
  get size() { return this.#map.size; }
  put(id, reqs, { ttlSeconds }) {
    this.#map.set(id, { reqs, until: Date.now() + ttlSeconds * 1000 });
    if (this.#map.size > this.max) this.#map.delete(this.#map.keys().next().value);
  }
  get(id) {
    const q = this.#map.get(id);
    if (q && Date.now() <= q.until) return q.reqs;
    this.#map.delete(id);
  }
  consume(id) { this.#map.delete(id); }
}

async function onLedger(hash, network) {
  const r = await rpc('tx', { transaction: hash, api_version: 2 }, network === 'xrpl:1' ? TESTNET : undefined);
  return r.validated === true && r.meta?.TransactionResult === 'tesSUCCESS';
}

/**
 * Sells what `build` makes, in this order: check the payment is good, build the report, make sure the caller is
 * still there, take the money, send the report. A paid report can be collected again for an hour with the same
 * signature. `build(req, res, next, failNote)` must set res.locals.report; `wanted(res)` names what was asked for.
 */
export function paidRoute({ pay, description, resource, build, wanted, limit }) {
  const facilitator = pay.facilitator ?? new FacilitatorClient({ baseUrl: pay.facilitatorUrl });
  const landed = pay.landed ?? onLedger;
  const quotes = new Quotes();
  const sales = new Map(); // invoice id -> { state: 'busy' | 'unsure' | 'paid', header, wanted, quote, receipt }

  const verify = requirePayment({
    price: pay.price, payToAddress: pay.to, network: pay.network, asset: pay.asset, issuer: pay.issuer, facilitator,
    invoiceStore: quotes, description, mimeType: 'application/json', settle: false, ...(resource ? { resource } : {}),
    sourceTag: X402_TAG, // x402-xrpl 0.3.4 says it adds this by default, but doesn't, and payments then fail
  });

  function open(req, res, next) {
    const header = req.get('PAYMENT-SIGNATURE');
    if (!header) return verify(req, res, next); // replies with the price
    let invoice;
    try { invoice = decodePaymentSignatureHeader(header).payload?.invoiceId; } catch { /* handled below */ }
    if (typeof invoice !== 'string') return res.status(400).json({ error: 'The PAYMENT-SIGNATURE header could not be read. You were not charged.' });

    let sale = sales.get(invoice);
    if (sale && (sale.header !== header || sale.wanted !== wanted(res))) return res.status(409).json({ error: 'This payment is already being used for another request. Ask without a signature for a new price.' });
    if (sale?.state === 'busy') return res.set('Retry-After', '5').status(409).json({ error: 'This payment is still being handled. Ask again with the same signature in a few seconds. You will not be charged twice.' });
    if (!sale) {
      const quote = quotes.get(invoice)?.[0];
      if (!quote) return res.status(400).json({ error: 'unknown_invoice_id: this price quote is unknown or has expired. Ask without a signature for a new one.' });
      for (const [id, s] of sales) { if (Date.now() - s.at < KEEP_MS) break; sales.delete(id); }
      sale = { state: 'new', header, wanted: wanted(res), quote, at: Date.now() };
      sales.set(invoice, sale);
    }
    res.locals.sale = sale; res.locals.invoice = invoice;
    if (sale.state === 'paid') return next();
    const resume = sale.state === 'unsure';
    sale.state = 'busy';
    res.once('close', () => { if (sale.state === 'busy' && !sale.settling) { if (resume) sale.state = 'unsure'; else sales.delete(invoice); } });
    return resume ? next() : verify(req, res, next);
  }

  const make = (req, res, next) => build(req, res, next, res.locals.sale.state === 'paid' ? ' Your payment still counts: ask again with the same signature.' : ' You were not charged.');

  async function charge(_req, res, next) {
    const { sale, invoice } = res.locals;
    if (sale.state === 'paid') return next();
    if (res.closed || sales.get(invoice) !== sale || sale.state !== 'busy') return; // the caller has gone, so don't charge
    sale.settling = true;
    let result = null;
    try { result = await facilitator.settle({ paymentHeader: sale.header, paymentRequirements: sale.quote }); } catch (e) { console.error('settle: no clear answer:', e.message); }
    let receipt = result?.success ? { success: true, transaction: result.transaction ?? '', network: result.network ?? pay.network, payer: result.payer ?? '', ...(result.extensions ? { extensions: result.extensions } : {}) } : null;
    if (!receipt) {
      // No clear yes. The signed payment has a known hash, so ask the ledger itself whether it went through.
      const payload = decodePaymentSignatureHeader(sale.header).payload;
      const hash = hashes.hashSignedTx(payload.signedTxBlob);
      for (let i = 0; i < 3 && !receipt; i++) {
        if (i) await new Promise((r) => setTimeout(r, pay.recheckMs ?? 2500));
        if (await landed(hash, pay.network).catch(() => false)) receipt = { success: true, transaction: hash, network: pay.network, payer: '' };
      }
    }
    sale.settling = false;
    if (!receipt) {
      const refused = result && !/^(submit_|validation_failed)/.test(result.errorReason ?? '');
      if (refused) { sales.delete(invoice); return res.status(402).json({ error: `The payment was refused (${result.errorReason ?? 'no reason given'}). You were not charged.` }); }
      sale.state = 'unsure';
      return res.set('Retry-After', '10').status(503).json({ error: 'Couldn\'t confirm your payment yet. Ask again with the same signature. You will not be charged twice.' });
    }
    sale.state = 'paid'; sale.receipt = Buffer.from(JSON.stringify(receipt)).toString('base64');
    quotes.consume(invoice);
    next();
  }

  const send = (_req, res) => res.set('PAYMENT-RESPONSE', res.locals.sale.receipt).json(res.locals.report);
  return [open, limit, make, charge, send];
}

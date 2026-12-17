import { createHash } from 'node:crypto';
import BigNumber from 'bignumber.js';
import { X402_TAG, DOLLARS } from './constants.js';

export function codeName(currency) {
  if (currency.length !== 40) return currency;
  const text = Buffer.from(currency, 'hex').toString('latin1').replace(/\0+$/, '');
  return /^[A-Za-z0-9]{3,20}$/.test(text) ? text : currency.slice(0, 8);
}

function parseAmount(a) {
  if (typeof a === 'string') return /^\d+$/.test(a) ? { asset: 'XRP', amount: new BigNumber(a).shiftedBy(-6).toFixed() } : null;
  if (!a?.currency || !a.issuer) return null;
  const amount = new BigNumber(a.value).toFixed();
  const dollar = DOLLARS.get(`${a.currency}.${a.issuer}`);
  if (dollar) return { asset: dollar, amount };
  const name = codeName(a.currency);
  return { asset: ['RLUSD', 'USDC', 'XRP'].includes(name) ? `${name} look-alike, not the official issuer (${a.issuer})` : `${name} (${a.issuer})`, amount };
}

// The invoice reference is text a stranger wrote on a public ledger, and they also choose the InvoiceID it is
// checked against. So keep only ID shapes (a short prefix, then hex digits): no room for markup or instructions.
function invoiceRef(tx) {
  for (const { Memo } of tx.Memos ?? []) {
    const text = Buffer.from(Memo?.MemoData ?? '', 'hex').toString('utf8');
    if (!/^([A-Za-z]{1,8}-)?[0-9A-Fa-f][0-9A-Fa-f-]{3,47}$/.test(text)) continue;
    if (createHash('sha256').update(text).digest('hex').toUpperCase() === tx.InvoiceID) return text;
  }
  return null;
}

/** Turns one account_tx entry into an x402 sale or purchase for `address`, or null when it isn't one. */
export function classify(entry, address) {
  const { tx_json: tx, meta } = entry;
  if (!entry.validated || meta?.TransactionResult !== 'tesSUCCESS' || tx.SourceTag !== X402_TAG) return null;

  let from, to, invoiceId, method;
  if (tx.TransactionType === 'Payment') {
    ({ Account: from, Destination: to, InvoiceID: invoiceId } = tx);
    method = 'payment';
  } else if (tx.TransactionType === 'CheckCash') {
    const check = meta.AffectedNodes.map((n) => n.DeletedNode).find((n) => n?.LedgerEntryType === 'Check')?.FinalFields;
    if (!check) return null;
    ({ Account: from, Destination: to, InvoiceID: invoiceId } = check);
    method = 'batch';
  } else return null;

  if (from === to || (from !== address && to !== address)) return null;
  if (!invoiceId) return { skipped: 'no-invoice' };
  const paid = parseAmount(meta.delivered_amount ?? tx.Amount);
  if (!paid) return { skipped: 'unreadable-amount' };
  const sale = to === address;
  return {
    kind: sale ? 'sale' : 'purchase', method, hash: entry.hash, date: entry.close_time_iso, party: sale ? from : to, ...paid,
    feeDrops: tx.Account === address ? tx.Fee : '0', invoiceRef: method === 'payment' ? invoiceRef(tx) : null,
  };
}

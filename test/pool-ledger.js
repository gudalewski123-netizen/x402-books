import { ME, RLUSD } from './helpers.js';

export const POOL = 'rhWTXC2m2gGGA9WozUaoMm6kLAVPb1tcS3', LP = '03B245BE580EC4F4386A751C084489EC4B514A2F';
const trust = (a, b, currency, was, now) => { // a's view of a trust line, stored the way the ledger does it: from the lower account's side
  const low = a < b, v = (x) => ({ currency, issuer: 'rrrrrrrrrrrrrrrrrrrrBZbvji', value: String(low ? x : -x) });
  const F = { Balance: v(now), LowLimit: { currency, issuer: low ? a : b, value: '0' }, HighLimit: { currency, issuer: low ? b : a, value: '0' } };
  return { F, prev: { Balance: v(was) } };
};

/**
 * A stand-in ledger holding one pool. Each event: { type, date, shares (change), xrp, token (change in the wallet's coins), pool: [xrp, token, all shares] }.
 * `now` is the pool today. Transactions are chained as on the real ledger: each names the one that changed the share line before it.
 */
export function ledger({ events, now, token = RLUSD, wallet = ME, broken = [], extraLines = [], lineKept = false, extraTxs = [], page = 100 }) {
  let held = 0; const txs = new Map(), states = new Map([[900, now]]);
  events.forEach((e, i) => {
    const was = held; held = Math.round((held + e.shares) * 1e9) / 1e9; const L = e.ledger ?? 100 + i; states.set(L, e.pool);
    const fee = e.by === undefined ? 12 : 0, share = trust(wallet, POOL, LP, was, held), nodes = [];
    nodes.push(was === 0 && !(lineKept && i) ? { CreatedNode: { LedgerEntryType: 'RippleState', LedgerIndex: '1', NewFields: share.F } }
      : { ModifiedNode: { LedgerEntryType: 'RippleState', LedgerIndex: '1', FinalFields: share.F, PreviousFields: share.prev, PreviousTxnID: `T${i - 1}` } });
    nodes.push({ ModifiedNode: { LedgerEntryType: 'AccountRoot', LedgerIndex: '2', FinalFields: { Account: wallet, Balance: String(Math.round(1e12 + (e.xrp ?? 0) * 1e6) - fee) }, PreviousFields: { Balance: String(1e12) } } });
    if (e.token) { const t = token.issuer === wallet ? trust(wallet, POOL, token.currency, 0, e.token) : trust(wallet, token.issuer, token.currency, 1e6, 1e6 + e.token); nodes.push({ ModifiedNode: { LedgerEntryType: 'RippleState', LedgerIndex: '3', FinalFields: t.F, PreviousFields: t.prev } }); }
    txs.set(`T${i}`, { validated: true, ledger_index: L, close_time_iso: e.date.length > 10 ? e.date : `${e.date}T10:00:00Z`, hash: `T${i}`, tx_json: { TransactionType: e.type, Account: e.by ?? wallet, Fee: '12' }, meta: { TransactionResult: 'tesSUCCESS', TransactionIndex: i, AffectedNodes: nodes } });
  });
  const calls = [];
  const call = async (method, p) => {
    calls.push(method); if (broken.includes(method)) return { error: 'noNetwork' };
    if (method === 'account_lines') return { ledger_index: 900, lines: [{ account: token.issuer, currency: token.currency, balance: '5', limit: '9' }, ...(held ? [{ account: POOL, currency: LP, balance: String(held), limit: '0' }] : []), ...extraLines] };
    if (method === 'account_tx') { // newest first, only the type asked for, and a marker when there is more
      const all = [...txs.values(), ...extraTxs].filter((t) => t.tx_json.TransactionType === p.tx_type && t.ledger_index <= p.ledger_index_max).sort((a, b) => b.ledger_index - a.ledger_index || b.meta.TransactionIndex - a.meta.TransactionIndex);
      const from = p.marker ? p.marker.seq : 0, more = from + page < all.length;
      return { transactions: all.slice(from, from + page), ...(more ? { marker: { ledger: all[from + page].ledger_index, seq: from + page } } : {}) };
    }
    if (method === 'ledger_entry') return { node: { PreviousTxnID: `T${events.length - 1}` } };
    if (method === 'tx') return txs.get(p.transaction) ?? { error: 'txnNotFound' };
    if (method === 'amm_info') {
      if (p.amm_account !== POOL) return { error: 'actMalformed' };
      const state = states.get(p.ledger_index); if (!state) return { error: 'actNotFound' };
      const [x, t, all] = state;
      return { amm: { account: POOL, amount: String(Math.round(x * 1e6)), amount2: { ...token, value: String(t) }, lp_token: { currency: LP, issuer: POOL, value: String(all) }, trading_fee: 300 } };
    }
    throw new Error(method);
  };
  return Object.assign(call, { calls });
}
